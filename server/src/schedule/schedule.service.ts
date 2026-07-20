import { Injectable, Logger } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ScheduleService {
  private readonly logger = new Logger(ScheduleService.name);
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

    // 异步发送排程通知
    this.sendScheduleNotification(data, '创建');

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

    // 异步发送排程通知
    this.sendScheduleNotification(data, '更新');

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

  // 发送排程通知到企业微信
  private async sendScheduleNotification(scheduleData: any, action: '创建' | '更新') {
    try {
      const client = getSupabaseClient();

      // 获取企业微信 webhook 配置
      const { data: notifSettings } = await client
        .from('notification_settings')
        .select('webhook_url, is_active')
        .eq('is_active', true)
        .limit(1);

      if (!notifSettings?.length || !notifSettings[0].webhook_url) {
        this.logger.warn('未配置企业微信webhook，跳过排程通知');
        return;
      }

      const webhookUrl = notifSettings[0].webhook_url.replace(/^[^h]*/, '').trim();
      if (!webhookUrl.startsWith('https://')) {
        this.logger.error(`无效的webhook URL: ${webhookUrl}`);
        return;
      }

      // 获取关联数据
      const employeeId = scheduleData.assigned_employee_id;
      const machineId = scheduleData.machine_id;

      let employeeName = '未分配';
      let employeeNo = '';
      let machineName = '';
      let machineNo = '';
      let orderNo = '';

      if (employeeId) {
        const { data: emp } = await client
          .from('employees')
          .select('name, employee_no')
          .eq('id', employeeId)
          .single();
        if (emp) {
          employeeName = emp.name;
          employeeNo = emp.employee_no;
        }
      }

      if (machineId) {
        const { data: machine } = await client
          .from('cnc_machines')
          .select('name, machine_no')
          .eq('id', machineId)
          .single();
        if (machine) {
          machineName = machine.name;
          machineNo = machine.machine_no;
        }
      }

      if (scheduleData.order_id) {
        const { data: order } = await client
          .from('orders')
          .select('order_no')
          .eq('id', scheduleData.order_id)
          .single();
        if (order) {
          orderNo = order.order_no;
        }
      }

      // 查询员工扫码上机时间（北京时间）
      let clockInTimeStr = '';
      if (employeeId && machineId) {
        const today = new Date().toISOString().split('T')[0];
        const { data: machineRecords } = await client
          .from('employee_machines')
          .select('start_time')
          .eq('employee_id', employeeId)
          .eq('machine_id', machineId)
          .eq('status', 'active')
          .gte('start_time', `${today} 00:00:00`)
          .lte('start_time', `${today} 23:59:59`)
          .order('start_time', { ascending: false })
          .limit(1);

        if (machineRecords?.length) {
          // 转换为北京时间（UTC+8）
          const utcTime = new Date(machineRecords[0].start_time);
          const bjTime = new Date(utcTime.getTime() + 8 * 60 * 60 * 1000);
          const hours = bjTime.getUTCHours().toString().padStart(2, '0');
          const minutes = bjTime.getUTCMinutes().toString().padStart(2, '0');
          clockInTimeStr = `${hours}:${minutes}`;
        }
      }

      // 构建通知内容
      const lines: string[] = [];
      lines.push(`**排程${action}通知**`);
      lines.push(`> 订单号：${orderNo || '-'}`);
      lines.push(`> 机台：${machineNo ? `CNC-${machineNo}` : '-'} ${machineName}`);
      lines.push(`> 工序：${scheduleData.process_name || '-'}`);
      lines.push(`> 员工：${employeeNo ? `${employeeNo}-${employeeName}` : '未分配'}`);
      if (clockInTimeStr) {
        lines.push(`> 上机时间：${clockInTimeStr}（北京时间）`);
      }
      if (scheduleData.start_time) {
        lines.push(`> 排程开始：${scheduleData.start_time}`);
      }
      if (scheduleData.end_time) {
        lines.push(`> 排程结束：${scheduleData.end_time}`);
      }
      if (scheduleData.note) {
        lines.push(`> 备注：${scheduleData.note}`);
      }
      lines.push(`> 时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`);

      const content = lines.join('\n');

      this.logger.log(`发送排程通知: ${content.substring(0, 200)}...`);

      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msgtype: 'markdown',
          markdown: { content },
        }),
      });

      const result = await response.json();
      if (result.errcode !== 0) {
        this.logger.error(`排程通知发送失败: ${result.errmsg}`);
      } else {
        this.logger.log('排程通知发送成功');
      }
    } catch (err) {
      this.logger.error(`排程通知异常: ${err.message}`);
    }
  }
}
