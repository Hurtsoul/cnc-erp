import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ProcessService {
  private get supabase() {
    return getSupabaseClient();
  }

  // 获取订单的所有工序
  async getProcessesByOrderId(orderId: number) {
    const { data, error } = await this.supabase
      .from('order_processes')
      .select('*')
      .eq('order_id', orderId)
      .order('sequence', { ascending: true });

    if (error) throw error;
    
    // 单独查询关联数据
    const processes = data || [];
    for (const process of processes) {
      if (process.machine_id) {
        const { data: machine } = await this.supabase
          .from('machines')
          .select('id, name, status')
          .eq('id', process.machine_id)
          .single();
        process.machine = machine;
      }
      if (process.employee_id) {
        const { data: employee } = await this.supabase
          .from('employees')
          .select('id, name, employee_no')
          .eq('id', process.employee_id)
          .single();
        process.employee = employee;
      }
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

    // 更新订单状态为生产中
    await this.supabase
      .from('orders')
      .update({ status: 'producing', updated_at: new Date().toISOString() })
      .eq('id', orderId);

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

  // 更新工序
  async updateProcess(processId: number, updateData: Partial<{
    process_name: string;
    sequence: number;
    status: string;
    machine_id: number | null;
    employee_id: number | null;
    start_time: string | null;
    end_time: string | null;
    output_quantity: number;
    notes: string;
    requirement_checked: boolean;
    requirement_note: string;
    requirement_checked_at: string | null;
    requirement_checked_by: string | null;
  }>) {
    const { data, error } = await this.supabase
      .from('order_processes')
      .update({
        ...updateData,
        updated_at: new Date().toISOString(),
      })
      .eq('id', processId)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // 批量更新工序（一批工序应用相同字段）
  async batchUpdate(ids: number[], updateData: Partial<{
    status: string;
    machine_id: number | null;
    employee_id: number | null;
    notes: string;
    requirement_checked: boolean;
    requirement_note: string;
  }>) {
    if (!ids || !ids.length) {
      throw new HttpException('请选择要修改的工序', HttpStatus.BAD_REQUEST);
    }

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    Object.keys(updateData || {}).forEach((key) => {
      if (updateData[key as keyof typeof updateData] !== undefined) {
        payload[key] = updateData[key as keyof typeof updateData];
      }
    });

    const { data, error } = await this.supabase
      .from('order_processes')
      .update(payload)
      .in('id', ids)
      .select();

    if (error) throw error;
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
  async startProcess(processId: number, machineId: number, employeeId: number) {
    const { data, error } = await this.supabase
      .from('order_processes')
      .update({
        status: 'producing',
        machine_id: machineId,
        employee_id: employeeId,
        start_time: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', processId)
      .select()
      .single();

    if (error) throw error;

    // 更新订单状态
    const process = data as any;
    await this.supabase
      .from('orders')
      .update({ status: 'producing', updated_at: new Date().toISOString() })
      .eq('id', process.order_id);

    return data;
  }

  // 完成工序
  async completeProcess(processId: number, outputQuantity: number) {
    const { data: process } = await this.supabase
      .from('order_processes')
      .select('order_id')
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
    }

    return data;
  }

  // 检查并更新订单状态
  private async checkAndUpdateOrderStatus(orderId: number) {
    const { data: processes } = await this.supabase
      .from('order_processes')
      .select('status, output_quantity')
      .eq('order_id', orderId);

    if (!processes || processes.length === 0) {
      return;
    }

    const allCompleted = processes.every(p => p.status === 'completed');
    const anyProducing = processes.some(p => p.status === 'producing');
    // 订单完成数量 = 所有工序产量的最小值（瓶颈工序）
    const minOutput = Math.min(...processes.map(p => p.output_quantity || 0));

    // 更新订单已完成数量
    await this.supabase
      .from('orders')
      .update({ 
        completed_quantity: minOutput,
        status: allCompleted ? 'completed' : anyProducing ? 'producing' : 'pending',
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);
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
  }) {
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

    // 更新订单状态为生产中（开始工序时）
    if (reportData.report_type === 'START') {
      await this.supabase
        .from('orders')
        .update({ status: 'producing', updated_at: new Date().toISOString() })
        .eq('id', process.order_id);
      
      // 更新物料状态为生产中
      await this.supabase
        .from('orders')
        .update({ material_status: 'in_production', updated_at: new Date().toISOString() })
        .eq('id', process.order_id);
    }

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
  async getScheduleList(params: { date?: string; status?: string; limit?: number }) {
    const limit = Math.min(params.limit ?? 300, 500);
    let query = this.supabase
      .from('order_processes')
      .select('*')
      .order('start_time', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .limit(limit);

    if (params.date) {
      query = query
        .gte('start_time', `${params.date}T00:00:00`)
        .lte('start_time', `${params.date}T23:59:59`);
    }
    if (params.status && params.status !== 'all') {
      query = query.eq('status', params.status);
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
        ? this.supabase.from('orders').select('id, order_no, customer_name').in('id', orderIds)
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
      return {
        ...row,
        order_no: order?.order_no ?? null,
        customer_name: order?.customer_name ?? null,
        machine_name: machine?.name ?? null,
        machine_no: machine?.machine_no ?? null,
        employee_name: employee?.name ?? employee?.employee_no ?? null,
      };
    });
  }
}
