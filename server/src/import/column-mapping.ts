/**
 * 列头 → 业务字段 的匹配算法
 *
 * 目标：客户每次发来的 Excel 列名都不一样（中英文、带单位、带括号、带星号），
 * 这里用"归一化 + 别名词典 + 相似度打分 + 一对一贪心分配"给出自动映射，
 * 同时输出置信度，低于阈值的列在前端标黄要求人工确认。
 */

import type { ImportFieldDef } from './header-dictionary'

/** 全角转半角（含全角空格） */
export function toHalfWidth(input: string): string {
  return String(input ?? '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
}

/** 列头归一化：去单位、去括号内容、去空白与标点，转小写 */
export function normalizeHeader(input?: string | null): string {
  let s = toHalfWidth(String(input ?? ''))
  s = s.replace(/[*＊]/g, ' ')
  // 去掉括号与其内部内容：(行项号) (Article No) (¥) (pcs)
  s = s.replace(/[（(][^）)]*[）)]/g, ' ')
  s = s.replace(/[\s\u00a0]+/g, '')
  s = s.replace(/[:：、,，.。;；"'"'`~!！?？]/g, '')
  // 去掉常见单位后缀
  s = s.replace(/(pcs|pc|件|个|元|rmb|cny|kg|g|mm|cm|m|天|日)$/gi, '')
  return s.toLowerCase()
}

function bigrams(s: string): string[] {
  const arr: string[] = []
  for (let i = 0; i < s.length - 1; i += 1) arr.push(s.slice(i, i + 2))
  return arr
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0
  const setA = new Set(a)
  const setB = new Set(b)
  let inter = 0
  setA.forEach((x) => {
    if (setB.has(x)) inter += 1
  })
  const union = setA.size + setB.size - inter
  return union === 0 ? 0 : inter / union
}

function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i += 1) {
    const cur = [i]
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
    }
    prev = cur
  }
  return prev[n]
}

