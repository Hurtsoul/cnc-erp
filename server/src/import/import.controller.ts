import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { randomUUID } from 'crypto'
import { AuthService } from '../auth/auth.service'
import { getFieldDefs } from './header-dictionary'
import { buildFuzzySignature, buildHeaderSignature, invertMapping, normalizeMappingObj } from './column-mapping'
import {
  analyzeSheet,
  analyzeSheetWithHeaderRow,
  parseTextMatrix,
  parseWorkbook,
  type ParsedSheet,
  type ParsedWorkbook,
  type SheetAnalysis,
} from './sheet-analyzer'
import { buildPreviewRows } from './preview.service'
import { ImportTemplateService } from './template.service'
import { ImportCommitService, type ImportCommitMode } from './commit.service'
import { OrderDraftService } from './order-draft.service'

interface CachedWorkbook {
  parsed: ParsedWorkbook
  fileName: string
  createdAt: number
}

const CACHE_TTL = 30 * 60 * 1000
const MAX_CACHE_FILES = 20

@Controller('import')
export class ImportController {
  private readonly logger = new Logger(ImportController.name)
  private readonly cache = new Map<string, CachedWorkbook>()

  constructor(
    private readonly templateService: ImportTemplateService,
    private readonly commitService: ImportCommitService,
    private readonly draftService: OrderDraftService,
    private readonly authService: AuthService,
  ) {}

  private pruneCache() {
    const now = Date.now()
    for (const [key, value] of this.cache.entries()) {
      if (now - value.createdAt > CACHE_TTL) this.cache.delete(key)
    }
    while (this.cache.size > MAX_CACHE_FILES) {
      const oldest = Array.from(this.cache.entries()).sort((a, b) => a[1].createdAt - b[1].createdAt)[0]
      if (!oldest) break
      this.cache.delete(oldest[0])
    }
  }

  /** 字段词典：前端映射下拉的选项来源，避免前后端各写一份 */
  @Get('schema')
  schema(@Query('scope') scope?: string) {
    const key = scope || 'orders'
    return { code: 200, msg: 'success', data: { scope: key, fields: getFieldDefs(key) } }
  }

  /** 工艺模板列表（编辑订单时"一键套用工序模板"用） */
  @Get('process-templates')
  processTemplates() {
    return this.draftService.listProcessTemplates()
  }

  @Get('templates')
  async listTemplates(@Query('scope') scope?: string) {
    return this.templateService.list(scope || 'orders')
  }

  @Post('templates')
  @HttpCode(200)
  async saveTemplate(@Req() req: any, @Body() body: any) {
    const mapping = normalizeMappingObj(body?.mapping)
    if (Object.keys(mapping).length === 0) {
      throw new BadRequestException('映射为空，无法保存模板')
    }
    return this.templateService.save({
      id: body?.id ? Number(body.id) : undefined,
      scope: body?.scope || 'orders',
      name: String(body?.name || '').trim(),
      headerSignature: String(body?.headerSignature || ''),
      fuzzySignature: body?.fuzzySignature ? String(body.fuzzySignature) : null,
      sheetNamePattern: body?.sheetNamePattern ? String(body.sheetNamePattern) : null,
      mapping,
      operatorId: body?.operator_id ? Number(body.operator_id) : req?.user?.employee_id ?? null,
      operatorName: req?.user?.name ?? null,
      isShared: body?.isShared !== false,
    })
  }

  @Delete('templates/:id')
  async removeTemplate(@Param('id') id: string) {
    return this.templateService.remove(Number(id))
  }

  /** 上传 Excel：解析结构 + 自动识别表头行 + 自动映射 + 匹配历史模板 */
  @Post('analyze')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file'))
  async analyze(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { scope?: string; sheetName?: string } = {},
  ) {
    if (!file?.buffer || file.buffer.length === 0) {
      return { code: 400, msg: '请上传有效的 Excel 文件' }
    }
    let parsed: ParsedWorkbook
    try {
      parsed = parseWorkbook(file.buffer, file.originalname || '未命名文件')
    } catch (err) {
      this.logger.error(`Excel 解析失败: ${(err as Error)?.message}`)
      return { code: 400, msg: '这个文件打不开，可能是加密文件或格式不支持，请另存为 .xlsx 后重试' }
    }
    if (parsed.sheets.length === 0) {
      return { code: 400, msg: '这个文件里没有可读取的数据表，请检查是否为空或加密' }
    }
    return this.buildAnalysisResponse(parsed, body?.sheetName, body?.scope || 'orders')
  }

