import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as nodemailer from 'nodemailer';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { ExportService } from '../export/export.service';
import { ReportsService } from '../reports/reports.service';

@Injectable()
export class NotificationService implements OnModuleInit {
  private readonly logger = new Logger(NotificationService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(
    private readonly exportService: ExportService,
    private readonly reportsService: ReportsService,
  ) {
    this.initTransporter();
  }

  onModuleInit() {
    this.logger.log('NotificationService 已初始化');
    this.logger.log('Cron 任务已注册: 早上8点自动下班, 晚上8点自动下班, 下午6点发送设备运行报表');
  }

  private async initTransporter() {
    // 从数据库获取邮件配置
    const config = await this.getEmailConfig();
    
    if (config?.smtp_host && config?.smtp_user && config?.smtp_pass) {
      this.transporter = nodemailer.createTransport({
        host: config.smtp_host,
        port: config.smtp_port || 587,
        secure: config.smtp_secure || false,
        auth: {
          user: config.smtp_user,
          pass: config.smtp_pass,
        },
      });
      this.logger.log('邮件发送器已初始化');
    } else {
      this.logger.warn('邮件配置不完整，将使用控制台日志模拟发送');
    }
  }

  private async getEmailConfig() {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('notification_settings')
      .select('*')
      .limit(1)
      .single();

    if (error) {
      this.logger.error(`获取邮件配置失败: ${error.message}`);
      return null;
    }
    return data;
  }

  // 发送企业微信机器人消息
  private async sendWechatWebhook(webhookUrl: string, content: string) {
    try {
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
        throw new Error(result.errmsg || '发送失败');
      }
      
      this.logger.log('企业微信消息发送成功');
      return true;
    } catch (error) {
      this.logger.error(`企业微信消息发送失败: ${error.message}`);
      return false;
    }
  }

