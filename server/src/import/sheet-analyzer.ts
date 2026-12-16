/**
 * 工作簿分析：把任意来源的 Excel/文本变成"可确认的结构"
 *
 * 解决三个现实问题：
 * 1) 表头不一定在第 1 行（上面可能有公司抬头、空行）→ 前 15 行打分，给出候选行
 * 2) 可能有合并单元格 → 先把 !merges 区域用左上角的值铺满，避免出现大量空格
 * 3) 可能有两级表头（分组行 + 子列行）→ 自动识别并拼接成 "分组/子列"
 */

import * as xlsx from 'xlsx'
import type { ImportFieldDef } from './header-dictionary'
import { autoMapColumns, type ColumnMapping } from './column-mapping'

/** 安全上限：避免超大文件把内存打满 */
const MAX_ROWS = 3000
const MAX_COLS = 80
const HEADER_SCAN_ROWS = 15
const PREVIEW_MATRIX_ROWS = 60

export interface ParsedSheet {
  name: string
  rowCount: number
  columnCount: number
  matrix: string[][]
}

export interface ParsedWorkbook {
  fileName: string
  sheets: ParsedSheet[]
}

export interface HeaderCandidate {
  rowIndex: number
  score: number
  mappedCount: number
  preview: string[]
}

export interface SheetAnalysis {
  name: string
  rowCount: number
  dataRowCount: number
  matrix: string[][]
  headerRowIndex: number
  subHeaderRowIndex: number | null
  headerCandidates: HeaderCandidate[]
  columns: ColumnMapping[]
  requiredMissing: string[]
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Excel 日期序列号 → 日期字符串（1900 基准） */
function serialToDateText(serial: number): string {
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000
  const d = new Date(utc)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function cellToText(cell: any): string {
  if (!cell) return ''
  const v = cell.v
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return formatDate(v)
  if (cell.t === 'n' && typeof v === 'number') {
    const shown = String(cell.w ?? '')
    // 单元格被格式化成日期（如 12/19/26、2026/12/19）时按日期序列号转换
    if (shown && /\d{1,4}[\/\-年]\d{1,2}/.test(shown) && !/[¥$%]/.test(shown)) {
      return serialToDateText(v)
    }
    return String(v)
  }
  if (cell.t === 'b') return v ? 'TRUE' : 'FALSE'
  return String(cell.w ?? v).trim()
}

function extractSheetMatrix(ws: xlsx.WorkSheet): { matrix: string[][]; rowCount: number; columnCount: number } {
  const ref = ws['!ref']
  if (!ref) return { matrix: [], rowCount: 0, columnCount: 0 }
  const range = xlsx.utils.decode_range(ref)
  const startRow = range.s.r
  const endRow = Math.min(range.e.r, startRow + MAX_ROWS - 1)
  const endCol = Math.min(range.e.c, MAX_COLS - 1)

  const matrix: string[][] = []
  for (let r = startRow; r <= endRow; r += 1) {
    const line: string[] = []
    for (let c = range.s.c; c <= endCol; c += 1) {
      const cell = (ws as any)[xlsx.utils.encode_cell({ r, c })]
      line.push(cellToText(cell))
    }
    matrix.push(line)
  }

  // 展开合并单元格：把左上角的值铺满整个合并区域
  const merges = (ws['!merges'] || []) as xlsx.Range[]
  for (const merge of merges) {
    const sRow = merge.s.r - startRow
    const eRow = merge.e.r - startRow
    const sCol = merge.s.c - range.s.c
    const eCol = merge.e.c - range.s.c
    if (sRow < 0 || sCol < 0 || sRow >= matrix.length) continue
    const value = matrix[sRow]?.[sCol] ?? ''
    if (!value) continue
    for (let r = sRow; r <= Math.min(eRow, matrix.length - 1); r += 1) {
      for (let c = sCol; c <= Math.min(eCol, (matrix[r]?.length || 0) - 1); c += 1) {
        if (!matrix[r][c]) matrix[r][c] = value
      }
    }
  }

  // 去掉完全空白的尾部行/列，避免前端表格出现一堆空格子
  let lastRow = matrix.length - 1
  while (lastRow >= 0 && matrix[lastRow].every((cell) => !String(cell ?? '').trim())) lastRow -= 1
  const trimmed = matrix.slice(0, lastRow + 1)
  let lastCol = 0
  trimmed.forEach((line) => {
    for (let c = line.length - 1; c >= 0; c -= 1) {
      if (String(line[c] ?? '').trim()) {
        lastCol = Math.max(lastCol, c)
        break
      }
    }
  })
  const finalized = trimmed.map((line) => line.slice(0, lastCol + 1))

  return {
    matrix: finalized,
    rowCount: finalized.length,
    columnCount: lastCol + 1,
  }
}

export function parseWorkbook(buffer: Buffer, fileName = ''): ParsedWorkbook {
  const wb = xlsx.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, cellText: true })
  const sheets: ParsedSheet[] = []
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name]
    if (!ws) continue
    const { matrix, rowCount, columnCount } = extractSheetMatrix(ws)
    if (rowCount === 0) continue
    sheets.push({ name, rowCount, columnCount, matrix })
  }
  return { fileName, sheets }
}

