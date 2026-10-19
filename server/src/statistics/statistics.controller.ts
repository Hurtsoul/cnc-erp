import { Controller, Get, Query } from '@nestjs/common';
import { StatisticsService } from './statistics.service';

function todayStr(): string {
  // 北京时间当天 YYYY-MM-DD
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return now.toISOString().split('T')[0];
}

@Controller('statistics')
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  /**
   * 获取每日打卡统计
   * GET /api/statistics/attendance?date=2024-01-15
   */
  @Get('attendance')
  async getDailyAttendance(@Query('date') date: string) {
    return this.statisticsService.getDailyAttendanceStats(date);
  }

  /**
   * 获取每日设备使用统计
   * GET /api/statistics/machines?date=2024-01-15
   */
  @Get('machines')
  async getDailyMachines(@Query('date') date?: string) {
    return this.statisticsService.getDailyMachineStats(date || todayStr());
  }

  /**
   * 获取每日订单进度统计
   * GET /api/statistics/orders?date=2024-01-15 （缺省为今天）
   */
  @Get('orders')
  async getDailyOrders(@Query('date') date?: string) {
    return this.statisticsService.getDailyOrderStats(date || todayStr());
  }

  /**
   * 获取每日排程统计
   * GET /api/statistics/schedules?date=2024-01-15
   */
  @Get('schedules')
  async getDailySchedules(@Query('date') date?: string) {
    return this.statisticsService.getDailyScheduleStats(date || todayStr());
  }

  /**
   * 获取综合统计日报
   * GET /api/statistics/report?date=2024-01-15
   */
  @Get('report')
  async getDailyReport(@Query('date') date?: string) {
    return this.statisticsService.getDailyReport(date || todayStr());
  }

  /**
   * 获取日期范围统计
   * GET /api/statistics/range?startDate=2024-01-01&endDate=2024-01-15
   */
  @Get('range')
  async getRangeStats(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const t = todayStr();
    return this.statisticsService.getRangeStats(startDate || t, endDate || t);
  }

  /**
   * 获取历史日报记录列表（最近60天）
   * GET /api/statistics/report-history
   */
  @Get('report-history')
  async getReportHistory() {
    return this.statisticsService.getReportHistory();
  }

  /**
   * 获取甘特图数据
   * GET /api/statistics/gantt?date=2024-01-15
   */
  @Get('gantt')
  async getGanttData(@Query('date') date?: string) {
    return this.statisticsService.getGanttData(date || todayStr());
  }

  /**
   * 获取近 N 天趋势数据
   * GET /api/statistics/trend?days=7
   */
  @Get('trend')
  async getTrend(@Query('days') days?: string) {
    return this.statisticsService.getTrend(days ? parseInt(days) : 7);
  }
}
