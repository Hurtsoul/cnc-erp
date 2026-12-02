/**
 * Intl 兜底（微信小程序 / 旧版 Android WebView 没有 Intl）
 *
 * 背景：代码里大量使用 `new Date().toLocaleString('zh-CN', {...})`、
 * `new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })`、
 * `(1234.5).toLocaleString('zh-CN', { maximumFractionDigits: 2 })`。
 * 小程序 JS 引擎（iOS JSCore、部分 Android）不提供 `Intl`，运行到这些地方会直接抛
 * `ReferenceError: Intl is not defined` 导致页面白屏。
 *
 * 方案：仅在检测到 `Intl` 缺失时注入最小实现，并补齐 Date/Number 的 locale 方法；
 * H5/Node 环境本身有完整 Intl，此处直接跳过，不改变原有行为。
 * 注意：本文件不允许使用任何 Intl API（它自己就是兜底）。
 */

const WEEKDAYS_LONG = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const WEEKDAYS_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const pad2 = (value: number) => (value < 10 ? `0${value}` : String(value))

interface DateParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number
}

/** 取指定时区（目前仅支持 Asia/Shanghai，等价 UTC+8）下的时间片段 */
function getDateParts(date: Date, timeZone?: string): DateParts {
  const offsetMinutes = timeZone === 'Asia/Shanghai' ? 480 : null
  if (offsetMinutes == null) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
      weekday: date.getDay(),
    }
  }
  const shifted = new Date(date.getTime() + offsetMinutes * 60000)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay(),
  }
}

type DateStyle = 'numeric' | '2-digit' | 'long' | 'short' | undefined

interface DateOptions {
  year?: DateStyle
  month?: DateStyle
  day?: DateStyle
  weekday?: DateStyle
  hour?: DateStyle
  minute?: DateStyle
  second?: DateStyle
  hour12?: boolean
  timeZone?: string
}

function formatDateWithOptions(date: Date, options?: DateOptions): string {
  const opts = options || {}
  const hasDate = !!(opts.year || opts.month || opts.day)
  const hasTime = !!(opts.hour || opts.minute || opts.second)
  const hasWeekday = !!opts.weekday

  // 无任何选项时沿用系统默认展示：YYYY/M/D HH:mm:ss
  if (!hasDate && !hasTime && !hasWeekday) {
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  }

  const p = getDateParts(date, opts.timeZone)
  const segments: string[] = []

  if (hasDate) {
    const chineseStyle = opts.month === 'long' || opts.month === 'short'
    if (chineseStyle) {
      const parts: string[] = []
      if (opts.year) parts.push(`${p.year}年`)
      if (opts.month) parts.push(`${p.month}月`)
      if (opts.day) parts.push(`${p.day}日`)
      segments.push(parts.join(''))
    } else {
      const dateSegments: string[] = []
      if (opts.year) dateSegments.push(opts.year === '2-digit' ? pad2(p.year % 100) : String(p.year))
      if (opts.month) dateSegments.push(opts.month === '2-digit' ? pad2(p.month) : String(p.month))
      if (opts.day) dateSegments.push(opts.day === '2-digit' ? pad2(p.day) : String(p.day))
      segments.push(dateSegments.join('/'))
    }
  }

  if (hasWeekday) {
    segments.push(opts.weekday === 'short' ? WEEKDAYS_SHORT[p.weekday] : WEEKDAYS_LONG[p.weekday])
  }

  if (hasTime) {
    const timeSegments: string[] = []
    if (opts.hour) timeSegments.push(opts.hour === '2-digit' ? pad2(p.hour) : String(p.hour))
    if (opts.minute) timeSegments.push(pad2(p.minute))
    if (opts.second) timeSegments.push(pad2(p.second))
    segments.push(timeSegments.join(':'))
  }

  return segments.join(' ')
}

