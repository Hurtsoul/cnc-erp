import { Injectable } from '@nestjs/common';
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

  // 更新工序
  async updateProcess(processId: number, updateData: Partial<{
    process_name: string;
    sequence: number;
    status: string;
    machine_id: number;
    output_quantity: number;
    notes: string;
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

  // 获取所有工序（供排程选择）
  async getAllProcesses() {
    const { data, error } = await this.supabase
      .from('order_processes')
      .select('id, process_name, sequence, status, cavity_count, order_id')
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
}
