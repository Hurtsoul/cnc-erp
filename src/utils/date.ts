// 北京时间（Asia/Shanghai）日期处理工具
// 说明：业务字段 deadline（交期）本质是"日期"，存储为 timestamptz。
// 为保证展示/回填/逾期判定在任意机器上一致的"北京时间日期"，
// 统一通过本模块对 ISO 字符串解析，禁止直接 substring/split('T')。
// 注意：小程序 JS 引擎没有 Intl，这里用固定 +8 偏移换算，不依赖 Intl。

// 兜底注入：即使调用方提前用到 Date/Number 的 locale 方法也不会崩
import '@/utils/intl-shim'

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000

/** 将 ISO 时间字符串格式化为北京时间 YYYY-MM-DD；非法输入返回 ''。 */
export function formatBeijingDate(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const shifted = new Date(d.getTime() + BEIJING_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const day = String(shifted.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 取当前时刻的北京时间日期 YYYY-MM-DD。 */
export function todayBeijingDate(): string {
  return formatBeijingDate(new Date().toISOString())
}

/**
 * 把 YYYY-MM-DD（北京时间）转换为可安全写入 timestamptz 的 ISO 字符串。
 * 以北京时间当天 00:00 作为落库时间点，读回配合 formatBeijingDate 恒等于原日期。
 */
export function beijingDateToISO(dateStr?: string | null): string | null {
  if (!dateStr) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr)
  if (!m) return null
  const d = new Date(`${dateStr}T00:00:00+08:00`)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

/**
 * 任意输入安全规整为北京时间 YYYY-MM-DD。
 * 兼容 ISO 字符串、已有 YYYY-MM-DD、Date 实例。
 */
export function normalizeBeijingDate(value?: string | Date | null): string {
  if (!value) return ''
  if (value instanceof Date) return formatBeijingDate(value.toISOString())
  const s = String(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  return formatBeijingDate(s)
}