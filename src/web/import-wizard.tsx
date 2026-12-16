import { useEffect, useMemo, useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { postFormFile, extractApiMessage } from '@/utils/api-base'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CircleCheck, FileUp, RefreshCw, Table2 } from 'lucide-react-taro'
import { getSessionUser } from '@/utils/session'

/** 后端字段词典结构（GET /api/import/schema） */
interface ImportField {
  key: string
  label: string
  type: 'text' | 'number' | 'money' | 'date'
  required?: boolean
}

interface AnalyzedColumn {
  colIndex: number
  header: string
  samples: string[]
  field: string | null
  confidence: number
  status: 'auto' | 'review' | 'unmapped' | 'ignored'
}

interface HeaderCandidate {
  rowIndex: number
  score: number
  mappedCount: number
  preview: string[]
}

interface SheetAnalysis {
  name: string
  rowCount: number
  dataRowCount: number
  headerRowIndex: number
  subHeaderRowIndex: number | null
  headerCandidates: HeaderCandidate[]
  matrix: string[][]
  columns: AnalyzedColumn[]
  requiredMissing: string[]
}

interface AnalysisData {
  token: string
  fileName: string
  scope: string
  sheets: Array<{ name: string; rowCount: number; columnCount: number }>
  sheet: SheetAnalysis
  fields: ImportField[]
  headerSignature: string
  fuzzySignature: string
  matchedTemplate: { id: number; name: string; mapping: Record<string, number> } | null
}

interface Issue {
  field: string
  code: string
  message: string
}

interface PreviewRow {
  rowNo: number
  values: Record<string, any>
  raw: Record<string, string>
  errors: Issue[]
  warnings: Issue[]
  skip: boolean
  skipReason?: string
}

interface PreviewSummary {
  total: number
  ok: number
  errorRows: number
  warnRows: number
  skipped: number
  duplicateRows: number
  existingRows: number
  requiredMissing: string[]
}

interface TemplateItem {
  id: number
  name: string
  mapping: Record<string, number>
  use_count?: number
}

interface CommitResult {
  batchId: string
  created: number
  updated: number
  failed: number
  skipped: number
  results: Array<{ rowNo: number; orderNo: string | null; status: string; message: string; traceCode?: string | null }>
}

interface ImportWizardProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}

const STEPS = ['上传/粘贴', '表头映射确认', '数据校对', '确认导入']

/** 前端轻校验：编辑单元格后立刻给出提示，最终以后端校验为准 */
function revalidateRow(row: PreviewRow, fields: ImportField[]): PreviewRow {
  const errors: Issue[] = []
  const warnings = row.warnings.filter((w) => w.code === 'ITEM_DUPLICATE' || w.code === 'EXISTS_IN_DB')
  const values = row.values

  for (const field of fields) {
    const value = values[field.key]
    const empty = value === null || value === undefined || String(value).trim() === ''
    if (field.required && empty) {
      errors.push({ field: field.key, code: 'REQUIRED_MISSING', message: `${field.label}不能为空` })
      continue
    }
    if (empty) continue

    if (field.type === 'number' || field.type === 'money') {
      const num = Number(String(value).replace(/[,，\s¥￥]/g, ''))
      if (!Number.isFinite(num)) {
        errors.push({ field: field.key, code: 'NUMBER_INVALID', message: `${field.label}必须是数字` })
      } else if (field.key === 'quantity' && num <= 0) {
        errors.push({ field: field.key, code: 'QTY_NOT_POSITIVE', message: '数量必须大于 0' })
      }
    }

    if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
      errors.push({ field: field.key, code: 'DATE_INVALID', message: `${field.label}格式应为 2026-12-19` })
    }
  }

  return { ...row, errors, warnings }
}