  // 生成日报Markdown内容（支持多种内容选项）
  private async generateDailyReportMarkdownEnhanced(date: string, contentOptions: string[]): Promise<string> {
    const client = getSupabaseClient();
    let markdown = `## 🏭 侯门卡诺工厂日报\n\n**📅 日期：${date}**\n\n`;

    // 1. 生产日报
    if (contentOptions.includes('production')) {
      // 获取订单数据
      const { data: ordersData } = await client
        .from('orders')
        .select('order_no, product_model, customer, status, quantity')
        .gte('created_at', `${date}T00:00:00`)
        .lte('created_at', `${date}T23:59:59`);

      // 获取机器操作统计
      const { data: machineOps } = await client
        .from('employee_machines')
        .select('id, start_time, end_time, employee_id, machine_id')
        .gte('start_time', `${date}T00:00:00`)
        .lte('start_time', `${date}T23:59:59`);

      const runningMachines = new Set(machineOps?.map(m => m.machine_id) || []);
      const totalHours = machineOps?.reduce((sum, m) => {
        if (m.start_time) {
          const start = new Date(m.start_time);
          const end = m.end_time ? new Date(m.end_time) : new Date();
          return sum + (end.getTime() - start.getTime()) / 3600000;
        }
        return sum;
      }, 0) || 0;

      markdown += `### 📊 生产日报\n\n`;
      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| 🔧 运行机台 | ${runningMachines.size} 台 |\n`;
      markdown += `| ⏱️ 有效工时 | ${Math.round(totalHours)} 小时 |\n`;
      markdown += `| 📦 新增订单 | ${ordersData?.length || 0} 个 |\n\n`;

      if (ordersData && ordersData.length > 0) {
        markdown += `**订单列表：**\n`;
        ordersData.slice(0, 5).forEach(o => {
          markdown += `- ${o.order_no}: ${o.product_model} (${o.customer}) - ${o.status}\n`;
        });
        markdown += `\n`;
      }
    }

    // 2. 物料日报
    if (contentOptions.includes('material')) {
      // 获取排程中的物料数据
      const { data: schedulesData } = await client
        .from('schedules')
        .select('material_no, material_name, quantity')
        .eq('schedule_date', date);

      markdown += `### 📦 物料日报\n\n`;
      if (schedulesData && schedulesData.length > 0) {
        markdown += `| 物料编号 | 物料名称 | 计划数量 |\n|----------|----------|----------|\n`;
        schedulesData.slice(0, 5).forEach(s => {
          markdown += `| ${s.material_no || '-'} | ${s.material_name || '-'} | ${s.quantity || 0} |\n`;
        });
      } else {
        markdown += `今日无排程物料记录。\n`;
      }
      markdown += `\n`;
    }

    // 3. 设备日报
    if (contentOptions.includes('equipment')) {
      // 获取设备运行状态
      const { data: machinesData } = await client
        .from('cnc_machines')
        .select('id, machine_no, name, status');

      const { data: activeOps } = await client
        .from('employee_machines')
        .select('machine_id, start_time, end_time')
        .gte('start_time', `${date}T00:00:00`)
        .lte('start_time', `${date}T23:59:59`)
        .is('end_time', null);

      const runningIds = new Set(activeOps?.map(m => m.machine_id) || []);
      const running = machinesData?.filter(m => runningIds.has(m.id)).length || 0;
      const stopped = (machinesData?.length || 40) - running;

      markdown += `### 🔧 设备日报\n\n`;
      markdown += `| 状态 | 数量 |\n|------|------|\n`;
      markdown += `| ✅ 运行中 | ${running} 台 |\n`;
      markdown += `| ⏸️ 已停机 | ${stopped} 台 |\n`;
      markdown += `| 📈 稼动率 | ${Math.round(running / (machinesData?.length || 40) * 100)}% |\n\n`;
    }

    // 4. 人员考勤日报
    if (contentOptions.includes('attendance')) {
      // 获取考勤数据
      const { data: attendanceData } = await client
        .from('attendance_records')
        .select('id, employee_id, clock_in_time, clock_out_time, is_late, is_early_leave, is_overtime')
        .gte('clock_in_time', `${date}T00:00:00`)
        .lte('clock_in_time', `${date}T23:59:59`);

      const { data: employeesData } = await client
        .from('employees')
        .select('id, name, employee_no')
        .neq('role', 'admin');

      const totalEmployees = employeesData?.length || 0;
      const attended = new Set(attendanceData?.map(a => a.employee_id) || []).size;
      const late = attendanceData?.filter(a => a.is_late).length || 0;
      const overtime = attendanceData?.filter(a => a.is_overtime).length || 0;

      markdown += `### 👥 人员考勤日报\n\n`;
      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| 👤 应到人数 | ${totalEmployees} 人 |\n`;
      markdown += `| ✅ 实到人数 | ${attended} 人 |\n`;
      markdown += `| ⏰ 迟迟人数 | ${late} 人 |\n`;
      markdown += `| 🌙 加班人数 | ${overtime} 人 |\n\n`;
    }

    markdown += `---\n⏰ 发送时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
    return markdown;
  }

  // 生成周报Markdown内容
  private async generateWeeklyReportMarkdown(date: string, contentOptions: string[]): Promise<string> {
    const client = getSupabaseClient();
    
    // 计算本周日期范围（周一到周日）
    const today = new Date(date);
    const dayOfWeek = today.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(today);
    monday.setDate(today.getDate() + mondayOffset);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    
    const mondayStr = monday.toISOString().split('T')[0];
    const sundayStr = sunday.toISOString().split('T')[0];

    let markdown = `## 🏭 侯门卡诺工厂周报\n\n`;
    markdown += `**📅 周期：${mondayStr} ~ ${sundayStr}**\n\n`;

    // 1. 生产汇总
    if (contentOptions.includes('production_summary')) {
      const { data: machineOps } = await client
        .from('employee_machines')
        .select('id, start_time, end_time, machine_id')
        .gte('start_time', `${mondayStr}T00:00:00`)
        .lte('start_time', `${sundayStr}T23:59:59`);

      const { data: ordersData } = await client
        .from('orders')
        .select('id, status')
        .gte('created_at', `${mondayStr}T00:00:00`)
        .lte('created_at', `${sundayStr}T23:59:59`);

      const totalHours = machineOps?.reduce((sum, m) => {
        if (m.start_time) {
          const start = new Date(m.start_time);
          const end = m.end_time ? new Date(m.end_time) : new Date();
          return sum + (end.getTime() - start.getTime()) / 3600000;
        }
        return sum;
      }, 0) || 0;

      const completedOrders = ordersData?.filter(o => o.status === 'completed').length || 0;

      markdown += `### 📊 生产汇总\n\n`;
      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| ⏱️ 周总工时 | ${Math.round(totalHours)} 小时 |\n`;
      markdown += `| 📦 新增订单 | ${ordersData?.length || 0} 个 |\n`;
      markdown += `| ✅ 完成订单 | ${completedOrders} 个 |\n`;
      markdown += `| 📈 完成率 | ${ordersData?.length ? Math.round(completedOrders / ordersData.length * 100) : 0}% |\n\n`;
    }

    // 2. 物料&库存
    if (contentOptions.includes('material_stock')) {
      const { data: schedulesData } = await client
        .from('schedules')
        .select('material_no, material_name, quantity')
        .gte('schedule_date', mondayStr)
        .lte('schedule_date', sundayStr);

      markdown += `### 📦 物料&库存\n\n`;
      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| 📋 排程物料 | ${schedulesData?.length || 0} 种 |\n`;
      markdown += `| 📊 总计划量 | ${schedulesData?.reduce((sum, s) => sum + (s.quantity || 0), 0) || 0} 件 |\n\n`;
    }

    // 3. 设备&稼动
    if (contentOptions.includes('equipment_oee')) {
      const { data: machinesData } = await client
        .from('cnc_machines')
        .select('id');

      const { data: activeOps } = await client
        .from('employee_machines')
        .select('machine_id, start_time, end_time')
        .gte('start_time', `${mondayStr}T00:00:00`)
        .lte('start_time', `${sundayStr}T23:59:59`);

      const totalMachines = machinesData?.length || 40;
      const runningDays = new Map<number, number>();
      activeOps?.forEach(op => {
        if (op.machine_id && op.start_time) {
          const day = new Date(op.start_time).toISOString().split('T')[0];
          runningDays.set(op.machine_id, (runningDays.get(op.machine_id) || 0) + 1);
        }
      });

      const avgRunningDays = Array.from(runningDays.values()).reduce((a, b) => a + b, 0) / totalMachines || 0;
      const oee = Math.round(avgRunningDays / 7 * 100);

      markdown += `### 🔧 设备&稼动\n\n`;
      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| 🏭 设备总数 | ${totalMachines} 台 |\n`;
      markdown += `| 📈 平均稼动率 | ${oee}% |\n`;
      markdown += `| ⏱️ OEE估算 | ${oee}% |\n\n`;
    }

    // 4. 人员&绩效
    if (contentOptions.includes('personnel_perf')) {
      const { data: attendanceData } = await client
        .from('attendance_records')
        .select('employee_id, is_late, is_overtime')
        .gte('clock_in_time', `${mondayStr}T00:00:00`)
        .lte('clock_in_time', `${sundayStr}T23:59:59`);

      const { data: employeesData } = await client
        .from('employees')
        .select('id')
        .neq('role', 'admin');

      const totalEmployees = employeesData?.length || 0;
      const attendedDays = attendanceData?.length || 0;
      const lateCount = attendanceData?.filter(a => a.is_late).length || 0;
      const overtimeCount = attendanceData?.filter(a => a.is_overtime).length || 0;

      markdown += `### 👥 人员&绩效\n\n`;
      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| 👤 周应出勤 | ${totalEmployees * 7} 人次 |\n`;
      markdown += `| ✅ 实出勤 | ${attendedDays} 人次 |\n`;
      markdown += `| ⏰ 迟迟次数 | ${lateCount} 次 |\n`;
      markdown += `| 🌙 加班次数 | ${overtimeCount} 次 |\n\n`;
    }

    markdown += `---\n⏰ 发送时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
    return markdown;
  }

  // 生成日报Markdown表格（旧版，保留兼容）
  private generateDailyReportMarkdown(summary: any, date: string, details: any[]): string {
    const hours = Math.floor(summary.totalProductionTime / 3600);
    const minutes = Math.floor((summary.totalProductionTime % 3600) / 60);

    let tableRows = '';
    if (details.length > 0) {
      tableRows = details.map(d => 
        `| ${d.employee_no || '-'} | ${d.employee_name || '-'} | ${d.machine_name || '-'} | ${d.output_quantity || 0} | ${d.production_time || 0}分钟 |`
      ).join('\n');
    }

    return `## 🏭 侯门卡诺每日综合日报

**📅 日期：${date}**

### 📊 今日统计
| 指标 | 数值 |
|------|------|
| 👥 出勤人数 | ${summary.attendedCount} 人 |
| 🔧 运行机台 | ${summary.activeMachineCount} 台 |
| 📦 总产量 | ${summary.totalOutput} 件 |
| ⏱️ 总生产时间 | ${hours}小时${minutes}分钟 |

### 📋 详细记录
| 工号 | 姓名 | 机台 | 产量 | 生产时间 |
|------|------|------|------|----------|
${tableRows || '| - | - | - | - | - |'}

---
⏰ 发送时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
  }

  // 获取日报详细数据
  private async getDailyDetails(date: string) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('employee_machines')
      .select(`
        output_quantity,
        production_time,
        start_time,
        end_time,
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no),
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(name)
      `)
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`)
      .order('start_time', { ascending: false });

    if (error) {
      this.logger.error(`获取日报详情失败: ${error.message}`);
      return [];
    }

    // 过滤掉管理员数据
    const adminNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];
    