  /** 粘贴文本：和 Excel 走同一套识别逻辑 */
  @Post('analyze-text')
  @HttpCode(200)
  async analyzeText(@Body() body: { text?: string; scope?: string }) {
    const text = String(body?.text || '')
    if (!text.trim()) return { code: 400, msg: '请粘贴表格内容' }
    const sheet = parseTextMatrix(text)
    const parsed: ParsedWorkbook = { fileName: '粘贴文本', sheets: [sheet] }
    return this.buildAnalysisResponse(parsed, sheet.name, body?.scope || 'orders')
  }

  /** 用户调整表头行 / 换 sheet / 套用模板后重新识别 */
  @Post('reanalyze')
  @HttpCode(200)
  async reanalyze(
    @Body()
    body: {
      token?: string
      scope?: string
      sheetName?: string
      headerRowIndex?: number
      subHeaderRowIndex?: number | null
      templateId?: number | null
    },
  ) {
    const cached = this.cache.get(String(body?.token || ''))
    if (!cached) return { code: 410, msg: '文件已过期，请重新上传' }

    const scope = body?.scope || 'orders'
    const fields = getFieldDefs(scope)
    const sheet = cached.parsed.sheets.find((s) => s.name === body?.sheetName) || cached.parsed.sheets[0]
    if (!sheet) return { code: 400, msg: '找不到数据表' }

    let preset: Record<string, number> | null = null
    if (body?.templateId) {
      const { data } = await this.templateService.list(scope)
      const template = (data || []).find((t: any) => Number(t.id) === Number(body.templateId))
      if (template?.mapping) preset = normalizeMappingObj(template.mapping)
    }

    const analysis =
      body?.headerRowIndex === undefined || body?.headerRowIndex === null
        ? analyzeSheet(sheet, fields)
        : analyzeSheetWithHeaderRow(sheet, fields, Number(body.headerRowIndex), body?.subHeaderRowIndex ?? null, preset)

    return this.buildResponseFromAnalysis(cached, sheet, analysis, scope, String(body?.token || ''), Boolean(body?.templateId))
  }

  /** 预览：按映射把整张表清洗成标准行 + 行级错误（绝不写库） */
  @Post('preview')
  @HttpCode(200)
  async preview(
    @Body()
    body: {
      token?: string
      scope?: string
      sheetName?: string
      headerRowIndex?: number
      subHeaderRowIndex?: number | null
      mapping?: Record<string, number | string | null>
      defaultPoNo?: string
    },
  ) {
    const cached = this.cache.get(String(body?.token || ''))
    if (!cached) return { code: 410, msg: '文件已过期，请重新上传' }

    const scope = body?.scope || 'orders'
    const fields = getFieldDefs(scope)
    const sheet = cached.parsed.sheets.find((s) => s.name === body?.sheetName) || cached.parsed.sheets[0]
    if (!sheet) return { code: 400, msg: '找不到数据表' }

    const columnFields = invertMapping(body?.mapping || {})
    if (Object.keys(columnFields).length === 0) {
      return { code: 400, msg: '请先把表格的列对应到系统字段（至少要有订单号、料号、数量）' }
    }

    const headerRowIndex = Number.isFinite(Number(body?.headerRowIndex)) ? Number(body.headerRowIndex) : 0
    const subHeaderRowIndex =
      body?.subHeaderRowIndex === null || body?.subHeaderRowIndex === undefined ? null : Number(body.subHeaderRowIndex)

    // 先粗扫一遍拿到 PO/料号，再一次性查库判断"是否已存在"
    const probe = buildPreviewRows({
      sheet,
      headerRowIndex,
      subHeaderRowIndex,
      columnFields,
      fields,
      defaultPoNo: body?.defaultPoNo,
    })
    const pairs = probe.rows
      .filter((r) => !r.skip && r.values.po_no && r.values.item_no)
      .map((r) => ({ poNo: String(r.values.po_no), itemNo: String(r.values.item_no) }))
    const existingKeys = await this.commitService.findExistingKeys(pairs)

    const { rows, summary } = buildPreviewRows({
      sheet,
      headerRowIndex,
      subHeaderRowIndex,
      columnFields,
      fields,
      defaultPoNo: body?.defaultPoNo,
      existingKeys,
    })

    return { code: 200, msg: 'success', data: { rows, summary } }
  }

