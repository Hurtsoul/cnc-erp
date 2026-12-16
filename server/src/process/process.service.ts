import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { OperationLogService, type OperatorContext } from '../operation-log/operation-log.service';

@Injectable()
export class ProcessService {
  constructor(private readonly operationLog: OperationLogService) {}

  private get supabase() {
    return getSupabaseClient();
  }

  /** 统一留痕（工序排程/开工/完工都记一笔，方便订单详情里追溯） */
  private async log(params: {
    action: string;
    process: any;
    summary: string;
    operator?: OperatorContext | null;
    fieldChanges?: Record<string, { before: unknown; after: unknown }>;
  }) {
    if (!params.process) return;
    try {
      await this.operationLog.log(
        {
          entity_type: 'order_process',
          entity_id: params.process.id ?? null,
          entity_no: params.process.order_no || String(params.process.order_id ?? ''),
          action: params.action,
          summary: params.summary,
          field_changes: params.fieldChanges || null,
        },
        params.operator || { id: null, name: '未记录', role: 'system', source: 'system' },
      );
    } catch (err: any) {
      console.warn(`工序留痕写入失败：${err?.message || err}`);
    }
  }

  /** 工序的排程状态：未排程 / 已排程待开工 / 已开工 / 已完工 */
  private scheduleState(row: any): string {
    const status = String(row?.status || '');
    if (['completed', 'done', 'finished'].includes(status)) return 'finished';
    if (['producing', 'in_progress', 'paused', 'exception'].includes(status)) return 'started';
    if (row?.planned_start_time || row?.machine_id || row?.employee_id) return 'scheduled';
    return 'unscheduled';
  }

  // 获取订单的所有工序
  async getProcessesByOrderId(orderId: number) {
    const { data, error } = await this.supabase
      .from('order_processes')
      .select('*')
      .eq('order_id', orderId)
      .order('sequence', { ascending: true });

    if (error) throw error;
    
    // 单独查询关联数据（机台统一走 cnc_machines：排程与订单详情同源）
    const processes = (data || []) as any[];
    for (const process of processes) {
      if (process.machine_id) {
        const { data: machine } = await this.supabase
          .from('cnc_machines')
          .select('id, name, machine_no, status')
          .eq('id', process.machine_id)
          .maybeSingle();
        process.machine = machine;
        process.machine_name = machine?.name || machine?.machine_no || null;
      }
      if (process.employee_id) {
        const { data: employee } = await this.supabase
          .from('employees')
          .select('id, name, employee_no')
          .eq('id', process.employee_id)
          .maybeSingle();
        process.employee = employee;
        process.operator_name = process.operator_name || employee?.name || null;
      }
      process.schedule_state = this.scheduleState(process);
    }

    return processes;
  }

  // 创建工序
  async createProcess(orderId: number, processData: {
    process_name: string;
    sequence?: number;
    machine_id?: number;
    cavity_count?: number;
    notes?: string;
  }) {
    // 获取当前最大序号
    const { data: existing } = await this.supabase
      .from('order_processes')
      .select('sequence')
      .eq('order_id', orderId)
      .order('sequence', { ascending: false })
      .limit(1);

    const nextSequence = existing && existing.length > 0 
      ? (existing[0].sequence || 0) + 1 
      : 1;

    const { data, error } = await this.supabase
      .from('order_processes')
      .insert({
        order_id: orderId,
        process_name: processData.process_name,
        sequence: processData.sequence || nextSequence,
        machine_id: processData.machine_id,
        cavity_count: processData.cavity_count || 1,
        notes: processData.notes,
        status: 'pending',
      })
      .select()
      .single();

    if (error) throw error;

    // 注意：新增工序≠开工，这里不再把订单状态硬改成 producing。
    // 订单状态由排程（scheduled）/ 开工报工（producing）/ 完工入库（partial_stock、completed）驱动。

    return data;
  }

