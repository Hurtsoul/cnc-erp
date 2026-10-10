import { describe, it, expect } from 'vitest';
import {
  toBeijingDate,
  formatTime,
  formatDate,
  formatDateTime,
  formatDateChinese,
  formatDuration,
  calculateDuration,
  getTodayBeijing,
} from '../src/utils/time';

describe('formatTime（北京时间 HH:mm）', () => {
  it('ISO UTC 转北京时间', () => {
    // 2026-06-01T02:30:00Z = 北京 10:30
    expect(formatTime('2026-06-01T02:30:00Z')).toBe('10:30');
  });
  it('空/null 返回 --:--', () => {
    expect(formatTime(null)).toBe('--:--');
    expect(formatTime(undefined)).toBe('--:--');
  });
});

describe('formatDate（北京时间 YYYY-MM-DD）', () => {
  it('已是 YYYY-MM-DD 原样返回', () => {
    expect(formatDate('2026-09-19')).toBe('2026-09-19');
  });
  it('ISO UTC 凌晨跨日落在北京当天', () => {
    // 2026-06-01T17:30:00Z = 北京 06-02 01:30
    expect(formatDate('2026-06-01T17:30:00Z')).toBe('2026-06-02');
  });
  it('空返回空串占位 -', () => {
    expect(formatDate('')).toBe('-');
  });
});

describe('formatDateTime（北京时间 YYYY-MM-DD HH:mm）', () => {
  it('UTC 转北京时间完整时间', () => {
    expect(formatDateTime('2026-06-01T02:30:00Z')).toBe('2026-06-01 10:30');
  });
});

describe('formatDateChinese', () => {
  it('YYYY-MM-DD 转 X月X日 周X', () => {
    expect(formatDateChinese('2026-06-01')).toBe('6月1日 周一');
  });
  it('非日期格式原样返回', () => {
    expect(formatDateChinese('xxx')).toBe('xxx');
  });
});

describe('formatDuration（X小时X分钟）', () => {
  it('不足一小时', () => {
    expect(formatDuration(30)).toBe('30分钟');
  });
  it('整小时', () => {
    expect(formatDuration(120)).toBe('2小时');
  });
  it('小时+分钟', () => {
    expect(formatDuration(150)).toBe('2小时30分钟');
  });
});

describe('calculateDuration（分钟）', () => {
  it('两个时间差', () => {
    expect(calculateDuration('2026-06-01T08:00:00Z', '2026-06-01T09:30:00Z')).toBe(90);
  });
  it('end 为空时以当前时间估算，返回 >= 0', () => {
    const start = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    expect(calculateDuration(start, null)).toBeGreaterThanOrEqual(0);
  });
});

describe('toBeijingDate / getTodayBeijing', () => {
  it('toBeijingDate 将 UTC 时间加 8 小时', () => {
    const bj = toBeijingDate('2026-06-01T02:30:00Z');
    expect(bj.getUTCHours()).toBe(10);
  });
  it('getTodayBeijing 返回 YYYY-MM-DD', () => {
    expect(getTodayBeijing()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});