import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { OperationLogService, type OperatorContext } from '../operation-log/operation-log.service';
import { TraceService } from '../trace/trace.service';
import { TraceFlowService } from '../trace/trace-flow.service';
import * as xlsx from 'xlsx';

// 将时间整理为北京时间 YYYY-MM-DD（固定 Asia/Shanghai，不受服务器/浏览器时区影响）
export function formatServerDate(value?: string | Date | null): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const map: Record<string, string> = {};
  parts.forEach((p) => (map[p.type] = p.value));
  return `${map.year}-${map.month}-${map.day}`;
}

// Excel日期序列号转换函数
export function excelSerialToDate(serial: number | string): string | null {
  if (!serial) return null;
  
  // 首次调用时检测服务器时区（运行期为准），仅取一次
  const pad2 = (n: number) => String(n).padStart(2, '0');

  // 如果已经是字符串格式的日期，直接返回
  const str = String(serial);
  if (str.includes('-') || str.includes('/') || str.includes('T')) {
    // 尝试解析日期字符串
    try {
      const date = new Date(str);
      if (!isNaN(date.getTime())) {
        // 采用本地（北京时间）日期，避免 toISOString 的 UTC 偏差一天
        return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
      }
    } catch {
      return null;
    }
  }
  
  // 处理Excel日期序列号
  const num = parseFloat(str);
  if (isNaN(num) || num <= 0) return null;
  
  // Excel日期从1899年12月30日开始（序列号1 = 1900年1月1日，但有闰年bug）
  // 正确的转换公式
  const excelEpoch = new Date(1899, 11, 30); // 1899年12月30日
  const date = new Date(excelEpoch.getTime() + num * 24 * 60 * 60 * 1000);
  
  // 采用本地（北京时间）日期，避免 toISOString 的 UTC 偏差一天
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// 工序ID转换函数（如"1,2"转为"1序","2序"）
function convertProcessIds(processesStr: string): string[] {
  if (!processesStr) return [];
  
  const parts = processesStr.split(/[,，、;；]/).map(p => p.trim()).filter(p => p);
  
  return parts.map(part => {
    // 如果是纯数字（工序序号），转换为"X序"格式
    if (/^\d+$/.test(part)) {
      return `${part}序`;
    }
    // 否则直接返回（如"车削"、"铣削"等）
    return part;
  });
}

@Injectable()
export class OrderService {
  constructor(
    private readonly operationLog: OperationLogService,
    private readonly traceService: TraceService,
    private readonly traceFlow: TraceFlowService,
  ) {}

  // 生成物料跟踪码 MT-YYYYMMDD-XXXX
  private generateTrackingNo(): string {
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
    return `MT-${dateStr}-${random}`;
  }

  // 物料到料确认，生成跟踪码
  async confirmArrival(orderId: number) {
    const client = getSupabaseClient();
    
    // 检查订单是否存在
    const { data: order, error: orderError } = await client
      .from('orders')
      .select('id, order_no, tracking_no, material_status')
      .eq('id', orderId)
      .single();

    if (orderError || !order) {
      throw new Error('订单不存在');
    }

    // 如果已有跟踪码，直接返回
    if (order.tracking_no) {
      return {
        code: 200,
        msg: 'success',
        data: { tracking_no: order.tracking_no, material_status: order.material_status }
      };
    }

    // 生成唯一跟踪码
    let trackingNo = this.generateTrackingNo();
    let isUnique = false;
    let attempts = 0;
    
    while (!isUnique && attempts < 10) {
      const { data: existing } = await client
        .from('orders')
        .select('id')
        .eq('tracking_no', trackingNo)
        .single();
      
      if (!existing) {
        isUnique = true;
      } else {
        trackingNo = this.generateTrackingNo();
        attempts++;
      }
    }

    // 更新订单
    const { data, error } = await client
      .from('orders')
      .update({
        tracking_no: trackingNo,
        material_status: 'arrived',
        arrival_date: new Date().toISOString().split('T')[0],
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .select()
      .single();

    if (error) {
      throw new Error(`更新订单失败: ${error.message}`);
    }

    // 同时写入 material_tracking_codes 表
    await client.from('material_tracking_codes').insert({
      tracking_no: trackingNo,
      order_id: orderId,
      entity_type: 'ORDER',
      status: 'ARRIVED',
      arrived_at: new Date().toISOString(),
    });

    return {
      code: 200,
      msg: 'success',
      data: { tracking_no: trackingNo, material_status: 'arrived', order: data }
    };
  }

  // 通过跟踪码查询订单及工序状态
  async getOrderByTrackingNo(trackingNo: string) {
    const client = getSupabaseClient();
    
    // 查询订单
    const { data: order, error } = await client
      .from('orders')
      .select('*')
      .eq('tracking_no', trackingNo)
      .single();

    if (error || !order) {
      return {
        code: 404,
        msg: '跟踪码不存在或订单未找到',
        data: null
      };
    }

    // 查询工序
    const { data: processes } = await client
      .from('order_processes')
      .select('*')
      .eq('order_id', order.id)
      .order('sequence', { ascending: true });

    // 查询报工记录
    const processIds = (processes || []).map(p => p.id);
    let reports: any[] = [];
    if (processIds.length > 0) {
      const { data: reportsData } = await client
        .from('process_reports')
        .select('*')
        .in('process_id', processIds)
        .order('reported_at', { ascending: false });
      reports = reportsData || [];
    }

    return {
      code: 200,
      msg: 'success',
      data: {
        order,
        processes: processes || [],
        reports,
        tracking: {
          tracking_no: order.tracking_no,
          material_status: order.material_status,
          current_process: this.getCurrentProcess(processes || []),
        }
      }
    };
  }

  // 扫码回填：根据设备生产记录反查明细，用于扫码后直接生成订单明细预填
  async getRecordForOrder(recordId: number) {
    const client = getSupabaseClient();
    if (!recordId || isNaN(recordId)) {
      return { code: 400, msg: '记录ID无效', data: null };
    }
    const { data: rec, error } = await client
      .from('employee_machines')
      .select('*')
      .eq('id', recordId)
      .single();

    if (error || !rec) {
      return { code: 404, msg: '生产记录不存在', data: null };
    }

    // 机台号
    let machineNo = '';
    if (rec.machine_id) {
      const { data: mc } = await client
        .from('cnc_machines')
        .select('machine_no, name')
        .eq('id', rec.machine_id)
        .single();
      machineNo = mc?.machine_no || mc?.name || '';
    }

    // 操作员
    let operatorName = '';
    let operatorNo = '';
    if (rec.employee_id) {
      const { data: emp } = await client
        .from('employees')
        .select('name, employee_no')
        .eq('id', rec.employee_id)
        .single();
      operatorName = emp?.name || '';
      operatorNo = emp?.employee_no || '';
    }

    const cavity = rec.cavity_count && rec.cavity_count > 0 ? rec.cavity_count : 1;
    const output = rec.output_quantity || 0;

    return {
      code: 200,
      msg: 'success',
      data: {
        record_id: rec.id,
        machine_no: machineNo,
        part_number: rec.part_number || '',
        process_name: rec.process_name || '',
        operator_name: operatorName,
        operator_no: operatorNo,
        output_quantity: output,
        cavity_count: rec.cavity_count || 1,
        quantity_total: Math.round(output * cavity), // 总件数 = 当班产量 × 一模出几个
        setup_time: rec.setup_time || 0,
        production_time: rec.production_time || 0,
        start_time: rec.start_time || null,
        end_time: rec.end_time || null,
        status: rec.status || '',
        date: rec.date || null,
      },
    };
  }

  // 获取当前工序
  private getCurrentProcess(processes: any[]): string {
    const producing = processes.find(p => p.status === 'producing');
    if (producing) return producing.process_name;
    
    const pending = processes.find(p => p.status === 'pending');
    if (pending) return pending.process_name;
    
    return '已完成';
  }

  /** 领取订单：领取人一律取自登录账号 */
  /** 读取订单接取名单（多人协作），按接取时间升序 */
  private async loadClaimers(orderId: number) {
    const client = getSupabaseClient();
    const { data } = await client
      .from('order_claimers')
      .select('employee_id, employee_name, claimed_at')
      .eq('order_id', orderId)
      .order('claimed_at', { ascending: true });
    return ((data || []) as any[]).map((r) => ({
      employeeId: Number(r.employee_id),
      employeeName: r.employee_name || '',
      claimedAt: r.claimed_at,
    }));
  }

  /** 兼容旧报表：把最早接取的人写回 orders.claimed_by_*（主接单人），没人则清空 */
  private async syncPrimaryClaimer(
    orderId: number,
    claimers: { employeeId: number; employeeName: string; claimedAt: string }[],
  ) {
    const client = getSupabaseClient();
    const primary = claimers[0] || null;
    await client
      .from('orders')
      .update({
        claimed_by_id: primary ? primary.employeeId : null,
        claimed_by_name: primary ? primary.employeeName : null,
        claimed_at: primary ? primary.claimedAt : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);
  }

  /** 给订单批量挂上接取名单（列表/详情共用） */
  private async attachClaimers(orders: any[]) {
    if (!orders.length) return orders;
    const client = getSupabaseClient();
    const ids = orders.map((o) => Number(o.id)).filter((v) => !Number.isNaN(v));
    const { data } = await client
      .from('order_claimers')
      .select('order_id, employee_id, employee_name, claimed_at')
      .in('order_id', ids)
      .order('claimed_at', { ascending: true });
    const map = new Map<number, { employeeId: number; employeeName: string; claimedAt: string }[]>();
    ((data || []) as any[]).forEach((r) => {
      const key = Number(r.order_id);
      const list = map.get(key) || [];
      list.push({ employeeId: Number(r.employee_id), employeeName: r.employee_name || '', claimedAt: r.claimed_at });
      map.set(key, list);
    });
    return orders.map((o) => {
      const claimers = map.get(Number(o.id)) || [];
      return {
        ...o,
        claimers,
        claimer_ids: claimers.map((c) => c.employeeId),
        claimer_names: claimers.map((c) => c.employeeName),
      };
    });
  }

  /**
   * 接取订单（多人协作）：同一员工同一订单只记一次，不影响其他接取人。
   * orders.claimed_by_* 保留最早的接取人作为主接单人，兼容旧报表。
   */
  async claimOrder(orderId: number, operator: OperatorContext) {
    const client = getSupabaseClient();
    const { data: order, error: readError } = await client
      .from('orders')
      .select('id, order_no, status, claimed_by_id, claimed_by_name')
      .eq('id', orderId)
      .maybeSingle();

    if (readError) throw new Error(readError.message);
    if (!order) throw new Error('订单不存在');

    const current = order as any;
    if (!operator?.id) throw new Error('请先登录后再接取订单');
    if (['completed', 'shipped', 'cancelled'].includes(String(current.status))) {
      throw new Error('订单已完工，无需再接取');
    }

    const before = await this.loadClaimers(orderId);
    if (before.some((c) => c.employeeId === Number(operator.id))) {
      return {
        code: 200,
        msg: `你已在接取名单中（共 ${before.length} 人协作）`,
        data: { order: current, claimers: before },
      };
    }

    const now = new Date().toISOString();
    const { error: insertError } = await client.from('order_claimers').insert({
      order_id: orderId,
      employee_id: Number(operator.id),
      employee_name: operator.name || `员工${operator.id}`,
      claimed_at: now,
    });

    if (insertError) {
      // 并发重复提交：唯一键冲突视为已接取，不报错
      if (String((insertError as any).code) === '23505') {
        const dup = await this.loadClaimers(orderId);
        return { code: 200, msg: '你已在接取名单中', data: { order: current, claimers: dup } };
      }
      throw new Error(insertError.message);
    }

    const after = await this.loadClaimers(orderId);
    await this.syncPrimaryClaimer(orderId, after);

    // 还没进入生产的单，接取后推进为“已排产”
    if (['pending', 'review'].includes(String(current.status))) {
      await client
        .from('orders')
        .update({ status: 'scheduled', updated_at: now })
        .eq('id', orderId);
    }

    await this.operationLog.log(
      {
        entity_type: 'order',
        entity_id: orderId,
        entity_no: current.order_no,
        action: 'claim',
        summary: `${operator.name} 接取了订单 ${current.order_no}（当前共 ${after.length} 人协作）`,
        field_changes: {
          接取人: {
            before: before.map((c) => c.employeeName).join('、') || null,
            after: after.map((c) => c.employeeName).join('、'),
          },
        },
      },
      operator,
    );

    // 接单即保证有 TRC 追踪码，并把订单主追踪码统一到 TRC 口径
    try {
      await this.traceService.ensureForOrder(orderId);
    } catch (e) {
      console.warn('[接取订单] 追踪码补齐失败（不影响接取）', e);
    }

    const { data: fresh } = await client.from('orders').select('*').eq('id', orderId).maybeSingle();
    const claimers = await this.loadClaimers(orderId);
    return {
      code: 200,
      msg: after.length > 1 ? `接取成功，当前共 ${after.length} 人协作` : '接取成功',
      data: {
        ...(fresh || {}),
        claimers,
        claimer_ids: claimers.map((c) => c.employeeId),
        claimer_names: claimers.map((c) => c.employeeName),
      },
    };
  }

  /**
   * 订单结单（车间动态平衡场景）
   * - 允许工序未全部完成 / 首件未确认 / 外协未闭环 / 账面未到料时直接结单；
   * - 这些情况以「确认项」返回（ConfirmRequiredError → 前端 409），用户点确认（force）后继续；
   * - 结单会：更新订单状态为完成、写追踪码快照、写状态日志、清理交期/物料预警、写操作日志。
   */
  async closeOrder(
    orderId: number,
    body: { quantity?: number; note?: string; force?: boolean },
    operator: OperatorContext,
  ) {
    const client = getSupabaseClient();
    const { data: order } = await client.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (!order) throw new Error('订单不存在，可能已被删除');
    const status = String(order.status || '');
    if (['cancelled', 'paid', 'invoiced'].includes(status)) throw new Error('订单已作废/已结账，不能再结单');
    if (status === 'completed') throw new Error('这张单已经结过单了，无需重复操作');

    const note = String(body?.note || '').trim();
    const force = Boolean(body?.force);

    // 优先走追踪码入库结单（有追踪码时可同时补入库数量、写流转记录）
    const rows = await this.traceService.ensureForOrder(orderId);
    const main = (rows || [])[0];
    if (main?.code) {
      const result = await this.traceFlow.stockIn(
        String(main.code),
        { quantity: Number(body?.quantity) || 0, note, force, closeOrder: true },
        operator,
      );
      return { code: 200, msg: result.msg, data: result.data };
    }

    // 兜底：没有追踪码的极老单据，直接置为完成并留痕
    const quantity = Number(body?.quantity) || Number(order.completed_quantity) || Number(order.quantity) || 0;
    const now = new Date().toISOString();
    await client
      .from('orders')
      .update({
        status: 'completed',
        completed_quantity: quantity,
        updated_at: now,
        ...(order.ship_date ? {} : { ship_date: formatServerDate(now) }),
      })
      .eq('id', orderId);

    try {
      await client.from('status_logs').insert({
        order_id: orderId,
        from_status: order.status,
        to_status: 'completed',
        operator: operator?.name || '系统',
        note: `结单（${quantity} 件${note ? `，原因：${note}` : ''}）`,
      });
    } catch (err: any) {
      console.warn(`状态日志写入失败：${err?.message}`);
    }
    try {
      await client.from('order_alert_records').delete().eq('order_id', orderId);
    } catch (err: any) {
      console.warn(`清理预警记录失败：${err?.message}`);
    }

    await this.operationLog.log(
      {
        entity_type: 'order',
        entity_id: orderId,
        entity_no: order.order_no || String(orderId),
        action: 'close',
        summary: `订单结单｜数量 ${quantity}｜状态 ${order.status} → completed${note ? `｜原因/备注：${note}` : ''}`,
        field_changes: { status: { before: order.status, after: 'completed' } },
      },
      operator,
    );

    return {
      code: 200,
      msg: `已结单：数量 ${quantity} 件`,
      data: { orderStatus: 'completed', fullyStocked: true, closed: true, blockers: force ? [] : [] },
    };
  }

  /** 退出接取：默认只退出本人记录；管理员可指定 employee_id 移除他人 */
  async releaseOrder(orderId: number, operator: OperatorContext, payload?: { employee_id?: number }) {
    const client = getSupabaseClient();
    const { data: order, error: readError } = await client
      .from('orders')
      .select('id, order_no, claimed_by_id, claimed_by_name')
      .eq('id', orderId)
      .maybeSingle();

    if (readError) throw new Error(readError.message);
    if (!order) throw new Error('订单不存在');

    const current = order as any;
    const targetId = Number(payload?.employee_id || operator?.id);
    const isAdmin = operator?.role === 'admin';
    if (targetId !== Number(operator?.id) && !isAdmin) {
      throw new Error('只能退出自己的接取记录');
    }

    const before = await this.loadClaimers(orderId);
    const mine = before.find((c) => c.employeeId === targetId);
    if (!mine) {
      return { code: 200, msg: '不在接取名单中', data: { order: current, claimers: before } };
    }

    const { error } = await client
      .from('order_claimers')
      .delete()
      .eq('order_id', orderId)
      .eq('employee_id', targetId);
    if (error) throw new Error(error.message);

    const after = await this.loadClaimers(orderId);
    await this.syncPrimaryClaimer(orderId, after);

    await this.operationLog.log(
      {
        entity_type: 'order',
        entity_id: orderId,
        entity_no: current.order_no,
        action: 'release',
        summary: `${mine.employeeName || operator.name} 退出了订单 ${current.order_no} 的接取`,
        field_changes: {
          接取人: {
            before: before.map((c) => c.employeeName).join('、'),
            after: after.map((c) => c.employeeName).join('、') || null,
          },
        },
      },
      operator,
    );

    return {
      code: 200,
      msg: after.length ? `已退出，仍由 ${after.map((c) => c.employeeName).join('、')} 负责` : '已退出接取，订单重新可接取',
      data: { order: current, claimers: after },
    };
  }

  /**
   * 转交：把自己在名单里的那一条交给目标同事（其他人不受影响）。
   * 目标若已在名单中，则本人直接退出，等于把份额交接给目标。
   */
  async transferOrder(
    orderId: number,
    payload: { employee_id?: number; employee_name?: string },
    operator: OperatorContext,
  ) {
    const client = getSupabaseClient();
    const { data: order, error: readError } = await client
      .from('orders')
      .select('id, order_no, claimed_by_id, claimed_by_name')
      .eq('id', orderId)
      .maybeSingle();

    if (readError) throw new Error(readError.message);
    if (!order) throw new Error('订单不存在');
    const current = order as any;

    let target: { id: number; name: string } | null = null;
    if (payload?.employee_id) {
      const { data: emp } = await client
        .from('employees')
        .select('id, name')
        .eq('id', payload.employee_id)
        .maybeSingle();
      if (!emp) throw new Error('接收人不存在');
      target = { id: Number((emp as any).id), name: String((emp as any).name || '') };
    } else if (payload?.employee_name) {
      const keyword = String(payload.employee_name).trim();
      if (!keyword) throw new Error('请输入接收人姓名');
      const { data: empList } = await client
        .from('employees')
        .select('id, name')
        .ilike('name', `%${keyword}%`)
        .limit(1);
      const emp = ((empList || []) as any[])[0];
      if (!emp) throw new Error('没找到该接收人，请检查姓名');
      target = { id: Number(emp.id), name: String(emp.name || '') };
    }
    if (!target) throw new Error('请选择接收人');
    if (target.id === Number(operator?.id)) throw new Error('不能转交给自己');

    const before = await this.loadClaimers(orderId);
    const mine = before.find((c) => c.employeeId === Number(operator?.id));
    const isAdmin = operator?.role === 'admin';
    if (!mine && !isAdmin) throw new Error('你不在该订单的接取名单中，无法转交');

    const exists = before.find((c) => c.employeeId === target!.id);
    if (exists && !mine) throw new Error(`${target.name} 已在接取名单中`);

    const now = new Date().toISOString();
    if (mine && exists) {
      await client.from('order_claimers').delete().eq('order_id', orderId).eq('employee_id', mine.employeeId);
    } else if (mine) {
      const { error } = await client
        .from('order_claimers')
        .update({ employee_id: target.id, employee_name: target.name, claimed_at: now })
        .eq('order_id', orderId)
        .eq('employee_id', mine.employeeId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await client.from('order_claimers').insert({
        order_id: orderId,
        employee_id: target.id,
        employee_name: target.name,
        claimed_at: now,
      });
      if (error) throw new Error(error.message);
    }

    const after = await this.loadClaimers(orderId);
    await this.syncPrimaryClaimer(orderId, after);

    await this.operationLog.log(
      {
        entity_type: 'order',
        entity_id: orderId,
        entity_no: current.order_no,
        action: 'transfer',
        summary: `${operator.name} 把订单 ${current.order_no} 的接取转交给 ${target.name}`,
        field_changes: {
          接取人: {
            before: before.map((c) => c.employeeName).join('、') || null,
            after: after.map((c) => c.employeeName).join('、'),
          },
        },
      },
      operator,
    );

    const { data: fresh } = await client.from('orders').select('*').eq('id', orderId).maybeSingle();
    return {
      code: 200,
      msg: `已转交给 ${target.name}`,
      data: {
        ...(fresh || {}),
        claimers: after,
        claimer_ids: after.map((c) => c.employeeId),
        claimer_names: after.map((c) => c.employeeName),
      },
    };
  }

  /** 来料入库对账：对比应到/实到，记录差异说明，同步到料状态与追踪码，解除待料预警 */
  async reconcileMaterial(
    orderId: number,
    payload: {
      expected_quantity?: number | string;
      received_quantity?: number | string;
      diff_quantity?: number | string;
      note?: string;
    },
    operator: OperatorContext,
  ) {
    const client = getSupabaseClient();
    const { data: order, error: readError } = await client
      .from('orders')
      .select('id, order_no, quantity, material_status, arrival_date, material_received_quantity, material_expected_quantity')
      .eq('id', orderId)
      .maybeSingle();

    if (readError) throw new Error(readError.message);
    if (!order) throw new Error('订单不存在');

    const row = order as any;
    const toNum = (v: any, fallback = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    const expected = toNum(payload?.expected_quantity, toNum(row.material_expected_quantity, toNum(row.quantity)));
    const received = toNum(payload?.received_quantity, 0);
    const diff =
      payload?.diff_quantity === undefined || payload?.diff_quantity === null || payload?.diff_quantity === ''
        ? expected - received
        : toNum(payload.diff_quantity, expected - received);
    const note = String(payload?.note || '').trim();

    if (received <= 0) throw new Error('本次实点到货数必须大于 0');
    if (expected <= 0) throw new Error('应到数量必须大于 0');
    if (Math.abs(diff) > 0.0001 && !note) throw new Error('实到数量与应到数量不一致，请填写对账说明（如短少/破损原因）');

    const now = new Date().toISOString();
    const today = formatServerDate(new Date());

    const { data, error } = await client
      .from('orders')
      .update({
        material_status: 'arrived',
        arrival_date: row.arrival_date || today,
        material_expected_quantity: expected,
        material_received_quantity: received,
        material_diff_quantity: diff,
        material_reconcile_note: note || null,
        material_reconciled_by: operator.name,
        material_reconciled_at: now,
        updated_at: now,
      })
      .eq('id', orderId)
      .select()
      .single();

    if (error) throw new Error(error.message);

    // 追踪码同步：来料对账完成后批次进入可开工状态
    try {
      await client
        .from('trace_codes')
        .update({
          status: 'arrived',
          stage: diff > 0 ? `来料对账完成（实到 ${received}/${expected}，短少 ${diff}）` : `来料对账完成（实到 ${received}）`,
          last_action_at: now,
          updated_at: now,
        })
        .eq('order_id', orderId)
        .in('status', ['created', 'pending', 'pending_arrival']);

      const { data: traceRows } = await client
        .from('trace_codes')
        .select('code')
        .eq('order_id', orderId)
        .limit(1);
      const traceCode = ((traceRows || []) as any[])[0]?.code || String((data as any)?.order_no || row.order_no);

      await client.from('trace_flow_events').insert({
        trace_code: String(traceCode),
        order_id: orderId,
        action: 'material_reconcile',
        action_label: '来料对账',
        quantity_ok: received,
        quantity_ng: diff > 0 ? diff : 0,
        reason_note: note || null,
        operator_id: operator.id ?? null,
        operator_name: operator.name,
        payload: { expected, received, diff } as any,
      });
    } catch (syncError) {
      console.warn('[来料对账] 追踪码同步失败:', syncError);
    }

    // 解除待料预警（已到料后不再提醒）
    try {
      await client.from('order_alert_records').delete().eq('order_id', orderId);
    } catch {
      // 预警表异常不影响对账结果
    }

    await this.operationLog.log(
      {
        entity_type: 'order',
        entity_id: orderId,
        entity_no: row.order_no,
        action: 'material_reconcile',
        summary:
          diff > 0
            ? `来料对账：应到 ${expected}，实到 ${received}，短少 ${diff}${note ? `（${note}）` : ''}`
            : diff < 0
              ? `来料对账：应到 ${expected}，实到 ${received}，超收 ${Math.abs(diff)}${note ? `（${note}）` : ''}`
              : `来料对账：应到 ${expected}，实到 ${received}，数量一致`,
        field_changes: {
          物料状态: { before: row.material_status || 'pending_arrival', after: 'arrived' },
          应到数量: { before: null, after: expected },
          实到数量: { before: null, after: received },
          差异数量: { before: null, after: diff },
          对账说明: { before: null, after: note || null },
        },
      },
      operator,
    );

    return {
      code: 200,
      msg: diff === 0 ? '来料对账完成，数量一致' : `来料对账完成，差异 ${diff} 已记录`,
      data: { order: data, expected, received, diff },
    };
  }

  async getOrders(status?: string) {
    const client = getSupabaseClient();
    
    let query = client
      .from('orders')
      .select('*')
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false });

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`查询订单失败: ${error.message}`);
    }

    // 为每个订单加载工序（供前端计算进度/显示已完成工序）
    const orders = (data || []) as any[];
    const detailedOrders: any[] = [];
    for (const order of orders) {
      const { data: processes } = await client
        .from('order_processes')
        .select('*')
        .eq('order_id', order.id)
        .order('sequence', { ascending: true });
      detailedOrders.push({ ...order, processes: processes || [] });
    }

    return {
      code: 200,
      msg: 'success',
      data: await this.attachClaimers(detailedOrders)
    };
  }

  // 搜索订单 - 支持多条件筛选
  async searchOrders(
    keyword?: string,
    partNumber?: string,
    customerName?: string,
    priority?: string,
    status?: string
  ) {
    const client = getSupabaseClient();
    
    let query = client
      .from('orders')
      .select('*')
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100);

    // 关键词搜索（订单号、料号、客户名称、产品名称）
    if (keyword) {
      query = query.or(`order_no.ilike.%${keyword}%,part_number.ilike.%${keyword}%,customer_name.ilike.%${keyword}%,product_name.ilike.%${keyword}%`);
    }

    // 料号筛选
    if (partNumber) {
      query = query.ilike('part_number', `%${partNumber}%`);
    }

    // 客户名称筛选
    if (customerName) {
      query = query.ilike('customer_name', `%${customerName}%`);
    }

    // 优先级筛选
    if (priority) {
      const priorityList = priority.split(',').map(p => parseInt(p.trim())).filter(p => !isNaN(p));
      if (priorityList.length > 0) {
        query = query.in('priority', priorityList);
      }
    }

    // 状态筛选
    if (status) {
      const statusList = status.split(',').map(s => s.trim()).filter(s => s);
      if (statusList.length > 0) {
        query = query.in('status', statusList);
      }
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`搜索订单失败: ${error.message}`);
    }

    // 为每个订单加载工序（供前端计算进度）
    const orders = (data || []) as any[];
    const detailedOrders: any[] = [];
    for (const order of orders) {
      const { data: processes } = await client
        .from('order_processes')
        .select('*')
        .eq('order_id', order.id)
        .order('sequence', { ascending: true });
      detailedOrders.push({ ...order, processes: processes || [] });
    }

    return {
      code: 200,
      msg: 'success',
      data: await this.attachClaimers(detailedOrders)
    };
  }

  async getOrderById(id: number) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('orders')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`查询订单失败: ${error.message}`);
    }
    if (!data) {
      const { HttpException, HttpStatus } = require('@nestjs/common');
      throw new HttpException('订单不存在或已被删除', HttpStatus.NOT_FOUND);
    }

    const [withClaimers] = await this.attachClaimers([data]);
    return {
      code: 200,
      msg: 'success',
      data: withClaimers
    };
  }

  async createOrder(body: {
    order_no: string;
    customer_name: string;
    product_name?: string;
    part_number?: string;
    quantity?: number;
    priority?: number;
    description?: string;
    deadline?: string;
    arrival_date?: string;
    operator_id?: number;
  }) {
    const { HttpException, HttpStatus } = require('@nestjs/common');
    const client = getSupabaseClient();

    // 入参校验（避免 NOT NULL / 类型错误直接抛 500）
    const orderNo = (body.order_no || '').trim();
    const customerName = (body.customer_name || '').trim();
    if (!orderNo) {
      throw new HttpException('请填写订单号', HttpStatus.BAD_REQUEST);
    }
    if (!customerName) {
      throw new HttpException('请填写客户名称', HttpStatus.BAD_REQUEST);
    }

    // 数值字段容错：NaN / null / 负数统一兜底
    const quantity = Number.isFinite(Number(body.quantity)) && Number(body.quantity) > 0
      ? Math.floor(Number(body.quantity))
      : 1;
    const priority = [0, 1, 2, 3].includes(Number(body.priority)) ? Number(body.priority) : 3;
    // 交期 / 到货日期：空串视为未设置(null)，合法日期转成日期，非法值置 null
    const deadline = this.normalizeDate(body.deadline);
    const arrivalDate = this.normalizeDate(body.arrival_date) || new Date().toISOString().split('T')[0];

    const { data, error } = await client
      .from('orders')
      .insert({
        order_no: orderNo,
        customer_name: customerName,
        product_name: body.product_name || '',
        part_number: (body.part_number || '').trim() || null,
        quantity,
        priority,
        description: body.description ?? null,
        deadline,
        arrival_date: arrivalDate,
        status: 'pending'
      })
      .select()
      .single();

    if (error) {
      if (error.message.includes('duplicate key') || error.message.includes('unique constraint')) {
        throw new HttpException('订单号已存在，请使用其他订单号', HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(`创建订单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    await this.writeOrderLog({
      orderId: data.id,
      orderNo: data.order_no,
      action: 'create',
      detail: `新建订单：客户 ${data.customer_name || '-'}；料号 ${data.part_number || '-'}；数量 ${data.quantity ?? '-'}；交期 ${data.deadline || '-'}`,
      operatorId: body.operator_id,
    });

    // 自动生成默认工序
    await this.ensureDefaultProcesses(data.id);

    // 建单即生成追踪码（与导入/接单口径保持一致，失败不影响建单）
    try {
      await this.traceService.ensureForOrder(data.id);
    } catch (e) {
      console.warn('[建单] 追踪码生成失败', e);
    }

    const created = { ...data };
    return {
      code: 200,
      msg: '创建成功',
      data: created
    };
  }

  // 按默认工艺模板为订单生成工序（order_processes）。模板来自 process_templates(is_default=true)
  private async ensureDefaultProcesses(orderId: number): Promise<number> {
    const client = getSupabaseClient();
    // 幂等：已有工序的订单不再生成，避免重复导入/重复调用产生重复工序
    const { count } = await client
      .from('order_processes')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', orderId);
    if ((count || 0) > 0) return 0;

    const { data: templates } = await client
      .from('process_templates')
      .select('process_name, sequence')
      .eq('is_default', true)
      .order('sequence', { ascending: true });

    const rows = (templates || []).map((t: any) => ({
      order_id: orderId,
      process_name: t.process_name,
      sequence: t.sequence,
      status: 'pending',
    }));

    if (rows.length === 0) return 0;
    const { error } = await client.from('order_processes').insert(rows as any);
    if (error) return 0;
    return rows.length;
  }

  /**
   * 批量补默认工序：给「没有任何订单工序」的订单按模板补齐 0~N 工序。
   * 用于历史导入订单（早期导入未生成工序）一次性修复。
   */
  async backfillDefaultProcesses(limit = 500) {
    const client = getSupabaseClient();
    const safeLimit = Math.min(Math.max(Number(limit) || 500, 1), 2000);
    const { data: orders, error } = await client
      .from('orders')
      .select('id')
      .order('id', { ascending: false })
      .limit(safeLimit);
    if (error) {
      const { HttpException, HttpStatus } = require('@nestjs/common');
      throw new HttpException(`查询订单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
    const ids = (orders || []).map((row: any) => Number(row.id)).filter((id) => Number.isFinite(id));
    if (ids.length === 0) {
      return { scanned: 0, missing: 0, filled_orders: 0, filled_processes: 0 };
    }

    const { data: existing } = await client.from('order_processes').select('order_id').in('order_id', ids);
    const hasProcesses = new Set((existing || []).map((row: any) => Number(row.order_id)));
    const targets = ids.filter((id) => !hasProcesses.has(id));

    let filledOrders = 0;
    let filledProcesses = 0;
    for (const orderId of targets) {
      const created = await this.ensureDefaultProcesses(orderId);
      if (created > 0) {
        filledOrders += 1;
        filledProcesses += created;
      }
    }

    return {
      scanned: ids.length,
      missing: targets.length,
      filled_orders: filledOrders,
      filled_processes: filledProcesses,
    };
  }

  // 日期字段容错：空串/null/undefined -> null；合法 YYYY-MM-DD 或 ISO -> 日期字符串；非法 -> 抛错
  private normalizeDate(value: string | null | undefined): string | null {
    if (value === undefined || value === null) return null;
    const v = String(value).trim();
    if (!v) return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) {
      const { HttpException, HttpStatus } = require('@nestjs/common');
      throw new HttpException('日期格式不正确', HttpStatus.BAD_REQUEST);
    }
    return d.toISOString().split('T')[0];
  }

  async updateOrder(
    id: number,
    body: {
      order_no?: string;
      customer_name?: string;
      product_name?: string;
      part_number?: string;
      quantity?: number;
      priority?: number;
      status?: string;
      description?: string;
      deadline?: string;
      arrival_date?: string;
      operator_id?: number;
    }
  ) {
    const { HttpException, HttpStatus } = require('@nestjs/common');
    const client = getSupabaseClient();

    // 先确认订单存在，并抓取更新前快照用于审计比对
    const { data: existing } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, part_number, quantity, priority, status, description, deadline, arrival_date')
      .eq('id', id)
      .maybeSingle();
    if (!existing) {
      throw new HttpException('订单不存在', HttpStatus.NOT_FOUND);
    }

    // 显式白名单 + 类型容错，避免脏值(空串/NaN)写入触发 500
    const updateData: Record<string, unknown> = {};
    if (body.order_no !== undefined) {
      const no = String(body.order_no).trim();
      if (!no) throw new HttpException('订单号不能为空', HttpStatus.BAD_REQUEST);
      updateData.order_no = no;
    }
    if (body.customer_name !== undefined) {
      const name = String(body.customer_name).trim();
      if (!name) throw new HttpException('客户名称不能为空', HttpStatus.BAD_REQUEST);
      updateData.customer_name = name;
    }
    if (body.product_name !== undefined) updateData.product_name = body.product_name;
    if (body.part_number !== undefined) {
      updateData.part_number = String(body.part_number).trim() || null;
    }
    if (body.quantity !== undefined) {
      const q = Number(body.quantity);
      if (!Number.isFinite(q) || q <= 0) throw new HttpException('订单数量必须为大于 0 的整数', HttpStatus.BAD_REQUEST);
      updateData.quantity = Math.floor(q);
    }
    if (body.priority !== undefined) {
      const p = Number(body.priority);
      if (body.priority === null || ![0, 1, 2, 3].includes(p)) {
        throw new HttpException('优先级取值不正确', HttpStatus.BAD_REQUEST);
      }
      updateData.priority = p;
    }
    if (body.status !== undefined) updateData.status = body.status;
    if (body.description !== undefined) updateData.description = body.description;
    if (body.deadline !== undefined) updateData.deadline = this.normalizeDate(body.deadline);
    if (body.arrival_date !== undefined) updateData.arrival_date = this.normalizeDate(body.arrival_date);

    if (Object.keys(updateData).length === 0) {
      throw new HttpException('没有需要更新的字段', HttpStatus.BAD_REQUEST);
    }

    const { data, error } = await client
      .from('orders')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      if (error.message.includes('duplicate key') || error.message.includes('unique constraint')) {
        throw new HttpException('订单号已存在，请使用其他订单号', HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(`更新订单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    // 生成字段级变更明细（仅记录实际发生变化的字段）
    const fieldLabels: Record<string, string> = {
      order_no: '订单号', customer_name: '客户', product_name: '产品',
      part_number: '料号', quantity: '数量', priority: '优先级',
      status: '状态', description: '备注', deadline: '交期', arrival_date: '到货日期',
    };
    const changes: string[] = [];
    Object.keys(updateData).forEach((key) => {
      const label = fieldLabels[key] || key;
      const oldVal = (existing as Record<string, unknown>)[key];
      const newVal = updateData[key];
      const oldStr = oldVal === null || oldVal === undefined || oldVal === '' ? '空' : String(oldVal);
      const newStr = newVal === null || newVal === undefined || newVal === '' ? '空' : String(newVal);
      if (oldStr !== newStr) changes.push(`${label}：${oldStr} → ${newStr}`);
    });

    const isStatusOnly = changes.length > 0 && changes.every((c) => c.startsWith('状态：'));
    await this.writeOrderLog({
      orderId: data.id,
      orderNo: data.order_no,
      action: isStatusOnly ? 'status' : 'update',
      detail: changes.length > 0 ? changes.join('；') : '编辑订单（无字段变化）',
      operatorId: body.operator_id,
    });

    return {
      code: 200,
      msg: '更新成功',
      data
    };
  }

  /**
   * 批量修改订单
   * 支持两种模式：
   * 1. 整体修改：对选中的所有订单统一设置 fields 中的字段
   * 2. 料号替换：将选中的订单中料号等于 old_part_number 的订单批量替换为 new_part_number
   */
  /** 批量新增订单：逐条创建，返回成功数与失败明细 */
  async bulkCreateOrders(rows: Array<Record<string, any>>) {
    const created: any[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || {}
      try {
        const item = await this.createOrder({
          order_no: String(row.order_no || '').trim(),
          customer_name: String(row.customer_name || '').trim(),
          product_name: row.product_name ? String(row.product_name).trim() : undefined,
          part_number: row.part_number ? String(row.part_number).trim() : undefined,
          quantity: row.quantity === undefined || row.quantity === '' ? undefined : Number(row.quantity),
          priority: row.priority === undefined || row.priority === '' ? undefined : Number(row.priority),
          description: row.description ? String(row.description) : undefined,
          deadline: row.deadline ? String(row.deadline).trim() : undefined,
          arrival_date: row.arrival_date ? String(row.arrival_date).trim() : undefined,
          operator_id: row.operator_id ? Number(row.operator_id) : undefined,
        })
        created.push(item)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '创建失败' })
      }
    }
    return { created: created.length, failed, items: created }
  }

  /**
   * 删除订单前清理所有通过 order_id 关联的业务数据，
   * 否则数据库外键（如 outsource_orders / deliveries / invoices）会阻止删除
   */
  private async purgeOrderRelations(orderId: number) {
    const client = getSupabaseClient();
    const tables = [
      'outsource_orders',
      'deliveries',
      'invoices',
      'status_logs',
      'order_status_logs',
      'order_status_log',
      'order_items',
      'shipments',
      'production_records',
      'order_processes',
      'order_operation_logs',
      'order_alert_records',
      'material_tracking_codes',
      'machine_production_info',
      'schedules',
      'employee_machines',
    ];
    const failures: string[] = [];
    for (const table of tables) {
      const { error } = await client.from(table).delete().eq('order_id', orderId);
      // 表不存在属于正常情况，仅记录真实失败
      if (error && !/does not exist|schema cache/i.test(error.message)) {
        failures.push(`${table}(${error.message})`);
        console.warn(`[删除订单] 清理 ${table} 失败: ${error.message}`);
      }
    }
    return failures;
  }

  /** 批量删除订单 */
  async bulkDeleteOrders(ids: number[], operatorId?: number) {
    const deleted: number[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < ids.length; index += 1) {
      const orderId = Number(ids[index])
      if (!Number.isFinite(orderId) || orderId <= 0) {
        failed.push({ index: index + 1, reason: 'ID 无效' })
        continue
      }
      try {
        // 关联业务数据由 deleteOrder 内部统一清理（外发/发货/开票/明细/日志等）
        await this.deleteOrder(orderId, operatorId)
        deleted.push(orderId)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '删除失败' })
      }
    }
    return { deleted: deleted.length, failed }
  }

  async batchUpdateOrders(
    ids: number[],
    fields?: {
      customer_name?: string;
      product_name?: string;
      quantity?: number;
      priority?: number;
      status?: string;
      description?: string;
      deadline?: string;
      part_number?: string;
    },
    replacePartNumber?: { old_part_number?: string; new_part_number?: string },
    operatorId?: number
  ) {
    if (!ids || ids.length === 0) {
      return { code: 400, msg: '请选择要修改的订单', data: { success: 0, failed: 0, failedIds: [] } };
    }

    const client = getSupabaseClient();
    let success = 0;
    let failed = 0;
    const failedIds: number[] = [];

    const isReplaceMode = !!replacePartNumber && !!replacePartNumber.old_part_number && !!replacePartNumber.new_part_number;

    for (const id of ids) {
      try {
        let updateBody: Record<string, unknown> = {};

        if (isReplaceMode) {
          // 查询该订单当前料号，仅替换匹配的
          const { data: exists } = await client
            .from('orders')
            .select('id, part_number')
            .eq('id', id)
            .single();
          if (!exists || (exists.part_number || '').trim() !== (replacePartNumber.old_part_number || '').trim()) {
            failed += 1;
            failedIds.push(id);
            continue;
          }
          updateBody = { part_number: replacePartNumber.new_part_number };
        } else if (fields && Object.keys(fields).length > 0) {
          updateBody = { ...fields };
        } else {
          // 没有可更新字段
          failed += 1;
          failedIds.push(id);
          continue;
        }

        const { error } = await client.from('orders').update(updateBody).eq('id', id);

        if (error) {
          failed += 1;
          failedIds.push(id);
        } else {
          success += 1;
          const { data: ord } = await client
            .from('orders')
            .select('order_no')
            .eq('id', id)
            .maybeSingle();
          const batchDetail = isReplaceMode
            ? `批量替换料号：${replacePartNumber!.old_part_number} → ${replacePartNumber!.new_part_number}`
            : `批量修改：${Object.keys(fields || {}).map(k => k).join('、') || '字段'}`;
          await this.writeOrderLog({
            orderId: id,
            orderNo: ord?.order_no ?? null,
            action: 'update',
            detail: batchDetail,
            operatorId,
          });
        }
      } catch {
        failed += 1;
        failedIds.push(id);
      }
    }

    return {
      code: 200,
      msg: `批量修改完成：成功 ${success} 条，失败 ${failed} 条`,
      data: { success, failed, failedIds }
    };
  }

  async updateOrderStatus(id: number, status: string, operatorId?: number) {
    const client = getSupabaseClient();

    const { data: before } = await client
      .from('orders')
      .select('id, order_no, status')
      .eq('id', id)
      .maybeSingle();

    const { data, error } = await client
      .from('orders')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`更新订单状态失败: ${error.message}`);
    }

    if (before && before.status !== status) {
      await this.writeOrderLog({
        orderId: id,
        orderNo: data.order_no,
        action: 'status',
        detail: `状态：${before.status || '空'} → ${status}`,
        operatorId,
      });
    }

    return {
      code: 200,
      msg: status === 'completed' ? '订单已完成' : '状态更新成功',
      data
    };
  }

  async deleteOrder(id: number, operatorId?: number) {
    const client = getSupabaseClient();

    // 删除前抓取订单快照，订单一旦硬删除（含强制删除）后仍可在操作记录中追溯
    const { data: snapshot } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, part_number, quantity, status, deadline')
      .eq('id', id)
      .maybeSingle();

    if (!snapshot) {
      const { HttpException, HttpStatus } = require('@nestjs/common');
      throw new HttpException('订单不存在或已被删除', HttpStatus.NOT_FOUND);
    }

    // 先清理所有 order_id 关联数据，避免外键约束阻止删除
    const purgeFailures = await this.purgeOrderRelations(id);

    const { error } = await client
      .from('orders')
      .delete()
      .eq('id', id);

    if (error) {
      const extra = purgeFailures.length ? `（未清理：${purgeFailures.join('；')}）` : '';
      throw new Error(`删除订单失败: ${error.message}${extra}`);
    }

    const detail = `客户：${snapshot.customer_name || '-'}；料号：${snapshot.part_number || '-'}；数量：${snapshot.quantity ?? '-'}；原状态：${snapshot.status || '-'}；交期：${snapshot.deadline || '-'}`;
    await this.writeOrderLog({
      orderId: snapshot.id,
      orderNo: snapshot.order_no,
      action: 'delete',
      detail,
      operatorId,
    });

    return {
      code: 200,
      msg: '删除成功'
    };
  }

  /**
   * 写入订单操作审计日志。
   * 该表不与 orders 建立外键，订单被删除（含强制删除）后日志依然保留。
   * 失败仅打印错误，不阻断主业务流程。
   */
  private async writeOrderLog(params: {
    orderId?: number | null;
    orderNo?: string | null;
    action: string;
    detail?: string | null;
    operatorId?: number | null;
    operatorName?: string | null;
  }) {
    try {
      const client = getSupabaseClient();
      let operatorName = params.operatorName ?? null;
      if (!operatorName && params.operatorId) {
        const { data: emp } = await client
          .from('employees')
          .select('name')
          .eq('id', params.operatorId)
          .maybeSingle();
        operatorName = emp?.name ?? null;
      }
      await client.from('order_operation_logs').insert({
        order_id: params.orderId ?? null,
        order_no: params.orderNo ?? null,
        action: params.action,
        detail: params.detail ?? null,
        operator_id: params.operatorId ?? null,
        operator_name: operatorName,
        created_at: new Date().toISOString(),
      });
    } catch (e) {
      console.error('[order_operation_logs] 写入失败:', e);
    }
  }

  /**
   * 查询订单操作记录（含已删除订单）。
   * 可按订单号模糊搜索、操作类型筛选；返回分页结果。
   */
  async getOperationLogs(query: {
    orderNo?: string;
    action?: string;
    page?: number;
    pageSize?: number;
  }) {
    const client = getSupabaseClient();
    const pageSize = Math.min(Math.max(Number(query.pageSize) || 20, 1), 100);
    const page = Math.max(Number(query.page) || 1, 1);
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let countQuery = client
      .from('order_operation_logs')
      .select('id', { count: 'exact', head: true });
    let listQuery = client
      .from('order_operation_logs')
      .select('id, order_id, order_no, action, detail, operator_id, operator_name, created_at')
      .order('created_at', { ascending: false })
      .range(from, to);

    if (query.orderNo && query.orderNo.trim()) {
      const kw = query.orderNo.trim();
      countQuery = countQuery.ilike('order_no', `%${kw}%`);
      listQuery = listQuery.ilike('order_no', `%${kw}%`);
    }
    if (query.action && query.action.trim()) {
      countQuery = countQuery.eq('action', query.action.trim());
      listQuery = listQuery.eq('action', query.action.trim());
    }

    const [{ count }, { data, error }] = await Promise.all([
      countQuery,
      listQuery,
    ]);

    if (error) {
      const { HttpException, HttpStatus } = require('@nestjs/common');
      throw new HttpException(`查询操作记录失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return {
      code: 200,
      msg: 'success',
      data: {
        list: data || [],
        total: count || 0,
        page,
        pageSize,
      },
    };
  }

  /**
   * 批量导入订单（支持新增和更新）
   * Excel格式：订单号、客户名称、产品名称、料号、数量、优先级、截止日期
   */
  async importOrders(buffer: Buffer, operatorId?: number) {
    const client = getSupabaseClient();
    
    try {
      // 解析Excel
      const workbook = xlsx.read(buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows = xlsx.utils.sheet_to_json(sheet) as Record<string, any>[];

      if (rows.length === 0) {
        return { code: 400, msg: 'Excel文件为空或格式不正确' };
      }

      const results = {
        total: rows.length,
        created: 0,
        updated: 0,
        failed: 0,
        errors: [] as string[]
      };

      for (const row of rows) {
        try {
          // 获取行数据，支持中英文列名
          const orderNo = String(row['订单号'] || row['order_no'] || row['订单编号'] || '');
          const customerName = String(row['客户名称'] || row['customer_name'] || row['客户'] || '');
          const productName = String(row['产品名称'] || row['product_name'] || row['产品'] || '');
          const partNumber = String(row['料号'] || row['part_number'] || '');
          // 数量处理：去除逗号分隔符（如"8,678" -> 8678）
          const quantityRaw = String(row['数量'] || row['quantity'] || row['订单数量'] || '1');
          const quantity = parseInt(quantityRaw.replace(/,/g, '').replace(/，/g, '')) || 1;
          const priority = parseInt(String(row['优先级'] || row['priority'] || '3'));
          
          // 日期处理：支持Excel序列号和字符串格式
          const deadlineRaw = row['截止日期'] || row['deadline'] || row['交期'];
          const deadline = excelSerialToDate(deadlineRaw);
          
          const arrivalRaw = row['到货日期'] || row['arrival_date'];
          const arrivalDate = excelSerialToDate(arrivalRaw) || new Date().toISOString().split('T')[0];
          
          // 工序处理：支持数字ID（如"1,2"）和名称（如"车削,铣削"）
          const processesStr = String(row['工序'] || row['processes'] || row['工序名称'] || '');
          const processNames = convertProcessIds(processesStr);

          // 必填字段校验 - 只需要订单号
          if (!orderNo) {
            results.failed++;
            results.errors.push(`行数据缺少订单号: ${JSON.stringify(row)}`);
            continue;
          }

          // 检查订单是否已存在（唯一约束只在 order_no 上，必须只按订单号匹配，
          // 否则同订单号但客户/产品名不一致时会漏判，新增时撞 order_no 唯一约束）
          const { data: existingOrder } = await client
            .from('orders')
            .select('id, quantity')
            .eq('order_no', orderNo)
            .maybeSingle();

          let orderId: number;

          if (existingOrder) {
            orderId = existingOrder.id;
            // 更新现有订单：以导入文件中的最新数据覆盖（不累加，避免重复导入数量翻倍）
            const { error } = await client
              .from('orders')
              .update({
                customer_name: customerName,
                product_name: productName,
                part_number: partNumber,
                quantity: quantity || 1,
                priority: priority || 3,
                deadline: deadline || null,
                arrival_date: arrivalDate
              })
              .eq('id', existingOrder.id);

            if (error) {
              results.failed++;
              results.errors.push(`更新订单 ${orderNo} 失败: ${error.message}`);
              continue;
            }
            results.updated++;
            
            // 如果有工序，先删除旧工序再添加新工序；没有则补默认工序（幂等）
            if (processesStr) {
              await client.from('order_processes').delete().eq('order_id', orderId);
            } else {
              await this.ensureDefaultProcesses(orderId);
            }
          } else {
            // 新增订单
            const { data: newOrder, error } = await client
              .from('orders')
              .insert({
                order_no: orderNo,
                customer_name: customerName,
                product_name: productName,
                part_number: partNumber,
                quantity: quantity || 1,
                priority: priority || 3,
                deadline: deadline || null,
                arrival_date: arrivalDate || new Date().toISOString().split('T')[0],
                status: 'pending'
              })
              .select('id')
              .single();

            if (error) {
              results.failed++;
              results.errors.push(`创建订单 ${orderNo} 失败: ${error.message}`);
              continue;
            }
            orderId = newOrder.id;
            results.created++;

            // Excel 未提供工序时，按默认工艺模板自动生成
            if (!processesStr) {
              await this.ensureDefaultProcesses(orderId);
            }
          }

          // 处理工序导入 - 使用已转换的工序名称数组
          if (processNames.length > 0 && orderId) {
            for (let i = 0; i < processNames.length; i++) {
              await client
                .from('order_processes')
                .insert({
                  order_id: orderId,
                  process_name: processNames[i],
                  sequence: i + 1,
                  status: 'pending'
                });
            }
          }
        } catch (err) {
          results.failed++;
          results.errors.push(`处理行数据失败: ${err.message}`);
        }
      }

      if (results.created > 0 || results.updated > 0) {
        await this.writeOrderLog({
          action: 'import',
          detail: `Excel 导入：新增 ${results.created} 条，更新 ${results.updated} 条，失败 ${results.failed} 条`,
          operatorId,
        });
      }

      return {
        code: 200,
        msg: `导入完成: 新增 ${results.created} 条, 更新 ${results.updated} 条, 失败 ${results.failed} 条`,
        data: results
      };
    } catch (error) {
      console.error('导入订单失败:', error);
      return { code: 500, msg: `导入失败: ${error.message}` };
    }
  }

  /**
   * 文本导入订单
   * 格式：订单号,客户名称,产品名称,料号,数量,优先级,截止日期
   * 每行一条订单
   */
  async importOrdersFromText(text: string, operatorId?: number) {
    const client = getSupabaseClient();
    
    try {
      // 按行分割
      const lines = text.split('\n').map(line => line.trim()).filter(line => line);
      
      if (lines.length === 0) {
        return { code: 400, msg: '文本内容为空' };
      }

      const results = {
        total: lines.length,
        created: 0,
        updated: 0,
        skipped: 0,
        errors: [] as string[]
      };

      for (const line of lines) {
        try {
          // 解析分隔的字段（支持英文逗号、中文逗号、Tab）
          const parts = line.split(/[,，\t]/).map(p => p.trim()).filter(p => p);
          
          if (parts.length < 1) {
            results.skipped++;
            results.errors.push(`行格式错误: ${line}`);
            continue;
          }

          // 日期识别函数：支持 YYYY-MM-DD, YYYY/MM/DD, YYYY/M/D, YYYY年M月D日
          const parseDate = (str: string): string | null => {
            if (!str) return null;
            // YYYY-MM-DD
            let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
            if (m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
            // YYYY/MM/DD or YYYY/M/D
            m = str.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
            if (m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
            // YYYY年M月D日
            m = str.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
            if (m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
            return null;
          };

          // 日期检测函数
          const isDateLike = (str: string): boolean => parseDate(str) !== null;

          // 提取字段
          const orderNo = parts[0] || '';
          const customerName = parts[1] || '';
          const productName = parts[2] || '';
          const partNumber = parts[3] || '';
          const quantityRaw = parts[4] || '1';
          const quantity = parseInt(quantityRaw.replace(/[,，]/g, '')) || 1;
          
          // 智能解析优先级和截止日期
          // 如果 parts[5] 看起来像日期，说明没有优先级字段
          let priorityStr = '3';
          let deadlineStr = '';
          if (parts.length >= 7) {
            // 标准格式：7个字段，优先级在[5]，日期在[6]
            priorityStr = parts[5] || '3';
            deadlineStr = parts[6] || '';
          } else if (parts.length === 6) {
            // 6个字段：判断[5]是日期还是优先级
            if (isDateLike(parts[5])) {
              deadlineStr = parts[5];
            } else {
              priorityStr = parts[5];
            }
          } else if (parts.length === 5) {
            // 5个字段：没有优先级也没有日期
          }

          // 解析日期
          const deadline = parseDate(deadlineStr);

          // 优先级转换
          let priority = 3;
          if (priorityStr === '高' || priorityStr === 'high') {
            priority = 1;
          } else if (priorityStr === '中' || priorityStr === 'medium') {
            priority = 2;
          } else if (priorityStr === '低' || priorityStr === 'low') {
            priority = 3;
          } else {
            priority = parseInt(priorityStr) || 3;
          }

          // 必填字段校验
          if (!orderNo) {
            results.skipped++;
            results.errors.push(`行缺少订单号: ${line}`);
            continue;
          }

          // 检查订单是否已存在（唯一约束只在 order_no 上，只按订单号匹配）
          const { data: existingOrder } = await client
            .from('orders')
            .select('id, quantity')
            .eq('order_no', orderNo)
            .maybeSingle();

          if (existingOrder) {
            // 更新现有订单：以导入内容覆盖（不累加）
            const { error } = await client
              .from('orders')
              .update({
                customer_name: customerName,
                product_name: productName,
                part_number: partNumber,
                quantity: quantity || 1,
                priority: priority,
                deadline: deadline || null,
              })
              .eq('id', existingOrder.id);

            if (error) {
              results.skipped++;
              results.errors.push(`更新订单 ${orderNo} 失败: ${error.message}`);
              continue;
            }

            // 检查现有工序，若为空则按默认工艺模板补齐（避免覆盖手工工序）
            const { data: existingProcesses } = await client
              .from('order_processes')
              .select('id')
              .eq('order_id', existingOrder.id);
            const existingCount = (existingProcesses || []).length;
            if (existingCount === 0) {
              await this.ensureDefaultProcesses(existingOrder.id);
            }

            results.updated++;
          } else {
            // 新增订单
            const { data: newOrder, error } = await client
              .from('orders')
              .insert({
                order_no: orderNo,
                customer_name: customerName,
                product_name: productName,
                part_number: partNumber,
                quantity: quantity,
                priority: priority,
                deadline: deadline || null,
                arrival_date: new Date().toISOString().split('T')[0],
                status: 'pending'
              })
              .select('id')
              .single();

            if (error || !newOrder) {
              results.skipped++;
              results.errors.push(`创建订单 ${orderNo} 失败: ${error?.message || '未返回ID'}`);
              continue;
            }

            // 自动按默认工艺模板创建工序
            await this.ensureDefaultProcesses(newOrder.id);

            results.created++;
          }
        } catch (err) {
          results.skipped++;
          results.errors.push(`处理行失败: ${err.message}`);
        }
      }

      if (results.created > 0 || results.updated > 0) {
        await this.writeOrderLog({
          action: 'import',
          detail: `文本导入：新增 ${results.created} 条，更新 ${results.updated} 条，跳过 ${results.skipped} 条`,
          operatorId,
        });
      }

      return {
        code: 200,
        msg: `导入完成: 新增 ${results.created} 条, 更新 ${results.updated} 条, 跳过 ${results.skipped} 条`,
        data: results
      };
    } catch (error) {
      console.error('文本导入订单失败:', error);
      return { code: 500, msg: `导入失败: ${error.message}` };
    }
  }

  /**
   * 下载订单导入模板
   */
  async downloadTemplate(): Promise<Buffer> {
    const templateData = [
      {
        '订单号': 'ORD-2026001',
        '客户名称': '示例客户A',
        '产品名称': '精密零件A',
        '料号': 'PN-001',
        '数量': 100,
        '优先级': 3,
        '状态': 'pending',
        '描述': '精密零件加工订单',
        '截止日期': '2026-06-30',
        '到货日期': '2026-05-21'
      },
      {
        '订单号': 'ORD-2026002',
        '客户名称': '示例客户B',
        '产品名称': '精密零件B',
        '料号': 'PN-001',
        '数量': 50,
        '优先级': 2,
        '状态': 'in_progress',
        '描述': '加急订单',
        '截止日期': '2026-07-15',
        '到货日期': '2026-05-22'
      },
      {
        '订单号': 'ORD-2026003',
        '客户名称': '示例客户A',
        '产品名称': '精密零件C',
        '料号': 'PN-002',
        '数量': 200,
        '优先级': 1,
        '状态': 'pending',
        '描述': '',
        '截止日期': '2026-05-30',
        '到货日期': '2026-05-20'
      }
    ];

    const worksheet = xlsx.utils.json_to_sheet(templateData);
    
    // 设置列宽
    worksheet['!cols'] = [
      { wch: 15 }, // 订单号
      { wch: 20 }, // 客户名称
      { wch: 20 }, // 产品名称
      { wch: 15 }, // 料号
      { wch: 10 }, // 数量
      { wch: 10 }, // 优先级
      { wch: 15 }, // 状态
      { wch: 30 }, // 描述
      { wch: 15 }, // 截止日期
      { wch: 15 }, // 到货日期
    ];
    
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, '订单导入模板');
    
    return xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  async getProductionByOrderId(orderId: number) {
    const client = getSupabaseClient();
    
    // 获取订单关联的生产记录
    const { data: records, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        part_number,
        process_name,
        order_id,
        order_no,
        process_id,
        output_quantity,
        start_time,
        end_time,
        status,
        created_at
      `)
      .eq('order_id', orderId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`查询生产记录失败: ${error.message}`);
    }

    if (!records || records.length === 0) {
      return {
        code: 200,
        msg: 'success',
        data: []
      };
    }

    // 调试日志
    
    // 一次性获取所有需要的员工和机器信息
    const employeeIds = [...new Set(records.map(r => r.employee_id).filter(Boolean))];
    const machineIds = [...new Set(records.map(r => r.machine_id).filter(Boolean))];
    

    // 批量获取员工信息
    let employees: Record<number, { name: string; employee_no: string }> = {};
    if (employeeIds.length > 0) {
      const { data: employeeData } = await client
        .from('employees')
        .select('id, name, employee_no')
        .in('id', employeeIds);
      
      if (employeeData) {
        employeeData.forEach(e => {
          employees[e.id] = { name: e.name, employee_no: e.employee_no };
        });
      }
    }

    // 批量获取机器信息
    let machines: Record<number, string> = {};
    if (machineIds.length > 0) {
      const { data: machineData, error: machineError } = await client
        .from('cnc_machines')
        .select('id, machine_no')
        .in('id', machineIds);
      
      if (machineData) {
        machineData.forEach(m => {
          machines[m.id] = m.machine_no;
        });
      }
    }

    // 组装结果
    const enrichedRecords = records.map(record => {
      const emp = record.employee_id ? employees[record.employee_id] : null;
      return {
        ...record,
        employeeName: emp?.name || '未知',
        employeeNo: emp?.employee_no || '',
        machineNo: record.machine_id ? (machines[record.machine_id] || '') : '',
      };
    });

    return {
      code: 200,
      msg: 'success',
      data: enrichedRecords
    };
  }

  /**
   * 获取订单概览统计数据
   * 统计实际生产数量（output_quantity * cavity_count）
   */
  async getOrderOverview() {
    const client = getSupabaseClient();
    
    const today = new Date().toISOString().split('T')[0];
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    
    // 获取今日生产记录
    const { data: todayProduction } = await client
      .from('employee_machines')
      .select('output_quantity, cavity_count')
      .gte('start_time', today);
    
    // 获取昨日生产记录
    const { data: yesterdayProduction } = await client
      .from('employee_machines')
      .select('output_quantity, cavity_count')
      .gte('start_time', yesterday)
      .lt('start_time', today);
    
    // 获取总生产记录
    const { data: totalProduction } = await client
      .from('employee_machines')
      .select('output_quantity, cavity_count');
    
    // 计算生产数量（产量 = output_quantity * cavity_count）
    const todayQuantity = todayProduction?.reduce((sum, r) => sum + ((r.output_quantity || 0) * (r.cavity_count || 1)), 0) || 0;
    const yesterdayQuantity = yesterdayProduction?.reduce((sum, r) => sum + ((r.output_quantity || 0) * (r.cavity_count || 1)), 0) || 0;
    const totalQuantity = totalProduction?.reduce((sum, r) => sum + ((r.output_quantity || 0) * (r.cavity_count || 1)), 0) || 0;
    
    // 获取订单数量（用于显示订单数）
    const { data: todayOrders } = await client
      .from('orders')
      .select('id')
      .gte('created_at', today);
    
    const { data: yesterdayOrders } = await client
      .from('orders')
      .select('id')
      .gte('created_at', yesterday)
      .lt('created_at', today);
    
    const { data: totalOrders } = await client
      .from('orders')
      .select('id');
    
    const todayOrderCount = todayOrders?.length || 0;
    const yesterdayOrderCount = yesterdayOrders?.length || 0;
    const totalOrderCount = totalOrders?.length || 0;
    
    // 获取待处理任务数量
    const { data: pendingOrders } = await client
      .from('orders')
      .select('id')
      .eq('status', 'pending');
    
    const { data: producingOrders } = await client
      .from('orders')
      .select('id')
      .eq('status', 'producing');
    
    const { data: completedOrders } = await client
      .from('orders')
      .select('id')
      .eq('status', 'completed');
    
    // 获取近7天生产趋势数据（使用北京时间）
    const trendData: { date: string; orderCount: number; quantity: number; completed: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      // 使用北京时间计算日期
      const now = new Date();
      const beijingTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const targetDate = new Date(beijingTime.getTime() - i * 24 * 60 * 60 * 1000);
      const date = targetDate.toISOString().split('T')[0];
      
      // 使用北京时间进行查询
      const beijingStart = new Date(`${date}T00:00:00+08:00`);
      const beijingEnd = new Date(`${date}T23:59:59+08:00`);
      
      // 统计当天生产数量
      const { data: dayProduction } = await client
        .from('employee_machines')
        .select('output_quantity, cavity_count')
        .gte('start_time', beijingStart.toISOString())
        .lte('start_time', beijingEnd.toISOString());
      
      const quantity = dayProduction?.reduce((sum, r) => sum + ((r.output_quantity || 0) * (r.cavity_count || 1)), 0) || 0;
      
      // 统计当天订单数
      const { data: dayOrders } = await client
        .from('orders')
        .select('id')
        .gte('created_at', beijingStart.toISOString())
        .lte('created_at', beijingEnd.toISOString());
      
      const orderCount = dayOrders?.length || 0;
      
      trendData.push({ date, orderCount, quantity, completed: quantity });
    }
    
    // 获取最近订单（最近10条）
    const { data: recentOrders } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, completed_quantity, priority, status, deadline, created_at')
      .order('created_at', { ascending: false })
      .limit(10);
    
    // 交期概览统计
    const todayStr = new Date().toISOString().split('T')[0];
    const next7DaysStr = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    
    // 已过期订单（deadline < 今天且未完成）
    const { data: overdueOrders } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, completed_quantity, priority, status, deadline, created_at')
      .lt('deadline', todayStr)
      .in('status', ['pending', 'approved', 'producing'])
      .order('deadline', { ascending: true });
    
    // 今天到期订单
    const { data: todayDueOrders } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, completed_quantity, priority, status, deadline, created_at')
      .gte('deadline', todayStr)
      .lt('deadline', new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0])
      .in('status', ['pending', 'approved', 'producing'])
      .order('priority', { ascending: false });
    
    // 近7天到期订单（不含今天）
    const { data: upcoming7DaysOrders } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, completed_quantity, priority, status, deadline, created_at')
      .gte('deadline', new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0])
      .lte('deadline', next7DaysStr)
      .in('status', ['pending', 'approved', 'producing'])
      .order('deadline', { ascending: true });
    
    return {
      code: 200,
      msg: 'success',
      data: {
        // 核心数据总览（统计生产数量）
        overview: {
          today: {
            orderCount: todayOrderCount,
            quantity: todayQuantity,
            completed: todayQuantity,
            completionRate: 100
          },
          yesterday: {
            orderCount: yesterdayOrderCount,
            quantity: yesterdayQuantity,
            completed: yesterdayQuantity,
            completionRate: 100
          },
          total: {
            orderCount: totalOrderCount,
            quantity: totalQuantity,
            completed: totalQuantity,
            completionRate: 100
          }
        },
        // 待处理任务
        pendingTasks: {
          pending: pendingOrders?.length || 0,
          producing: producingOrders?.length || 0,
          completed: completedOrders?.length || 0
        },
        // 7天趋势
        trend: trendData,
        // 最近订单
        recentOrders: recentOrders || [],
        // 交期概览
        deadlineOverview: {
          overdue: {
            count: overdueOrders?.length || 0,
            orders: overdueOrders || []
          },
          todayDue: {
            count: todayDueOrders?.length || 0,
            orders: todayDueOrders || []
          },
          upcoming7Days: {
            count: upcoming7DaysOrders?.length || 0,
            orders: upcoming7DaysOrders || []
          }
        }
      }
    };
  }

  /**
   * 导出订单（支持按状态或按ID批量导出）
   */
  async exportOrders(status?: string, ids?: string): Promise<Buffer> {
    const client = getSupabaseClient();
    
    let query = client
      .from('orders')
      .select('*')
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false });

    // 支持按ID批量导出
    if (ids) {
      const idList = ids.split(',').map(id => parseInt(id.trim())).filter(id => !isNaN(id));
      if (idList.length > 0) {
        query = query.in('id', idList);
      }
    } else if (status) {
      const statusList = status.split(',').map(s => s.trim()).filter(s => s);
      if (statusList.length > 0) {
        query = query.in('status', statusList);
      }
    }

    const { data: orders, error } = await query;

    if (error) {
      throw new Error(`查询订单失败: ${error.message}`);
    }

    // 获取每个订单的工序信息和报工记录
    const exportData: Record<string, any>[] = [];
    const processDetails: Record<string, any>[] = [];
    const reportDetails: Record<string, any>[] = [];

    for (const order of orders || []) {
      // 获取工序信息
      const { data: processes } = await client
        .from('order_processes')
        .select('*')
        .eq('order_id', order.id)
        .order('sequence', { ascending: true });

      const processStr = processes?.map(p => p.process_name).join(',') || '';
      const completedCount = processes?.filter(p => p.status === 'completed').length || 0;
      const totalCount = processes?.length || 0;
      const progress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

      // 物料状态映射
      const materialStatusMap: Record<string, string> = {
        'pending_arrival': '待到料',
        'arrived': '已到料',
        'in_production': '生产中',
        'completed': '已完成',
      };
      const materialStatusText = materialStatusMap[order.material_status] || order.material_status || '待到料';

      exportData.push({
        '订单号': order.order_no,
        '客户名称': order.customer_name,
        '产品名称': order.product_name || '',
        '料号': order.part_number || '',
        '数量': order.quantity,
        '已完成数量': order.completed_quantity || 0,
        '优先级': order.priority === 1 ? '高' : order.priority === 0 ? '中' : '低',
        '状态': order.status === 'pending' ? '待处理' : order.status === 'in_progress' ? '进行中' : order.status === 'completed' ? '已完成' : '已关闭',
        '物料状态': materialStatusText,
        '跟踪码': order.tracking_no || '',
        '进度': `${progress}%`,
        '截止日期': order.deadline ? formatServerDate(order.deadline) : '',
        '到货日期': order.arrival_date ? new Date(order.arrival_date).toISOString().split('T')[0] : '',
        '工序': processStr,
        '创建时间': new Date(order.created_at).toISOString().split('T')[0]
      });

      // 收集工序详情
      if (processes && processes.length > 0) {
        for (const process of processes) {
          processDetails.push({
            '订单号': order.order_no,
            '工序序号': process.sequence,
            '工序名称': process.process_name,
            '状态': process.status === 'pending' ? '待处理' : process.status === 'in_progress' ? '进行中' : '已完成',
            '操作人': process.operator_name || '',
            '设备': process.machine_name || '',
            '计划产出': process.planned_quantity || 0,
            '实际产出': process.completed_quantity || 0,
            '不良数量': process.exception_quantity || 0,
            '异常备注': process.exception_note || '',
            '开始时间': process.started_at ? new Date(process.started_at).toLocaleString('zh-CN') : '',
            '完成时间': process.completed_at ? new Date(process.completed_at).toLocaleString('zh-CN') : '',
          });
        }
      }

      // 收集报工记录
      const { data: reports } = await client
        .from('process_reports')
        .select('*, order_processes(process_name, order_id)')
        .in('process_id', processes?.map(p => p.id) || []);

      if (reports && reports.length > 0) {
        for (const report of reports) {
          const processInfo = report.order_processes as any;
          const processOrder = await client.from('orders').select('order_no').eq('id', processInfo?.order_id).single();
          
          reportDetails.push({
            '订单号': processOrder.data?.order_no || '',
            '工序名称': processInfo?.process_name || '',
            '报工类型': report.report_type === 'START' ? '开始' : report.report_type === 'COMPLETE' ? '完成' : report.report_type === 'OUTPUT' ? '产出' : report.report_type === 'EXCEPTION' ? '异常' : report.report_type,
            '操作人': report.operator_name || '',
            '设备': report.machine_name || '',
            '产出数量': report.quantity || 0,
            '不良数量': report.defective_quantity || 0,
            '备注': report.notes || '',
            '报工时间': report.reported_at ? new Date(report.reported_at).toLocaleString('zh-CN') : '',
          });
        }
      }
    }

    // 创建工作簿
    const workbook = xlsx.utils.book_new();
    
    // 订单列表 Sheet
    const orderSheet = xlsx.utils.json_to_sheet(exportData);
    xlsx.utils.book_append_sheet(workbook, orderSheet, '订单列表');
    
    // 工序详情 Sheet
    if (processDetails.length > 0) {
      const processSheet = xlsx.utils.json_to_sheet(processDetails);
      xlsx.utils.book_append_sheet(workbook, processSheet, '工序详情');
    }
    
    // 报工记录 Sheet
    if (reportDetails.length > 0) {
      const reportSheet = xlsx.utils.json_to_sheet(reportDetails);
      xlsx.utils.book_append_sheet(workbook, reportSheet, '报工记录');
    }
    
    return xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  // 获取订单时间线事件
  async getTimeline(limit = 50) {
    const client = getSupabaseClient();
    const events: any[] = [];

    // 1. 获取订单创建事件
    const { data: orders } = await client
      .from('orders')
      .select('id, order_no, customer_name, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (orders) {
      for (const order of orders) {
        events.push({
          id: `order_created_${order.id}`,
          type: 'ORDER_CREATED',
          title: '订单创建',
          description: `客户: ${order.customer_name || '-'}`,
          order_id: order.id,
          order_no: order.order_no,
          time: order.created_at,
          icon: 'Package',
          color: 'blue',
        });
      }
    }

    // 2. 获取到料事件
    const { data: trackingCodes } = await client
      .from('material_tracking_codes')
      .select('*, orders(order_no, customer_name)')
      .eq('status', 'ARRIVED')
      .order('arrived_at', { ascending: false })
      .limit(limit);

    if (trackingCodes) {
      for (const tc of trackingCodes) {
        const order = tc.orders as any;
        events.push({
          id: `material_arrived_${tc.id}`,
          type: 'MATERIAL_ARRIVED',
          title: '物料到料',
          description: `跟踪码: ${tc.tracking_no}`,
          order_id: tc.order_id,
          order_no: order?.order_no || '',
          time: tc.arrived_at || tc.created_at,
          icon: 'Truck',
          color: 'green',
        });
      }
    }

    // 3. 获取工序报工事件
    const { data: reports } = await client
      .from('process_reports')
      .select('*, order_processes(process_name, order_id, orders(order_no, customer_name))')
      .order('reported_at', { ascending: false })
      .limit(limit);

    if (reports) {
      for (const report of reports) {
        const process = report.order_processes as any;
        const order = process?.orders as any;
        
        let title = '工序报工';
        let icon = 'Settings';
        let color = 'gray';
        
        switch (report.report_type) {
          case 'START':
            title = '工序开始';
            icon = 'Play';
            color = 'blue';
            break;
          case 'COMPLETE':
            title = '工序完成';
            icon = 'CheckCircle';
            color = 'green';
            break;
          case 'OUTPUT':
            title = '产出记录';
            icon = 'Package';
            color = 'cyan';
            break;
          case 'EXCEPTION':
            title = '异常报告';
            icon = 'AlertTriangle';
            color = 'red';
            break;
          case 'PAUSE':
            title = '工序暂停';
            icon = 'Pause';
            color = 'orange';
            break;
        }

        events.push({
          id: `report_${report.id}`,
          type: `PROCESS_${report.report_type}`,
          title,
          description: `${process?.process_name || ''} - ${report.operator_name || '未知'}${report.quantity ? ` | 产出: ${report.quantity}` : ''}`,
          order_id: process?.order_id,
          order_no: order?.order_no || '',
          time: report.reported_at,
          icon,
          color,
        });
      }
    }

    // 按时间排序并限制数量
    events.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
    return events.slice(0, limit);
  }

  /**
   * 订单生命周期阶段定义。
   * 口径与小程序/追踪卡一致：建单 → 接单 → 到料 → 首件 → 生产 → 入库 → 完成。
   * 每个节点是否完成都由「实际动作」推导（领取记录、到料对账、首件放行、报工、入库），
   * 不再依赖 status 字符串，避免状态词表升级后节点不跟着走。
   */
  private readonly LIFECYCLE_STAGES = [
    { key: 'created', label: '建单' },
    { key: 'claimed', label: '接单' },
    { key: 'material', label: '到料' },
    { key: 'first_article', label: '首件' },
    { key: 'producing', label: '生产' },
    { key: 'stocked', label: '入库' },
    { key: 'completed', label: '完成' },
  ];

  private toNumber(value: any): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * 获取订单生命周期信息
   */
  async getLifecycle(orderId: number) {
    const client = getSupabaseClient()

    const { data: order, error } = await client
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single()

    if (error || !order) throw new Error('订单不存在')

    // 状态变更历史
    const { data: logs } = await client
      .from('order_status_log')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true })

    // 追踪码（统一 TRC 口径；缺失时顺手补齐，保证详情页与追踪卡一致）
    let traces: any[] = []
    try {
      traces = await this.traceService.ensureForOrder(orderId)
    } catch (e) {
      console.warn('[生命周期] 追踪码补齐失败', e)
    }
    const trace = (traces || [])[0] || null

    // 工序进度（用于判断首件/生产/入库是否已推进）
    const { data: processRows } = await client
      .from('order_processes')
      .select('id, process_name, status, output_quantity, exception_quantity, sequence')
      .eq('order_id', orderId)
      .order('sequence', { ascending: true })

    const processes = (processRows || []) as any[]
    const processTotal = processes.length
    const processDone = processes.filter((p) => String(p.status) === 'completed').length
    const maxOutput = processes.reduce((max, p) => Math.max(max, this.toNumber(p.output_quantity)), 0)
    const hasOutput = maxOutput > 0

    const quantity = this.toNumber(order.quantity)
    const stockedQty = this.toNumber(trace?.stocked_quantity) || this.toNumber(order.completed_quantity)
    const qualifiedQty = this.toNumber(trace?.qualified_quantity) || maxOutput
    const defectiveQty = processes.reduce((sum, p) => sum + this.toNumber(p.exception_quantity), 0)
    const firstArticleStatus = trace?.first_article_status ? String(trace.first_article_status) : ''
    const allProcessDone = processTotal > 0 && processDone >= processTotal

    // 接取名单（多人协作）
    const claimers = await this.loadClaimers(orderId)

    // 各节点的完成判定：全部基于真实动作，状态字符串只作兜底
    const stageDone: Record<string, boolean> = {
      created: true,
      claimed: claimers.length > 0 || Boolean(order.claimed_by_id || order.claimed_at),
      material: String(order.material_status || '') === 'arrived',
      first_article: firstArticleStatus === 'passed' || hasOutput,
      producing: allProcessDone || stockedQty > 0 || ['partial_stock', 'completed'].includes(String(order.status)),
      stocked: stockedQty > 0 || String(order.status) === 'completed',
      completed: String(order.status) === 'completed',
    }

    // 节点必须连续：后面的动作发生了，说明前面步骤实际上已经走过
    // （历史数据里存在「没正式领取却已首件」的情况，这里按最远动作把前面的节点补齐）
    const rawFlags = this.LIFECYCLE_STAGES.map((s) => Boolean(stageDone[s.key]))
    let lastDoneIndex = -1
    rawFlags.forEach((flag, idx) => {
      if (flag) lastDoneIndex = idx
    })

    const stages = this.LIFECYCLE_STAGES.map((s, idx) => ({
      ...s,
      completed: idx <= lastDoneIndex,
      current: false,
    }))
    const currentIndex = Math.max(0, stages.findIndex((s) => !s.completed))
    if (currentIndex >= 0 && currentIndex < stages.length && !stages[currentIndex].completed) {
      stages[currentIndex].current = true
    }

    return {
      stages,
      currentStage: stages[currentIndex]?.key || 'completed',
      currentIndex,
      statusLogs: logs || [],
      // 统一追踪码口径：优先 TRC 码，legacyTrackingNo 仅用于提示历史料号码
      trackingNo: trace?.code || order.tracking_no || '',
      legacyTrackingNo: trace?.code && order.tracking_no && order.tracking_no !== trace.code ? order.tracking_no : '',
      traceStatus: trace?.status || '',
      traceStage: trace?.stage || '',
      materialStatus: order.material_status,
      materialArrivedAt: order.arrival_date,
      claimedBy: claimers[0]?.employeeName || order.claimed_by_name || '',
      claimedAt: claimers[0]?.claimedAt || order.claimed_at,
      claimers,
      claimerIds: claimers.map((c) => c.employeeId),
      metrics: {
        quantity,
        qualifiedQty,
        defectiveQty,
        stockedQty,
        processDone,
        processTotal,
      },
      processes: processes.map((p) => ({
        id: p.id,
        name: p.process_name,
        status: p.status,
        outputQuantity: this.toNumber(p.output_quantity),
        // order_processes 没有 planned_quantity 列，计划数统一取下单数量
        plannedQuantity: quantity,
        defectiveQuantity: this.toNumber(p.exception_quantity),
      })),
      // 兼容旧字段
      tracking_no: trace?.code || order.tracking_no || '',
      material_status: order.material_status,
    }
  }

  /**
   * 推进订单到下一生命周期阶段
   */
  async advanceLifecycle(orderId: number, targetStatus: string, operatorName?: string, operatorId?: number, remark?: string) {
    const client = getSupabaseClient()

    const { data: order, error } = await client
      .from('orders')
      .select('id, status')
      .eq('id', orderId)
      .single()

    if (error || !order) throw new Error('订单不存在')

    const fromStatus = order.status
    const validTransitions: Record<string, string[]> = {
      pending: ['review', 'cancelled'],
      review: ['scheduled', 'pending', 'cancelled'],
      scheduled: ['in_progress', 'review'],
      in_progress: ['qc', 'scheduled'],
      qc: ['shipped', 'in_progress'],
      shipped: ['completed'],
      completed: [],
      cancelled: ['pending'],
    }

    const allowed = validTransitions[fromStatus] || []
    if (!allowed.includes(targetStatus)) {
      throw new Error(`不能从「${fromStatus}」转换到「${targetStatus}」，允许的目标状态: ${allowed.join(', ') || '无'}`)
    }

    // 更新订单状态
    const { data, error: updateError } = await client
      .from('orders')
      .update({ status: targetStatus, updated_at: new Date().toISOString() })
      .eq('id', orderId)
      .select()
      .single()

    if (updateError) throw new Error(`更新失败: ${updateError.message}`)

    // 记录状态变更日志
    await client.from('order_status_log').insert({
      order_id: orderId,
      from_status: fromStatus,
      to_status: targetStatus,
      operator_name: operatorName || null,
      operator_id: operatorId || null,
      remark: remark || null,
      created_at: new Date().toISOString(),
    })

    await this.writeOrderLog({
      orderId,
      orderNo: (data as any)?.order_no ?? null,
      action: 'status',
      detail: `状态：${fromStatus} → ${targetStatus}${remark ? `；备注：${remark}` : ''}`,
      operatorId,
      operatorName,
    });

    return { code: 200, msg: '状态已更新', data: { order: data, from: fromStatus, to: targetStatus } }
  }

  /**
   * 获取交期预警订单（未完成且已逾期 / 临近交期）
   * - 包含已逾期（deadline < 今天）的订单，避免逾期单从预警里消失
   * - daysLeft 为负表示逾期天数
   */
  async getDeliveryWarning(daysAhead: number = 7) {
    const supabase = getSupabaseClient();
    const today = new Date();
    const deadline = new Date(today);
    deadline.setDate(deadline.getDate() + daysAhead);

    const todayStr = today.toISOString().split('T')[0];
    const deadlineStr = deadline.toISOString().split('T')[0];

    const { data, error } = await supabase
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, deadline, status, tracking_no')
      .not('status', 'in', '(shipped,completed,cancelled)')
      .not('deadline', 'is', null)
      .lte('deadline', deadlineStr)
      .order('deadline', { ascending: true });

    if (error) throw error;

    // 计算紧急程度（含逾期）
    const warnings = (data || []).map((order: any) => {
      const dl = new Date(order.deadline);
      // 按北京时间自然日差计算，避免时区导致的 ±1 天误差
      const dayStr = (ts: number) => new Date(ts + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const diffDays = Math.round(
        (Date.parse(`${dayStr(dl.getTime())}T00:00:00Z`) - Date.parse(`${dayStr(today.getTime())}T00:00:00Z`)) /
          (24 * 60 * 60 * 1000),
      );
      return {
        ...order,
        daysLeft: diffDays,
        overdue: diffDays < 0,
        urgency: diffDays < 0 || diffDays <= 1 ? 'critical' : diffDays <= 3 ? 'urgent' : 'normal',
      };
    });

    return { code: 200, msg: 'success', data: warnings };
  }

  /**
   * 生成订单导入模板 (Excel)
   */
  generateTemplate(): Buffer {
    const templateData = [
      {
        '订单号': 'ORD-2025-001',
        '客户名称': '示例客户',
        '产品名称': '精密法兰盘',
        '料号': 'C012582-M0101',
        '数量': 100,
        '优先级': 1,
        '截止日期': '2025-09-30',
      },
    ];

    const ws = xlsx.utils.json_to_sheet(templateData);
    // 设置列宽
    ws['!cols'] = [
      { wch: 18 }, { wch: 16 }, { wch: 20 }, { wch: 18 },
      { wch: 8 }, { wch: 8 }, { wch: 14 },
    ];

    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, '订单导入');
    return xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }
}
