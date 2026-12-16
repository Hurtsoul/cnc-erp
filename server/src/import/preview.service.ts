/**
 * 预览校对层：把"任意 Excel" 变成"标准订单明细草稿 + 行级错误"
 *
 * 核心约束：这一层绝对不写数据库。所有清洗与校验都在内存里完成，
 * 用户在网页预览表里改对之后，才走 /api/import/commit 落库。
 */

import type { ImportFieldDef } from './header-dictionary'
import { fieldLabel } from './header-dictionary'
import { toHalfWidth } from './column-mapping'
import type { ParsedSheet } from './sheet-analyzer'

export interface PreviewIssue {
  field: string
  code: string
  message: string
}

export interface PreviewRow {
  /** 源表行号（1 开始，方便用户回 Excel 对照） */
  rowNo: number
  values: Record<string, any>
  raw: Record<string, string>
  errors: PreviewIssue[]
  warnings: PreviewIssue[]
  skip: boolean
  skipReason?: string
}

export interface PreviewSummary {
  total: number
  ok: number
  errorRows: number
  warnRows: number
  skipped: number
  duplicateRows: number
  existingRows: number
  requiredMissing: string[]
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function serialToDateText(serial: number): string {
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000
  const d = new Date(utc)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
}

/** 宽松日期解析：返回 YYYY-MM-DD，失败返回 null */
export function parseDateText(input: string): string | null {
  const raw = toHalfWidth(String(input ?? '')).trim()
  if (!raw) return null

  // 纯数字且像 Excel 序列号（1900~2100 → 1~73000）
  if (/^\d{5}(\.\d+)?$/.test(raw)) {
    const num = Number(raw)
    if (num > 1000 && num < 80000) return serialToDateText(num)
  }

  const normalized = raw
    .replace(/[年月]/g, '-')
    .replace(/日/g, '')
    .replace(/[./]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

  // 2026-12-19 / 2026-12-19T00:00:00
  let m = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`

  // 12-19-2026 / 19-12-2026（>12 的那个当"日"）
  m = normalized.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    const month = a > 12 ? b : a
    const day = a > 12 ? a : b
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${m[3]}-${pad(month)}-${pad(day)}`
    }
  }

  // 19-Dec-2026 / Dec-19-2026 / 19 December 2026
  const tokens = normalized.toLowerCase().split(/[\s\-]+/).filter(Boolean)
  if (tokens.length >= 3) {
    const monthToken = tokens.find((t) => MONTH_NAMES[t])
    const yearToken = tokens.find((t) => /^\d{4}$/.test(t))
    const dayToken = tokens.find((t) => /^\d{1,2}$/.test(t))
    if (monthToken && yearToken && dayToken) {
      return `${yearToken}-${pad(MONTH_NAMES[monthToken])}-${pad(Number(dayToken))}`
    }
  }

  const ts = Date.parse(raw)
  if (!Number.isNaN(ts)) {
    const d = new Date(ts)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  return null
}

/** 宽松数字解析：去千分位/货币符号/单位 */
export function parseNumberText(input: string): number | null {
  const raw = toHalfWidth(String(input ?? '')).trim()
  if (!raw) return null
  const cleaned = raw
    .replace(/[,，\s]/g, '')
    .replace(/[¥$€￥]/g, '')
    .replace(/(rmb|cny|元|pcs|pc|件|个|kg|g|mm|cm)$/gi, '')
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : null
}

const PRIORITY_WORDS: Record<string, number> = {
  紧急: 1, 特急: 1, 急: 1, 高: 1, 最高: 1,
  普通: 2, 中: 2, 一般: 2, 正常: 2,
  低: 3, 不急: 3,
  urgent: 1, high: 1, normal: 2, medium: 2, low: 3,
}

export function normalizePriority(input: string): number | null {
  const raw = toHalfWidth(String(input ?? '')).trim()
  if (!raw) return null
  const asNumber = Number(raw)
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= 5) return asNumber
  const word = PRIORITY_WORDS[raw.toLowerCase()] ?? PRIORITY_WORDS[raw]
  return word ?? null
}

/** 汇总行识别（如 "合计 / 小计 / 总计 / TOTAL"） */
function isSummaryRow(cells: string[]): boolean {
  const joined = cells.join(' ').toLowerCase()
  if (!joined.trim()) return false
  const hasSummaryWord = cells.some((c) => /^(合计|小计|总计|汇总|total|sum|grand total)/i.test(String(c || '').trim()))
  if (!hasSummaryWord) return false
  // 有汇总词，且该行大部分单元格为空或只有数字 → 判定为汇总行
  const filled = cells.filter((c) => String(c || '').trim())
  const numeric = filled.filter((c) => /^-?\d+([.,]\d+)?$/.test(toHalfWidth(String(c)).trim()))
  return numeric.length >= Math.max(1, filled.length - 2)
}