function scoreByAlias(header: string, alias: string): number {
  const h = header
  const a = alias
  if (!h || !a) return 0
  // 过短的别名：中文 2 字允许"包含"（如 数量 ⊂ 零件数量），英文缩略词（ID/Ra）只允许精确
  if (a.length <= 2) {
    if (h === a) return 100
    if (/^[\u4e00-\u9fa5]{2}$/.test(a) && h.includes(a)) return 84
    return 0
  }
  if (a === h) return 100

  const strip = (x: string) => x.replace(/[\-_/#.()（）]/g, '')
  const sa = strip(a)
  const sh = strip(h)
  if (sa && sa === sh) return 95
  if (a.length >= 2 && h.includes(a)) return 80
  if (h.length >= 2 && a.includes(h)) return 74
  if (a.length >= 4 && h.length >= 4) {
    const dist = editDistance(a, h)
    // 只有"高相似"才算，避免 订单类型 ≈ 订单日期、零件类型 ≈ 零件图片 这类同长度误配
    if (dist <= 2 && 1 - dist / Math.max(a.length, h.length) >= 0.75) return 52
  }
  const j = jaccard(bigrams(a), bigrams(h))
  if (j >= 0.6) return 58
  if (j >= 0.4) return 42
  return 0
}

/** 单个列头对某个字段的匹配得分（0~100） */
export function scoreHeader(header: string, field: ImportFieldDef): number {
  const h = normalizeHeader(header)
  if (!h) return 0
  // 排除词：命中即判为不相关，防止"订单类型"被当成"下单日期"、"零件类型"被当成"图片"
  for (const deny of field.deny || []) {
    const nd = normalizeHeader(deny)
    if (nd && h.includes(nd)) return 0
  }
  let best = 0
  for (const alias of field.aliases) {
    best = Math.max(best, scoreByAlias(h, normalizeHeader(alias)))
  }
  for (const alias of field.weakAliases || []) {
    // 弱别名最高只给 62 分 → 落到"待确认"
    best = Math.max(best, Math.min(62, scoreByAlias(h, normalizeHeader(alias))))
  }
  return best
}

export type MappingStatus = 'auto' | 'review' | 'unmapped' | 'ignored'

export interface ColumnMapping {
  colIndex: number
  header: string
  samples: string[]
  field: string | null
  confidence: number
  status: MappingStatus
}

export interface AutoMapResult {
  columns: ColumnMapping[]
  mappedCount: number
  requiredMissing: string[]
}

/**
 * 自动分配列 → 字段（一对一贪心）
 * @param headers 表头行文本
 * @param samples 每个列的前几行样例值（用于前端展示，可传空数组）
 * @param fields 字段词典
 * @param preset 模板预设映射 { fieldKey: colIndex }，优先采用
 */
export function autoMapColumns(
  headers: string[],
  samples: string[][],
  fields: ImportFieldDef[],
  preset?: Record<string, number> | null,
): AutoMapResult {
  const columns: ColumnMapping[] = headers.map((header, colIndex) => ({
    colIndex,
    header: String(header ?? ''),
    samples: (samples?.[colIndex] || []).slice(0, 3),
    field: null,
    confidence: 0,
    status: 'unmapped' as MappingStatus,
  }))

  const usedFields = new Set<string>()
  const usedCols = new Set<number>()

  // 1) 模板预设优先（仅当该列存在且该字段未被占用）
  if (preset) {
    for (const [fieldKey, colIndexRaw] of Object.entries(preset)) {
      const colIndex = Number(colIndexRaw)
      if (!Number.isInteger(colIndex)) continue
      if (!columns[colIndex]) continue
      if (usedCols.has(colIndex) || usedFields.has(fieldKey)) continue
      if (!fields.some((f) => f.key === fieldKey)) continue
      columns[colIndex].field = fieldKey
      columns[colIndex].confidence = 100
      columns[colIndex].status = 'auto'
      usedCols.add(colIndex)
      usedFields.add(fieldKey)
    }
  }

  // 2) 计算所有组合得分并排序
  const candidates: Array<{ colIndex: number; field: string; score: number }> = []
  columns.forEach((col) => {
    if (!col.header.trim()) return
    fields.forEach((field) => {
      if (usedFields.has(field.key)) return
      const score = scoreHeader(col.header, field)
      if (score >= 40) candidates.push({ colIndex: col.colIndex, field: field.key, score })
    })
  })
  candidates.sort((a, b) => b.score - a.score)

  // 3) 贪心分配
  for (const cand of candidates) {
    if (usedCols.has(cand.colIndex) || usedFields.has(cand.field)) continue
    const col = columns[cand.colIndex]
    col.field = cand.field
    col.confidence = cand.score
    col.status = cand.score >= 80 ? 'auto' : 'review'
    usedCols.add(cand.colIndex)
    usedFields.add(cand.field)
  }

  const requiredMissing = fields.filter((f) => f.required && !usedFields.has(f.key)).map((f) => f.key)

  return {
    columns,
    mappedCount: usedFields.size,
    requiredMissing,
  }
}

/** 把前端传来的 mapping（field → colIndex）转成正向表（colIndex → field） */
export function invertMapping(mapping: Record<string, number | string | null | undefined>): Record<number, string> {
  const result: Record<number, string> = {}
  for (const [fieldKey, colIndexRaw] of Object.entries(mapping || {})) {
    if (colIndexRaw === null || colIndexRaw === undefined || colIndexRaw === '') continue
    const colIndex = Number(colIndexRaw)
    if (!Number.isInteger(colIndex) || colIndex < 0) continue
    result[colIndex] = fieldKey
  }
  return result
}

export function normalizeMappingObj(mapping: Record<string, unknown> | undefined | null): Record<string, number> {
  const result: Record<string, number> = {}
  if (!mapping) return result
  for (const [key, value] of Object.entries(mapping)) {
    const num = Number(value)
    if (Number.isInteger(num) && num >= 0) result[key] = num
  }
  return result
}

/** 生成表头签名（用于模板命中）：列头归一化后排序拼接的简易哈希 */
export function buildHeaderSignature(headers: string[]): string {
  const normalized = headers
    .map((h) => normalizeHeader(h))
    .filter(Boolean)
    .sort()
  return hashString(normalized.join('|'))
}

/** 生成模糊签名：只保留"字段命中组合"，用于列顺序变化/个别列改名时的兜底命中 */
export function buildFuzzySignature(fieldKeys: string[]): string {
  return hashString([...new Set(fieldKeys)].sort().join('|'))
}

function hashString(input: string): string {
  let h1 = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    h1 ^= input.charCodeAt(i)
    h1 = Math.imul(h1, 0x01000193) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + input.length.toString(16)
}
