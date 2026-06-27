import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ScheduleService {
  async getSchedules(date?: string) {
    const client = getSupabaseClient();
    
    let query = client
      .from('schedules')
      .select(`
        *,
        orders(order_no, customer_name, product_name),
        cnc_machines(name, machine_no),
        assigned_employee:assigned_employee_id(name, employee_no),
        updater:updated_by(name, employee_no)
      `)
      .order('start_time', { ascending: true });

    if (date) {
      // 查询当天的排程（从当天0点到第二天0点）
      const startDate = `${date}T00:00:00`;
      const endDate = `${date}T23:59:59`;
      query = query
        .gte('start_time', startDate)
        .lte('start_time', endDate);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`查询排程失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async getScheduleById(id: number) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('schedules')
      .select(`
        *,
        orders(order_no, customer_name, product_name),
        cnc_machines(name, machine_no),
        assigned_employee:assigned_employee_id(name, employee_no)
      `)
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`查询排程失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async createSchedule(body: {
    order_id: number;
    machine_id: number;
    process_name: string;
    start_time: string;
    end_time: string;
    assigned_employee_id?: number;
    note?: string;
  }) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('schedules')
      .insert({
        order_id: body.order_id,
        machine_id: body.machine_id,
        process_name: body.process_name,
        start_time: body.start_time,
        end_time: body.end_time,
        assigned_employee_id: body.assigned_employee_id,
        note: body.note,
        status: 'pending',
        progress: '0'
      })
      .select()
      .single();

    if (error) {
      throw new Error(`创建排程失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '创建成功',
      data
    };
  }

  async updateSchedule(
    id: number,
    body: {
      process_name?: string;
      start_time?: string;
      end_time?: string;
      status?: string;
      progress?: string;
      assigned_employee_id?: number;
      note?: string;
      updated_by?: number;
    }
  ) {
    const client = getSupabaseClient();
    
    const updateData: any = { ...body };
    updateData.updated_at = new Date().toISOString();
    
    const { data, error } = await client
      .from('schedules')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`更新排程失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '更新成功',
      data
    };
  }

  async deleteSchedule(id: number) {
    const client = getSupabaseClient();
    
    const { error } = await client
      .from('schedules')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`删除排程失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '删除成功'
    };
  }
}
