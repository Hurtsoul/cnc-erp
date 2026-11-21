import {
  classifyDeliveryAlerts,
  MATERIAL_ALERT_DAYS,
  ORDER_ALERT_DAYS,
  ORDER_DEADLINE_WARN_DAYS,
} from '../src/notification/notification.service';

// 交期预警规则测试
// 规则1: 物料5天未到位  → 企业微信通知
// 规则2: 订单交期预警  → 逾期 / 交期临近（3天内） / 无交期且下单满3天未完成
describe('订单交期预警逻辑', () => {
  const NOW = new Date('2026-10-16T00:00:00+08:00').getTime();
  const dayAgo = (n: number) => new Date(NOW - n * 24 * 60 * 60 * 1000).toISOString();
  // 以北京时间为基准的「今天 + n 天」日期串（NOW 为北京时间 0 点，需先 +8h 再取 UTC 日期）
  const dayFromNow = (n: number) =>
    new Date(NOW + n * 24 * 60 * 60 * 1000 + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // 造一个订单
  const makeOrder = (overrides: any = {}) => ({
    id: 1,
    order_no: 'TW-TEST-001',
    customer_name: '测试客户',
    product_name: '测试产品',
    part_number: 'P-001',
    priority: 2,
    status: 'pending',
    material_status: 'pending_arrival',
    created_at: new Date(NOW).toISOString(),
    deadline: '2026-11-01',
    tracking_no: 'MT-001',
    ...overrides,
  });

  it('导出预警阈值常量（5天 / 3天）', () => {
    expect(MATERIAL_ALERT_DAYS).toBe(5);
    expect(ORDER_ALERT_DAYS).toBe(3);
    expect(ORDER_DEADLINE_WARN_DAYS).toBe(3);
  });

  it('物料满5天未到位 → 进入物料预警', () => {
    const order = makeOrder({ created_at: dayAgo(5) });
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(1);
    expect(material[0].alert_type).toBe('material');
    expect(material[0].order_no).toBe('TW-TEST-001');
    expect(material[0].days).toBe('5天');
    // 未完成订单同时进入订单预警
    expect(orderList).toHaveLength(1);
  });

  it('物料未满5天 → 不进入物料预警', () => {
    const order = makeOrder({ created_at: dayAgo(4) });
    const { material } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(0);
  });

  it('物料已到位(arrived) → 满5天也不进入物料预警', () => {
    const order = makeOrder({ material_status: 'arrived', created_at: dayAgo(10) });
    const { material } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(0);
  });

  it('订单满3天未完成 → 进入订单预警（状态非 completed/cancelled）', () => {
    const order = makeOrder({ status: 'producing', created_at: dayAgo(3) });
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(orderList).toHaveLength(1);
    expect(orderList[0].alert_type).toBe('order');
    expect(orderList[0].days).toBe('3天');
    expect(orderList[0].reason).toBe('stale');
    // 3天未达5天阈值，不触发物料预警（与规则1解耦）
    expect(material).toHaveLength(0);
  });

  it('订单未满3天且交期还远 → 不进入订单预警', () => {
    const order = makeOrder({ created_at: dayAgo(2) });
    const { order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(orderList).toHaveLength(0);
  });

  it('当天新建、交期已逾期 → 立即进入订单预警（网页新增订单也能读到）', () => {
    const order = makeOrder({
      created_at: new Date(NOW).toISOString(),
      deadline: dayFromNow(-2),
    });
    const { order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(orderList).toHaveLength(1);
    expect(orderList[0].reason).toBe('overdue');
    expect(orderList[0].remain_days).toBe(-2);
    expect(orderList[0].days).toBe('逾期 2 天');
  });

  it('当天新建、交期在 3 天内 → 进入订单预警（due_soon）', () => {
    const [d0, d1, d3, d4] = [0, 1, 3, 4].map((n) =>
      makeOrder({ id: 10 + n, order_no: `TW-D-${n}`, deadline: dayFromNow(n) }),
    );
    const { order: orderList } = classifyDeliveryAlerts([d0, d1, d3, d4], NOW);
    expect(orderList.map((o) => o.order_no)).toEqual(['TW-D-0', 'TW-D-1', 'TW-D-3']);
    expect(orderList[0].days).toBe('今日到期');
    expect(orderList[1].days).toBe('剩 1 天');
    expect(orderList[2].days).toBe('剩 3 天');
    expect(orderList.every((o) => o.reason === 'due_soon')).toBe(true);
  });

  it('已完成 / 已取消订单不进入订单预警（即使已逾期）', () => {
    const completed = makeOrder({
      status: 'completed',
      created_at: dayAgo(20),
      deadline: dayFromNow(-5),
    });
    const cancelled = makeOrder({
      id: 2,
      order_no: 'TW-TEST-002',
      status: 'cancelled',
      created_at: dayAgo(20),
      deadline: dayFromNow(-5),
    });
    const { order: orderList } = classifyDeliveryAlerts([completed, cancelled], NOW);
    expect(orderList).toHaveLength(0);
  });

  it('未完成的逾期订单排在交期临近与长期未完成之前', () => {
    const overdue = makeOrder({ id: 1, order_no: 'TW-X-OVERDUE', deadline: dayFromNow(-3) });
    const soon = makeOrder({ id: 2, order_no: 'TW-X-SOON', deadline: dayFromNow(1) });
    const stale = makeOrder({ id: 3, order_no: 'TW-X-STALE', created_at: dayAgo(9) });
    const { order: orderList } = classifyDeliveryAlerts([stale, soon, overdue], NOW);
    expect(orderList.map((o) => o.order_no)).toEqual(['TW-X-OVERDUE', 'TW-X-SOON', 'TW-X-STALE']);
  });

  it('已通知记录的订单在预警结果中标记 alerted=true', () => {
    const order = makeOrder({ created_at: dayAgo(10) });
    const alerted = new Map<string, Set<number>>([
      ['material', new Set([1])],
      ['order', new Set([1])],
    ]);
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW, alerted);
    expect(material[0].alerted).toBe(true);
    expect(orderList[0].alerted).toBe(true);
  });

  it('既无创建时间也无交期的订单被忽略，不产生预警', () => {
    const order = makeOrder({ created_at: null, deadline: null });
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(0);
    expect(orderList).toHaveLength(0);
  });
});