    return (data || [])
      .filter(d => {
        const emp = Array.isArray(d.employees) ? d.employees[0] : d.employees;
        return emp && !adminNos.includes(emp.employee_no);
      })
      .map(d => {
        const emp = Array.isArray(d.employees) ? d.employees[0] : d.employees;
        const machine = Array.isArray(d.cnc_machines) ? d.cnc_machines[0] : d.cnc_machines;
        return {
          employee_no: emp?.employee_no,
          employee_name: emp?.name,
          machine_name: machine?.name,
          output_quantity: d.output_quantity || 0,
          production_time: d.production_time ? Math.round(d.production_time / 60) : 0,
        };
      });
  }

  // 生成设备运行报表Markdown内容
  private async generateEquipmentReportMarkdown(date: string): Promise<string> {
    const client = getSupabaseClient();
    
    // 查询当天所有机器操作记录
    const { data: records, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        status,
        start_time,
        end_time,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        output_quantity,
        production_time,
        note,
        machine_status,
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no, name, machine_status),
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no, team)
      `)
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`)
      .order('machine_id', { ascending: true });

    if (error) {
      this.logger.error(`查询设备记录失败: ${error.message}`);
    }

    const recordsList = records || [];
    
    // 统计数据
    const totalEquipment = 40;
    const runningCount = recordsList.filter((r: any) => r.status === 'active').length;
    const totalOutput = recordsList.reduce((sum: number, r: any) => sum + (Number(r.output_quantity) || 0), 0);
    const totalSetupTime = recordsList.reduce((sum: number, r: any) => sum + (Number(r.setup_time) || 0), 0);
    const totalProductionTime = recordsList.reduce((sum: number, r: any) => sum + (Number(r.production_time) || 0), 0);
    
    // 计算总工时
    let totalWorkHours = 0;
    recordsList.forEach((r: any) => {
      if (r.start_time) {
        const start = new Date(r.start_time);
        const end = r.end_time ? new Date(r.end_time) : new Date();
        totalWorkHours += (end.getTime() - start.getTime()) / (1000 * 60 * 60);
      }
    });
    
    // 员工统计
    const employeeStats: Record<string, { name: string; output: number; machines: Set<string> }> = {};
    recordsList.forEach((r: any) => {
      const emp = (r.employees || {}) as { name?: string; employee_no?: string };
      const key = emp.employee_no || 'unknown';
      const machine = (r.cnc_machines || {}) as { machine_no?: string };
      
      if (!employeeStats[key]) {
        employeeStats[key] = { name: emp.name || '', output: 0, machines: new Set() };
      }
      employeeStats[key].output += Number(r.output_quantity) || 0;
      if (machine.machine_no) {
        employeeStats[key].machines.add(machine.machine_no);
      }
    });
    
    let markdown = `## 🏭 侯门卡诺工厂设备运行报表\n\n`;
    markdown += `**📅 日期：${date}**\n\n`;
    
    // 设备汇总
    markdown += `### 📊 设备汇总\n\n`;
    markdown += `| 指标 | 数值 |\n|------|------|\n`;
    markdown += `| 🔧 设备总数 | ${totalEquipment} 台 |\n`;
    markdown += `| ⚡ 运行记录 | ${recordsList.length} 条 |\n`;
    markdown += `| 📦 总产量 | ${totalOutput} 件 |\n`;
    markdown += `| ⏱️ 总工时 | ${totalWorkHours.toFixed(1)} 小时 |\n`;
    markdown += `| 🔧 总装夹时间 | ${totalSetupTime} 秒 |\n`;
    markdown += `| 🏭 总生产时间 | ${totalProductionTime} 秒 |\n\n`;
    
    // 员工汇总（最多显示10人）
    markdown += `### 👥 员工汇总\n\n`;
    const empEntries = Object.entries(employeeStats).slice(0, 10);
    if (empEntries.length > 0) {
      markdown += `| 姓名 | 机台数 | 产量 |\n|------|--------|------|\n`;
      empEntries.forEach(([_, data]) => {
        markdown += `| ${data.name} | ${data.machines.size} | ${data.output} |\n`;
      });
      if (Object.keys(employeeStats).length > 10) {
        markdown += `\n_...共 ${Object.keys(employeeStats).length} 名员工_\n`;
      }
    } else {
      markdown += `_今日暂无员工上机记录_\n`;
    }
    markdown += `\n`;
    
    // 设备明细（最多显示15条）
    markdown += `### 📋 设备明细（前15条）\n\n`;
    if (recordsList.length > 0) {
      markdown += `| 机台 | 员工 | 料号 | 产量 | 状态 |\n|------|------|------|------|------|\n`;
      recordsList.slice(0, 15).forEach((r: any) => {
        const machine = (r.cnc_machines || {}) as { machine_no?: string };
        const emp = (r.employees || {}) as { name?: string };
        const status = r.machine_status || '开机';
        markdown += `| ${machine.machine_no || '-'} | ${emp.name || '-'} | ${r.part_number || '-'} | ${r.output_quantity || 0} | ${status} |\n`;
      });
      if (recordsList.length > 15) {
        markdown += `\n_...共 ${recordsList.length} 条记录_\n`;
      }
    } else {
      markdown += `_今日暂无设备运行记录_\n`;
    }
    
    markdown += `\n---\n⏰ 发送时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
    return markdown;
  }

  // 每天下午6点发送设备运行报表
  @Cron('0 18 * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async sendDailyReport() {
    this.logger.log('开始发送设备运行报表...');
    
    try {
      const config = await this.getEmailConfig();
      const today = new Date().toISOString().split('T')[0];

      // 发送企业微信消息
      if (config?.webhook_url) {
        const markdown = await this.generateEquipmentReportMarkdown(today);
        const success = await this.sendWechatWebhook(config.webhook_url, markdown);
        if (success) {
          this.logger.log('设备运行报表已通过企业微信发送');
        } else {
          this.logger.error('企业微信发送失败');
        }
      } else {
        this.logger.warn('未配置企业微信webhook，跳过发送');
      }
    } catch (error) {
      this.logger.error(`发送设备运行报表失败: ${error.message}`);
    }
  }

  // 手动触发发送设备运行报表
  async sendReportManually(date?: string) {
    const targetDate = date || new Date().toISOString().split('T')[0];
    const config = await this.getEmailConfig();

    if (config?.webhook_url) {
      const markdown = await this.generateEquipmentReportMarkdown(targetDate);
      await this.sendWechatWebhook(config.webhook_url, markdown);
      return { success: true, message: `设备运行报表已发送，日期: ${targetDate}` };
    } else {
      return { success: false, message: '未配置企业微信webhook' };
    }
  }

  private async getDailySummary(date: string) {
    const client = getSupabaseClient();
    
    // 获取打卡统计
    const { data: attendanceData } = await client
      .from('attendance_records')
      .select('id, employee_id')
      .eq('date', date);

    const uniqueEmployees = new Set(attendanceData?.map(a => a.employee_id) || []);
    const attendedCount = uniqueEmployees.size;

    // 获取机台运行统计
    const { data: machineData } = await client
      .from('employee_machines')
      .select('id, machine_id')
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`);

    const uniqueMachines = new Set(machineData?.map(m => m.machine_id) || []);
    const activeMachineCount = uniqueMachines.size;

    // 获取生产数量统计
    const { data: productionData } = await client
      .from('employee_machines')
      .select('output_quantity, production_time')
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`);

    const totalOutput = productionData?.reduce((sum, p) => sum + (p.output_quantity || 0), 0) || 0;
    const totalProductionTime = productionData?.reduce((sum, p) => sum + (p.production_time || 0), 0) || 0;

    return {
      attendedCount,
      activeMachineCount,
      totalOutput,
      totalProductionTime,
    };
  }

  private generateEmailText(summary: any, date: string): string {
    const hours = Math.floor(summary.totalProductionTime / 3600);
    const minutes = Math.floor((summary.totalProductionTime % 3600) / 60);

    return `
