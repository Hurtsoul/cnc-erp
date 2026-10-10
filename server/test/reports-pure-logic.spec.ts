import { filterAttendedEmployees, productionPrevDate } from '../src/reports/reports.service';

// 覆盖近期修复的考勤出勤筛选 与 设备报表夜班24小时窗口
describe('reports 业务纯函数', () => {
  describe('filterAttendedEmployees', () => {
    it('只保留 actualDays > 0 的员工', () => {
      const list: any[] = [
        { name: '张三', actualDays: 22 },
        { name: '李四', actualDays: 0 },   // 无出勤 → 应被筛除
        { name: '王五', actualDays: 3 },
        { name: '赵六', actualDays: 0 },   // 无出勤 → 应被筛除
      ];
      const result = filterAttendedEmployees(list);
      expect(result.map((r) => r.name)).toEqual(['张三', '王五']);
    });

    it('空列表 / 全无出勤均返回空', () => {
      expect(filterAttendedEmployees([] as any)).toEqual([]);
      expect(
        filterAttendedEmployees([{ name: 'a', actualDays: 0 }] as any),
      ).toEqual([]);
    });
  });

  describe('productionPrevDate', () => {
    it('返回前一天 YYYY-MM-DD', () => {
      expect(productionPrevDate('2026-09-19')).toBe('2026-09-18');
      expect(productionPrevDate('2026-03-01')).toBe('2026-02-28'); // 非闰年2月
      expect(productionPrevDate('2026-07-01')).toBe('2026-06-30');
    });

    it('跨年回退', () => {
      expect(productionPrevDate('2026-01-01')).toBe('2025-12-31');
    });

    it('闰年 2/29 前一天', () => {
      expect(productionPrevDate('2024-03-01')).toBe('2024-02-29'); // 闰年
    });
  });
});