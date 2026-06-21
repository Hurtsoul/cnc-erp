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
  }) {
    return this.notificationService.updateSettings(settings);
  }

  // 手动发送设备运行报表
  @Post('send-report')
  async sendReport(@Body() body?: { date?: string }) {
    return this.notificationService.sendReportManually(body?.date);
  }

  // 手动触发自动下班
  @Post('auto-clock-out')
  async triggerAutoClockOut() {
    return this.notificationService.triggerAutoClockOut();
  }
}
