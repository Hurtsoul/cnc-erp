import { Controller, Get, Query, Res, Param } from '@nestjs/common';
import { Response } from 'express';
import { ExportService } from './export.service';
import { ExportDataService } from './export-data.service';

/** 统一缺参守卫：避免缺失 date 时 SQL 拼接日期导致裸 500 */
function requireDate(date: string | undefined, res: Response): boolean {
  if (date && /\d{4}-\d{2}-\d{2}/.test(date)) return true;
  res.status(400).json({
    statusCode: 400,
    message: '缺少有效的 date 参数，格式应为 YYYY-MM-DD',
  });
  return false;
}

@Controller('export')
export class ExportController {
  constructor(
    private readonly exportService: ExportService,
    private readonly exportDataService: ExportDataService,
  ) {}

  /** 支持的通用导出类型 GET /api/export/data */
  @Get('data')
  listDataEntities() {
    return { code: 200, msg: 'success', data: this.exportDataService.listEntities() };
  }

  /** 通用数据导出 Excel GET /api/export/data/:entity */
  @Get('data/:entity')
  async exportData(@Param('entity') entity: string, @Res() res: Response) {
    try {
      const { buffer } = await this.exportDataService.buildWorkbook(entity);
      const fileName = `${entity}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      );
      res.status(200).send(buffer);
    } catch (error: any) {
      res.status(400).json({ code: 400, msg: error?.message || '导出失败', data: null });
    }
  }

  /**
   * 导出打卡记录Excel
   * GET /api/export/attendance?date=2026-05-16
   */
  @Get('attendance')
  async exportAttendance(
    @Query('date') date: string,
    @Res() res: Response,
  ) {
    if (!requireDate(date, res)) return;
    const buffer = await this.exportService.exportAttendance(date as string);
    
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
    if (!requireDate(date, res)) return;
    const buffer = await this.exportService.exportMachines(date as string);
    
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
    if (!requireDate(date, res)) return;
    const buffer = await this.exportService.exportOrders(date as string);
    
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
    if (!requireDate(date, res)) return;
    const buffer = await this.exportService.exportDailyReport(date as string);
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=daily_report_${date}.xlsx`);
    res.send(buffer);
  }
}
