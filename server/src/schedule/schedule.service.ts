import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { NotificationService } from '../notification/notification.service';

@Injectable()
export class ScheduleService {
  constructor(private readonly notificationService: NotificationService) {}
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

    // 查询员工在该机器上的上机时间（北京时间 HH:mm）
    let employeeClockTime: string | null = null;
    if (body.assigned_employee_id && body.machine_id) {
      const { data: machineRecord } = await client
        .from('employee_machines')
        .select('start_time')
        .eq('employee_id', body.assigned_employee_id)
        .eq('machine_id', body.machine_id)
        .eq('status', 'active')
        .order('start_time', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (machineRecord?.start_time) {
        // 转换为北京时间 HH:mm
        const bjTime = new Date(machineRecord.start_time);
        bjTime.setHours(bjTime.getHours() + 8);
        const hours = bjTime.getUTCHours().toString().padStart(2, '0');
        const minutes = bjTime.getUTCMinutes().toString().padStart(2, '0');
        employeeClockTime = `${hours}:${minutes}`;
        console.log(`员工${body.assigned_employee_id}在机器${body.machine_id}上机时间(北京): ${employeeClockTime}`);
      }
    }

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
        progress: '0',
        employee_clock_time: employeeClockTime,
      })
      .select()
      .single();

    if (error) {
      throw new Error(`创建排程失败: ${error.message}`);
    }

    // 发送排程通知（含员工上机时间）
    try {
      const employeeName = assignedEmployee?.name || '未分配';
      const machineNo = machine?.machine_no || '';
      const orderNo = order?.order_no || '';
      const clockTimeStr = employeeClockTime ? `⏰ 上机时间：${employeeClockTime}` : '';
      const content = `📋 新排程通知\n\n🔹 订单：${orderNo}\n🔹 工序：${body.process_name || '-'}\n🔹 机台：${machineNo}\n👤 员工：${employeeName}\n${clockTimeStr}\n🕐 开始：${body.start_time ? new Date(body.start_time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '-'}\n🕐 结束：${body.end_time ? new Date(body.end_time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '-'}`;
      await this.notificationService.sendCustomNotify(content);
    } catch (e) {
      console.log('排程通知发送失败:', e.message);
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

    // 如果更新了assigned_employee_id，查询员工上机时间
    if (body.assigned_employee_id !== undefined) {
      // 先获取当前排程的machine_id
      const { data: currentSchedule } = await client
        .from('schedules')
        .select('machine_id')
        .eq('id', id)
        .single();

      if (body.assigned_employee_id && currentSchedule?.machine_id) {
        const { data: machineRecord } = await client
          .from('employee_machines')
          .select('start_time')
          .eq('employee_id', body.assigned_employee_id)
          .eq('machine_id', currentSchedule.machine_id)
          .eq('status', 'active')
          .order('start_time', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (machineRecord?.start_time) {
          const bjTime = new Date(machineRecord.start_time);
          bjTime.setHours(bjTime.getHours() + 8);
          const hours = bjTime.getUTCHours().toString().padStart(2, '0');
          const minutes = bjTime.getUTCMinutes().toString().padStart(2, '0');
          updateData.employee_clock_time = `${hours}:${minutes}`;
        } else {
          updateData.employee_clock_time = null;
        }
      } else {
        updateData.employee_clock_time = null;
      }
    }
    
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