function formatNumberWithOptions(value: number, options?: {
  minimumFractionDigits?: number
  maximumFractionDigits?: number
  useGrouping?: boolean
}): string {
  const opts = options || {}
  const maxDigits = opts.maximumFractionDigits ?? 3
  const minDigits = Math.min(opts.minimumFractionDigits ?? 0, maxDigits)
  const fixed = value.toFixed(maxDigits)
  const [integerPart, fractionPart = ''] = fixed.split('.')

  let fraction = fractionPart
  while (fraction.length > minDigits && fraction.endsWith('0')) {
    fraction = fraction.slice(0, -1)
  }

  const useGrouping = opts.useGrouping !== false
  let integer = integerPart
  if (useGrouping) {
    const negative = integer.startsWith('-')
    if (negative) integer = integer.slice(1)
    integer = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    if (negative) integer = `-${integer}`
  }

  return fraction ? `${integer}.${fraction}` : integer
}

class MiniDateTimeFormat {
  private options?: DateOptions

  constructor(_locale?: string | string[], options?: DateOptions) {
    this.options = options
  }

  format(input?: Date | number | string): string {
    const date = input == null ? new Date() : new Date(input as any)
    if (Number.isNaN(date.getTime())) return 'Invalid Date'
    return formatDateWithOptions(date, this.options)
  }

  formatToParts(input?: Date | number | string): Array<{ type: string; value: string }> {
    const text = this.format(input)
    return [{ type: 'literal', value: text }]
  }

  resolvedOptions(): Record<string, unknown> {
    return { locale: 'zh-CN', ...(this.options || {}) }
  }
}

class MiniNumberFormat {
  private options?: Parameters<typeof formatNumberWithOptions>[1]

  constructor(_locale?: string | string[], options?: Parameters<typeof formatNumberWithOptions>[1]) {
    this.options = options
  }

  format(value: number): string {
    const num = Number(value)
    if (!Number.isFinite(num)) return String(value)
    return formatNumberWithOptions(num, this.options)
  }

  resolvedOptions(): Record<string, unknown> {
    return { locale: 'zh-CN', ...(this.options || {}) }
  }
}

function hasNativeIntl(): boolean {
  try {
    return (
      typeof Intl !== 'undefined' &&
      typeof (Intl as any).DateTimeFormat === 'function' &&
      typeof (Intl as any).NumberFormat === 'function'
    )
  } catch {
    return false
  }
}

export function installIntlShim(): void {
  if (hasNativeIntl()) return

  const g: any = typeof globalThis !== 'undefined' ? globalThis : {}
  g.Intl = {
    DateTimeFormat: MiniDateTimeFormat,
    NumberFormat: MiniNumberFormat,
  }

  const dateProto: any = Date.prototype
  if (typeof dateProto.toLocaleString === 'function') {
    dateProto.toLocaleString = function toLocaleString(_locale?: any, options?: DateOptions) {
      return formatDateWithOptions(this as Date, options)
    }
  }
  if (typeof dateProto.toLocaleDateString === 'function') {
    dateProto.toLocaleDateString = function toLocaleDateString(
      _locale?: any,
      options?: DateOptions,
    ) {
      const date = this as Date
      return formatDateWithOptions(date, {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        ...(options || {}),
        hour: undefined,
        minute: undefined,
        second: undefined,
      })
    }
  }
  if (typeof dateProto.toLocaleTimeString === 'function') {
    dateProto.toLocaleTimeString = function toLocaleTimeString(
      _locale?: any,
      options?: DateOptions,
    ) {
      const date = this as Date
      return formatDateWithOptions(date, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        ...(options || {}),
        year: undefined,
        month: undefined,
        day: undefined,
      })
    }
  }

  const numberProto: any = Number.prototype
  if (typeof numberProto.toLocaleString === 'function') {
    numberProto.toLocaleString = function toLocaleString(
      _locale?: any,
      options?: Parameters<typeof formatNumberWithOptions>[1],
    ) {
      return formatNumberWithOptions(Number(this), options)
    }
  }
}

installIntlShim()

export default installIntlShim