/** CSV / TSV / 逗号 / 多空格分隔的粘贴文本 → 矩阵 */
export function parseTextMatrix(text: string): ParsedSheet {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)

  const matrix = lines.map((line) => {
    if (line.includes('\t')) return line.split('\t').map((s) => s.trim())
    if (line.includes('，')) return line.split('，').map((s) => s.trim())
    if (line.includes(',')) {
      const cells: string[] = []
      let cur = ''
      let inQuote = false
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i]
        if (ch === '"') {
          if (inQuote && line[i + 1] === '"') {
            cur += '"'
            i += 1
          } else {
            inQuote = !inQuote
          }
        } else if (ch === ',' && !inQuote) {
          cells.push(cur.trim())
          cur = ''
        } else {
          cur += ch
        }
      }
      cells.push(cur.trim())
      return cells
    }
    return line.split(/\s{2,}/).map((s) => s.trim())
  })

  let lastCol = 0
  matrix.forEach((line) => {
    lastCol = Math.max(lastCol, line.length - 1)
  })
  const finalized = matrix.map((line) => {
    const copy = line.slice()
    while (copy.length < lastCol + 1) copy.push('')
    return copy
  })

  return {
    name: '粘贴文本',
    rowCount: finalized.length,
    columnCount: lastCol + 1,
    matrix: finalized,
  }
}

function rowTexts(matrix: string[][], rowIndex: number): string[] {
  return (matrix[rowIndex] || []).map((cell) => String(cell ?? '').trim())
}

function scoreHeaderRow(matrix: string[][], rowIndex: number, fields: ImportFieldDef[]): HeaderCandidate {
  const cells = rowTexts(matrix, rowIndex)
  const filled = cells.filter(Boolean)
  if (filled.length < 2) {
    return { rowIndex, score: 0, mappedCount: 0, preview: cells.slice(0, 8) }
  }
  const { mappedCount } = autoMapColumns(cells, [], fields)
  const textLike = filled.filter((c) => !/^-?\d+([.,]\d+)?$/.test(c)).length / filled.length
  const nextRow = rowTexts(matrix, rowIndex + 1)
  const hasDataBelow = nextRow.filter(Boolean).length >= 2
  const summaryHit = filled.some((c) => /^(合计|小计|总计|total|sum|汇总)/i.test(c))

  let score = mappedCount * 3 + textLike * 2 + Math.min(filled.length / 5, 1) + (hasDataBelow ? 2 : 0)
  if (summaryHit) score -= 5
  if (mappedCount === 0) score -= 2

  return {
    rowIndex,
    score: Math.round(score * 100) / 100,
    mappedCount,
    preview: cells.slice(0, 8),
  }
}

function detectSubHeaderRow(
  matrix: string[][],
  headerRowIndex: number,
  fields: ImportFieldDef[],
): number | null {
  const headerRow = rowTexts(matrix, headerRowIndex)
  const nextRow = rowTexts(matrix, headerRowIndex + 1)
  const nextFilled = nextRow.filter(Boolean)
  if (nextFilled.length < 2) return null

  const nextTextRatio = nextFilled.filter((c) => !/^-?\d+([.,]\d+)?$/.test(c)).length / nextFilled.length
  if (nextTextRatio < 0.8) return null

  const emptyRatio = headerRow.filter((c) => !c).length / Math.max(headerRow.length, 1)
  const nextMap = autoMapColumns(nextRow, [], fields)
  // 本级有空列（典型的两级表头：上面是分组、下面是子列）或下一行也命中字段
  if (emptyRatio >= 0.2 || nextMap.mappedCount >= 1) return headerRowIndex + 1
  return null
}