  /** 确认导入：新建 / 追加更新 两种模式，统一写操作日志 */
  @Post('commit')
  @HttpCode(200)
  async commit(
    @Req() req: any,
    @Body()
    body: {
      rows?: Array<{ rowNo: number; values: Record<string, any> }>
      mode?: ImportCommitMode
      scope?: string
      operator_id?: number
      sourceLabel?: string
      defaultPoNo?: string
    },
  ) {
    const operatorId = body?.operator_id ? Number(body.operator_id) : null
    if (operatorId) {
      const permission = await this.authService.checkManagePermission(operatorId)
      if (!permission.hasPermission) {
        return { code: 403, msg: permission.reason || '您没有管理权限' }
      }
    }

    if (!Array.isArray(body?.rows) || body.rows.length === 0) {
      return { code: 400, msg: '没有可导入的数据' }
    }

    return this.commitService.commit({
      scope: body?.scope || 'orders',
      rows: body.rows,
      mode: body?.mode === 'create' ? 'create' : 'upsert',
      operatorId,
      request: req,
      sourceLabel: body?.sourceLabel || '订单导入',
      defaultPoNo: body?.defaultPoNo || null,
    })
  }

  // ---------- 内部方法 ----------

  private buildAnalysisResponse(parsed: ParsedWorkbook, sheetName: string | undefined, scope: string) {
    this.pruneCache()
    const token = randomUUID()
    this.cache.set(token, { parsed, fileName: parsed.fileName, createdAt: Date.now() })

    const fields = getFieldDefs(scope)
    const sheet = parsed.sheets.find((s) => s.name === sheetName) || parsed.sheets[0]
    const analysis = analyzeSheet(sheet, fields)
    return this.buildResponseFromAnalysis(
      { parsed, fileName: parsed.fileName, createdAt: Date.now() },
      sheet,
      analysis,
      scope,
      token,
      false,
    )
  }

  private async buildResponseFromAnalysis(
    cached: CachedWorkbook,
    sheet: ParsedSheet,
    analysis: SheetAnalysis,
    scope: string,
    token: string,
    skipTemplateApply: boolean,
  ) {
    const fields = getFieldDefs(scope)
    const headers = analysis.columns.map((c) => c.header)
    const headerSignature = buildHeaderSignature(headers)
    const fuzzySignature = buildFuzzySignature(
      analysis.columns.filter((c) => c.field && c.confidence >= 60).map((c) => c.field as string),
    )

    const matched = await this.templateService.findBySignature(scope, headerSignature, fuzzySignature)

    // 命中模板时，用模板里的映射覆盖自动映射，减少用户每次重复对列
    let columns = analysis.columns
    if (!skipTemplateApply && matched?.mapping && Object.keys(matched.mapping || {}).length > 0) {
      const preset = normalizeMappingObj(matched.mapping)
      const reapplied = analyzeSheetWithHeaderRow(
        sheet,
        fields,
        analysis.headerRowIndex,
        analysis.subHeaderRowIndex,
        preset,
      )
      columns = reapplied.columns
      await this.templateService.bumpUse(Number(matched.id))
    }

    return {
      code: 200,
      msg: 'success',
      data: {
        token,
        fileName: cached.fileName,
        scope,
        sheets: cached.parsed.sheets.map((s) => ({
          name: s.name,
          rowCount: s.rowCount,
          columnCount: s.columnCount,
        })),
        sheet: {
          name: analysis.name,
          rowCount: analysis.rowCount,
          dataRowCount: analysis.dataRowCount,
          headerRowIndex: analysis.headerRowIndex,
          subHeaderRowIndex: analysis.subHeaderRowIndex,
          headerCandidates: analysis.headerCandidates,
          matrix: analysis.matrix,
          columns,
          requiredMissing: fields
            .filter((f) => f.required && !columns.some((c) => c.field === f.key))
            .map((f) => f.key),
        },
        fields,
        headerSignature,
        fuzzySignature,
        matchedTemplate: matched
          ? { id: matched.id, name: matched.name, mapping: matched.mapping, useCount: matched.use_count }
          : null,
      },
    }
  }
}
