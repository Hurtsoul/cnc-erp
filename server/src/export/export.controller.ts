import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { ExportService } from './export.service';

@Controller('export')
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  /**
   * 导出打卡记录Excel
   * GET /api/export/attendance?date=2026-05-16
   */
  @Get('attendance')
  async exportAttendance(
    @Query('date') date: string,
    @Res() res: Response,
  ) {
    const buffer = await this.exportService.exportAttendance(date);
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=attendance_${date}.xlsx`);
    res.send(buffer);
  }

  /**
   * 导出设备使用统计Excel
   * GET /api/export/machines?date=2026-05-16
   */
  @Get('machines')
  async exportMachines(
    @Query('date') date: string,
    @Res() res: Response,
  ) {
    const buffer = await this.exportService.exportMachines(date);
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=machines_${date}.xlsx`);
    res.send(buffer);
  }

  /**
   * 导出订单进度统计Excel
   * GET /api/export/orders?date=2026-05-16
   */
  @Get('orders')
  async exportOrders(
    @Query('date') date: string,
    @Res() res: Response,
  ) {
    const buffer = await this.exportService.exportOrders(date);
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=orders_${date}.xlsx`);
    res.send(buffer);
  }

  /**
   * 导出综合日报Excel（多Sheet）
   * GET /api/export/daily-report?date=2026-05-16
   */
  @Get('daily-report')
  async exportDailyReport(
    @Query('date') date: string,
    @Res() res: Response,
  ) {
    const buffer = await this.exportService.exportDailyReport(date);
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=daily_report_${date}.xlsx`);
    res.send(buffer);
  }
}
