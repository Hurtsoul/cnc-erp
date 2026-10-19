import { BadRequestException, Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ProductionService {
  // 记录生产数量
  async recordProduction(body: {
    order_id: number;
    machine_id: number;
    employee_id: number;
    quantity: number;
    date?: string;
    notes?: string;
  }) {
    // 入参校验：缺必填或数量非法时返回业务错误(400)，避免裸抛数据库异常(500)
    if (
      body.order_id == null ||
      body.machine_id == null ||
      body.employee_id == null ||
      body.quantity == null ||
      !(body.quantity > 0)
    ) {
      throw new BadRequestException('订单、机台、员工及产量(需>0)为必填项');
    }

    const client = getSupabaseClient();
    const date = body.date || new Date().toISOString().split('T')[0];
    
    const { data, error } = await client
      .from('production_records')
      .insert({
        order_id: body.order_id,
        machine_id: body.machine_id,
        employee_id: body.employee_id,
        quantity: body.quantity,
        record_time: new Date().toISOString(),
        note: body.notes
      })
      .select(`
        *,
        orders(order_no, product_name, part_number),
        cnc_machines(machine_no, name),
        employees(name, employee_no)
      `)
      .single();

    if (error) {
      throw new Error(`记录生产失败: ${error.message}`);
    }

    // 更新订单的已完成数量
    await this.updateOrderCompletedQuantity(body.order_id);

    return {
      code: 200,
      msg: '生产记录成功',
      data
    };
  }

  // 更新订单已完成数量
  private async updateOrderCompletedQuantity(orderId: number) {
    const client = getSupabaseClient();
    
    // 首先检查订单是否有工序
    const { data: processes } = await client
      .from('order_processes')
      .select('output_quantity')
      .eq('order_id', orderId);

    let completedQuantity = 0;

    if (processes && processes.length > 0) {
      // 有工序时，取所有工序产量的最小值（瓶颈工序）
      completedQuantity = Math.min(...processes.map(p => p.output_quantity || 0));
    } else {
      // 没有工序时，从生产记录计算
      const { data: records } = await client
        .from('production_records')
        .select('quantity')
        .eq('order_id', orderId);

      completedQuantity = records?.reduce((sum, r) => sum + (r.quantity || 0), 0) || 0;
    }

    // 更新订单
    await client
      .from('orders')
      .update({ completed_quantity: completedQuantity })
      .eq('id', orderId);
  }

  // 查询生产记录
  async getProductionRecords(filters: {
    order_id?: number;
    machine_id?: number;
    employee_id?: number;
    date?: string;
    start_date?: string;
    end_date?: string;
  }) {
    const client = getSupabaseClient();
    
    let query = client
      .from('production_records')
      .select(`
        *,
        orders(order_no, product_name, part_number, quantity, completed_quantity),
        cnc_machines(machine_no, name),
        employees(name, employee_no)
      `)
      .order('created_at', { ascending: false });

    if (filters.order_id) {
      query = query.eq('order_id', filters.order_id);
    }
    if (filters.machine_id) {
      query = query.eq('machine_id', filters.machine_id);
    }
    if (filters.employee_id) {
      query = query.eq('employee_id', filters.employee_id);
    }
    if (filters.date) {
      query = query.gte('record_time', `${filters.date}T00:00:00`).lte('record_time', `${filters.date}T23:59:59`);
    }
    if (filters.start_date) {
      query = query.gte('record_time', `${filters.start_date}T00:00:00`);
    }
    if (filters.end_date) {
      query = query.lte('record_time', `${filters.end_date}T23:59:59`);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`查询生产记录失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  // 获取机器今日生产统计
  async getMachineProductionToday(machineId: number, date?: string) {
    const client = getSupabaseClient();
    const today = date || new Date().toISOString().split('T')[0];
    
    const { data, error } = await client
      .from('production_records')
      .select(`
        quantity,
        orders(order_no, product_name)
      `)
      .eq('machine_id', machineId)
      .gte('record_time', `${today}T00:00:00`)
      .lte('record_time', `${today}T23:59:59`);

    if (error) {
      throw new Error(`查询机器生产统计失败: ${error.message}`);
    }

    const totalQuantity = data?.reduce((sum, r) => sum + (r.quantity || 0), 0) || 0;

    return {
      code: 200,
      msg: 'success',
      data: {
        machine_id: machineId,
        date: today,
        total_quantity: totalQuantity,
        records: data
      }
    };
  }

  // 获取所有机器今日生产统计
  async getAllMachinesProductionToday(date?: string) {
    const client = getSupabaseClient();
    const today = date || new Date().toISOString().split('T')[0];
    
    const { data, error } = await client
      .from('production_records')
      .select(`
        quantity,
        machine_id,
        cnc_machines(machine_no, name),
        orders(order_no, product_name)
      `)
      .gte('record_time', `${today}T00:00:00`)
      .lte('record_time', `${today}T23:59:59`);

    if (error) {
      throw new Error(`查询机器生产统计失败: ${error.message}`);
    }

    // 按机器分组统计
    const machineStats: Record<number, { machine_id: number; machine_no: string; machine_name: string; total_quantity: number; orders: any[] }> = {};
    
    data?.forEach((record: any) => {
      const mid = record.machine_id;
      if (!machineStats[mid]) {
        const machineInfo = record.cnc_machines as any;
        machineStats[mid] = {
          machine_id: mid,
          machine_no: machineInfo?.machine_no || '',
          machine_name: machineInfo?.name || '',
          total_quantity: 0,
          orders: []
        };
      }
      machineStats[mid].total_quantity += record.quantity || 0;
      if (record.orders) {
        const orderInfo = record.orders as any;
        machineStats[mid].orders.push({
          order_no: orderInfo.order_no,
          product_name: orderInfo.product_name,
          quantity: record.quantity
        });
      }
    });

    return {
      code: 200,
      msg: 'success',
      data: Object.values(machineStats)
    };
  }

  // 获取订单生产进度
  async getOrderProgress(orderId: number) {
    const client = getSupabaseClient();
    
    // 获取订单信息
    const { data: order, error: orderError } = await client
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (orderError) {
      throw new Error(`查询订单失败: ${orderError.message}`);
    }

    // 获取该订单的所有生产记录
    const { data: records, error: recordsError } = await client
      .from('production_records')
      .select(`
        *,
        cnc_machines(machine_no, name),
        employees(name, employee_no)
      `)
      .eq('order_id', orderId)
      .order('created_at', { ascending: false });

    if (recordsError) {
      throw new Error(`查询生产记录失败: ${recordsError.message}`);
    }

    const totalQuantity = records?.reduce((sum, r) => sum + (r.quantity || 0), 0) || 0;
    const progress = order.quantity ? Math.round((totalQuantity / order.quantity) * 100) : 0;

    return {
      code: 200,
      msg: 'success',
      data: {
        order,
        total_completed: totalQuantity,
        progress,
        records
      }
    };
  }

  // 删除生产记录
  async deleteProductionRecord(id: number) {
    const client = getSupabaseClient();
    
    // 先获取记录以获取order_id
    const { data: record } = await client
      .from('production_records')
      .select('order_id')
      .eq('id', id)
      .single();

    const { error } = await client
      .from('production_records')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`删除生产记录失败: ${error.message}`);
    }

    // 更新订单已完成数量
    if (record?.order_id) {
      await this.updateOrderCompletedQuantity(record.order_id);
    }

    return {
      code: 200,
      msg: '删除成功'
    };
  }
}