  /** 批量新增工序（按订单号）：排程等页面使用 */
  async bulkCreateByOrderNo(rows: Array<Record<string, any>>) {
    const orderNos = Array.from(new Set(rows.map((row) => String(row.order_no || '').trim()).filter(Boolean)))
    const orderMap = new Map<string, number>()
    if (orderNos.length) {
      const { data: orders } = await this.supabase.from('orders').select('id, order_no').in('order_no', orderNos)
      ;(orders || []).forEach((order: any) => orderMap.set(String(order.order_no).trim(), Number(order.id)))
    }
    const grouped = new Map<number, Array<Record<string, any>>>()
    const failed: Array<{ index: number; reason: string }> = []
    rows.forEach((row, index) => {
      const orderNo = String(row.order_no || '').trim()
      if (!orderNo) {
        failed.push({ index: index + 1, reason: '订单号不能为空' })
        return
      }
      const orderId = orderMap.get(orderNo)
      if (!orderId) {
        failed.push({ index: index + 1, reason: `订单 ${orderNo} 不存在` })
        return
      }
      const list = grouped.get(orderId) || []
      list.push({ ...row, _rowIndex: index + 1 })
      grouped.set(orderId, list)
    })

    let created = 0
    const items: any[] = []
    const warnings: string[] = []
    for (const [orderId, list] of grouped.entries()) {
      const result = await this.bulkCreateProcesses(orderId, list)
      created += result.created
      items.push(...result.items)
      warnings.push(...(result.warnings || []))
      result.failed.forEach((failure) => {
        const rowIndex = Number(list[failure.index - 1]?._rowIndex || failure.index)
        failed.push({ index: rowIndex, reason: failure.reason })
      })
    }
    failed.sort((a, b) => a.index - b.index)
    return { created, failed, warnings, items }
  }

