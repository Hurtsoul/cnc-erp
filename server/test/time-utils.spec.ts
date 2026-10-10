import {
  formatBeijingTime,
  formatBeijingDateTime,
  formatBeijingDate,
  formatBeijingDateWithWeek,
  calculateWorkingHours,
  formatWorkingHours,
} from '../src/utils/time';

describe('utils/time 北京时间与工时换算', () => {
  describe('formatBeijingTime', () => {
    it('ISO 转北京时间 HH:mm', () => {
      // 2026-06-01T02:30:00Z = 北京 10:30
      expect(formatBeijingTime('2026-06-01T02:30:00Z')).toBe('10:30');
    });
    it('空/null 返回空串', () => {
      expect(formatBeijingTime(null)).toBe('');
      expect(formatBeijingTime(undefined)).toBe('');
    });
    it('完全非法输入不抛异常', () => {
      expect(() => formatBeijingTime('abc')).not.toThrow();
    });
  });

  describe('formatBeijingDate', () => {
    it('ISO 转北京时间 YYYY-MM-DD（跨日不出错）', () => {
      // 2026-06-01T17:00:00Z = 北京 06-02 01:00
      expect(formatBeijingDate('2026-06-01T17:00:00Z')).toBe('2026-06-02');
      expect(formatBeijingDate('2026-06-01T02:30:00Z')).toBe('2026-06-01');
    });
    it('非法/空输入不抛异常', () => {
      expect(() => formatBeijingDate('')).not.toThrow();
      expect(() => formatBeijingDate('bad')).not.toThrow();
    });
  });

  describe('formatBeijingDateTime / formatBeijingDateWithWeek', () => {
    it('ISO 转完整时间，含北京时间', () => {
      const r = formatBeijingDateTime('2026-06-01T02:30:00Z');
      expect(r).toContain('2026');
      expect(r).toContain('10:30');
    });
    it('带星期（北京时间）', () => {
      // 2026-06-01 是周一
      expect(formatBeijingDateWithWeek('2026-06-01')).toBe('6月1日 周一');
    });
  });

  describe('calculateWorkingHours', () => {
    // 休息时段（北京时间）：12:00-12:30 / 17:30-18:00 / 00:00-01:00
    it('无跨休息时段：10:00-11:00 = 1 小时', () => {
      const start = '2026-06-01T02:00:00Z'; // 北京 10:00
      const end = '2026-06-01T03:00:00Z'; // 北京 11:00
      expect(calculateWorkingHours(start, end)).toBeCloseTo(1, 5);
    });

    it('跨午休：北京 11:30-13:00，基础1.5h 减午休30min = 1h', () => {
      const start = '2026-06-01T03:30:00Z'; // 北京 11:30
      const end = '2026-06-01T05:00:00Z'; // 北京 13:00
      expect(calculateWorkingHours(start, end)).toBeCloseTo(1, 5);
    });

    it('跨傍晚休息：北京 17:00-18:30 = 90min 减 30min = 1h', () => {
      const start = '2026-06-01T09:00:00Z'; // 北京 17:00
      const end = '2026-06-01T10:30:00Z'; // 北京 18:30
      expect(calculateWorkingHours(start, end)).toBeCloseTo(1, 5);
    });

    it('跨凌晨休息：北京 00:30-02:30，基础2h 减凌晨30min = 1.5h', () => {
      // 北京 00:30 对应 UTC 前一天 16:30（06-01T16:30Z）
      const start = '2026-06-01T16:30:00Z'; // 北京 06-02 00:30
      const end = '2026-06-01T18:30:00Z'; // 北京 06-02 02:30
      expect(calculateWorkingHours(start, end)).toBeCloseTo(1.5, 5);
    });

    it('空/null 输入返回 0，结束早于开始返回 0', () => {
      expect(calculateWorkingHours(null, '2026-06-01T03:00:00Z')).toBe(0);
      expect(calculateWorkingHours('2026-06-01T03:00:00Z', undefined)).toBe(0);
      expect(calculateWorkingHours('2026-06-01T05:00:00Z', '2026-06-01T03:00:00Z')).toBe(0);
    });
  });

  describe('formatWorkingHours', () => {
    it('保留 1 位小数', () => {
      expect(formatWorkingHours(8.5)).toBe('8.5');
      expect(formatWorkingHours(7.25)).toBe('7.3');
    });
  });
});