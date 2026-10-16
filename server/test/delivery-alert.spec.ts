import {
  classifyDeliveryAlerts,
  MATERIAL_ALERT_DAYS,
  ORDER_ALERT_DAYS,
} from '../src/notification/notification.service';

// 交期预警规则测试
// 规则1: 物料5天未到位  → 企业微信通知
// 规则2: 订单3天未完成  → 企业微信通知
describe('订单交期预警逻辑', () => {
  const NOW = new Date('2026-10-16T00:00:00+08:00').getTime();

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
  });

  it('物料满5天未到位 → 进入物料预警', () => {
    const order = makeOrder({
      created_at: new Date(NOW - 5 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(1);
    expect(material[0].alert_type).toBe('material');
    expect(material[0].order_no).toBe('TW-TEST-001');
    expect(material[0].days).toBe('5天');
    // 未完成订单同时进入订单预警
    expect(orderList).toHaveLength(1);
  });

  it('物料未满5天 → 不进入物料预警', () => {
    const order = makeOrder({
      created_at: new Date(NOW - 4 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { material } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(0);
  });

  it('物料已到位(arrived) → 满5天也不进入物料预警', () => {
    const order = makeOrder({
      material_status: 'arrived',
      created_at: new Date(NOW - 10 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { material } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(0);
  });

  it('订单满3天未完成 → 进入订单预警（状态非 completed/cancelled）', () => {
    const order = makeOrder({
      status: 'producing',
      created_at: new Date(NOW - 3 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(orderList).toHaveLength(1);
    expect(orderList[0].alert_type).toBe('order');
    expect(orderList[0].days).toBe('3天');
    // 3天未达5天阈值，不触发物料预警（与规则1解耦）
    expect(material).toHaveLength(0);
  });

  it('订单未满3天 → 不进入订单预警', () => {
    const order = makeOrder({
      created_at: new Date(NOW - 2 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(orderList).toHaveLength(0);
  });

  it('已完成 / 已取消订单不进入订单预警', () => {
    const completed = makeOrder({
      status: 'completed',
      created_at: new Date(NOW - 20 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const cancelled = makeOrder({
      id: 2,
      order_no: 'TW-TEST-002',
      status: 'cancelled',
      created_at: new Date(NOW - 20 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { order: orderList } = classifyDeliveryAlerts([completed, cancelled], NOW);
    // 两个订单 material_status 都为 pending_arrival，仍会进物料预警，但不会进订单预警
    expect(orderList).toHaveLength(0);
  });

  it('已通知记录的订单在预警结果中标记 alerted=true', () => {
    const order = makeOrder({
      created_at: new Date(NOW - 10 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const alerted = new Map<string, Set<number>>([
      ['material', new Set([1])],
      ['order', new Set([1])],
    ]);
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW, alerted);
    expect(material[0].alerted).toBe(true);
    expect(orderList[0].alerted).toBe(true);
  });

  it('无 created_at 的订单被忽略，不产生预警', () => {
    const order = makeOrder({ created_at: null });
    const { material, order: orderList } = classifyDeliveryAlerts([order], NOW);
    expect(material).toHaveLength(0);
    expect(orderList).toHaveLength(0);
  });
});