CNC工厂每日综合日报 - ${date}

【出勤统计】
- 今日出勤人数: ${summary.attendedCount} 人

【设备统计】
- 今日运行机台: ${summary.activeMachineCount} 台

【生产统计】
- 总产量: ${summary.totalOutput} 件
- 总生产时间: ${hours}小时${minutes}分钟

详细数据请查看附件Excel文件。
    `.trim();
  }

  private generateEmailHtml(summary: any, date: string): string {
    const hours = Math.floor(summary.totalProductionTime / 3600);
    const minutes = Math.floor((summary.totalProductionTime % 3600) / 60);

    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    h1 { color: #1890ff; border-bottom: 2px solid #1890ff; padding-bottom: 10px; }
    .section { margin: 20px 0; padding: 15px; background: #f5f5f5; border-radius: 8px; }
    .section h3 { margin-top: 0; color: #333; }
    .stat { display: flex; justify-content: space-between; margin: 10px 0; }
    .stat-value { font-weight: bold; color: #1890ff; }
    .footer { margin-top: 20px; padding-top: 20px; border-top: 1px solid #eee; color: #999; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>🏭 CNC工厂每日综合日报</h1>
    <p>日期: <strong>${date}</strong></p>
    
    <div class="section">
      <h3>👥 出勤统计</h3>
      <div class="stat">
        <span>今日出勤人数</span>
        <span class="stat-value">${summary.attendedCount} 人</span>
      </div>
    </div>

    <div class="section">
      <h3>🔧 设备统计</h3>
      <div class="stat">
        <span>今日运行机台</span>
        <span class="stat-value">${summary.activeMachineCount} 台</span>
      </div>
    </div>

    <div class="section">
      <h3>📦 生产统计</h3>
      <div class="stat">
        <span>总产量</span>
        <span class="stat-value">${summary.totalOutput} 件</span>
      </div>
      <div class="stat">
        <span>总生产时间</span>
        <span class="stat-value">${hours}小时${minutes}分钟</span>
      </div>
    </div>

    <p>📊 详细数据请查看附件Excel文件。</p>

    <div class="footer">
      <p>此邮件由CNC工厂管理系统自动发送</p>
      <p>发送时间: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</p>
    </div>
  </div>
</body>
</html>
    `.trim();
  }

  private async sendEmail(options: {
    to: string;
    subject: string;
    text: string;
    html: string;
    attachments?: any[];
  }) {
    const config = await this.getEmailConfig();

    if (this.transporter) {
      const info = await this.transporter.sendMail({
        from: config?.smtp_user || 'noreply@example.com',
        to: options.to,
        subject: options.subject,
        text: options.text,
        html: options.html,
        attachments: options.attachments,
      });
      this.logger.log(`邮件发送成功: ${info.messageId}`);
    } else {
      // 模拟发送（控制台输出）
      this.logger.log('===== 模拟发送邮件 =====');
      this.logger.log(`收件人: ${options.to}`);
      this.logger.log(`主题: ${options.subject}`);
      this.logger.log(`内容: ${options.text}`);
      this.logger.log(`附件: 综合日报.xlsx`);
      this.logger.log('========================');
    }
  }

  // 更新通知设置
  async updateSettings(settings: {
    admin_email?: string;
    admin_name?: string;
    send_time?: string;
    is_active?: boolean;
    smtp_host?: string;
    smtp_port?: number;
    smtp_user?: string;
    smtp_pass?: string;
    smtp_secure?: boolean;
    webhook_url?: string;
    report_type?: 'daily' | 'weekly';
    daily_content?: string[];
    weekly_content?: string[];
  }) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('notification_settings')
      .update({
        ...settings,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .select()
      .single();

    if (error) {
      throw new Error(`更新设置失败: ${error.message}`);
    }

    // 重新初始化邮件发送器
    await this.initTransporter();

    return { success: true, data };
  }

  // 获取通知设置
  async getSettings() {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('notification_settings')
      .select('*')
      .limit(1)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`获取设置失败: ${error.message}`);
    }

    return { data };
  }

  // 每天早上8点自动下班打卡
  @Cron('0 8 * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async autoClockOutMorning() {
    this.logger.log('开始执行早上8点自动下班打卡...');
    await this.performAutoClockOut('08:00');
  }

  // 每天晚上8点自动下班打卡
  @Cron('0 20 * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async autoClockOutEvening() {
    this.logger.log('开始执行晚上8点自动下班打卡...');
    await this.performAutoClockOut('20:00');
  }

  // 执行自动下班打卡
  private async performAutoClockOut(timeLabel: string) {
    const client = getSupabaseClient();
    // 获取本地日期（北京时间）
    const now = new Date();
    const offset = 8 * 60; // 北京时间 UTC+8
    const localDate = new Date(now.getTime() + offset * 60 * 1000);
    const today = localDate.toISOString().split('T')[0];
    
    try {
      // 1. 首先查询所有活跃的机器记录（不限员工，确保所有机器都被正确下机）
      this.logger.log(`步骤1: 查询所有活跃的机器记录...`);
      const { data: activeMachinesBefore, error: machineQueryError } = await client
        .from('employee_machines')
        .select('id, machine_id, employee_id, date, cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no), employees!employee_machines_employee_id_employees_id_fk(name, employee_no)')
        .filter('end_time', 'is', null)
        .eq('status', 'active');
      
      if (machineQueryError) {
        this.logger.error(`查询活跃机器记录失败: ${machineQueryError.message}`);
      } else {
        this.logger.log(`找到 ${activeMachinesBefore?.length || 0} 条活跃机器记录`);
        
        // 先处理所有活跃机器记录，确保每台机器都被正确下机
        if (activeMachinesBefore && activeMachinesBefore.length > 0) {
          for (const machine of activeMachinesBefore) {
            try {
              const machineInfo = Array.isArray(machine.cnc_machines) 
                ? machine.cnc_machines[0] 
                : machine.cnc_machines;
              const empInfo = Array.isArray(machine.employees) 
                ? machine.employees[0] 
                : machine.employees;
              
              // 更新机器记录
              const { error: updateMachineError } = await client
                .from('employee_machines')
                .update({
                  end_time: now.toISOString(),
                  status: 'completed',
                  is_auto_end: true,
                  auto_end_reason: `系统自动下机(${timeLabel})`,
                })
                .eq('id', machine.id);
              
              if (updateMachineError) {
                this.logger.error(`机器 ${machineInfo?.machine_no} 自动下机失败: ${updateMachineError.message}`);
              } else {
                this.logger.log(`机器 ${machineInfo?.machine_no} (操作员: ${empInfo?.name || '未知'}) 已自动下机`);
                
                // 更新机台状态为空闲
                if (machine.machine_id) {
                  await client
                    .from('cnc_machines')
                    .update({ status: 'idle' })
                    .eq('id', machine.machine_id);
                }
              }
            } catch (machineErr) {
              this.logger.error(`处理机器记录 ${machine.id} 时出错: ${machineErr.message}`);
            }
          }
        }
      }

      // 2. 查找所有未下班的员工（不限日期，处理跨天未下班的情况）
      this.logger.log(`步骤2: 查询所有未下班的员工...`);
      const { data: activeEmployees, error: attendanceError } = await client
        .from('attendance_records')
        .select('id, employee_id, date, employees!attendance_records_employee_id_employees_id_fk(name, employee_no)')
        .filter('clock_out_time', 'is', null);

      if (attendanceError) {
        this.logger.error(`查询在职员工失败: ${attendanceError.message}`);
        return;
      }

      if (!activeEmployees || activeEmployees.length === 0) {
        this.logger.log('没有需要自动下班的员工');
        return;
      }

      this.logger.log(`找到 ${activeEmployees.length} 名需要自动下班的员工`);

      // 3. 为每个员工执行下班打卡
      const clockOutTime = now.toISOString();
      let successCount = 0;
      let failCount = 0;

      for (const record of activeEmployees) {
        try {
          // 处理 Supabase 返回的关联数据（可能是数组）
          const employee = Array.isArray(record.employees) 
            ? record.employees[0] 
            : record.employees;
          
          // 更新打卡记录
          const { error: updateError } = await client
            .from('attendance_records')
            .update({
              clock_out_time: clockOutTime,
              is_auto_clock_out: true,
              auto_clock_out_reason: `系统自动下班(${timeLabel})`,
            })
            .eq('id', record.id);

          if (updateError) {
            this.logger.error(`员工 ${employee?.employee_no || record.employee_id} 自动下班失败: ${updateError.message}`);
            failCount++;
          } else {
            this.logger.log(`员工 ${employee?.employee_no}(${employee?.name}) 已自动下班`);
            successCount++;
          }
        } catch (err) {
          this.logger.error(`处理员工 ${record.employee_id} 时出错: ${err.message}`);
          failCount++;
        }
      }

      this.logger.log(`自动下班完成: 成功 ${successCount} 人, 失败 ${failCount} 人`);
    } catch (error) {
      this.logger.error(`自动下班打卡失败: ${error.message}`);
    }
  }

  // 自动结束所有运行中的机台
  private async autoEndMachineSessions(date: string, timeLabel: string) {
    const client = getSupabaseClient();
    
    // 查找所有运行中且未结束的机台记录（不限日期，处理跨天未下机的情况）
    const { data: activeMachines, error: machineError } = await client
      .from('employee_machines')
      .select('id, machine_id, employee_id, cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no)')
      .filter('end_time', 'is', null)
      .eq('status', 'active');
    
    if (machineError) {
      this.logger.error(`查询运行中机台失败: ${machineError.message}`);
      return;
    }
    
    this.logger.log(`查询未下机记录: 日期=${date}, 找到=${activeMachines?.length || 0}条`);

    if (!activeMachines || activeMachines.length === 0) {
      this.logger.log('没有需要自动下机的机台');
      return;
    }

    this.logger.log(`找到 ${activeMachines.length} 台需要自动下机的机台`);

    const now = new Date().toISOString();

    for (const machine of activeMachines) {
      try {
        // 处理 Supabase 返回的关联数据（可能是数组）
        const machineInfo = Array.isArray(machine.cnc_machines) 
          ? machine.cnc_machines[0] 
          : machine.cnc_machines;
        
        const { error: updateError } = await client
          .from('employee_machines')
          .update({
            end_time: now,
            status: 'completed',
            is_auto_end: true,
            auto_end_reason: `系统自动下机(${timeLabel})`,
          })
          .eq('id', machine.id);

        if (updateError) {
          this.logger.error(`机台 ${machineInfo?.machine_no || machine.machine_id} 自动下机失败: ${updateError.message}`);
        } else {
          this.logger.log(`机台 ${machineInfo?.machine_no} 已自动下机`);
          
          // 更新机台状态为空闲
          if (machine.machine_id) {
            const { error: machineUpdateError } = await client
              .from('cnc_machines')
              .update({ status: 'idle' })
              .eq('id', machine.machine_id);
            
            if (machineUpdateError) {
              this.logger.error(`更新机台 ${machineInfo?.machine_no} 状态失败: ${machineUpdateError.message}`);
            } else {
              this.logger.log(`机台 ${machineInfo?.machine_no} 状态已更新为空闲`);
            }
          }
        }
      } catch (err) {
        this.logger.error(`处理机台 ${machine.machine_id} 时出错: ${err.message}`);
      }
    }
  }

  // 手动触发自动下班（供API调用）
  async triggerAutoClockOut() {
    this.logger.log('手动触发自动下班...');
    await this.performAutoClockOut('手动触发');
    return { success: true, message: '自动下班已执行' };
  }

  // 每天凌晨3点清理90天前的数据
  @Cron('0 3 * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async cleanupOldData() {
    this.logger.log('开始执行90天数据清理...');
    
    const client = getSupabaseClient();
    const retentionDate = new Date();
    retentionDate.setDate(retentionDate.getDate() - 90);
    const dateStr = retentionDate.toISOString().split('T')[0];
    
    this.logger.log(`清理${dateStr}之前的数据...`);
    
    try {
      // 清理上机记录
      const { error: machineError } = await client
        .from('employee_machines')
        .delete()
        .lt('start_time', dateStr);
      
      if (machineError) {
        this.logger.error(`清理上机记录失败: ${machineError.message}`);
      } else {
        this.logger.log('上机记录清理完成');
      }
      
      // 清理考勤记录
      const { error: attendanceError } = await client
        .from('attendance_records')
        .delete()
        .lt('clock_in_time', dateStr);
      
      if (attendanceError) {
        this.logger.error(`清理考勤记录失败: ${attendanceError.message}`);
      } else {
        this.logger.log('考勤记录清理完成');
      }
      
      // 清理排程记录
      const { error: scheduleError } = await client
        .from('schedules')
        .delete()
        .lt('schedule_date', dateStr);
      
      if (scheduleError) {
        this.logger.error(`清理排程记录失败: ${scheduleError.message}`);
      } else {
        this.logger.log('排程记录清理完成');
      }
      
      // 清理生产记录
      const { error: productionError } = await client
        .from('production_records')
        .delete()
        .lt('production_date', dateStr);
      
      if (productionError) {
        this.logger.error(`清理生产记录失败: ${productionError.message}`);
      } else {
        this.logger.log('生产记录清理完成');
      }
      
      this.logger.log('90天数据清理完成');
    } catch (error) {
      this.logger.error(`数据清理失败: ${error.message}`);
    }
  }
}
