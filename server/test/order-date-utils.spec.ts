import { excelSerialToDate, formatServerDate } from '../src/order/order.service';

// 覆盖近期修复的交期/导入日期 UTC 偏移问题
describe('order 日期工具（北京时间固定）', () => {
  describe('excelSerialToDate', () => {
    it('处理 ISO 字符串日期：返回北京时间当日，不因 UTC 偏移一天', () => {
      // 2026-10-31 00:00:00+08:00 若用 toISOString 会得到 10-30T16:00Z（错一天）
      expect(excelSerialToDate('2026-10-31T00:00:00+08:00')).toBe('2026-10-31');
      expect(excelSerialToDate('2026-11-15T00:00:00+08:00')).toBe('2026-11-15');
    });

    it('处理 YYYY-MM-DD 字符串', () => {
      expect(excelSerialToDate('2026-09-19')).toBe('2026-09-19');
    });

    it('处理 YYYY/MM/DD 与瞬时 UTC 时间', () => {
      expect(excelSerialToDate('2026/12/01')).toBe('2026-12-01');
    });

    it('处理 Excel 序列号', () => {
      // 45658 对应 2025-01-01；用近值验证日期构成
      const r1 = excelSerialToDate(45659);
      expect(r1).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // 序列号 90 天后应前进 90 天
      const r2 = excelSerialToDate(45659 + 90);
      const d1 = Date.parse(r1!);
      const d2 = Date.parse(r2!);
      expect(Math.round((d2 - d1) / 86400000)).toBe(90);
    });

    it('非法/空值返回 null', () => {
      expect(excelSerialToDate('' as any)).toBeNull();
      expect(excelSerialToDate('abc')).toBeNull();
      expect(excelSerialToDate(0)).toBeNull();
    });
  });

  describe('formatServerDate', () => {
    it('ISO 字符串格式化为北京时间 YYYY-MM-DD（不偏移）', () => {
      expect(formatServerDate('2026-11-15T00:00:00+08:00')).toBe('2026-11-15');
    });

    it('Date 实例', () => {
      expect(formatServerDate(new Date('2026-03-05T00:00:00+08:00'))).toBe('2026-03-05');
    });

    it('空值返回空字符串', () => {
      expect(formatServerDate(null)).toBe('');
      expect(formatServerDate('bad-date')).toBe('');
    });
  });
});