/** 单行标准化（把原始字符串按字段类型清洗成可入库的值） */
function normalizeRowValues(
  raw: Record<string, string>,
  fields: ImportFieldDef[],
  defaultPoNo?: string,
): { values: Record<string, any>; errors: PreviewIssue[]; warnings: PreviewIssue[] } {
  const values: Record<string, any> = {}
  const errors: PreviewIssue[] = []
  const warnings: PreviewIssue[] = []

  for (const field of fields) {
    const rawValue = String(raw[field.key] ?? '').trim()
    if (field.key === 'image') continue

    if (field.type === 'number' || field.type === 'money') {
      if (!rawValue) {
        values[field.key] = null
        continue
      }
      const num = parseNumberText(rawValue)
      if (num === null) {
        values[field.key] = null
        errors.push({
          field: field.key,
          code: 'NUMBER_INVALID',
          message: `${field.label}「${rawValue}」不是有效数字`,
        })
      } else {
        values[field.key] = field.type === 'money' ? Math.round(num * 100) / 100 : num
      }
      continue
    }

    if (field.type === 'date') {
      if (!rawValue) {
        values[field.key] = null
        continue
      }
      const date = parseDateText(rawValue)
      if (!date) {
        values[field.key] = null
        errors.push({
          field: field.key,
          code: 'DATE_INVALID',
          message: `${field.label}「${rawValue}」无法识别为日期（支持 2026-12-19、2026/12/19、2026年12月19日、19-Dec-2026）`,
        })
      } else {
        values[field.key] = date
      }
      continue
    }

    // text
    values[field.key] = rawValue || null
  }

  if (defaultPoNo && !values.po_no) values.po_no = defaultPoNo
  if (values.priority !== undefined && values.priority !== null && values.priority !== '') {
    const priority = normalizePriority(String(values.priority))
    if (priority === null) {
      warnings.push({ field: 'priority', code: 'PRIORITY_UNKNOWN', message: `优先级「${values.priority}」无法识别，将按普通处理` })
      values.priority = 2
    } else {
      values.priority = priority
    }
  }

  // 必填校验
  for (const field of fields) {
    if (!field.required) continue
    const value = values[field.key]
    if (value === null || value === undefined || value === '' || value === 0) {
      if (field.key === 'quantity' && value === 0) {
        errors.push({ field: field.key, code: 'QTY_NOT_POSITIVE', message: `${field.label}必须大于 0` })
      } else if (!errors.some((e) => e.field === field.key)) {
        errors.push({ field: field.key, code: 'REQUIRED_MISSING', message: `${field.label}不能为空` })
      }
    }
  }

  if (typeof values.quantity === 'number' && values.quantity <= 0 && !errors.some((e) => e.field === 'quantity')) {
    errors.push({ field: 'quantity', code: 'QTY_NOT_POSITIVE', message: '数量必须大于 0' })
  }

  // 交期早于下单日期 → 提醒（不阻断）
  const orderDate = values.order_date as string | null
  const deliveryDate = values.delivery_date as string | null
  if (orderDate && deliveryDate && deliveryDate < orderDate) {
    warnings.push({ field: 'delivery_date', code: 'DATE_RANGE', message: `交期（${deliveryDate}）早于下单日期（${orderDate}），请再确认一下` })
  }

  // 总价缺失时按 单价 × 数量 自动补（仅提示性计算，不报错）
  if (
    (values.total_price === null || values.total_price === undefined) &&
    typeof values.unit_price === 'number' &&
    typeof values.quantity === 'number'
  ) {
    values.total_price = Math.round(values.unit_price * values.quantity * 100) / 100
  }

  return { values, errors, warnings }
}

/** 服务端复用的行校验（commit 时再跑一遍，防止前端绕过） */
export function validateRowValues(
  values: Record<string, any>,
  fields: ImportFieldDef[],
): { errors: PreviewIssue[]; warnings: PreviewIssue[] } {
  const raw: Record<string, string> = {}
  for (const field of fields) {
    const v = values[field.key]
    raw[field.key] = v === null || v === undefined ? '' : String(v)
  }
  const result = normalizeRowValues(raw, fields)
  // 用已清洗的值覆盖校验结果（避免 "90 件" 这类已被前端改干净的值再次误判）
  for (const field of fields) {
    const v = values[field.key]
    if (field.type === 'number' || field.type === 'money') {
      if (typeof v === 'number' && v > 0) {
        result.errors = result.errors.filter((e) => e.field !== field.key)
      }
      if (typeof v === 'number' && field.key === 'quantity' && v <= 0) {
        if (!result.errors.some((e) => e.field === 'quantity')) {
          result.errors.push({ field: 'quantity', code: 'QTY_NOT_POSITIVE', message: '数量必须大于 0' })
        }
      }
    }
    if (field.type === 'date' && typeof v === 'string' && v) {
      result.errors = result.errors.filter((e) => e.field !== field.key)
    }
    if (field.type === 'text' && typeof v === 'string' && v.trim()) {
      result.errors = result.errors.filter((e) => e.field !== field.key)
    }
  }
  return result
}