/** 分析单个 sheet：表头行探测 + 列自动映射 */
export function analyzeSheet(sheet: ParsedSheet, fields: ImportFieldDef[]): SheetAnalysis {
  const { matrix } = sheet
  const scanCount = Math.min(matrix.length, HEADER_SCAN_ROWS)
  const candidates: HeaderCandidate[] = []
  for (let r = 0; r < scanCount; r += 1) {
    const candidate = scoreHeaderRow(matrix, r, fields)
    if (candidate.score > 0) candidates.push(candidate)
  }
  candidates.sort((a, b) => b.score - a.score || a.rowIndex - b.rowIndex)

  const best = candidates[0]
  const headerRowIndex = best ? best.rowIndex : 0
  const subHeaderRowIndex = detectSubHeaderRow(matrix, headerRowIndex, fields)
  const dataStartRow = (subHeaderRowIndex ?? headerRowIndex) + 1

  const columnCount = Math.max(
    rowTexts(matrix, headerRowIndex).length,
    subHeaderRowIndex !== null ? rowTexts(matrix, subHeaderRowIndex).length : 0,
  )

  const headers: string[] = []
  for (let c = 0; c < columnCount; c += 1) {
    const top = String(matrix[headerRowIndex]?.[c] ?? '').trim()
    const bottom = subHeaderRowIndex !== null ? String(matrix[subHeaderRowIndex]?.[c] ?? '').trim() : ''
    if (top && bottom && top !== bottom) headers.push(`${top}/${bottom}`)
    else headers.push(top || bottom)
  }

  // 每个列取 3 个样例值，帮用户肉眼确认"这列到底是不是数量"
  const samples: string[][] = headers.map(() => [])
  for (let r = dataStartRow; r < matrix.length && r < dataStartRow + 12; r += 1) {
    for (let c = 0; c < headers.length; c += 1) {
      const value = String(matrix[r]?.[c] ?? '').trim()
      if (!value) continue
      if (samples[c].length < 3 && !samples[c].includes(value)) samples[c].push(value)
    }
  }

  const mapped = autoMapColumns(headers, samples, fields)

  return {
    name: sheet.name,
    rowCount: matrix.length,
    dataRowCount: Math.max(matrix.length - dataStartRow, 0),
    matrix: matrix.slice(0, PREVIEW_MATRIX_ROWS),
    headerRowIndex,
    subHeaderRowIndex,
    headerCandidates: candidates.slice(0, 8),
    columns: mapped.columns,
    requiredMissing: mapped.requiredMissing,
  }
}

/** 按指定行号重新计算某个 sheet 的列（用户手动改表头行时调用） */
export function analyzeSheetWithHeaderRow(
  sheet: ParsedSheet,
  fields: ImportFieldDef[],
  headerRowIndex: number,
  subHeaderRowIndex?: number | null,
  preset?: Record<string, number> | null,
): SheetAnalysis {
  const { matrix } = sheet
  const safeHeaderRow = Math.max(0, Math.min(headerRowIndex, matrix.length - 1))
  const autoSub = subHeaderRowIndex === undefined ? detectSubHeaderRow(matrix, safeHeaderRow, fields) : subHeaderRowIndex
  const dataStartRow = (autoSub ?? safeHeaderRow) + 1

  const columnCount = Math.max(
    rowTexts(matrix, safeHeaderRow).length,
    autoSub !== null && autoSub !== undefined ? rowTexts(matrix, autoSub).length : 0,
  )

  const headers: string[] = []
  for (let c = 0; c < columnCount; c += 1) {
    const top = String(matrix[safeHeaderRow]?.[c] ?? '').trim()
    const bottom = autoSub !== null && autoSub !== undefined ? String(matrix[autoSub]?.[c] ?? '').trim() : ''
    if (top && bottom && top !== bottom) headers.push(`${top}/${bottom}`)
    else headers.push(top || bottom)
  }

  const samples: string[][] = headers.map(() => [])
  for (let r = dataStartRow; r < matrix.length && r < dataStartRow + 12; r += 1) {
    for (let c = 0; c < headers.length; c += 1) {
      const value = String(matrix[r]?.[c] ?? '').trim()
      if (!value) continue
      if (samples[c].length < 3 && !samples[c].includes(value)) samples[c].push(value)
    }
  }

  const mapped = autoMapColumns(headers, samples, fields, preset)

  return {
    name: sheet.name,
    rowCount: matrix.length,
    dataRowCount: Math.max(matrix.length - dataStartRow, 0),
    matrix: matrix.slice(0, PREVIEW_MATRIX_ROWS),
    headerRowIndex: safeHeaderRow,
    subHeaderRowIndex: autoSub ?? null,
    headerCandidates: [],
    columns: mapped.columns,
    requiredMissing: mapped.requiredMissing,
  }
}