export function ImportWizard({ open, onOpenChange, onImported }: ImportWizardProps) {
  const [step, setStep] = useState(0)
  const [source, setSource] = useState<'file' | 'text'>('file')
  const [text, setText] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [analysis, setAnalysis] = useState<AnalysisData | null>(null)
  const [mapping, setMapping] = useState<Record<string, number>>({})
  const [headerRowIndex, setHeaderRowIndex] = useState(0)
  const [activeSheetName, setActiveSheetName] = useState('')
  const [templates, setTemplates] = useState<TemplateItem[]>([])
  const [templateId, setTemplateId] = useState<string>('')
  const [templateName, setTemplateName] = useState('')
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [defaultPoNo, setDefaultPoNo] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const [rows, setRows] = useState<PreviewRow[]>([])
  const [summary, setSummary] = useState<PreviewSummary | null>(null)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [mode, setMode] = useState<'create' | 'upsert'>('upsert')
  const [committing, setCommitting] = useState(false)
  const [result, setResult] = useState<CommitResult | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  const sessionUser = useMemo(() => getSessionUser(), [])

  const fields = analysis?.fields || []
  const mappedFields = useMemo(() => {
    const mappedKeys = new Set(Object.keys(mapping))
    return fields.filter((f) => mappedKeys.has(f.key) && f.key !== 'image')
  }, [fields, mapping])

  const requiredMissing = useMemo(() => {
    return fields.filter((f) => f.required && mapping[f.key] === undefined)
  }, [fields, mapping])

  const problemCount = rows.filter((r) => !r.skip && r.errors.length > 0).length

  const resetAll = () => {
    setStep(0)
    setAnalysis(null)
    setMapping({})
    setRows([])
    setSummary(null)
    setResult(null)
    setErrorMsg('')
    setText('')
    setDefaultPoNo('')
    setTemplateId('')
    setTemplateName('')
    setOnlyProblems(false)
  }

  const loadTemplates = async () => {
    try {
      const res = await Network.request({ url: '/api/import/templates?scope=orders' })
      const data = (res.data as any)?.data
      setTemplates(Array.isArray(data) ? (data as TemplateItem[]) : [])
    } catch (err) {
      console.error('[导入向导] 读取模板失败:', err)
    }
  }

  useEffect(() => {
    if (open) void loadTemplates()
  }, [open])

  const applyAnalysis = (data: AnalysisData, preservedHeaderRow?: number) => {
    setAnalysis(data)
    setActiveSheetName(data.sheet.name)
    setHeaderRowIndex(preservedHeaderRow ?? data.sheet.headerRowIndex)
    const nextMapping: Record<string, number> = {}
    data.sheet.columns.forEach((col) => {
      if (col.field) nextMapping[col.field] = col.colIndex
    })
    setMapping(nextMapping)
    setStep(1)
    setResult(null)
    setErrorMsg('')
  }

  const handleFile = async (file: File) => {
    setAnalyzing(true)
    setErrorMsg('')
    try {
      const { statusCode, payload } = await postFormFile<{ code: number; msg: string; data: AnalysisData }>(
        '/api/import/analyze',
        file,
      )
      const body = payload as any
      if (body?.code === 200 && body.data) {
        applyAnalysis(body.data)
        const matched = body.data.matchedTemplate
        Taro.showToast({
          title: matched ? `已自动套用模板：${matched.name}` : `已识别 ${body.data.sheet.dataRowCount} 行数据`,
          icon: 'none',
        })
      } else {
        setErrorMsg(extractApiMessage(body, `解析失败（HTTP ${statusCode}）`))
      }
    } catch (err) {
      console.error('[导入向导] 上传失败:', err)
      setErrorMsg(err instanceof Error ? err.message : '上传失败，请重试')
    } finally {
      setAnalyzing(false)
    }
  }

  const handleAnalyzeText = async () => {
    if (!text.trim()) {
      Taro.showToast({ title: '请先粘贴表格内容', icon: 'none' })
      return
    }
    setAnalyzing(true)
    setErrorMsg('')
    try {
      const res = await Network.request({
        url: '/api/import/analyze-text',
        method: 'POST',
        data: { text, scope: 'orders' },
      })
      const body = res.data as any
      if (body?.code === 200 && body.data) {
        applyAnalysis(body.data)
      } else {
        setErrorMsg(extractApiMessage(body, '解析失败'))
      }
    } catch (err) {
      console.error('[导入向导] 文本解析失败:', err)
      setErrorMsg('解析失败，请检查粘贴内容')
    } finally {
      setAnalyzing(false)
    }
  }

  const handleReanalyze = async (params: { headerRowIndex?: number; sheetName?: string; templateId?: number }) => {
    if (!analysis) return
    setAnalyzing(true)
    try {
      const res = await Network.request({
        url: '/api/import/reanalyze',
        method: 'POST',
        data: {
          token: analysis.token,
          scope: 'orders',
          sheetName: params.sheetName ?? activeSheetName,
          headerRowIndex: params.headerRowIndex ?? headerRowIndex,
          templateId: params.templateId,
        },
      })
      const body = res.data as any
      if (body?.code === 200 && body.data) {
        const data = body.data as AnalysisData
        data.token = analysis.token
        applyAnalysis(data, data.sheet.headerRowIndex)
        if (params.templateId) {
          const tpl = templates.find((t) => t.id === params.templateId)
          if (tpl) Taro.showToast({ title: `已套用模板：${tpl.name}`, icon: 'none' })
        }
      } else {
        Taro.showToast({ title: body?.msg || '重新识别失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[导入向导] 重新识别失败:', err)
    } finally {
      setAnalyzing(false)
    }
  }

  const handlePreview = async () => {
    if (!analysis) return
    if (requiredMissing.length > 0) {
      Taro.showToast({ title: `请先指定必填字段：${requiredMissing.map((f) => f.label).join('、')}`, icon: 'none' })
      return
    }
    setPreviewing(true)
    setErrorMsg('')
    try {
      const res = await Network.request({
        url: '/api/import/preview',
        method: 'POST',
        data: {
          token: analysis.token,
          scope: 'orders',
          sheetName: activeSheetName,
          headerRowIndex,
          subHeaderRowIndex: analysis.sheet.subHeaderRowIndex,
          mapping,
          defaultPoNo: defaultPoNo || undefined,
        },
      })
      const body = res.data as any
      if (body?.code === 200 && body.data) {
        setRows(body.data.rows as PreviewRow[])
        setSummary(body.data.summary as PreviewSummary)
        setStep(2)
      } else {
        setErrorMsg(extractApiMessage(body, '生成预览失败'))
      }
    } catch (err) {
      console.error('[导入向导] 预览失败:', err)
      setErrorMsg('生成预览失败，请重试')
    } finally {
      setPreviewing(false)
    }
  }

  const updateCell = (rowNo: number, fieldKey: string, value: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowNo !== rowNo) return row
        const nextValues = { ...row.values, [fieldKey]: value }
        return revalidateRow({ ...row, values: nextValues }, fields)
      }),
    )
  }

  const toggleSkip = (rowNo: number) => {
    setRows((prev) => prev.map((row) => (row.rowNo === rowNo ? { ...row, skip: !row.skip } : row)))
  }

  const handleSaveTemplate = async () => {
    if (!analysis) return
    if (!templateName.trim()) {
      Taro.showToast({ title: '请填写模板名称，如“客户A的PO明细表”', icon: 'none' })
      return
    }
    setSavingTemplate(true)
    try {
      const res = await Network.request({
        url: '/api/import/templates',
        method: 'POST',
        data: {
          scope: 'orders',
          name: templateName.trim(),
          headerSignature: analysis.headerSignature,
          fuzzySignature: analysis.fuzzySignature,
          mapping,
          operator_id: sessionUser?.id,
        },
      })
      const body = res.data as any
      if (body?.code === 200) {
        Taro.showToast({ title: '模板已保存，下次同格式会自动套用', icon: 'none' })
        setTemplateName('')
        void loadTemplates()
      } else {
        Taro.showToast({ title: body?.msg || '保存失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[导入向导] 保存模板失败:', err)
    } finally {
      setSavingTemplate(false)
    }
  }

  const handleCommit = async (skipProblems: boolean) => {
    const targets = rows.filter((r) => !r.skip && (skipProblems || r.errors.length === 0))
    if (targets.length === 0) {
      Taro.showToast({ title: '没有可导入的数据', icon: 'none' })
      return
    }
    setCommitting(true)
    setErrorMsg('')
    try {
      const res = await Network.request({
        url: '/api/import/commit',
        method: 'POST',
        data: {
          scope: 'orders',
          mode,
          operator_id: sessionUser?.id,
          sourceLabel: `订单导入（${analysis?.fileName || '表格'}）`,
          defaultPoNo: defaultPoNo || undefined,
          rows: targets.map((r) => ({ rowNo: r.rowNo, values: r.values })),
        },
      })
      const body = res.data as any
      if (body?.code === 200 && body.data) {
        setResult(body.data as CommitResult)
        setStep(3)
        onImported()
      } else {
        setErrorMsg(extractApiMessage(body, '导入失败'))
      }
    } catch (err) {
      console.error('[导入向导] 提交失败:', err)
      setErrorMsg('导入失败，请重试')
    } finally {
      setCommitting(false)
    }
  }

  const gridTemplate = useMemo(() => {
    const widths: Record<string, string> = {
      po_no: '120px',
      item_no: '120px',
      part_name: '140px',
      material: '110px',
      quantity: '80px',
      unit_price: '90px',
      delivery_date: '120px',
      order_date: '120px',
    }
    return `48px ${mappedFields.map((f) => widths[f.key] || '110px').join(' ')}`
  }, [mappedFields])

  const visibleRows = onlyProblems ? rows.filter((r) => r.skip || r.errors.length > 0 || r.warnings.length > 0) : rows

  const stepBar = (
    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
      {STEPS.map((label, index) => {
        const active = index === step
        const done = index < step
        return (
          <View key={label} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
            <View
              style={{
                width: '20px',
                height: '20px',
                borderRadius: '50%',
                backgroundColor: done ? '#16A37B' : active ? '#2F6BFF' : '#E6EAF2',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {done ? (
                <CircleCheck size={12} color="#FFFFFF" />
              ) : (
                <Text style={{ fontSize: '10px', color: active ? '#FFFFFF' : '#637089', fontWeight: 600 }}>
                  {index + 1}
                </Text>
              )}
            </View>
            <Text style={{ fontSize: '12px', color: active ? '#152033' : '#98A2B3', fontWeight: active ? 600 : 400 }}>
              {label}
            </Text>
            {index < STEPS.length - 1 ? <View style={{ width: '18px', height: '1px', backgroundColor: '#E6EAF2' }} /> : null}
          </View>
        )
      })}
    </View>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={{ maxWidth: '1120px', width: '96vw' }}>
        <DialogHeader>
          <DialogTitle>
            <Text style={{ fontSize: '16px', fontWeight: 600 }}>导入订单（先校对，再入库）</Text>
          </DialogTitle>
        </DialogHeader>

        {stepBar}

        {errorMsg ? (
          <View style={{ padding: '10px 12px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px', marginBottom: '10px' }}>
            <Text style={{ fontSize: '12px', color: '#DC2626' }}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Step 1：上传 / 粘贴 */}
        {step === 0 ? (
          <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
              <Button variant={source === 'file' ? 'default' : 'outline'} onClick={() => setSource('file')} style={{ height: '34px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <FileUp size={14} color={source === 'file' ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '13px', color: source === 'file' ? '#FFFFFF' : '#637089' }}>上传 Excel</Text>
                </View>
              </Button>
              <Button variant={source === 'text' ? 'default' : 'outline'} onClick={() => setSource('text')} style={{ height: '34px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Table2 size={14} color={source === 'text' ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '13px', color: source === 'text' ? '#FFFFFF' : '#637089' }}>粘贴表格</Text>
                </View>
              </Button>
            </View>

            {source === 'file' ? (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <View style={{ padding: '18px', border: '2px dashed #D6DBE3', borderRadius: '8px', backgroundColor: '#FAFBFC' }}>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void handleFile(file)
                    }}
                    style={{ width: '100%', fontSize: '13px', color: '#637089', cursor: 'pointer' }}
                  />
                </View>
                <Text style={{ fontSize: '11px', color: '#637089', display: 'block' }}>
                  表头在第几行、列名是中文还是英文、有没有合并单元格，都不用管：系统会自动找表头行并匹配字段，识别不准的可以在下一步手动改。
                </Text>
              </View>
            ) : (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <View style={{ padding: '8px', border: '1px solid #D6DBE3', borderRadius: '8px' }}>
                  <textarea
                    placeholder={'直接从 Excel 复制粘贴到这里（含表头行）\n例如：\nPO订单号\t零件号\t数量\t交货日期\nPO-1001\tPN-01\t120\t2026-12-19'}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    style={{ width: '100%', minHeight: '160px', border: 'none', outline: 'none', resize: 'vertical', fontSize: '13px', backgroundColor: 'transparent' }}
                  />
                </View>
                <Button onClick={handleAnalyzeText} disabled={analyzing} style={{ height: '36px' }}>
                  <Text style={{ fontSize: '13px', color: '#FFFFFF' }}>{analyzing ? '识别中...' : '下一步：识别表头'}</Text>
                </Button>
              </View>
            )}

            {analyzing ? <Text style={{ fontSize: '12px', color: '#2F6BFF' }}>正在读取表格...</Text> : null}
          </View>
        ) : null}

        {/* Step 2：表头映射确认 */}
        {step === 1 && analysis ? (
          <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>数据表</Text>
                <Select
                  value={activeSheetName}
                  onValueChange={(value) => void handleReanalyze({ sheetName: value })}
                >
                  <SelectTrigger style={{ minWidth: '160px' }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {analysis.sheets.map((sheet) => (
                      <SelectItem key={sheet.name} value={sheet.name}>{`${sheet.name}（${sheet.rowCount} 行）`}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>表头在第几行</Text>
                <Select
                  value={String(headerRowIndex + 1)}
                  onValueChange={(value) => void handleReanalyze({ headerRowIndex: Number(value) - 1 })}
                >
                  <SelectTrigger style={{ minWidth: '180px' }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(analysis.sheet.headerCandidates.length > 0
                      ? analysis.sheet.headerCandidates
                      : [{ rowIndex: headerRowIndex, score: 0, mappedCount: 0, preview: [] }]
                    ).map((candidate) => (
                      <SelectItem key={candidate.rowIndex} value={String(candidate.rowIndex + 1)}>
                        {`第 ${candidate.rowIndex + 1} 行${candidate.mappedCount ? `（命中 ${candidate.mappedCount} 个字段）` : ''}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>常用模板（可选）</Text>
                <Select
                  value={templateId}
                  onValueChange={(value) => {
                    setTemplateId(value)
                    if (value) void handleReanalyze({ templateId: Number(value) })
                  }}
                >
                  <SelectTrigger style={{ minWidth: '200px' }}>
                    <SelectValue placeholder="选择已保存的模板" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((tpl) => (
                      <SelectItem key={tpl.id} value={String(tpl.id)}>{`${tpl.name}${tpl.use_count ? `（用过 ${tpl.use_count} 次）` : ''}`}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>表里没写 PO 号时，统一用这个</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px', minWidth: '180px' }}
                  placeholder="例如 PO-1001（可不填）"
                  value={defaultPoNo}
                  onInput={(e) => setDefaultPoNo(e.detail.value)}
                />
              </View>
            </View>

            {analysis.matchedTemplate ? (
              <View style={{ padding: '8px 10px', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px' }}>
                <Text style={{ fontSize: '11px', color: '#1D4ED8' }}>
                  已自动套用模板「{analysis.matchedTemplate.name}」，下面的列对应关系可以继续手动调整。
                </Text>
              </View>
            ) : null}

            {requiredMissing.length > 0 ? (
              <View style={{ padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px' }}>
                <Text style={{ fontSize: '11px', color: '#DC2626' }}>
                  还缺必填字段：{requiredMissing.map((f) => f.label).join('、')}。请在下面把对应的列选出来。
                </Text>
              </View>
            ) : null}

            {/* 映射表 */}
            <View style={{ maxHeight: '340px', overflowY: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
              <View style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.6fr 1.1fr 100px', gap: '8px', padding: '8px 10px', backgroundColor: '#F6F8FB', position: 'sticky', top: 0 }}>
                {['表格里的列名', '这一列的内容（前几行）', '对应系统字段', '识别情况'].map((h) => (
                  <Text key={h} style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>{h}</Text>
                ))}
              </View>
              {analysis.sheet.columns.map((col) => {
                const currentField = Object.entries(mapping).find(([, colIndex]) => colIndex === col.colIndex)?.[0] || ''
                return (
                  <View
                    key={col.colIndex}
                    style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.6fr 1.1fr 100px', gap: '8px', padding: '6px 10px', borderTop: '1px solid #F0F3F7', alignItems: 'center' }}
                  >
                    <Text style={{ fontSize: '12px', color: '#152033' }} numberOfLines={1}>
                      {col.header || '（无列名）'}
                    </Text>
                    <Text style={{ fontSize: '11px', color: '#637089' }} numberOfLines={1}>
                      {col.samples.length > 0 ? col.samples.join(' / ') : '-'}
                    </Text>
                    <Select
                      value={currentField}
                      onValueChange={(value) => {
                        setMapping((prev) => {
                          const next: Record<string, number> = {}
                          Object.entries(prev).forEach(([key, colIndex]) => {
                            if (colIndex !== col.colIndex) next[key] = colIndex
                          })
                          if (value && value !== '__ignore__') next[value] = col.colIndex
                          return next
                        })
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="忽略此列" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__ignore__">忽略此列</SelectItem>
                        {fields
                          .filter((f) => f.key !== 'image' || col.field === 'image')
                          .map((field) => (
                            <SelectItem key={field.key} value={field.key}>
                              {`${field.label}${field.required ? ' *' : ''}`}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                      {col.field && col.confidence >= 80 ? (
                        <Badge variant="outline" style={{ borderColor: '#16A37B' }}>
                          <Text style={{ fontSize: '10px', color: '#16A37B' }}>自动</Text>
                        </Badge>
                      ) : col.field ? (
                        <Badge variant="outline" style={{ borderColor: '#F59E0B' }}>
                          <Text style={{ fontSize: '10px', color: '#F59E0B' }}>待确认</Text>
                        </Badge>
                      ) : (
                        <Badge variant="outline" style={{ borderColor: '#98A2B3' }}>
                          <Text style={{ fontSize: '10px', color: '#98A2B3' }}>未匹配</Text>
                        </Badge>
                      )}
                    </View>
                  </View>
                )
              })}
            </View>

            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Input
                className="w-full"
                style={{ fontSize: '13px', maxWidth: '240px' }}
                placeholder="给这套表头起个名字（保存为模板）"
                value={templateName}
                onInput={(e) => setTemplateName(e.detail.value)}
              />
              <Button variant="outline" onClick={handleSaveTemplate} disabled={savingTemplate} style={{ height: '34px' }}>
                <Text style={{ fontSize: '12px' }}>{savingTemplate ? '保存中...' : '保存为常用模板'}</Text>
              </Button>
              <Button variant="outline" onClick={() => setStep(0)} style={{ height: '34px' }}>
                <Text style={{ fontSize: '12px' }}>重新上传</Text>
              </Button>
              <Button onClick={handlePreview} disabled={previewing} style={{ height: '34px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  {previewing ? <RefreshCw size={13} color="#FFFFFF" /> : null}
                  <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>{previewing ? '生成预览中...' : '下一步：校对数据'}</Text>
                </View>
              </Button>
            </View>
          </View>
        ) : null}

        {/* Step 3：数据校对 */}
        {step === 2 ? (
          <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <Text style={{ fontSize: '12px', color: '#152033' }}>
                共 {summary?.total ?? rows.length} 行，问题行 {summary?.errorRows ?? problemCount} 行
                {summary?.existingRows ? `，其中 ${summary.existingRows} 行系统里已存在（追加模式会更新）` : ''}
                {summary?.skipped ? `，自动跳过 ${summary.skipped} 行（合计/空行）` : ''}
              </Text>
              <Button variant={onlyProblems ? 'default' : 'outline'} onClick={() => setOnlyProblems(!onlyProblems)} style={{ height: '28px' }}>
                <Text style={{ fontSize: '11px', color: onlyProblems ? '#FFFFFF' : '#637089' }}>只看有问题的行</Text>
              </Button>
            </View>

            <View style={{ maxHeight: '380px', overflow: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
              <View style={{ minWidth: '900px' }}>
                <View style={{ display: 'grid', gridTemplateColumns: gridTemplate, gap: '6px', padding: '8px 10px', backgroundColor: '#F6F8FB', position: 'sticky', top: 0, zIndex: 2 }}>
                  <Text style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>行</Text>
                  {mappedFields.map((field) => (
                    <Text key={field.key} style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>
                      {`${field.label}${field.required ? ' *' : ''}`}
                    </Text>
                  ))}
                </View>

                {visibleRows.map((row) => {
                  const hasError = row.errors.length > 0
                  const hasWarn = !hasError && row.warnings.length > 0
                  return (
                    <View
                      key={row.rowNo}
                      style={{
                        borderTop: '1px solid #F0F3F7',
                        backgroundColor: row.skip ? '#F8FAFC' : hasError ? '#FEF2F2' : hasWarn ? '#FFFBEB' : '#FFFFFF',
                      }}
                    >
                      <View style={{ display: 'grid', gridTemplateColumns: gridTemplate, gap: '6px', padding: '4px 10px', alignItems: 'center' }}>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '2px' }}>
                          <Text style={{ fontSize: '11px', color: hasError ? '#DC2626' : '#637089' }}>{row.rowNo}</Text>
                        </View>
                        {mappedFields.map((field) => (
                          <View key={field.key} style={{ width: '100%' }}>
                            <Input
                              className="w-full"
                              style={{ fontSize: '12px' }}
                              value={row.values[field.key] === null || row.values[field.key] === undefined ? '' : String(row.values[field.key])}
                              placeholder={hasError ? '' : ''}
                              onInput={(e) => updateCell(row.rowNo, field.key, e.detail.value)}
                            />
                          </View>
                        ))}
                      </View>
                      {row.skip ? (
                        <Text style={{ fontSize: '10px', color: '#98A2B3', padding: '0 10px 4px' }}>
                          {row.skipReason || '已跳过'}（点「恢复此行」可重新导入）
                        </Text>
                      ) : null}
                      {row.errors.length > 0 ? (
                        <Text style={{ fontSize: '10px', color: '#DC2626', padding: '0 10px 4px', display: 'block' }}>
                          {row.errors.map((e) => e.message).join('；')}
                        </Text>
                      ) : row.warnings.length > 0 ? (
                        <Text style={{ fontSize: '10px', color: '#B45309', padding: '0 10px 4px', display: 'block' }}>
                          {row.warnings.map((w) => w.message).join('；')}
                        </Text>
                      ) : null}
                      <View style={{ padding: '0 10px 4px' }}>
                        <View onClick={() => toggleSkip(row.rowNo)} style={{ display: 'inline-flex' }}>
                          <Text style={{ fontSize: '10px', color: '#2F6BFF' }}>{row.skip ? '恢复此行' : '忽略此行'}</Text>
                        </View>
                      </View>
                    </View>
                  )
                })}
              </View>
            </View>

            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <Text style={{ fontSize: '12px', color: '#637089' }}>导入方式</Text>
                <Select value={mode} onValueChange={(value) => setMode(value as 'create' | 'upsert')}>
                  <SelectTrigger style={{ minWidth: '220px' }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="create">新建订单（已存在的 PO+料号 会跳过）</SelectItem>
                    <SelectItem value="upsert">同 PO 追加或更新明细（推荐）</SelectItem>
                  </SelectContent>
                </Select>
              </View>
              <Button variant="outline" onClick={() => setStep(1)} style={{ height: '34px' }}>
                <Text style={{ fontSize: '12px' }}>返回改映射</Text>
              </Button>
              <Button onClick={() => void handleCommit(false)} disabled={committing || problemCount > 0} style={{ height: '34px' }}>
                <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>
                  {committing ? '导入中...' : problemCount > 0 ? `还有 ${problemCount} 行要处理` : '确认导入'}
                </Text>
              </Button>
              {problemCount > 0 ? (
                <Button variant="outline" onClick={() => void handleCommit(true)} disabled={committing} style={{ height: '34px', borderColor: '#FCA5A5' }}>
                  <Text style={{ fontSize: '12px', color: '#DC2626' }}>跳过问题行，导入其余数据</Text>
                </Button>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* Step 4：结果 */}
        {step === 3 && result ? (
          <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <View style={{ padding: '10px 12px', backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '8px' }}>
              <Text style={{ fontSize: '13px', color: '#15803D', fontWeight: 600 }}>
                导入完成：新建 {result.created} 个，更新 {result.updated} 个，失败 {result.failed} 个，跳过 {result.skipped} 个
              </Text>
            </View>
            <View style={{ maxHeight: '320px', overflowY: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
              <View style={{ display: 'grid', gridTemplateColumns: '60px 1.1fr 1.4fr 80px 1.6fr', gap: '8px', padding: '8px 10px', backgroundColor: '#F6F8FB' }}>
                {['行号', '订单号', '追踪码', '结果', '说明'].map((h) => (
                  <Text key={h} style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>{h}</Text>
                ))}
              </View>
              {result.results.map((row, index) => (
                <View key={`${row.rowNo}-${index}`} style={{ display: 'grid', gridTemplateColumns: '60px 1.1fr 1.4fr 80px 1.6fr', gap: '8px', padding: '6px 10px', borderTop: '1px solid #F0F3F7' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>{row.rowNo}</Text>
                  <Text style={{ fontSize: '11px', color: '#152033' }} numberOfLines={1}>{row.orderNo || '-'}</Text>
                  <Text style={{ fontSize: '11px', color: '#2F6BFF' }} numberOfLines={1}>{row.traceCode || '-'}</Text>
                  <Text
                    style={{
                      fontSize: '11px',
                      color: row.status === 'failed' ? '#DC2626' : row.status === 'skipped' ? '#B45309' : '#16A37B',
                    }}
                  >
                    {row.status === 'created' ? '新建' : row.status === 'updated' ? '更新' : row.status === 'skipped' ? '跳过' : '失败'}
                  </Text>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>{row.message}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <DialogFooter>
          {step === 3 ? (
            <Button
              variant="outline"
              onClick={() => {
                resetAll()
              }}
            >
              <Text>再导一份</Text>
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={() => {
              resetAll()
              onOpenChange(false)
            }}
          >
            <Text>关闭</Text>
          </Button>
          {step === 3 ? (
            <Button
              onClick={() => {
                resetAll()
                onOpenChange(false)
              }}
            >
              <Text style={{ color: '#FFFFFF' }}>完成</Text>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
