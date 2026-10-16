import { Controller, Get, Post, Body, Query } from '@nestjs/common';
import { NotificationService } from './notification.service';

@Controller('notification')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  // 获取通知设置
  @Get('settings')
  async getSettings() {
    return this.notificationService.getSettings();
  }

  // 更新通知设置
  @Post('settings')
  async updateSettings(@Body() settings: {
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
    equipment_report_email?: string;
    equipment_report_time?: string;
    equipment_report_active?: boolean;
  }) {
    return this.notificationService.updateSettings(settings);
  }

  // 手动发送日报
  @Post('send-report')
  async sendReport(@Body() body?: { date?: string; report_type?: 'daily' | 'weekly' }) {
    return this.notificationService.sendReportManually(body?.date, body?.report_type);
  }

  // 手动发送设备运行报表
  @Post('send-equipment-report')
  async sendEquipmentReport(@Body() body?: { date?: string; email?: string }) {
    return this.notificationService.sendEquipmentReportManually(body?.date, body?.email);
  }

  // 手动触发自动下班
  @Post('auto-clock-out')
  async triggerAutoClockOut() {
    return this.notificationService.triggerAutoClockOut();
  }

  // 手动触发交期预警（物料5天未到 / 订单3天未完成）
  @Post('delivery-alert/run')
  async runDeliveryAlert() {
    const result = await this.notificationService.checkOrderAlerts();
    return { success: true, data: result };
  }

  // 查询交期预警列表（不发送）
  @Get('delivery-alert')
  async getDeliveryAlert() {
    const result = await this.notificationService.getDeliveryAlerts();
    return { success: true, data: result };
  }

  // 小程序崩溃告警
  @Post('crash-alert')
  async crashAlert(@Body() body: {
    errorType: string;
    errorMessage: string;
    errorStack?: string;
    page?: string;
    platform?: string;
    timestamp?: string;
  }) {
    return this.notificationService.sendCrashAlert(body);
  }

  // 查询崩溃日志
  @Get('crash-logs')
  async getCrashLogs(@Query('days') days?: string, @Query('limit') limit?: string) {
    return this.notificationService.getCrashLogs(
      days ? parseInt(days) : 7,
      limit ? parseInt(limit) : 50,
    );
  }

  // 小程序埋点批量上报（性能 + 用户行为），静默接收，失败不影响业务
  @Post('track')
  async trackEvents(@Body() body: { events?: Array<Record<string, unknown>> }) {
    const events = Array.isArray(body?.events) ? body.events.slice(0, 50) : [];
    if (events.length === 0) {
      return { success: true, saved: 0 };
    }
    const saved = await this.notificationService.saveTrackEvents(events);
    return { success: true, saved };
  }
}