  /** 批量新增工序：支持机台名称/操作人姓名解析为 ID */
  async bulkCreateProcesses(orderId: number, rows: Array<Record<string, any>>) {
    const { data: machines } = await this.supabase.from('cnc_machines').select('*')
    const { data: employees } = await this.supabase.from('employees').select('*')
    const machineMap = new Map<string, number>()
    ;(machines || []).forEach((machine: any) => {
      if (machine.name) machineMap.set(String(machine.name).trim(), Number(machine.id))
      if (machine.code) machineMap.set(String(machine.code).trim(), Number(machine.id))
    })
    const employeeMap = new Map<string, number>()
    ;(employees || []).forEach((employee: any) => {
      if (employee.name) employeeMap.set(String(employee.name).trim(), Number(employee.id))
      if (employee.employee_no) employeeMap.set(String(employee.employee_no).trim(), Number(employee.id))
    })

    const created: any[] = []
    const failed: Array<{ index: number; reason: string }> = []
    const warnings: string[] = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || {}
      const processName = String(row.process_name || '').trim()
      if (!processName) {
        failed.push({ index: index + 1, reason: '工序名称不能为空' })
        continue
      }
      const machineKey = String(row.machine_name || row.machine || '').trim()
      const employeeKey = String(row.operator_name || row.operator || '').trim()
      const machineId = machineKey ? machineMap.get(machineKey) : undefined
      const employeeId = employeeKey ? employeeMap.get(employeeKey) : undefined
      // 机台/操作人找不到时不阻断创建，仅提示，避免整批录入失败
      if (machineKey && !machineId) {
        warnings.push(`第 ${index + 1} 行机台「${machineKey}」未找到，已留空`)
      }
      if (employeeKey && !employeeId) {
        warnings.push(`第 ${index + 1} 行操作人「${employeeKey}」未找到，已留空`)
      }
      try {
        const item = await this.createProcess(orderId, {
          process_name: processName,
          machine_id: machineId,
          cavity_count: row.cavity_count === undefined || row.cavity_count === '' ? undefined : Number(row.cavity_count),
          notes: row.notes ? String(row.notes) : undefined,
        })
        if (employeeId && item?.id) {
          await this.updateProcess(Number(item.id), { employee_id: employeeId })
        }
        created.push(item)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '创建失败' })
      }
    }
    return { created: created.length, failed, warnings, items: created }
  }

  /** 批量删除工序 */
  async bulkDeleteProcesses(ids: number[]) {
    const list = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    if (!list.length) return { deleted: 0 }
    const { error } = await this.supabase.from('order_processes').delete().in('id', list)
    if (error) throw new Error(error.message)
    return { deleted: list.length }
  }

  // 更新工序（含排程：机台 / 操作人 / 计划起止时间）
  async updateProcess(
    processId: number,
    updateData: Partial<{
      process_name: string;
      sequence: number;
      status: string;
      machine_id: number | null;
      employee_id: number | null;
      start_time: string | null;
      end_time: string | null;
      planned_start_time: string | null;
      planned_end_time: string | null;
      output_quantity: number;
      notes: string;
      requirement_checked: boolean;
      requirement_note: string;
      requirement_checked_at: string | null;
      requirement_checked_by: string | null;
    }>,
    operator?: OperatorContext | null,
  ) {
    const { data: before } = await this.supabase
      .from('order_processes')
      .select('*')
      .eq('id', processId)
      .maybeSingle();

    const patch: Record<string, any> = { ...updateData, updated_at: new Date().toISOString() };
    const touchesSchedule =
      updateData.machine_id !== undefined ||
      updateData.employee_id !== undefined ||
      updateData.planned_start_time !== undefined ||
      updateData.planned_end_time !== undefined;
    if (touchesSchedule) {
      patch.scheduled_at = new Date().toISOString();
      patch.scheduled_by = operator?.name || null;

      // 排程提交 = 这道工序算作已加工：默认按订单数量自动计入产出（可显式传 output_quantity 微调）
      const beforeRow = (before || {}) as any;
      if (updateData.output_quantity === undefined) {
        const orderQty = await this.orderQuantityOf(beforeRow.order_id);
        const currentOutput = Number(beforeRow.output_quantity) || 0;
        if (orderQty > currentOutput) patch.output_quantity = orderQty;
      }
      const currentStatus = String(beforeRow.status || '');
      const alreadyDone = ['completed', 'done', 'finished'].includes(currentStatus);
      if (!alreadyDone && currentStatus !== 'producing') patch.status = 'producing';
      if (!beforeRow.start_time) patch.start_time = new Date().toISOString();
    }

    const { data, error } = await this.supabase
      .from('order_processes')
      .update(patch)
      .eq('id', processId)
      .select()
      .single();

    if (error) throw error;

    if (touchesSchedule && before) {
      const parts: string[] = [];
      if (updateData.machine_id !== undefined) parts.push(`机台 ${await this.machineLabel(updateData.machine_id)}`);
      if (updateData.employee_id !== undefined) parts.push(`操作人 ${await this.employeeLabel(updateData.employee_id)}`);
      if (updateData.planned_start_time !== undefined || updateData.planned_end_time !== undefined) {
        parts.push(
          `计划 ${this.fmtTime(updateData.planned_start_time ?? (before as any).planned_start_time)} ~ ${this.fmtTime(
            updateData.planned_end_time ?? (before as any).planned_end_time,
          )}`,
        );
      }
      const orderNo = await this.orderNoOf(before.order_id);
      const outputAfter = (data as any)?.output_quantity;
      await this.log({
        action: 'schedule',
        process: { ...before, order_no: orderNo },
        summary: `排程调整｜${(before as any).process_name || '工序'}｜${parts.join('｜') || '清空排程'}${
          outputAfter !== undefined ? `｜自动计入产出 ${outputAfter}` : ''
        }`,
        operator,
        fieldChanges: {
          machine_id: { before: (before as any).machine_id, after: updateData.machine_id },
          planned_start_time: { before: (before as any).planned_start_time, after: updateData.planned_start_time },
          output_quantity: { before: (before as any).output_quantity, after: outputAfter },
        },
      });
      await this.markOrderProducing(before.order_id);
    }

    return data;
  }

  /** 批量排程：一次把某张订单的多道工序排好机台/操作人/计划起止 */
  async batchSchedule(
    items: Array<{
      id: number;
      machine_id?: number | null;
      employee_id?: number | null;
      planned_start_time?: string | null;
      planned_end_time?: string | null;
      /** 本次排程计入的加工数量（不传则按订单数量自动带入） */
      quantity?: number | null;
    }>,
    operator?: OperatorContext | null,
  ) {
    const rows = (items || []).filter((item) => Number(item?.id) > 0);
    if (!rows.length) throw new HttpException('请选择要排程的工序', HttpStatus.BAD_REQUEST);

    const results: any[] = [];
    let autoCounted = 0;
    if (operator === undefined) operator = null;
    for (const item of rows) {
      const { data: beforeRow } = await this.supabase
        .from('order_processes')
        .select('id, order_id, status, start_time, output_quantity')
        .eq('id', Number(item.id))
        .maybeSingle();

      const patch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        scheduled_at: new Date().toISOString(),
        scheduled_by: operator?.name || null,
      };
      if (item.machine_id !== undefined) patch.machine_id = item.machine_id;
      if (item.employee_id !== undefined) patch.employee_id = item.employee_id;
      if (item.planned_start_time !== undefined) patch.planned_start_time = item.planned_start_time;
      if (item.planned_end_time !== undefined) patch.planned_end_time = item.planned_end_time;

      // 排程提交 = 算作已加工：产出默认按订单数量（或本次指定数量），工序推进为生产中
      const currentOutput = Number(beforeRow?.output_quantity) || 0;
      const orderQty = beforeRow?.order_id ? await this.orderQuantityOf(beforeRow.order_id) : 0;
      const target =
        item.quantity !== undefined && item.quantity !== null && Number(item.quantity) >= 0
          ? Number(item.quantity)
          : orderQty;
      if (target > currentOutput) {
        patch.output_quantity = target;
        autoCounted += 1;
      }
      const currentStatus = String(beforeRow?.status || '');
      const alreadyDone = ['completed', 'done', 'finished'].includes(currentStatus);
      if (!alreadyDone && currentStatus !== 'producing') patch.status = 'producing';
      if (!beforeRow?.start_time) patch.start_time = new Date().toISOString();

      const { data, error } = await this.supabase
        .from('order_processes')
        .update(patch)
        .eq('id', Number(item.id))
        .select()
        .single();
      if (error) throw new Error(`工序 ${item.id} 排程失败：${error.message}`);
      results.push(data);
    }

    const orderId = results[0]?.order_id;
    const orderNo = orderId ? await this.orderNoOf(orderId) : '';
    await this.markOrderProducing(orderId);
    await this.log({
      action: 'schedule',
      process: { id: null, order_id: orderId, order_no: orderNo },
      summary: `批量排程｜订单 ${orderNo || orderId}｜共 ${results.length} 道工序（机台/操作人/计划起止已同步）｜其中 ${autoCounted} 道已自动计入加工数量`,
      operator,
    });

    return { count: results.length, items: results, autoCounted };
  }

  /**
   * 排程落地后把订单推进到「生产中」，并留状态日志（只升不降）
   * 规则：排程提交即视为该工序已加工，因此订单直接进入生产中，而不是停在"已排程"
   */
  private async markOrderProducing(orderId?: number | null) {
    if (!orderId) return;
    const { data: order } = await this.supabase
      .from('orders')
      .select('id, status, material_status')
      .eq('id', orderId)
      .maybeSingle();
    const status = String(order?.status || '');
    if (!order || !['pending', 'review', 'new', 'scheduled', ''].includes(status)) return;
    await this.supabase
      .from('orders')
      .update({ status: 'producing', updated_at: new Date().toISOString() })
      .eq('id', orderId);
    try {
      await this.supabase.from('status_logs').insert({
        order_id: orderId,
        from_status: status,
        to_status: 'producing',
        operator: '系统（排程联动）',
        note: '工序排程提交并自动计入加工数量，订单进入「生产中」',
      });
    } catch (err: any) {
      console.warn(`状态日志写入失败：${err?.message || err}`);
    }
  }

  /** 订单数量（排程自动计入产出时的默认值） */
  private async orderQuantityOf(orderId?: number | null) {
    if (!orderId) return 0;
    const { data } = await this.supabase.from('orders').select('quantity').eq('id', orderId).maybeSingle();
    return Number(data?.quantity) || 0;
  }

  private async machineLabel(id?: number | null) {
    if (!id) return '不指派';
    const { data } = await this.supabase.from('cnc_machines').select('name, machine_no').eq('id', id).maybeSingle();
    return data ? `${data.machine_no || data.name}` : `#${id}`;
  }

  private async employeeLabel(id?: number | null) {
    if (!id) return '不指派';
    const { data } = await this.supabase.from('employees').select('name, employee_no').eq('id', id).maybeSingle();
    return data ? `${data.name || data.employee_no}` : `#${id}`;
  }

  private async orderNoOf(orderId?: number | null) {
    if (!orderId) return '';
    const { data } = await this.supabase.from('orders').select('order_no').eq('id', orderId).maybeSingle();
    return data?.order_no || '';
  }

  private fmtTime(value?: string | null) {
    if (!value) return '未设置';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '未设置';
    return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // 批量更新工序（一批工序应用相同字段）
  async batchUpdate(ids: number[], updateData: Partial<{
    status: string;
    machine_id: number | null;
    employee_id: number | null;
    notes: string;
    requirement_checked: boolean;
    requirement_note: string;
  }>, operator?: OperatorContext | null) {
    if (!ids || !ids.length) {
      throw new HttpException('请选择要修改的工序', HttpStatus.BAD_REQUEST);
    }

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    Object.keys(updateData || {}).forEach((key) => {
      if (updateData[key as keyof typeof updateData] !== undefined) {
        payload[key] = updateData[key as keyof typeof updateData];
      }
    });
    // 机台/操作人变更属于排程动作，记录排程时间与排程人
    if ('machine_id' in payload || 'employee_id' in payload) {
      payload.scheduled_at = new Date().toISOString();
      payload.scheduled_by = operator?.name || '未记录';
    }

    const { data, error } = await this.supabase
      .from('order_processes')
      .update(payload)
      .in('id', ids)
      .select();

    if (error) throw error;

    await this.log({
      action: 'update',
      process: { process_name: `${(data || []).length} 道工序（批量）` },
      summary: `批量修改工序：${Object.keys(updateData || {})
        .map((k) => `${k}=${(updateData as any)[k] ?? '空'}`)
        .join('、')}`,
      operator,
      fieldChanges: { ids: { before: null, after: ids.join(',') } },
    });

    return { count: (data || []).length, items: data || [] };
  }

  // 删除工序
  async deleteProcess(processId: number) {
    const { data: process } = await this.supabase
      .from('order_processes')
      .select('order_id')
      .eq('id', processId)
      .single();

    const { error } = await this.supabase
      .from('order_processes')
      .delete()
      .eq('id', processId);

    if (error) throw error;

    // 检查订单是否还有未完成的工序
    if (process) {
      await this.checkAndUpdateOrderStatus(process.order_id);
    }

    return { success: true };
  }

  // 开始工序（排程关联）
  async startProcess(processId: number, machineId: number, employeeId: number, operator?: OperatorContext | null) {
    const { data: before } = await this.supabase
      .from('order_processes')
      .select('*')
      .eq('id', processId)
      .maybeSingle();

    const { data, error } = await this.supabase
      .from('order_processes')
      .update({
        status: 'producing',
        machine_id: machineId,
        employee_id: employeeId,
        // 开工写「实际开始时间」，计划时间 planned_start_time 保留不动
        start_time: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', processId)
      .select()
      .single();

    if (error) throw error;

    if (before) {
      await this.log({
        action: 'start',
        process: { ...before, order_no: await this.orderNoOf((before as any).order_id) },
        summary: `工序开工｜${(before as any).process_name || '工序'}｜机台 ${await this.machineLabel(machineId)}｜操作人 ${await this.employeeLabel(employeeId)}`,
        operator,
      });
    }

    // 更新订单状态
    const process = data as any;
    await this.supabase
      .from('orders')
      .update({ status: 'producing', updated_at: new Date().toISOString() })
      .eq('id', process.order_id);

    return data;
  }

  // 完成工序
  async completeProcess(processId: number, outputQuantity: number, operator?: OperatorContext | null) {
    const { data: process } = await this.supabase
      .from('order_processes')
      .select('*')
      .eq('id', processId)
      .single();

    const { data, error } = await this.supabase
      .from('order_processes')
      .update({
        status: 'completed',
        output_quantity: outputQuantity,
        end_time: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', processId)
      .select()
      .single();

    if (error) throw error;

    // 检查并更新订单状态
    if (process) {
      await this.checkAndUpdateOrderStatus(process.order_id);
      await this.log({
        action: 'complete',
        process: { ...(process as any), order_no: await this.orderNoOf((process as any).order_id) },
        summary: `工序完工｜${(process as any).process_name || '工序'}｜产出 ${outputQuantity}｜进度 ${this.scheduleState(data as any)}`,
        operator,
      });
    }

    return data;
  }

  /**
   * 检查并更新订单状态（工序侧驱动）
   * 规则：
   * - 只升不降：已入库/已完工/已发货的订单不会因为工序状态被拉回 pending；
   * - 不覆盖入库数：completed_quantity 由完工入库（trace）维护，这里只在完全没有入库数时兜底写入；
   * - 状态变更写 status_logs，便于订单详情追溯是谁/为什么变。
   */
  private async checkAndUpdateOrderStatus(orderId: number) {
    const { data: processes } = await this.supabase
      .from('order_processes')
      .select('status, output_quantity')
      .eq('order_id', orderId);

    if (!processes || processes.length === 0) {
      return;
    }

    const { data: order } = await this.supabase
      .from('orders')
      .select('id, status, completed_quantity, quantity')
      .eq('id', orderId)
      .maybeSingle();
    if (!order) return;

    const rank: Record<string, number> = {
      pending: 0,
      review: 0,
      scheduled: 0,
      producing: 1,
      in_progress: 1,
      partial_stock: 2,
      to_outsource: 2,
      outsourced: 3,
      qc: 3,
      to_pack: 3,
      shipped: 4,
      completed: 5,
    };
    const currentStatus = String(order.status || 'pending');
    if (['cancelled', 'paid', 'invoiced', 'completed', 'shipped'].includes(currentStatus)) return;

    const allCompleted = processes.every((p) => ['completed', 'done', 'finished'].includes(String(p.status)));
    const anyStarted = processes.some((p) => ['producing', 'in_progress', 'paused', 'exception', 'completed', 'done', 'finished'].includes(String(p.status)));
    let next = currentStatus;
    if (anyStarted) next = 'producing';

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    // 入库数（completed_quantity）只由「完工入库」维护，工序完工不写它，避免把账面数量搅乱
    if (next !== currentStatus && (rank[next] ?? 0) >= (rank[currentStatus] ?? 0)) {
      patch.status = next;
    }

    if (!patch.status) return;

    await this.supabase.from('orders').update(patch).eq('id', orderId);

    if (patch.status) {
      try {
        await this.supabase.from('status_logs').insert({
          order_id: orderId,
          from_status: currentStatus,
          to_status: patch.status,
          operator: '系统（工序联动）',
          note: '工序开工/完工自动联动订单状态（只升不降）',
        });
      } catch (err: any) {
        console.warn(`状态日志写入失败：${err?.message || err}`);
      }
    }
  }

  // 获取进行中的工序（供排程选择）
  async getActiveProcesses() {
    const { data, error } = await this.supabase
      .from('order_processes')
      .select('id, process_name, sequence, status, cavity_count, order_id')
      .in('status', ['pending', 'producing'])
      .order('sequence', { ascending: true });

    if (error) throw error;
    
    // 单独查询订单数据
    const processes = (data || []) as any[];
    for (const process of processes) {
      if (process.order_id) {
        const { data: order } = await this.supabase
          .from('orders')
          .select('id, order_no, part_number, customer_name, product_name, quantity')
          .eq('id', process.order_id)
          .single();
        process.order = order;
      }
    }
    
    return processes;
  }

  // 工序报工 - 记录操作（开始/完成/产出/异常）
  async reportProcess(processId: number, reportData: {
    report_type: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'EXCEPTION' | 'OUTPUT';
    operator_name?: string;
    operator_id?: number;
    machine_name?: string;
    machine_id?: number;
    quantity?: number;
    defective_quantity?: number;
    notes?: string;
  }, request?: { user?: { employee_id?: number; role?: string }; headers?: Record<string, unknown>; body?: Record<string, unknown>; ip?: string }) {
    // 获取工序信息
    const { data: process } = await this.supabase
      .from('order_processes')
      .select('*')
      .eq('id', processId)
      .single();

    if (!process) {
      throw new Error('工序不存在');
    }

    // 写入报工记录
    const { data: report, error: reportError } = await this.supabase
      .from('process_reports')
      .insert({
        process_id: processId,
        report_type: reportData.report_type,
        operator_name: reportData.operator_name,
        operator_id: reportData.operator_id,
        machine_name: reportData.machine_name,
        machine_id: reportData.machine_id,
        quantity: reportData.quantity || 0,
        defective_quantity: reportData.defective_quantity || 0,
        notes: reportData.notes,
        reported_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (reportError) throw reportError;

    // 根据报工类型更新工序状态
    const updateData: any = { updated_at: new Date().toISOString() };

    switch (reportData.report_type) {
      case 'START':
        updateData.status = 'producing';
        updateData.start_time = new Date().toISOString();
        if (reportData.machine_id) updateData.machine_id = reportData.machine_id;
        if (reportData.operator_id) updateData.employee_id = reportData.operator_id;
        if (reportData.operator_name) updateData.operator_name = reportData.operator_name;
        break;
      case 'COMPLETE':
        updateData.status = 'completed';
        updateData.end_time = new Date().toISOString();
        if (reportData.quantity !== undefined) updateData.output_quantity = reportData.quantity;
        break;
      case 'OUTPUT':
        // 记录产出但不改变状态
        if (reportData.quantity !== undefined) {
          updateData.output_quantity = (process.output_quantity || 0) + reportData.quantity;
        }
        break;
      case 'EXCEPTION':
        updateData.status = 'exception';
        if (reportData.notes) updateData.exception_note = reportData.notes;
        if (reportData.defective_quantity) updateData.exception_quantity = reportData.defective_quantity;
        break;
      case 'PAUSE':
        updateData.status = 'paused';
        break;
      case 'RESUME':
        updateData.status = 'producing';
        break;
    }

    // 更新工序
    await this.supabase
      .from('order_processes')
      .update(updateData)
      .eq('id', processId);

    // 如果是完成，检查订单状态
    if (reportData.report_type === 'COMPLETE') {
      await this.checkAndUpdateOrderStatus(process.order_id);
    }

    // 更新订单状态为生产中（开始工序时，只升不降，不覆盖已完工/已入库/已发货）
    if (reportData.report_type === 'START') {
      const { data: current } = await this.supabase
        .from('orders')
        .select('status')
        .eq('id', process.order_id)
        .maybeSingle();
      const locked = ['completed', 'shipped', 'partial_stock', 'to_pack', 'cancelled'].includes(
        String(current?.status || ''),
      );
      if (!locked) {
        await this.supabase
          .from('orders')
          .update({ status: 'producing', material_status: 'in_production', updated_at: new Date().toISOString() })
          .eq('id', process.order_id);
      }
    }

    // 报工留痕：谁在什么工序上做了什么（开工/报产/完工/异常/暂停/恢复）
    const reportLabel: Record<string, string> = {
      START: '开工',
      PAUSE: '暂停',
      RESUME: '恢复',
      COMPLETE: '完工',
      EXCEPTION: '异常',
      OUTPUT: '报产',
    };
    const operator = request ? await this.operationLog.resolveOperator(request) : null;
    await this.log({
      action: reportData.report_type === 'COMPLETE' ? 'complete' : 'report',
      process: { ...(process as any), order_no: await this.orderNoOf((process as any).order_id) },
      summary: `工序报工｜${(process as any).process_name || '工序'}｜${reportLabel[reportData.report_type] || reportData.report_type}${
        reportData.quantity ? `｜数量 ${reportData.quantity}` : ''
      }${reportData.defective_quantity ? `｜不良 ${reportData.defective_quantity}` : ''}${
        reportData.notes ? `｜备注 ${reportData.notes}` : ''
      }`,
      operator:
        operator ||
        (reportData.operator_id
          ? {
              id: reportData.operator_id,
              name: reportData.operator_name || `员工#${reportData.operator_id}`,
              role: 'employee',
              source: 'legacy' as const,
            }
          : null),
      fieldChanges: {
        report_type: { before: null, after: reportData.report_type },
        quantity: { before: null, after: reportData.quantity ?? 0 },
      },
    });

    return report;
  }

  // 获取工序的报工记录
  async getProcessReports(processId: number) {
    const { data, error } = await this.supabase
      .from('process_reports')
      .select('*')
      .eq('process_id', processId)
      .order('reported_at', { ascending: false });

    if (error) throw error;
    return data || [];
  }

  /**
   * 排程视图：以订单工序（order_processes）为唯一数据源
   * 支持按天（start_time）/状态过滤，附带订单号、机台名、操作人姓名
   */
  async getScheduleList(params: { date?: string; status?: string; keyword?: string; onlyScheduled?: boolean; limit?: number }) {
    const limit = Math.min(params.limit ?? 300, 500);
    let query = this.supabase
      .from('order_processes')
      .select('*')
      .order('planned_start_time', { ascending: true, nullsFirst: false })
      .order('id', { ascending: false })
      .limit(limit);

    if (params.date) {
      // 当天排程：计划时间落在当天，或实际开工时间落在当天
      const dayStart = `${params.date}T00:00:00`;
      const dayEnd = `${params.date}T23:59:59`;
      query = query.or(
        `and(planned_start_time.gte.${dayStart},planned_start_time.lte.${dayEnd}),and(start_time.gte.${dayStart},start_time.lte.${dayEnd})`,
      );
    }
    if (params.status && params.status !== 'all') {
      query = query.eq('status', params.status);
    }
    if (params.onlyScheduled) {
      query = query.not('planned_start_time', 'is', null);
    }
    if (params.keyword) {
      const key = String(params.keyword).trim();
      const { data: matchedOrders } = await this.supabase
        .from('orders')
        .select('id')
        .or(`order_no.ilike.%${key}%,part_number.ilike.%${key}%,customer_name.ilike.%${key}%`)
        .limit(100);
      const ids = (matchedOrders || []).map((row: any) => Number(row.id)).filter(Boolean);
      if (!ids.length) return [];
      query = query.in('order_id', ids);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = (data || []) as Record<string, any>[];
    const uniq = (key: string) =>
      Array.from(new Set(rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined)));

    const orderIds = uniq('order_id');
    const machineIds = uniq('machine_id');
    const employeeIds = uniq('employee_id');

    const [ordersRes, machinesRes, employeesRes] = await Promise.all([
      orderIds.length
        ? this.supabase
            .from('orders')
            .select('id, order_no, customer_name, product_name, part_number, quantity, status, delivery_date')
            .in('id', orderIds)
        : Promise.resolve({ data: [] as Record<string, any>[] }),
      machineIds.length
        ? this.supabase.from('cnc_machines').select('id, name, machine_no').in('id', machineIds)
        : Promise.resolve({ data: [] as Record<string, any>[] }),
      employeeIds.length
        ? this.supabase.from('employees').select('id, name, employee_no').in('id', employeeIds)
        : Promise.resolve({ data: [] as Record<string, any>[] }),
    ]);

    const orderMap = new Map<number, Record<string, any>>();
    ((ordersRes as any).data || []).forEach((o: Record<string, any>) => orderMap.set(o.id, o));
    const machineMap = new Map<number, Record<string, any>>();
    ((machinesRes as any).data || []).forEach((m: Record<string, any>) => machineMap.set(m.id, m));
    const employeeMap = new Map<number, Record<string, any>>();
    ((employeesRes as any).data || []).forEach((e: Record<string, any>) => employeeMap.set(e.id, e));

    return rows.map((row) => {
      const order = orderMap.get(row.order_id);
      const machine = machineMap.get(row.machine_id);
      const employee = employeeMap.get(row.employee_id);
      const planned = Number(row.quantity) || Number(order?.quantity) || 0;
      const output = Number(row.output_quantity) || 0;
      return {
        ...row,
        order_no: order?.order_no ?? null,
        customer_name: order?.customer_name ?? null,
        product_name: order?.product_name ?? null,
        part_number: order?.part_number ?? null,
        order_status: order?.status ?? null,
        order_quantity: Number(order?.quantity) || 0,
        delivery_date: order?.delivery_date ?? null,
        machine_name: machine?.name ?? null,
        machine_no: machine?.machine_no ?? null,
        employee_name: employee?.name ?? employee?.employee_no ?? null,
        // 排程状态 + 进度：让排程页一眼看出「未排程 / 已排程 / 已开工 / 已完工」
        schedule_state: this.scheduleState(row),
        planned_quantity_total: planned,
        progress_percent: planned > 0 ? Math.min(100, Math.round((output / planned) * 100)) : 0,
      };
    });
  }
}
