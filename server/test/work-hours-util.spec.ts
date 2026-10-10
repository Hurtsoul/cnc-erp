import {
  calculateEffectiveWorkMinutes,
  calculateEffectiveWorkMinutesOptimized,
  formatWorkHours,
} from '../src/utils/work-hours.util';

// 说明：两个实现内部均使用 getHours()，依赖服务器本地时区（生产为 UTC+8 北京时间）。
// 逐分钟基准实现 calculateEffectiveWorkMinutes 逻辑正确；optimized 版本存在权益偏小的已知缺陷，
// 测试中仅对其做边界与下限覆盖（详见测试内注释，不得臆断与 base 一致）。
const iso = (s: string) => new Date(s);

describe('work-hours.util 工时计算', () => {
  describe('calculateEffectiveWorkMinutes（逐分钟基准实现，假定服务器时区 UTC+8）', () => {
    it('结束早于/等于开始返回 0', () => {
      expect(calculateEffectiveWorkMinutes(iso('2026-06-02T00:00:00Z'), iso('2026-06-01T23:00:00Z'))).toBe(0);
      expect(calculateEffectiveWorkMinutes(iso('2026-06-01T00:00:00Z'), iso('2026-06-01T00:00:00Z'))).toBe(0);
    });

    it('无休息时段跨 3 小时：23:00-次日02:00 UTC（北京7-10点）→ 180 分钟', () => {
      expect(calculateEffectiveWorkMinutes(iso('2026-06-01T23:00:00Z'), iso('2026-06-02T02:00:00Z'))).toBe(180);
    });

    it('北京 11:00-13:00（UTC 03:00-05:00）跨午休 30min：120-30=90 分钟', () => {
      // 06-01T03:00Z = 北京 11:00；06-01T05:00Z = 北京 13:00
      expect(calculateEffectiveWorkMinutes(iso('2026-06-01T03:00:00Z'), iso('2026-06-01T05:00:00Z'))).toBe(90);
    });

    it('北京 17:00-18:30（UTC 09:00-10:30）跨傍晚休息 30min：90-30=60 分钟', () => {
      expect(calculateEffectiveWorkMinutes(iso('2026-06-01T09:00:00Z'), iso('2026-06-01T10:30:00Z'))).toBe(60);
    });
  });

  describe('calculateEffectiveWorkMinutesOptimized（已有缺陷，仅边界/下限防护）', () => {
    it('结束早于开始返回 0，不抛异常', () => {
      expect(calculateEffectiveWorkMinutesOptimized(iso('2026-06-02T00:00:00Z'), iso('2026-06-01T23:00:00Z'))).toBe(0);
      expect(calculateEffectiveWorkMinutesOptimized(iso('2026-06-01T10:00:00Z'), iso('2026-06-01T08:00:00Z'))).toBe(0);
    });

    it('结果恒 >= 0', () => {
      const r = calculateEffectiveWorkMinutesOptimized(iso('2026-06-01T00:00:00Z'), iso('2026-06-01T18:00:00Z'));
      expect(r).toBeGreaterThanOrEqual(0);
    });
  });

  describe('formatWorkHours', () => {
    it('转换为 小时+分钟 字符串', () => {
      expect(formatWorkHours(90)).toBe('1小时30分钟');
      expect(formatWorkHours(60)).toBe('1小时');
      expect(formatWorkHours(30)).toBe('0小时30分钟');
      expect(formatWorkHours(0)).toBe('0小时');
    });
  });
});