import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

// 模拟微信小程序：删除 Intl 后再加载 shim，验证兜底实现
const nativeIntl = (globalThis as any).Intl

describe('intl-shim（小程序无 Intl 兜底）', () => {
  beforeEach(() => {
    vi.resetModules()
    delete (globalThis as any).Intl
  })

  afterEach(() => {
    ;(globalThis as any).Intl = nativeIntl
  })

  it('注入 Intl 且日期时间格式化不报错', async () => {
    await import('../src/utils/intl-shim')
    expect(typeof (globalThis as any).Intl).toBe('object')

    const date = new Date('2026-12-01T09:19:00Z')
    const text = date.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    } as any)
    expect(text).toMatch(/^12\/01 \d{2}:\d{2}$/)
  })

  it('中文长日期 + 星期', async () => {
    await import('../src/utils/intl-shim')
    const text = new Date('2026-12-01T09:19:00Z').toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    } as any)
    expect(text).toBe('2026年12月1日 星期二')
  })

  it('金额千分位与小数位', async () => {
    await import('../src/utils/intl-shim')
    expect(
      (1234567.891).toLocaleString('zh-CN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      } as any),
    ).toBe('1,234,567.89')
    expect((1234.5).toLocaleString()).toBe('1,234.5')
    expect((0).toLocaleString('zh-CN', { maximumFractionDigits: 2 } as any)).toBe('0')
  })

  it('北京日期换算不依赖 Intl', async () => {
    await import('../src/utils/intl-shim')
    const { formatBeijingDate, todayBeijingDate, beijingDateToISO } = await import('../src/utils/date')
    expect(formatBeijingDate('2026-11-30T16:30:00Z')).toBe('2026-12-01')
    expect(formatBeijingDate('2026-12-01T00:00:00+08:00')).toBe('2026-12-01')
    expect(formatBeijingDate('not-a-date')).toBe('')
    expect(todayBeijingDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(beijingDateToISO('2026-12-01')).toBe('2026-11-30T16:00:00.000Z')
  })
})
