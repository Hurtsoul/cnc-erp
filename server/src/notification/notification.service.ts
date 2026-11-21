import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { releaseMachines } from '../utils/machine-release'
import { Cron, CronExpression } from '@nestjs/schedule';
import * as nodemailer from 'nodemailer';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { ExportService } from '../export/export.service';
import { ReportsService } from '../reports/reports.service';

// ================== 订单交期预警 ==================
// 规则1: 物料5天未到位  → 企业微信通知
// 规则2: 订单交期预警  → 交期已逾期 / 交期在 N 天内到期 / 无交期且下单满 3 天未完成
//        （以交期 deadline 为核心，网页/小程序新增订单只要填了交期即可立刻进入预警）

export const MATERIAL_ALERT_DAYS = 5;
export const ORDER_ALERT_DAYS = 3;
/** 交期临近阈值：距交期 <= 3 天即预警 */
export const ORDER_DEADLINE_WARN_DAYS = ORDER_ALERT_DAYS;

export interface DeliveryAlertOrder {
  id: number;
  order_no: string;
  customer_name?: string;
  product_name?: string;
  part_number?: string;
  priority?: number;
  status?: string;
  material_status?: string;
  created_at?: string;
  deadline?: string;
  tracking_no?: string;
}

export interface DeliveryAlertHit {
  id: number;
  order_no: string;
  customer_name?: string;
  product_name?: string;
  part_number?: string;
  priority?: string;
  status?: string;
  created_at?: string;
  deadline?: string;
  tracking_no?: string;
  days: string;
  daysNum: number;
  /** 距交期剩余天数（负数=已逾期；null=未填交期） */
  remain_days?: number | null;
  /** overdue=已逾期；due_soon=交期临近；stale=无交期且下单较久未完成 */
  reason?: 'overdue' | 'due_soon' | 'stale';
  alert_type: 'material' | 'order';
  alerted?: boolean;
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** 取某时刻对应的北京时间自然日（YYYY-MM-DD） */
function beijingDay(ts: number): string {
  return new Date(ts + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

/** 两个 YYYY-MM-DD 之间相差的天数（to - from） */
function dayGap(fromDay: string, toDay: string): number {
  return Math.round(
    (Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / ONE_DAY_MS,
  );
}

// 判定交期预警：返回物料预警 + 订单交期预警（纯函数，无副作用，便于单元测试）
export function classifyDeliveryAlerts(
  orders: DeliveryAlertOrder[],
  now: number = Date.now(),
  alerted = new Map<string, Set<number>>(),
): { material: DeliveryAlertHit[]; order: DeliveryAlertHit[] } {
  const fiveDays = MATERIAL_ALERT_DAYS * ONE_DAY_MS;
  const today = beijingDay(now);
  const material: DeliveryAlertHit[] = [];
  const order: DeliveryAlertHit[] = [];

  for (const it of orders) {
    const createdAt = it.created_at ? new Date(it.created_at).getTime() : NaN;
    const createdOk = !isNaN(createdAt);
    const deadlineTs = it.deadline ? new Date(it.deadline).getTime() : NaN;
    const remainDays = isNaN(deadlineTs) ? null : dayGap(today, beijingDay(deadlineTs));
    // 既无创建时间也无交期的订单无法判定，直接跳过
    if (!createdOk && remainDays === null) continue;

    const day = createdOk ? Math.floor((now - createdAt) / ONE_DAY_MS) : 0;
    const priorityDesc = it.priority ? `P${it.priority}` : '—';
    const base = {
      id: it.id,
      order_no: it.order_no,
      customer_name: it.customer_name,
      product_name: it.product_name,
      part_number: it.part_number,
      priority: priorityDesc,
      status: it.status,
      created_at: it.created_at,
      deadline: it.deadline,
      tracking_no: it.tracking_no,
      days: `${day}天`,
      daysNum: day,
      remain_days: remainDays,
    };

    if (createdOk && it.material_status === 'pending_arrival' && now - createdAt >= fiveDays) {
      material.push({
        ...base,
        alert_type: 'material',
        alerted: alerted.get('material')?.has(it.id) || false,
      });
    }

    const notDone = !['completed', 'cancelled'].includes(it.status || '');
    if (!notDone) continue;

    let hit = false;
    let daysText = `${day}天`;
    let reason: 'overdue' | 'due_soon' | 'stale' = 'stale';

    if (remainDays !== null && remainDays < 0) {
      // 已过交期仍未完成（逾期订单必须报警，之前被过滤掉了）
      hit = true;
      reason = 'overdue';
      daysText = `逾期 ${-remainDays} 天`;
    } else if (remainDays !== null && remainDays <= ORDER_DEADLINE_WARN_DAYS) {
      // 交期在 N 天内 / 今天到期
      hit = true;
      reason = 'due_soon';
      daysText = remainDays === 0 ? '今日到期' : `剩 ${remainDays} 天`;
    } else if (createdOk && day >= ORDER_ALERT_DAYS) {
      // 无交期（或交期还很远）但下单已满 N 天仍未完成
      hit = true;
      reason = 'stale';
      daysText = `${day}天`;
    }

    if (hit) {
      order.push({
        ...base,
        days: daysText,
        reason,
        alert_type: 'order',
        alerted: alerted.get('order')?.has(it.id) || false,
      });
    }
  }

  // 物料：等待越久的排前面
  material.sort((a, b) => b.daysNum - a.daysNum);
  // 订单：逾期 > 交期临近 > 下单较久；同组内交期越近越靠前
  const rank = { overdue: 0, due_soon: 1, stale: 2 } as const;
  order.sort((a, b) => {
    const ra = rank[a.reason || 'stale'];
    const rb = rank[b.reason || 'stale'];
    if (ra !== rb) return ra - rb;
    const da = a.remain_days;
    const db = b.remain_days;
    if (da !== null && da !== undefined && db !== null && db !== undefined && da !== db) {
      return da - db;
    }
    return b.daysNum - a.daysNum;
  });

  return { material, order };
}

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
    // 服务可能在 Cron 触发点之后才启动（如部署/重启），
    // 默认 @Cron 不会补执行错过的任务，这里做一次启动补偿，避免漏打卡。
    // 延迟执行，等待数据库连接等依赖就绪。
    setTimeout(() => {
      this.catchUpMissedAutoClockOut().catch((err) => {
        this.logger.error(`启动补偿自动下班检查失败: ${err?.message || err}`);
      });
    }, 10_000);
  }

  /**
   * 启动补偿：检查今天 8:00 / 20:00 的自动下班是否因服务未运行而漏执行。
   * 幂等判定依据：attendance_records.clock_out_time is null（未下班）。
   * - 当前已过 08:00：补执行早上批次（清掉跨天/凌晨遗留的未下班）
   * - 当前已过 20:00：补执行晚上批次
   * 由于 performAutoClockOut 只更新 clock_out_time 仍为 null 的记录，
   * 已正常下班或已被 Cron 处理的记录不会被重复处理，天然幂等。
   */
  private async catchUpMissedAutoClockOut() {
    const now = new Date();
    // 北京时间（UTC+8）
    const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const hour = beijing.getUTCHours();
    const minute = beijing.getUTCMinutes();
    const curMin = hour * 60 + minute;

    const slots: Array<{ label: string; atMin: number }> = [
      { label: '08:00', atMin: 8 * 60 },
      { label: '20:00', atMin: 20 * 60 },
    ];

    for (const slot of slots) {
      if (curMin <= slot.atMin) continue; // 触发点还没到，交给 Cron
      // 该批次截止时刻（真实 UTC）
      const slotDate = new Date(beijing.getTime());
      slotDate.setUTCHours(Math.floor(slot.atMin / 60), slot.atMin % 60, 0, 0);
      const cutoffUtc = new Date(slotDate.getTime() - 8 * 60 * 60 * 1000);
      // 仅统计“截止时刻之前上班且仍未下班”的记录，
      // 避免把该批次之后才上晚班的员工误判为漏下班。
      const client = getSupabaseClient();
      const { count, error } = await client
        .from('attendance_records')
        .select('id', { count: 'exact', head: true })
        .filter('clock_out_time', 'is', null)
        .lte('clock_in_time', cutoffUtc.toISOString());
      if (error) {
        this.logger.error(`补偿检查(${slot.label})查询失败: ${error.message}`);
        continue;
      }
      if (count && count > 0) {
        this.logger.warn(
          `检测到启动时间已晚于 ${slot.label} 且仍有 ${count} 人未下班，执行启动补偿自动下班...`,
        );
        await this.performAutoClockOut(`启动补偿(${slot.label})`);
        // 一次补偿即可处理全部符合条件的记录，无需再跑第二个时间点
        break;
      }
    }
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
        cavity_count: number; 
        setup_time: number; 
        production_time: number;
        machines: number[];
      }> = {};

      nightOps.forEach(op => {
        if (!nightByEmployee[op.employee_id]) {
          nightByEmployee[op.employee_id] = {
            employee_id: op.employee_id,
            output_quantity: 0,
            cavity_count: 0,
            setup_time: 0,
            production_time: 0,
            machines: []
          };
        }
        nightByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 累加装夹时间（setup_time 是秒，需要乘以产量）
        nightByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        nightByEmployee[op.employee_id].production_time += (op.production_time || 0) * (op.output_quantity || 0);
        if (!nightByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          nightByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        // 取最大的 cavity_count
        if (op.cavity_count && op.cavity_count > nightByEmployee[op.employee_id].cavity_count) {
          nightByEmployee[op.employee_id].cavity_count = op.cavity_count;
        }
      });

      markdown += `| 人员 | 产能(件) | 装夹时间(h) | 操作机台数 |\n|------|----------|-------------|------------|\n`;
      
      Object.values(nightByEmployee).forEach(empData => {
        const emp = employeesData?.find(e => e.id === empData.employee_id);
        const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empData.employee_id}`;
        // 装夹时间 = Σ(装夹时间秒 × 产量) / 3600 转为小时，精确到2位小数
        const setupHours = (empData.setup_time / 3600).toFixed(2);
        markdown += `| ${empName} | ${empData.output_quantity} | ${setupHours} | ${empData.machines.length} |\n`;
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
        cavity_count: number; 
        setup_time: number; 
        production_time: number;
        machines: number[];
      }> = {};

      dayOps.forEach(op => {
        if (!dayByEmployee[op.employee_id]) {
          dayByEmployee[op.employee_id] = {
            employee_id: op.employee_id,
            output_quantity: 0,
            cavity_count: 0,
            setup_time: 0,
            production_time: 0,
            machines: []
          };
        }
        dayByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 累加装夹时间（setup_time 是秒，需要乘以产量）
        dayByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        dayByEmployee[op.employee_id].production_time += (op.production_time || 0) * (op.output_quantity || 0);
        if (!dayByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          dayByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        if (op.cavity_count && op.cavity_count > dayByEmployee[op.employee_id].cavity_count) {
          dayByEmployee[op.employee_id].cavity_count = op.cavity_count;
        }
      });

      markdown += `| 人员 | 产能(件) | 装夹时间(h) | 操作机台数 |\n|------|----------|-------------|------------|\n`;
      
      Object.values(dayByEmployee).forEach(empData => {
        const emp = employeesData?.find(e => e.id === empData.employee_id);
        const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empData.employee_id}`;
        // 装夹时间 = Σ(装夹时间秒 × 产量) / 3600 转为小时，精确到2位小数
        const setupHours = (empData.setup_time / 3600).toFixed(2);
        markdown += `| ${empName} | ${empData.output_quantity} | ${setupHours} | ${empData.machines.length} |\n`;
      });
      markdown += `\n`;

      // 白班机器运行效率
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
    const allRunningMachines = new Set(allOps.map(m => m.machine_id)).size;
    const overallEfficiency = Math.round(allRunningMachines / totalMachines * 100);

    markdown += `| 指标 | 数值 |\n|------|------|\n`;
    markdown += `| 📦 总产量 | ${totalOutput} 件 |\n`;
    markdown += `| ⏱️ 总装夹时间 | ${(totalSetupTime / 3600).toFixed(2)} 小时 |\n`;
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

    // 获取本周所有生产数据
    const { data: weekOps } = await client
      .from('employee_machines')
      .select(`
        id, employee_id, machine_id, start_time, end_time, 
        output_quantity, cavity_count, setup_time, production_time, part_number
      `)
      .gte('start_time', `${mondayStr}T00:00:00`)
      .lte('start_time', `${sundayStr}T23:59:59`);

    if (weekOps && weekOps.length > 0) {
      // ========== 夜班汇总 ==========
      markdown += `### 🌙 夜班汇总\n\n`;
      
      // 收集所有夜班数据（周一到周日，每天的夜班）
      const nightShiftOps = weekOps.filter(op => {
        if (!op.start_time) return false;
        const startTime = new Date(op.start_time);
        const hour = startTime.getHours();
        // 夜班：20:00-08:00（即20点到次日8点）
        return hour >= 20 || hour < 8;
      });

      // 按员工汇总夜班数据
      const nightByEmployee: Record<number, { 
        output_quantity: number; 
        setup_time: number; 
        machines: number[];
        shifts: number;
      }> = {};

      nightShiftOps.forEach(op => {
        if (!nightByEmployee[op.employee_id]) {
          nightByEmployee[op.employee_id] = {
            output_quantity: 0,
            setup_time: 0,
            machines: [],
            shifts: 0
          };
        }
        nightByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 装夹时间和 = Σ(装夹时间秒 × 产量)
        nightByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        if (!nightByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          nightByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        nightByEmployee[op.employee_id].shifts++;
      });

      if (Object.keys(nightByEmployee).length > 0) {
        markdown += `| 人员 | 总产能(件) | 装夹时间(h) | 操作机台数 | 出勤班次 |\n|------|------------|-------------|------------|----------|\n`;
        
        Object.entries(nightByEmployee).forEach(([empId, empData]) => {
          const emp = employeesData?.find(e => e.id === Number(empId));
          const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empId}`;
          const setupHours = (empData.setup_time / 3600).toFixed(2);
          markdown += `| ${empName} | ${empData.output_quantity} | ${setupHours} | ${empData.machines.length} | ${empData.shifts} |\n`;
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
        const hour = startTime.getHours();
        // 白班：08:00-20:00
        return hour >= 8 && hour < 20;
      });

      const dayByEmployee: Record<number, { 
        output_quantity: number; 
        setup_time: number; 
        machines: number[];
        shifts: number;
      }> = {};

      dayShiftOps.forEach(op => {
        if (!dayByEmployee[op.employee_id]) {
          dayByEmployee[op.employee_id] = {
            output_quantity: 0,
            setup_time: 0,
            machines: [],
            shifts: 0
          };
        }
        dayByEmployee[op.employee_id].output_quantity += op.output_quantity || 0;
        // 装夹时间和 = Σ(装夹时间秒 × 产量)
        dayByEmployee[op.employee_id].setup_time += (op.setup_time || 0) * (op.output_quantity || 0);
        if (!dayByEmployee[op.employee_id].machines.includes(op.machine_id)) {
          dayByEmployee[op.employee_id].machines.push(op.machine_id);
        }
        dayByEmployee[op.employee_id].shifts++;
      });

      if (Object.keys(dayByEmployee).length > 0) {
        markdown += `| 人员 | 总产能(件) | 装夹时间(h) | 操作机台数 | 出勤班次 |\n|------|------------|-------------|------------|----------|\n`;
        
        Object.entries(dayByEmployee).forEach(([empId, empData]) => {
          const emp = employeesData?.find(e => e.id === Number(empId));
          const empName = emp ? `${emp.employee_no}-${emp.name}` : `员工${empId}`;
          const setupHours = (empData.setup_time / 3600).toFixed(2);
          markdown += `| ${empName} | ${empData.output_quantity} | ${setupHours} | ${empData.machines.length} | ${empData.shifts} |\n`;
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
      const weekRunningMachines = new Set(weekOps.map(m => m.machine_id)).size;
      const weekEfficiency = Math.round(weekRunningMachines / totalMachines * 100);

      markdown += `| 指标 | 数值 |\n|------|------|\n`;
      markdown += `|  周总产量 | ${totalOutput} 件 |\n`;
      markdown += `| ⏱️ 周装夹时间 | ${(totalSetupTime / 3600).toFixed(2)} 小时 |\n`;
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
      // 获取配置的发送时间（格式：HH:MM）
      const config = await this.getEmailConfig();
      const configTime = config?.send_time || '18:00';
      const configParts = configTime.split(':');
      const configHour = parseInt(configParts[0]);
      const configMinute = parseInt(configParts[1] || '0');
      
      // 获取北京时间（UTC+8）
      const now = new Date();
      const beijingTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const currentHour = beijingTime.getUTCHours();
      const currentMinute = beijingTime.getUTCMinutes();
      
      // 未到配置时间点则直接返回，不打日志
      if (currentHour !== configHour || currentMinute !== configMinute) {
        return;
      }
      
      this.logger.log(`开始发送每日综合日报（配置时间：${configTime}，北京时间：${beijingTime.toISOString()}）...`);
      
      const today = new Date().toISOString().split('T')[0];
      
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
    const targetDate = date || new Date().toISOString().split('T')[0];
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
    equipment_report_days?: number;
  }) {
    const client = getSupabaseClient();

    // 安全：空字符串/空白密码视为“不修改”，避免前端回填脱敏值时把密码清空
    const patch: Record<string, unknown> = {
      ...settings,
      updated_at: new Date().toISOString(),
    };
    if (typeof settings.smtp_pass === 'string' && settings.smtp_pass.trim() === '') {
      delete patch.smtp_pass;
    }

    const { data, error } = await client
      .from('notification_settings')
      .update(patch)
      .eq('id', 1)
      .select()
      .single();

    if (error) {
      throw new Error(`更新设置失败: ${error.message}`);
    }

    // 重新初始化邮件发送器
    await this.initTransporter();

    return { success: true, data: this.maskSensitiveSettings(data) };
  }

  // 脱敏：不向前端返回 SMTP 授权码明文，仅给出是否已配置
  private maskSensitiveSettings(data: Record<string, unknown> | null) {
    if (!data) return data;
    const { smtp_pass, ...rest } = data as Record<string, unknown>;
    return {
      ...rest,
      smtp_pass: '',
      smtp_pass_configured: Boolean(smtp_pass),
    };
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

    return { data: this.maskSensitiveSettings(data) };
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

  /**
   * 解析自动下班批次的截止时刻（北京时间）。
   * 该时刻之后才上班（晚班）的员工不应被本批次下班。
   */
  private resolveBatchCutoff(timeLabel: string, beijingNow: Date): Date {
    const match = /(\d{2}):(\d{2})/.exec(timeLabel);
    if (match) {
      const h = Number(match[1]);
      const m = Number(match[2]);
      const d = new Date(beijingNow.getTime());
      d.setUTCHours(h, m, 0, 0);
      // beijingNow 已是 +8 偏移后的“伪 UTC”，直接转回真实 UTC 存储
      return new Date(d.getTime() - 8 * 60 * 60 * 1000);
    }
    // 手动触发等无明确批次时间的场景：以当前时刻为界
    return new Date(beijingNow.getTime() - 8 * 60 * 60 * 1000);
  }

  // 执行自动下班打卡
  private async performAutoClockOut(timeLabel: string) {
    const client = getSupabaseClient();
    // 获取本地日期（北京时间）
    const now = new Date();
    const offset = 8 * 60; // 北京时间 UTC+8
    const localDate = new Date(now.getTime() + offset * 60 * 1000);
    const today = localDate.toISOString().split('T')[0];

    // 批次截止时刻（北京时间）：
    //  - 08:00 批次 → 当天 08:00（之前上班/跨天遗留的下班）
    //  - 20:00 批次 → 当天 20:00（20:00 之后才上晚班的不能被下班）
    //  - 手动触发/启动补偿：按传入标签解析；无法解析时以当前时刻为界
    const cutoff = this.resolveBatchCutoff(timeLabel, localDate);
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
                
                // 更新机台状态为空闲，并复位「开机」工作状态
                if (machine.machine_id) {
                  await releaseMachines(client, [machine.machine_id]);
                }
              }
            } catch (machineErr) {
              this.logger.error(`处理机器记录 ${machine.id} 时出错: ${machineErr.message}`);
            }
          }
        }
      }

      // 2. 查找未下班的员工：
      //    仅处理在本批次截止时刻“之前”上班的记录，避免把刚上晚班
      //    （如 20:00 批次之后才打卡上班）的员工错误下班。
      //    同时覆盖跨天遗留（更早日期仍未下班）的情况。
      this.logger.log(`步骤2: 查询 ${timeLabel} 之前上班且未下班的员工...(截止 ${cutoff.toISOString()})`);
      const { data: activeEmployees, error: attendanceError } = await client
        .from('attendance_records')
        .select('id, employee_id, date, clock_in_time, employees!attendance_records_employee_id_employees_id_fk(name, employee_no)')
        .filter('clock_out_time', 'is', null)
        .lte('clock_in_time', cutoff.toISOString());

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
          
          // 更新机台状态为空闲，并复位「开机」工作状态
          if (machine.machine_id) {
            const machineUpdateError = await releaseMachines(client, [machine.machine_id]);
            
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
      
      // 只在配置的时间点触发（比较小时和分钟），未到点直接返回
      if (currentHour !== configHour || currentMinute !== configMinute) {
        return;
      }
      
      this.logger.log(`开始发送设备运行报表邮件（配置时间：${configTime}，北京时间：${beijingTime.toISOString()}）...`);
      
      // 检查是否配置了接收邮箱
      if (!config?.equipment_report_email) {
        this.logger.log('未配置设备报表接收邮箱，跳过发送');
        return;
      }

      // 延后一天发送：发送前一天（北京时间）的完整报表，确保当天数据已跑完
      const beijingNow = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const yesterday = new Date(beijingNow.getTime() - 24 * 60 * 60 * 1000);
      const reportDate = `${yesterday.getUTCFullYear()}-${String(yesterday.getUTCMonth() + 1).padStart(2, '0')}-${String(yesterday.getUTCDate()).padStart(2, '0')}`;
      const reportDays = Math.min(Math.max(Number(config?.equipment_report_days) || 30, 1), 90);
      
      // 调用导出报表方法获取完整的Excel内容（与手动导出一致），使用配置的趋势天数
      const buffer = await this.reportsService.exportEquipmentReport(reportDate, reportDays);
      
      if (!buffer) {
        this.logger.warn('设备运行报表数据为空，跳过发送');
        return;
      }

      // 发送邮件
      await this.sendEquipmentEmailWithOptions({
        to: config.equipment_report_email,
        date: reportDate,
        buffer: buffer,
      });

      this.logger.log(`设备运行报表（${reportDate}）已发送至: ${config.equipment_report_email}`);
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
    const targetDate = date || new Date().toISOString().split('T')[0];
    const config = await this.getEmailConfig();
    const targetEmail = email || config?.equipment_report_email;
    
    if (!targetEmail) {
      return { success: false, message: '未配置设备报表接收邮箱' };
    }

    // 使用配置的趋势天数
    const reportDays = Math.min(Math.max(Number(config?.equipment_report_days) || 30, 1), 90);
    // 调用导出报表方法获取完整的Excel内容（与手动导出一致）
    const buffer = await this.reportsService.exportEquipmentReport(targetDate, reportDays);
    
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

  /**
   * 发送小程序崩溃告警
   */
  async sendCrashAlert(body: {
    errorType: string;
    errorMessage: string;
    errorStack?: string;
    page?: string;
    platform?: string;
    timestamp?: string;
  }) {
    const now = new Date();
    const bjTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const timeStr = bjTime.toISOString().replace('T', ' ').substring(0, 19);

    const content = [
      `🔴 小程序崩溃告警`,
      ``,
      `> 类型：${body.errorType || '未知'}`,
      `> 时间：${timeStr}（北京时间）`,
      `> 页面：${body.page || '未知'}`,
      `> 平台：${body.platform || '未知'}`,
      ``,
      `**错误信息：**`,
      `${body.errorMessage || '无'}`,
    ];

    if (body.errorStack) {
      // 截取前300字符避免消息过长
      const stackStr = body.errorStack.length > 300 ? body.errorStack.substring(0, 300) + '...' : body.errorStack;
      content.push('', `**堆栈：**`, stackStr);
    }

    const client = getSupabaseClient();

    // 1. 保存崩溃日志到数据库
    const { error: dbError } = await client
      .from('app_crash_logs')
      .insert({
        error_type: body.errorType || 'Unknown',
        error_message: (body.errorMessage || '').substring(0, 1000),
        error_stack: body.errorStack ? body.errorStack.substring(0, 2000) : null,
        page_path: (body as any).pagePath || null,
        platform: body.platform || null,
        app_version: (body as any).appVersion || null,
      });
    if (dbError) {
      console.error('保存崩溃日志失败:', dbError.message);
    } else {
    }

    // 2. 发送企业微信通知
    const { data: webhookData } = await client
      .from('notification_settings')
      .select('value')
      .eq('key', 'wechat_webhook_url')
      .single();
    const webhookUrl = webhookData?.value;
    if (webhookUrl) {
      await this.sendWechatNotification(webhookUrl, content.join('\n'));
    } else {
      console.log(content.join('\n'));
    }

    return { success: true, message: '崩溃告警已发送' };
  }

  // 查询崩溃日志
  async getCrashLogs(days: number = 7, limit: number = 50) {
    const client = getSupabaseClient();
    const now = new Date();
    const startTime = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const { data, error } = await client
      .from('app_crash_logs')
      .select('*')
      .gte('created_at', startTime.toISOString())
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('查询崩溃日志失败:', error);
      return { data: [], total: 0 };
    }

    const mappedData = (data || []).map(item => ({
      id: item.id,
      errorType: item.error_type,
      errorMessage: item.error_message,
      errorStack: item.error_stack,
      pagePath: item.page_path,
      platform: item.platform,
      appVersion: item.app_version,
      createdAt: item.created_at,
    }));

    return { data: mappedData, total: mappedData.length };
  }

  /**
   * 批量保存前端埋点（性能 + 用户行为）。
   * 静默写入、限长、字段白名单，绝不抛错影响调用方。
   */
  async saveTrackEvents(events: Array<Record<string, unknown>>): Promise<number> {
    try {
      const ALLOWED_TYPES = new Set(['performance', 'behavior', 'page_view']);
      const rows = events
        .filter((e) => e && typeof e.eventName === 'string' && ALLOWED_TYPES.has(e.eventType as string))
        .slice(0, 50)
        .map((e) => ({
          event_type: e.eventType,
          event_name: String(e.eventName).slice(0, 60),
          page_path: typeof e.pagePath === 'string' ? e.pagePath.slice(0, 200) : null,
          platform: typeof e.platform === 'string' ? e.platform.slice(0, 30) : null,
          app_version: typeof e.appVersion === 'string' ? e.appVersion.slice(0, 30) : null,
          duration_ms: typeof e.durationMs === 'number' && Number.isFinite(e.durationMs)
            ? Math.max(0, Math.round(e.durationMs))
            : null,
          payload: e.payload && typeof e.payload === 'object' ? e.payload : null,
          created_at: typeof e.timestamp === 'string' ? new Date(e.timestamp).toISOString() : new Date().toISOString(),
        }));

      if (rows.length === 0) return 0;

      const { error } = await getSupabaseClient()
        .from('app_event_logs')
        .insert(rows);
      if (error) {
        console.error('[track] 保存埋点失败:', error.message);
        return 0;
      }
      return rows.length;
    } catch (err) {
      console.error('[track] 保存埋点异常:', (err as Error)?.message);
      return 0;
    }
  }

  // ================== 订单交期预警 ==================
  // 规则1: 物料5天未到位  → 企业微信通知
  // 规则2: 订单3天未完成  → 企业微信通知

  // 每天 9:00 检查交期预警
  @Cron('0 9 * * *', {
    timeZone: 'Asia/Shanghai',
  })
  async checkDeliveryAlertCron() {
    const result = await this.checkOrderAlerts();
    this.logger.log(`定时交期预警执行完成: 物料预警 ${result.materialAlerted} 条, 订单预警 ${result.orderAlerted} 条, 触发检测需补发 ${result.triggered}` );
  }

  // 手动触发交期预警
  async checkOrderAlerts() {
    const client = getSupabaseClient();

    // 查询所有需要参与预警的订单（排除已完成/已取消）
    const { data: orders, error } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, part_number, priority, status, material_status, created_at, deadline, tracking_no');

    if (error) {
      this.logger.error(`查询订单失败: ${error.message}`);
      throw new Error(`查询订单失败: ${error.message}`);
    }

    const ordersList = orders || [];
    const now = Date.now();

    // 已通知去重记录
    const allIds = ordersList.map((o) => o.id);
    const alertedMap = new Map<string, Set<number>>();
    if (allIds.length > 0) {
      const { data: records } = await client
        .from('order_alert_records')
        .select('order_id, alert_type')
        .in('order_id', allIds);
      (records || []).forEach((r) => {
        if (!alertedMap.has(r.alert_type)) alertedMap.set(r.alert_type, new Set());
        alertedMap.get(r.alert_type)!.add(r.order_id);
      });
    }

    // 用纯函数计算两类预警（含去重标记）
    const { material, order } = classifyDeliveryAlerts(ordersList, now, alertedMap);
    const materialQueue = material.filter((o) => !o.alerted);
    const orderQueue = order.filter((o) => !o.alerted);

    // 组织通知内容 & 记录去重
    const config: any = await this.getNotificationSettingsRaw();
    const webhookUrl = config?.webhook_url || '';
    let materialAlerted = 0;
    let orderAlerted = 0;

    for (const o of materialQueue) {
      if (await this.sendWechatNotification(webhookUrl, this.buildMaterialAlertMd(o))) {
        await client.from('order_alert_records').insert({ order_id: o.id, alert_type: 'material' });
        materialAlerted++;
      }
    }
    for (const o of orderQueue) {
      if (await this.sendWechatNotification(webhookUrl, this.buildOrderAlertMd(o))) {
        await client.from('order_alert_records').insert({ order_id: o.id, alert_type: 'order' });
        orderAlerted++;
      }
    }

    return {
      triggered: materialQueue.length + orderQueue.length,
      materialQueue: materialQueue.length,
      orderQueue: orderQueue.length,
      materialAlerted,
      orderAlerted,
    };
  }

  // 获取通知设置原始记录（内部使用，避免包裹 {data}）
  private async getNotificationSettingsRaw() {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('notification_settings')
      .select('*')
      .limit(1)
      .single();
    if (error && error.code !== 'PGRST116') {
      this.logger.error(`获取通知配置失败: ${error.message}`);
      return null;
    }
    return data;
  }

  // 物料预警 Markdown
  private buildMaterialAlertMd(o: any): string {
    return [
      `## ⚠️ 物料到料预警`,
      ``,
      `**订单 ${o.order_no}** 物料已 **${o.days}** 未到位，请尽快跟催！`,
      ``,
      `- 客户: ${o.customer_name || '—'}`,
      `- 产品: ${o.product_name || '—'}`,
      `- 料号: ${o.part_number || '—'}`,
      `- 优先级: ${o.priority}`,
      ``,
      `> 下单至今已超过 5 天物料仍未到位`,
      ``,
      `— 来自申请单号: ${o.order_no}`,
    ].join('\n');
  }

  // 订单交期预警 Markdown
  private buildOrderAlertMd(o: any): string {
    const deadlineStr = o.deadline ? new Date(o.deadline).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '—';
    const headline =
      o.reason === 'overdue'
        ? `**订单 ${o.order_no}** 交期已 **${o.days}**（交期 ${deadlineStr}），仍未完成，请立即协调！`
        : o.reason === 'due_soon'
          ? `**订单 ${o.order_no}** 交期临近（${o.days}，交期 ${deadlineStr}），请确认生产进度！`
          : `**订单 ${o.order_no}** 已 **${o.days}** 未完成，请关注生产进度！`;
    const tip =
      o.reason === 'overdue'
        ? '> 已超过交期仍未完工，请优先处理'
        : o.reason === 'due_soon'
          ? '> 交期在 3 天内到期，请确认物料与产能'
          : '> 下单至今已超过 3 天仍未完成';
    return [
      `## ⏰ 订单交期预警`,
      ``,
      headline,
      ``,
      `- 客户: ${o.customer_name || '—'}`,
      `- 产品: ${o.product_name || '—'}`,
      `- 料号: ${o.part_number || '—'}`,
      `- 优先级: ${o.priority}`,
      `- 当前状态: ${o.status || 'pending'}`,
      `- 交期: ${deadlineStr}`,
      ``,
      tip,
      ``,
      `— 来自申请单号: ${o.order_no}`,
    ].join('\n');
  }

  // 查询交期预警记录（接口用，含预警结果，不发送）
  async getDeliveryAlerts() {
    const client = getSupabaseClient();
    const now = Date.now();

    const { data: orders, error } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, part_number, priority, status, material_status, created_at, deadline, tracking_no');

    if (error) {
      throw new Error(`查询订单失败: ${error.message}`);
    }

    const ordersList = orders || [];
    // 已通知记录
    const { data: records } = await client.from('order_alert_records').select('order_id, alert_type');
    const alerted = new Map<string, Set<number>>();
    (records || []).forEach((r) => {
      if (!alerted.has(r.alert_type)) alerted.set(r.alert_type, new Set());
      alerted.get(r.alert_type)!.add(r.order_id);
    });

    return classifyDeliveryAlerts(ordersList, now, alerted);
  }
}
