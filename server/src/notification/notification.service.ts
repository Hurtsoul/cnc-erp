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
    this.logger.log('Cron 任务已注册: 早上8点自动下班, 晚上8点自动下班');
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

  // 发送企业微信机器人消息（公共方法，供其他服务调用）
  async sendWechatNotification(webhookUrl: string, content: string) {
    return this.sendWechatWebhook(webhookUrl, content);
  }

  // 发送企业微信机器人消息
  private async sendWechatWebhook(webhookUrl: string, content: string) {
    try {
      // 清理URL，去除可能存在的前缀字符
      const cleanUrl = webhookUrl.replace(/^[^h]*/, '').trim();
      if (!cleanUrl.startsWith('https://')) {
        this.logger.error(`无效的webhook URL: ${webhookUrl}`);
        return false;
      }
      this.logger.log(`准备发送企业微信消息: ${content.substring(0, 200)}...`);
      const response = await fetch(cleanUrl, {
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

  // 生成日报Markdown内容（新格式：日期、班次、人员产能、装夹时间、机器效率、物料产量）
  private async generateDailyReportMarkdownEnhanced(date: string, contentOptions: string[]): Promise<string> {
    const client = getSupabaseClient();
    let markdown = `## 🏭 侯门卡诺工厂日报\n\n**📅 日期：${date}**\n\n`;

    // 计算夜班和白班的时间范围（使用北京时间 UTC+8）
    // 夜班：前一天20:00到当天08:00
    // 白班：当天08:00到当天20:00
    const prevDate = new Date(date);
    prevDate.setDate(prevDate.getDate() - 1);
    const prevDateStr = prevDate.toISOString().split('T')[0];
    
    // 使用 +08:00 时区标识，确保查询北京时间
    const nightShiftStart = `${prevDateStr}T20:00:00+08:00`;
    const nightShiftEnd = `${date}T08:00:00+08:00`;
    const dayShiftStart = `${date}T08:00:00+08:00`;
    const dayShiftEnd = `${date}T20:00:00+08:00`;

    // 获取员工信息用于显示（包括管理员，因为管理员也可能操作机器）
    const { data: employeesData } = await client
      .from('employees')
      .select('id, name, employee_no');

    // 获取机器信息
    const { data: machinesData } = await client
      .from('cnc_machines')
      .select('id, machine_no, name');

    const totalMachines = machinesData?.length || 40;

    // ========== 夜班数据 ==========
    markdown += `### 🌙 夜班（${prevDateStr} 20:00 - ${date} 08:00）\n\n`;

    // 夜班人员产能数据
    const { data: nightOps } = await client
      .from('employee_machines')
      .select(`
        id, employee_id, machine_id, start_time, end_time, 
        output_quantity, cavity_count, setup_time, production_time, part_number
      `)
      .gte('start_time', nightShiftStart)
      .lt('start_time', nightShiftEnd);

    if (nightOps && nightOps.length > 0) {
      // 按员工汇总夜班数据
      const nightByEmployee: Record<number, { 
        employee_id: number; 
        output_quantity: number; 
        total_production: number;
        cavity_count: number; 
        setup_time: number; 
        production_time: number;
        machine_time: number;
        machines: number[];
      }> = {};

      nightOps.forEach(op => {
        if (!nightByEmployee[op.employee_id]) {
          nightByEmployee[op.employee_id] = {
            employee_id: op.employee_id,
            output_quantity: 0,
            total_production: 0,
            cavity_count: 0,
            setup_time: 0,
            production_time: 0,
            machine_time: 0,
            machines: []
          };
        }
        nightByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 总产量 = Σ(当班产量 × 模穴数)
        nightByEmployee[op.employee_id].total_production += (op.output_quantity || 0) * (op.cavity_count || 1);
        // 累加装夹时间（setup_time 是秒，需要乘以产量）
        nightByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        nightByEmployee[op.employee_id].production_time += (op.production_time || 0) * (op.output_quantity || 0);
        // 计算上机时间（end_time - start_time，秒）
        if (op.start_time && op.end_time) {
          const startTime = new Date(op.start_time).getTime();
          const endTime = new Date(op.end_time).getTime();
          nightByEmployee[op.employee_id].machine_time += (endTime - startTime) / 1000;
        }
        if (!nightByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          nightByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        // 取最大的 cavity_count
        if (op.cavity_count && op.cavity_count > nightByEmployee[op.employee_id].cavity_count) {
          nightByEmployee[op.employee_id].cavity_count = op.cavity_count;
        }
      });

      markdown += `| 人员 | 总产量(件) | 上机时间(h) | 装夹时间(h) | 操作机台数 |\n|------|------------|-------------|-------------|------------|\n`;
      
      Object.values(nightByEmployee).forEach(empData => {
        const emp = employeesData?.find(e => e.id === empData.employee_id);
        const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empData.employee_id}`;
        // 上机时间 = 总秒数 / 3600 转为小时，精确到2位小数
        const machineHours = (empData.machine_time / 3600).toFixed(2);
        // 装夹时间 = Σ(装夹时间秒 × 产量) / 3600 转为小时，精确到2位小数
        const setupHours = (empData.setup_time / 3600).toFixed(2);
        markdown += `| ${empName} | ${empData.total_production} | ${machineHours} | ${setupHours} | ${empData.machines.length} |\n`;
      });
      markdown += `\n`;

      // 夜班机器运行效率
      const nightRunningMachines = new Set(nightOps.map(m => m.machine_id)).size;
      const nightEfficiency = Math.round(nightRunningMachines / totalMachines * 100);
      markdown += `**机器运行效率：** ${nightRunningMachines}/${totalMachines} 台 (${nightEfficiency}%)\n\n`;

      // 夜班物料产量（按料号汇总，产量 = output_quantity × cavity_count）
      const nightMaterialOutput: Record<string, number> = {};
      nightOps.forEach(op => {
        if (op.part_number) {
          const actualOutput = (op.output_quantity || 0) * (op.cavity_count || 1);
          nightMaterialOutput[op.part_number] = (nightMaterialOutput[op.part_number] || 0) + actualOutput;
        }
      });

      if (Object.keys(nightMaterialOutput).length > 0) {
        markdown += `**物料产量：**\n`;
        Object.entries(nightMaterialOutput).forEach(([part, output]) => {
          markdown += `- ${part}: ${output} 件\n`;
        });
        markdown += `\n`;
      }
    } else {
      markdown += `夜班无生产记录。\n\n`;
    }

    // ========== 白班数据 ==========
    markdown += `### ☀️ 白班（${date} 08:00 - ${date} 20:00）\n\n`;

    // 白班人员产能数据
    const { data: dayOps } = await client
      .from('employee_machines')
      .select(`
        id, employee_id, machine_id, start_time, end_time, 
        output_quantity, cavity_count, setup_time, production_time, part_number
      `)
      .gte('start_time', dayShiftStart)
      .lt('start_time', dayShiftEnd);

    if (dayOps && dayOps.length > 0) {
      // 按员工汇总白班数据
      const dayByEmployee: Record<number, { 
        employee_id: number; 
        output_quantity: number; 
        total_production: number;
        cavity_count: number; 
        setup_time: number; 
        production_time: number;
        machine_time: number;
        machines: number[];
      }> = {};

      dayOps.forEach(op => {
        if (!dayByEmployee[op.employee_id]) {
          dayByEmployee[op.employee_id] = {
            employee_id: op.employee_id,
            output_quantity: 0,
            total_production: 0,
            cavity_count: 0,
            setup_time: 0,
            production_time: 0,
            machine_time: 0,
            machines: []
          };
        }
        dayByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 总产量 = Σ(当班产量 × 模穴数)
        dayByEmployee[op.employee_id].total_production += (op.output_quantity || 0) * (op.cavity_count || 1);
        // 累加装夹时间（setup_time 是秒，需要乘以产量）
        dayByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        dayByEmployee[op.employee_id].production_time += (op.production_time || 0) * (op.output_quantity || 0);
        // 计算上机时间（end_time - start_time，秒）
        if (op.start_time && op.end_time) {
          const startTime = new Date(op.start_time).getTime();
          const endTime = new Date(op.end_time).getTime();
          dayByEmployee[op.employee_id].machine_time += (endTime - startTime) / 1000;
        }
        if (!dayByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          dayByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        if (op.cavity_count && op.cavity_count > dayByEmployee[op.employee_id].cavity_count) {
          dayByEmployee[op.employee_id].cavity_count = op.cavity_count;
        }
      });

      markdown += `| 人员 | 总产量(件) | 上机时间(h) | 装夹时间(h) | 操作机台数 |\n|------|------------|-------------|-------------|------------|\n`;
      
      Object.values(dayByEmployee).forEach(empData => {
        const emp = employeesData?.find(e => e.id === empData.employee_id);
        const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empData.employee_id}`;
        // 上机时间 = 总秒数 / 3600 转为小时，精确到2位小数
        const machineHours = (empData.machine_time / 3600).toFixed(2);
        // 装夹时间 = Σ(装夹时间秒 × 产量) / 3600 转为小时，精确到2位小数
        const setupHours = (empData.setup_time / 3600).toFixed(2);
        markdown += `| ${empName} | ${empData.total_production} | ${machineHours} | ${setupHours} | ${empData.machines.length} |\n`;
      });
      markdown += `\n`;

      const dayRunningMachines = new Set(dayOps.map(m => m.machine_id)).size;
      const dayEfficiency = Math.round(dayRunningMachines / totalMachines * 100);
      markdown += `**机器运行效率：** ${dayRunningMachines}/${totalMachines} 台 (${dayEfficiency}%)\n\n`;

      // 白班物料产量（产量 = output_quantity × cavity_count）
      const dayMaterialOutput: Record<string, number> = {};
      dayOps.forEach(op => {
        if (op.part_number) {
          const actualOutput = (op.output_quantity || 0) * (op.cavity_count || 1);
          dayMaterialOutput[op.part_number] = (dayMaterialOutput[op.part_number] || 0) + actualOutput;
        }
      });

      if (Object.keys(dayMaterialOutput).length > 0) {
        markdown += `**物料产量：**\n`;
        Object.entries(dayMaterialOutput).forEach(([part, output]) => {
          markdown += `- ${part}: ${output} 件\n`;
        });
        markdown += `\n`;
      }
    } else {
      markdown += `白班无生产记录。\n\n`;
    }

    // ========== 当日汇总 ==========
    markdown += `### 📊 当日汇总\n\n`;
    
    const allOps = [...(nightOps || []), ...(dayOps || [])];
    // 总产量 = Σ(当班产量 × 模穴数)
    const totalOutput = allOps.reduce((sum, op) => sum + (op.output_quantity || 0) * (op.cavity_count || 1), 0);
    // 装夹时间和 = Σ(装夹时间秒 × 产量)
    const totalSetupTime = allOps.reduce((sum, op) => sum + (op.setup_time || 0) * (op.output_quantity || 0), 0);
    // 总生产时间 = Σ(生产时间秒 × 产量)
    const totalProductionTime = allOps.reduce((sum, op) => sum + (op.production_time || 0) * (op.output_quantity || 0), 0);
    const allRunningMachines = new Set(allOps.map(m => m.machine_id)).size;
    const overallEfficiency = Math.round(allRunningMachines / totalMachines * 100);

    // 出勤人数（夜班+白班去重）
    const nightEmployeeIds = new Set((nightOps || []).map(op => op.employee_id));
    const dayEmployeeIds = new Set((dayOps || []).map(op => op.employee_id));
    const allEmployeeIds = new Set([...nightEmployeeIds, ...dayEmployeeIds]);

    markdown += `| 指标 | 数值 |\n|------|------|\n`;
    markdown += `| 👥 出勤人数 | ${allEmployeeIds.size} 人 (夜班${nightEmployeeIds.size}，白班${dayEmployeeIds.size}) |\n`;
    markdown += `| 📦 总产量 | ${totalOutput} 件 |\n`;
    markdown += `| ⏱️ 总装夹时间 | ${(totalSetupTime / 3600).toFixed(2)} 小时 |\n`;
    markdown += `| ⏱️ 总生产时间 | ${(totalProductionTime / 3600).toFixed(2)} 小时 |\n`;
    markdown += `| 🔧 运行机台 | ${allRunningMachines}/${totalMachines} 台 |\n`;
    markdown += `| 📈 运行效率 | ${overallEfficiency}% |\n\n`;

    markdown += `---\n⏰ 发送时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
    return markdown;
  }

  // 生成周报Markdown内容（新格式：日期范围、班次汇总、人员产能、装夹时间、机器效率、物料产量）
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

    // 获取员工信息（包括管理员）
    const { data: employeesData } = await client
      .from('employees')
      .select('id, name, employee_no');

    // 获取机器总数
    const { data: machinesData } = await client
      .from('cnc_machines')
      .select('id');
    const totalMachines = machinesData?.length || 40;

    // 获取本周所有生产数据（使用北京时间 UTC+8）
    const { data: weekOps } = await client
      .from('employee_machines')
      .select(`
        id, employee_id, machine_id, start_time, end_time, 
        output_quantity, cavity_count, setup_time, production_time, part_number
      `)
      .gte('start_time', `${mondayStr}T00:00:00+08:00`)
      .lte('start_time', `${sundayStr}T23:59:59+08:00`);

    if (weekOps && weekOps.length > 0) {
      // ========== 夜班汇总 ==========
      markdown += `### 🌙 夜班汇总\n\n`;
      
      // 收集所有夜班数据（周一到周日，每天的夜班，使用北京时间判定）
      const nightShiftOps = weekOps.filter(op => {
        if (!op.start_time) return false;
        const startTime = new Date(op.start_time);
        // 转换为北京时间（UTC+8）
        const bjHour = (startTime.getUTCHours() + 8) % 24;
        // 夜班：20:00-08:00（即20点到次日8点）
        return bjHour >= 20 || bjHour < 8;
      });

      // 按员工汇总夜班数据
      const nightByEmployee: Record<number, { 
        output_quantity: number; 
        total_production: number; // 含模穴数的总产量
        setup_time: number; 
        machines: number[];
        shifts: number;
      }> = {};

      nightShiftOps.forEach(op => {
        if (!nightByEmployee[op.employee_id]) {
          nightByEmployee[op.employee_id] = {
            output_quantity: 0,
            total_production: 0,
            setup_time: 0,
            machines: [],
            shifts: 0
          };
        }
        nightByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 总产量 = Σ(当班产量 × 模穴数)
        nightByEmployee[op.employee_id].total_production += (op.output_quantity || 0) * (op.cavity_count || 1);
        // 装夹时间和 = Σ(装夹时间秒 × 产量)
        nightByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        if (!nightByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          nightByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        nightByEmployee[op.employee_id].shifts++;
      });

      if (Object.keys(nightByEmployee).length > 0) {
        markdown += `| 人员 | 总产量(件) | 装夹时间(h) | 操作机台数 | 出勤班次 |\n|------|------------|-------------|------------|----------|\n`;
        
        Object.entries(nightByEmployee).forEach(([empId, empData]) => {
          const emp = employeesData?.find(e => e.id === Number(empId));
          const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empId}`;
          const setupHours = (empData.setup_time / 3600).toFixed(2);
          markdown += `| ${empName} | ${empData.total_production} | ${setupHours} | ${empData.machines.length} | ${empData.shifts} |\n`;
        });
        markdown += `\n`;
      } else {
        markdown += `本周夜班无生产记录。\n\n`;
      }

      // ========== 白班汇总 ==========
      markdown += `### ☀️ 白班汇总\n\n`;
      
      const dayShiftOps = weekOps.filter(op => {
        if (!op.start_time) return false;
        const startTime = new Date(op.start_time);
        // 转换为北京时间（UTC+8）
        const bjHour = (startTime.getUTCHours() + 8) % 24;
        // 白班：08:00-20:00
        return bjHour >= 8 && bjHour < 20;
      });

      const dayByEmployee: Record<number, { 
        output_quantity: number; 
        total_production: number; // 含模穴数的总产量
        setup_time: number; 
        machines: number[];
        shifts: number;
      }> = {};

      dayShiftOps.forEach(op => {
        if (!dayByEmployee[op.employee_id]) {
          dayByEmployee[op.employee_id] = {
            output_quantity: 0,
            total_production: 0,
            setup_time: 0,
            machines: [],
            shifts: 0
          };
        }
        dayByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 总产量 = Σ(当班产量 × 模穴数)
        dayByEmployee[op.employee_id].total_production += (op.output_quantity || 0) * (op.cavity_count || 1);
        // 装夹时间和 = Σ(装夹时间秒 × 产量)
        dayByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        if (!dayByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          dayByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        dayByEmployee[op.employee_id].shifts++;
      });

      if (Object.keys(dayByEmployee).length > 0) {
        markdown += `| 人员 | 总产量(件) | 装夹时间(h) | 操作机台数 | 出勤班次 |\n|------|------------|-------------|------------|----------|\n`;
        
        Object.entries(dayByEmployee).forEach(([empId, empData]) => {
          const emp = employeesData?.find(e => e.id === Number(empId));
          const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empId}`;
          const setupHours = (empData.setup_time / 3600).toFixed(2);
          markdown += `| ${empName} | ${empData.total_production} | ${setupHours} | ${empData.machines.length} | ${empData.shifts} |\n`;
        });
        markdown += `\n`;
      } else {
        markdown += `本周白班无生产记录。\n\n`;
      }

      // ========== 周汇总 ==========
      markdown += `### 📊 周汇总\n\n`;

      // 总产量 = Σ(当班产量 × 模穴数)
      const totalOutput = weekOps.reduce((sum, op) => sum + (op.output_quantity || 0) * (op.cavity_count || 1), 0);
      // 装夹时间和 = Σ(装夹时间秒 × 产量)
      const totalSetupTime = weekOps.reduce((sum, op) => sum + (op.setup_time || 0) * (op.output_quantity || 0), 0);
      // 总生产时间 = Σ(生产时间秒 × 产量)
      const totalProductionTime = weekOps.reduce((sum, op) => sum + (op.production_time || 0) * (op.output_quantity || 0), 0);
      const weekRunningMachines = new Set(weekOps.map(m => m.machine_id)).size;
      const weekEfficiency = Math.round(weekRunningMachines / totalMachines * 100);
      const weekEmployeeIds = new Set(weekOps.map(op => op.employee_id));

      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `| 👥 出勤人数 | ${weekEmployeeIds.size} 人 |\n`;
      markdown += `| 📦 周总产量 | ${totalOutput} 件 |\n`;
      markdown += `| ⏱️ 周装夹时间 | ${(totalSetupTime / 3600).toFixed(2)} 小时 |\n`;
      markdown += `| ⏱️ 周生产时间 | ${(totalProductionTime / 3600).toFixed(2)} 小时 |\n`;
      markdown += `| 🔧 运行机台 | ${weekRunningMachines}/${totalMachines} 台 |\n`;
      markdown += `| 📈 运行效率 | ${weekEfficiency}% |\n\n`;

      // ========== 物料产量汇总（产量 = output_quantity × cavity_count） ==========
      const materialOutput: Record<string, number> = {};
      weekOps.forEach(op => {
        if (op.part_number) {
          const actualOutput = (op.output_quantity || 0) * (op.cavity_count || 1);
          materialOutput[op.part_number] = (materialOutput[op.part_number] || 0) + actualOutput;
        }
      });

      if (Object.keys(materialOutput).length > 0) {
        markdown += `### 📦 物料产量汇总\n\n`;
        markdown += `| 料号 | 周产量(件) |\n|------|------------|\n`;
        Object.entries(materialOutput).forEach(([part, output]) => {
          markdown += `| ${part} | ${output} |\n`;
        });
        markdown += `\n`;
      }

    } else {
      markdown += `本周无生产记录。\n\n`;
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
    
    // 使用北京时间 UTC+8 查询当天数据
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
      .gte('start_time', `${date}T00:00:00+08:00`)
      .lte('start_time', `${date}T23:59:59+08:00`)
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

  // 每小时检查是否需要发送日报（根据配置时间）
  @Cron('* * * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async sendDailyReport() {
    try {
      const config = await this.getEmailConfig();
      
      // 获取配置的发送时间（格式：HH:MM）
      const configTime = config?.send_time || '18:00';
      const configParts = configTime.split(':');
      const configHour = parseInt(configParts[0]);
      const configMinute = parseInt(configParts[1] || '0');
      
      // 获取北京时间（UTC+8）
      const now = new Date();
      const beijingTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const currentHour = beijingTime.getUTCHours();
      const currentMinute = beijingTime.getUTCMinutes();
      
      this.logger.log(`检查日报发送时间 - 配置时间: ${configTime}, 当前北京时间: ${currentHour}:${currentMinute.toString().padStart(2, '0')}`);
      
      // 只在配置的时间点触发（比较小时和分钟）
      if (currentHour !== configHour || currentMinute !== configMinute) {
        return;
      }
      
      this.logger.log(`开始发送每日综合日报（配置时间：${configTime}，北京时间：${beijingTime.toISOString()}）...`);
      
      // 使用北京时间日期，避免UTC时区偏移导致日期不匹配
      const beijingNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const today = beijingNow.toISOString().split('T')[0];
      
      // 根据配置选择发送日报或周报
      const reportType = config?.report_type || 'daily';
      const contentOptions = reportType === 'daily'
        ? (config?.daily_content || ['production', 'material', 'equipment', 'attendance'])
        : (config?.weekly_content || ['production_summary', 'material_stock', 'equipment_oee', 'personnel_perf']);

      // 发送企业微信消息
      if (config?.webhook_url) {
        let markdown: string;
        if (reportType === 'weekly') {
          markdown = await this.generateWeeklyReportMarkdown(today, contentOptions);
        } else {
          markdown = await this.generateDailyReportMarkdownEnhanced(today, contentOptions);
        }
        const success = await this.sendWechatWebhook(config.webhook_url, markdown);
        if (success) {
          this.logger.log(`${reportType === 'weekly' ? '周报' : '日报'}已通过企业微信发送`);
        } else {
          this.logger.error('企业微信发送失败');
        }
      } else {
        this.logger.warn('未配置企业微信webhook，跳过发送');
      }
    } catch (error) {
      this.logger.error(`发送日报失败: ${error.message}`);
    }
  }

  // 手动触发发送日报
  async sendReportManually(date?: string, reportType?: 'daily' | 'weekly') {
    // 使用北京时间日期，避免UTC时区偏移导致日期不匹配
    const beijingNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const targetDate = date || beijingNow.toISOString().split('T')[0];
    const config = await this.getEmailConfig();
    
    const type = reportType || config?.report_type || 'daily';
    const contentOptions = type === 'daily'
      ? (config?.daily_content || ['production', 'material', 'equipment', 'attendance'])
      : (config?.weekly_content || ['production_summary', 'material_stock', 'equipment_oee', 'personnel_perf']);

    if (config?.webhook_url) {
      let markdown: string;
      if (type === 'weekly') {
        markdown = await this.generateWeeklyReportMarkdown(targetDate, contentOptions);
      } else {
        markdown = await this.generateDailyReportMarkdownEnhanced(targetDate, contentOptions);
      }
      this.logger.log(`生成${type === 'weekly' ? '周报' : '日报'}内容:\n${markdown}`);
      await this.sendWechatWebhook(config.webhook_url, markdown);
      return { success: true, message: `${type === 'weekly' ? '周报' : '日报'}已发送，日期: ${targetDate}` };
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

  // 每小时检查是否需要发送设备运行报表邮件（根据配置时间）
  @Cron('* * * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async sendEquipmentReportEmail() {
    try {
      const config = await this.getEmailConfig();
      
      // 获取配置的发送时间（格式：HH:MM）
      const configTime = config?.equipment_report_time || '18:00';
      const configParts = configTime.split(':');
      const configHour = parseInt(configParts[0]);
      const configMinute = parseInt(configParts[1] || '0');
      
      // 获取北京时间（UTC+8）
      const now = new Date();
      const beijingTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const currentHour = beijingTime.getUTCHours();
      const currentMinute = beijingTime.getUTCMinutes();
      
      this.logger.log(`检查设备报表发送时间 - 配置时间: ${configTime}, 当前北京时间: ${currentHour}:${currentMinute.toString().padStart(2, '0')}`);
      
      // 只在配置的时间点触发（比较小时和分钟）
      if (currentHour !== configHour || currentMinute !== configMinute) {
        return;
      }
      
      this.logger.log(`开始发送设备运行报表邮件（配置时间：${configTime}，北京时间：${beijingTime.toISOString()}）...`);
      
      // 检查是否配置了接收邮箱
      if (!config?.equipment_report_email) {
        this.logger.log('未配置设备报表接收邮箱，跳过发送');
        return;
      }

      // 使用北京时间日期，避免UTC时区偏移导致日期不匹配
      const beijingNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const today = beijingNow.toISOString().split('T')[0];
      
      // 检查当天是否有生产记录，避免发送空报表
      const countClient = getSupabaseClient();
      const { count, error: countError } = await countClient
        .from('employee_machines')
        .select('id', { count: 'exact', head: true })
        .gte('start_time', `${today}T00:00:00+08:00`)
        .lt('start_time', `${today}T23:59:59+08:00`);
      
      if (countError) {
        this.logger.error(`查询生产记录失败: ${countError.message}`);
      }
      
      if (!count || count === 0) {
        this.logger.warn(`[${today}] 无生产记录，跳过发送设备报表邮件`);
        return;
      }
      
      // 调用导出报表方法获取完整的Excel内容（与手动导出一致）
      const buffer = await this.reportsService.exportEquipmentReport(today);
      
      if (!buffer) {
        this.logger.warn('设备运行报表数据为空，跳过发送');
        return;
      }

      // 发送邮件
      await this.sendEquipmentEmailWithOptions({
        to: config.equipment_report_email,
        date: today,
        buffer: buffer,
      });

      this.logger.log(`设备运行报表已发送至: ${config.equipment_report_email}`);
    } catch (error) {
      this.logger.error(`发送设备运行报表失败: ${error.message}`);
    }
  }

  // 发送设备报表邮件
  private async sendEquipmentEmailWithOptions(options: {
    to: string;
    date: string;
    buffer: Buffer;
  }) {
    const config = await this.getEmailConfig();
    
    const subject = `设备运行日报 - ${options.date}`;
    const text = `
CNC工厂设备运行日报

日期: ${options.date}

请查看附件中的设备运行报表Excel文件，包含：
- 设备运行详情（机台编号、员工、时间、状态、产量等）
- 汇总统计（运行机台数、参与员工数、总工时、总产量）

此邮件由CNC工厂管理系统自动发送。
    `.trim();

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    h1 { color: #1890ff; border-bottom: 2px solid #1890ff; padding-bottom: 10px; }
    .content { margin: 20px 0; }
    .footer { margin-top: 20px; padding-top: 20px; border-top: 1px solid #eee; color: #999; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>🔧 CNC工厂设备运行日报</h1>
    <p>日期: <strong>${options.date}</strong></p>
    
    <div class="content">
      <p>请查看附件中的设备运行报表Excel文件，包含：</p>
      <ul>
        <li>设备运行详情（机台编号、员工、时间、状态、产量等）</li>
        <li>汇总统计（运行机台数、参与员工数、总工时、总产量）</li>
      </ul>
    </div>

    <div class="footer">
      <p>此邮件由CNC工厂管理系统自动发送</p>
      <p>发送时间: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</p>
    </div>
  </div>
</body>
</html>
    `.trim();

    if (this.transporter) {
      const info = await this.transporter.sendMail({
        from: config?.smtp_user || 'noreply@example.com',
        to: options.to,
        subject: subject,
        text: text,
        html: html,
        attachments: [
          {
            filename: `设备运行报表_${options.date}.xlsx`,
            content: options.buffer,
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
        ],
      });
      this.logger.log(`设备报表邮件发送成功: ${info.messageId}`);
    } else {
      this.logger.log('===== 模拟发送设备报表邮件 =====');
      this.logger.log(`收件人: ${options.to}`);
      this.logger.log(`主题: ${subject}`);
      this.logger.log(`附件: 设备运行报表_${options.date}.xlsx`);
      this.logger.log('=================================');
    }
  }

  // 手动发送设备报表（使用与导出报表相同的内容）
  async sendEquipmentReportManually(date?: string, email?: string) {
    // 使用北京时间日期，避免UTC时区偏移导致日期不匹配
    const beijingNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const targetDate = date || beijingNow.toISOString().split('T')[0];
    const config = await this.getEmailConfig();
    const targetEmail = email || config?.equipment_report_email;
    
    if (!targetEmail) {
      return { success: false, message: '未配置设备报表接收邮箱' };
    }

    // 检查指定日期是否有生产记录
    const manualCountClient = getSupabaseClient();
    const { count, error: countError } = await manualCountClient
      .from('employee_machines')
      .select('id', { count: 'exact', head: true })
      .gte('start_time', `${targetDate}T00:00:00+08:00`)
      .lt('start_time', `${targetDate}T23:59:59+08:00`);

    if (countError) {
      this.logger.error(`查询生产记录失败: ${countError.message}`);
    }

    if (!count || count === 0) {
      return { success: false, message: `${targetDate} 没有生产记录，无法发送报表` };
    }

    // 调用导出报表方法获取完整的Excel内容（与手动导出一致）
    const buffer = await this.reportsService.exportEquipmentReport(targetDate);
    
    if (!buffer) {
      return { success: false, message: `${targetDate} 没有设备运行数据` };
    }

    await this.sendEquipmentEmailWithOptions({
      to: targetEmail,
      date: targetDate,
      buffer: buffer,
    });

    return { success: true, message: `设备运行报表已发送至 ${targetEmail}` };
  }
}
