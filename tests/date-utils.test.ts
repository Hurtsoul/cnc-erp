import { describe, it, expect } from 'vitest';
import {
  formatBeijingDate,
  todayBeijingDate,
  beijingDateToISO,
  normalizeBeijingDate,
} from '../src/utils/date';

const ISO = (y: number, mo: number, d: number) =>
  new Date(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+08:00`).toISOString();

describe('formatBeijingDate（北京时间）', () => {
  it('ISO(+08:00) 原样返回当天日期，不因 UTC 偏移', () => {
    expect(formatBeijingDate('2026-11-15T00:00:00+08:00')).toBe('2026-11-15');
    expect(formatBeijingDate('2026-10-31T00:00:00+08:00')).toBe('2026-10-31');
  });

  it('UTC 表示的凌晨在 +08 时区会落在当天', () => {
    // 2026-10-31T16:00Z = 2026-11-01 00:00 +08
    expect(formatBeijingDate('2026-10-31T16:00:00.000Z')).toBe('2026-11-01');
  });

  it('空 / 非法返回空串', () => {
    expect(formatBeijingDate(null)).toBe('');
    expect(formatBeijingDate('')).toBe('');
    expect(formatBeijingDate('not-a-date')).toBe('');
  });
});

describe('todayBeijingDate', () => {
  it('返回 YYYY-MM-DD 格式', () => {
    expect(todayBeijingDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('beijingDateToISO', () => {
  it('YYYY-MM-DD → ISO，并 round-trip 回原日期', () => {
    const iso = beijingDateToISO('2026-11-15')!;
    expect(iso).toMatch(/T16:00:00\.000Z$/); // 即 00:00+08
    expect(formatBeijingDate(iso)).toBe('2026-11-15');
  });

  it('非法 / 空返回 null', () => {
    expect(beijingDateToISO('')).toBeNull();
    expect(beijingDateToISO('2026-99-99')).toBeNull();
  });
});

describe('normalizeBeijingDate', () => {
  it('兼容 ISO / 已有 YYYY-MM-DD / Date 实例', () => {
    expect(normalizeBeijingDate('2026-09-19')).toBe('2026-09-19');
    expect(normalizeBeijingDate(ISO(2026, 5, 1))).toBe('2026-05-01');
    expect(normalizeBeijingDate(new Date('2026-03-05T00:00:00+08:00'))).toBe('2026-03-05');
  });

  it('空返回空串', () => {
    expect(normalizeBeijingDate('')).toBe('');
    expect(normalizeBeijingDate(null)).toBe('');
  });
});