export interface BuildPreviewParams {
  sheet: ParsedSheet
  headerRowIndex: number
  subHeaderRowIndex: number | null
  /** colIndex → fieldKey */
  columnFields: Record<number, string>
  fields: ImportFieldDef[]
  defaultPoNo?: string
  /** 库中已存在的 "PO|料号" 集合，用于提示"将更新" */
  existingKeys?: Set<string>
}

export function buildPreviewRows(params: BuildPreviewParams): {
  rows: PreviewRow[]
  summary: PreviewSummary
} {
  const { sheet, headerRowIndex, subHeaderRowIndex, columnFields, fields, defaultPoNo, existingKeys } = params
  const dataStartRow = (subHeaderRowIndex ?? headerRowIndex) + 1
  const rows: PreviewRow[] = []

  const keyCount = new Map<string, number>()

  for (let r = dataStartRow; r < sheet.matrix.length; r += 1) {
    const cells = (sheet.matrix[r] || []).map((c) => String(c ?? '').trim())
    if (cells.every((c) => !c)) continue

    const raw: Record<string, string> = {}
    for (const [colIndexText, fieldKey] of Object.entries(columnFields)) {
      const colIndex = Number(colIndexText)
      const value = cells[colIndex] ?? ''
      if (value) raw[fieldKey] = value
      else if (!(fieldKey in raw)) raw[fieldKey] = ''
    }

    const rowNo = r + 1

    if (isSummaryRow(cells)) {
      rows.push({
        rowNo,
        values: {},
        raw,
        errors: [],
        warnings: [],
        skip: true,
        skipReason: '疑似合计/汇总行，已自动跳过',
      })
      continue
    }

    const { values, errors, warnings } = normalizeRowValues(raw, fields, defaultPoNo)

    // 关键字段全空 → 视为空行/说明行，跳过但不报错
    const hasKeyData = Boolean(values.po_no || values.item_no || values.quantity)
    if (!hasKeyData && errors.length > 0) {
      rows.push({ rowNo, values, raw, errors: [], warnings: [], skip: true, skipReason: '未识别到有效数据，已跳过' })
      continue
    }

    const dedupeKey = `${values.po_no || ''}|${values.item_no || ''}`
    if (values.po_no && values.item_no) {
      const count = (keyCount.get(dedupeKey) || 0) + 1
      keyCount.set(dedupeKey, count)
      if (count > 1) {
        warnings.push({
          field: 'item_no',
          code: 'ITEM_DUPLICATE',
          message: `同一 PO 下料号「${values.item_no}」重复出现（第 ${count} 次），导入时会合并为一条明细`,
        })
      }
      if (existingKeys?.has(dedupeKey)) {
        warnings.push({
          field: 'po_no',
          code: 'EXISTS_IN_DB',
          message: `该 PO + 料号系统里已存在，追加模式下将更新原有明细`,
        })
      }
    }

    rows.push({ rowNo, values, raw, errors, warnings, skip: false })
  }

  const active = rows.filter((r) => !r.skip)
  const summary: PreviewSummary = {
    total: rows.length,
    ok: active.filter((r) => r.errors.length === 0).length,
    errorRows: active.filter((r) => r.errors.length > 0).length,
    warnRows: active.filter((r) => r.errors.length === 0 && r.warnings.length > 0).length,
    skipped: rows.filter((r) => r.skip).length,
    duplicateRows: active.filter((r) => r.warnings.some((w) => w.code === 'ITEM_DUPLICATE')).length,
    existingRows: active.filter((r) => r.warnings.some((w) => w.code === 'EXISTS_IN_DB')).length,
    requiredMissing: fields.filter((f) => f.required && !Object.values(columnFields).includes(f.key)).map((f) => f.key),
  }

  return { rows, summary }
}

/** 把错误信息渲染成给人看的一句话（commit 结果里用） */
export function formatIssues(issues: PreviewIssue[], scope: string): string {
  return issues
    .map((issue) => {
      const label = fieldLabel(scope, issue.field)
      return issue.message.includes(label) ? issue.message : `${label}：${issue.message}`
    })
    .join('；')
}
