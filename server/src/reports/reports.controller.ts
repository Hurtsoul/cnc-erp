import { Controller, Post, Body, Get, Query, Put, Param, Res } from '@nestjs/common'
import { Response } from 'express'
import { ReportsService } from './reports.service'
import * as XLSX from 'xlsx'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** 取北京时间今天 YYYY-MM-DD */
function todayDate(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

/** 规范化单日参数，缺省/非法时回退到今天，避免导出接口 500 */
function normalizeDate(date?: string): string {
  return date && DATE_RE.test(date) ? date : todayDate()
}

/** 规范化日期区间，缺省/非法时回退到今天 */
function normalizeRange(startDate?: string, endDate?: string): { startDate: string; endDate: string } {
  const end = endDate && DATE_RE.test(endDate) ? endDate : todayDate()
  const start = startDate && DATE_RE.test(startDate) ? startDate : end
  return { startDate: start, endDate: end }
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post('summary')
  async getSummary(@Body() body: { date?: string; shift?: string }) {
    return this.reportsService.getSummary(normalizeDate(body?.date), body?.shift ?? 'all')
  }

  @Post('production')
  async getProductionReport(@Body() body: { date?: string; shift?: string; dimension?: string }) {
    return this.reportsService.getProductionReport(normalizeDate(body?.date), body?.shift ?? 'all', body?.dimension ?? 'order')
  }

  @Post('attendance')
  async getAttendanceReport(@Body() body: { team?: string; startDate?: string; endDate?: string }) {
    const { startDate, endDate } = normalizeRange(body?.startDate, body?.endDate)
    return this.reportsService.getAttendanceReport(body?.team ?? '全部班组', startDate, endDate)
  }

  @Post('material')
  async getMaterialReport(
    @Body() body: { date?: string; startDate?: string; endDate?: string; orderId?: string; partNumber?: string },
  ) {
    // 兼容前端传 date 或 startDate（单日/区间两种筛选方式）
    const date = normalizeDate(body?.date || body?.startDate)
    const endDate = body?.endDate && DATE_RE.test(body.endDate) ? body.endDate : undefined
    return this.reportsService.getMaterialReport(date, body?.orderId, body?.partNumber, endDate)
  }

  @Post('equipment')
  async getEquipmentReport(@Body() body: { date?: string; machineId?: string; operatorNo?: string; operatorName?: string }) {
    return this.reportsService.getEquipmentReport(
      normalizeDate(body?.date),
      body?.machineId ?? 'all',
      body?.operatorNo ?? undefined,
      body?.operatorName ?? undefined,
    )
  }

  // 获取所有员工班次安排
  @Get('shifts')
  async getEmployeeShifts() {
    return this.reportsService.getEmployeeShifts()
  }

  // 获取所有订单列表（用于物料台账筛选）
  @Get('orders')
  async getAllOrders() {
    return this.reportsService.getAllOrders()
  }

  // 分配员工班次（前端调用）
  @Post('assign-shift')
  async assignShift(@Body() body: { employeeId: number; team: string; shift: string }) {
    return this.reportsService.updateEmployeeShift(body.employeeId, body.team, body.shift)
  }

  // 更新单个员工班次
  @Put('shifts/:employeeId')
  async updateEmployeeShift(
    @Param('employeeId') employeeId: string,
    @Body() body: { team: string; shift: string }
  ) {
    return this.reportsService.updateEmployeeShift(Number(employeeId), body.team, body.shift)
  }

  // 批量更新员工班次
  @Post('shifts/batch')
  async batchUpdateShifts(@Body() body: { employees: { id: number; team: string; shift: string }[] }) {
    return this.reportsService.batchUpdateShifts(body.employees)
  }

  // 导出生产日报Excel
  @Get('export/production')
  async exportProductionReport(
    @Query('date') rawDate: string,
    @Query('shift') shift: string,
    @Res() res: Response
  ) {
    const date = normalizeDate(rawDate)
    const data = await this.reportsService.getProductionReport(date, shift || 'day', 'day')
    const workbook = XLSX.utils.book_new()
    
    // 统计数据sheet
    const statsData = [
      ['生产日报', '', '', ''],
      ['日期:', date, '班次:', shift === 'day' ? '白班' : '夜班'],
      ['', '', '', ''],
      ['指标', '数值', '单位', ''],
      ['开机率', data.stats?.startupRate || 0, '%', ''],
      ['活动机台', data.stats?.activeMachines || 0, '台', ''],
      ['总产量', data.stats?.totalOutput || 0, '件', ''],
      ['生产时间', data.stats?.totalHours || 0, '小时', ''],
      ['参与员工', data.stats?.employeeCount || 0, '人', ''],
      ['生产料号', data.stats?.partNumberCount || 0, '种', ''],
    ]
    const statsSheet = XLSX.utils.aoa_to_sheet(statsData)
    XLSX.utils.book_append_sheet(workbook, statsSheet, '统计数据')

    // 机器操作记录sheet
    if (data.machineOperations?.length > 0) {
      const opsData = [
        ['机器编号', '操作员', '工号', '状态', '开始时间', '结束时间', '工时(小时)'],
        ...data.machineOperations.map((op: any) => [
          op.machineNo,
          op.operatorName,
          op.operatorNo,
          op.status === 'active' ? '运行中' : '修机',
          op.startTime,
          op.endTime || '-',
          op.hours || 0
        ])
      ]
      const opsSheet = XLSX.utils.aoa_to_sheet(opsData)
      XLSX.utils.book_append_sheet(workbook, opsSheet, '机器操作记录')
    }

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`生产日报_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    res.send(buffer)
  }

  // 导出人员考勤Excel
  @Get('export/attendance')
  async exportAttendanceReport(
    @Query('team') team: string,
    @Query('startDate') rawStartDate: string,
    @Query('endDate') rawEndDate: string,
    @Res() res: Response
  ) {
    const { startDate, endDate } = normalizeRange(rawStartDate, rawEndDate)
    const buffer = await this.reportsService.exportAttendanceReport(startDate, endDate, team)
    const filename = encodeURIComponent(`人员考勤报表_${startDate}_${endDate}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    res.send(buffer)
  }

  // 导出物料台账Excel
  @Get('export/material')
  async exportMaterialReport(
    @Query('date') rawDate: string,
    @Query('orderId') orderId: string,
    @Res() res: Response
  ) {
    const date = normalizeDate(rawDate)
    const buffer = await this.reportsService.exportMaterialReport(date, '', orderId)
    const filename = encodeURIComponent(`物料台账_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    res.send(buffer)
  }

  // 导出设备运行Excel
  @Get('export/equipment')
  async exportEquipmentReport(
    @Query('date') rawDate: string,
    @Query('status') status: string,
    @Res() res: Response
  ) {
    const date = normalizeDate(rawDate)
    const buffer = await this.reportsService.exportEquipmentReport(date)
    const filename = encodeURIComponent(`设备运行报表_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    res.send(buffer)
  }

  // 导出单条设备操作记录为 80×50mm 标签 PDF
  @Get('equipment-label/:id')
  async exportEquipmentLabel(
    @Param('id') id: string,
    @Res() res: Response
  ) {
    const recordId = parseInt(id, 10);
    if (!Number.isFinite(recordId) || recordId <= 0) {
      res.status(400).json({ code: 400, msg: '无效的记录ID', data: null });
      return;
    }
    try {
      const buffer = await this.reportsService.generateEquipmentLabelPdf(recordId);
      const filename = encodeURIComponent(`设备标签_${recordId}.pdf`);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`);
      res.send(buffer);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '标签生成失败';
      if (msg.includes('不存在')) {
        res.status(404).json({ code: 404, msg, data: null });
      } else {
        console.error('设备标签生成失败 recordId=%s:', recordId, e);
        res.status(500).json({ code: 500, msg, data: null });
      }
    }
  }

  // 导出排程记录Excel
  @Get('export/schedule')
  async exportScheduleReport(
    @Query('date') date: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getScheduleReport(date)
    const workbook = XLSX.utils.book_new()
    
    // 排程记录sheet（与设备明细格式一致）
    if (data && data.length > 0) {
      const scheduleData = [
        ['=== 基础信息 ===', '', '', '', '', '=== 生产核心 ===', '', '', '=== 时间数据 ===', '', '=== 产量数据 ===', '', '', '', '', '', ''],
        ['机器编号', '设备名称', '机器状态', '上机人员', '班组', '料号', '工序', '一模出(个)', '装夹时间(秒)', '生产时间(秒)', '当班产量', '开始时间', '结束时间', '工时(小时)', '填写人员', '备注'],
        ...data.map((item: any) => [
          item.machineNo || '-',
          item.machineName || '-',
          item.machineStatus || '-',
          item.operatorName || '-',
          item.team || '-',
          item.partNumber || '-',
          item.processName || '-',
          item.cavityCount || '-',
          item.setupTime || '-',
          item.productionTime || '-',
          item.outputQuantity || '-',
          item.startTime || '-',
          item.endTime || '-',
          item.hours || 0,
          item.updaterName || '-',
          item.note || '-'
        ])
      ]
      const scheduleSheet = XLSX.utils.aoa_to_sheet(scheduleData)
      XLSX.utils.book_append_sheet(workbook, scheduleSheet, '排程记录')
    } else {
      const emptySheet = XLSX.utils.aoa_to_sheet([['暂无数据']])
      XLSX.utils.book_append_sheet(workbook, emptySheet, '排程记录')
    }

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`排程记录_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    res.send(buffer)
  }

  // 导出综合统计报表Excel（打卡记录+设备统计+物料统计）
  @Get('export/daily-summary')
  async exportDailySummaryReport(
    @Query('date') date: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getDailySummaryReport(date)
    const workbook = XLSX.utils.book_new()

    // Sheet 1: 打卡记录
    if (data.attendance && data.attendance.length > 0) {
      const attendanceData = [
        ['工号', '姓名', '班组', '班次', '上班时间', '下班时间', '工时(小时)', '状态', '备注'],
        ...data.attendance.map((item: any) => [
          item.employeeNo || '-',
          item.employeeName || '-',
          item.team || '-',
          item.shiftDisplay || '-',
          item.clockInTime || '-',
          item.clockOutTime || '-',
          item.workHours || 0,
          item.status || '-',
          item.note || '-'
        ])
      ]
      const attendanceSheet = XLSX.utils.aoa_to_sheet(attendanceData)
      XLSX.utils.book_append_sheet(workbook, attendanceSheet, '打卡记录')
    } else {
      const emptySheet = XLSX.utils.aoa_to_sheet([['暂无打卡记录']])
      XLSX.utils.book_append_sheet(workbook, emptySheet, '打卡记录')
    }

    // Sheet 2: 设备统计
    if (data.equipment && data.equipment.length > 0) {
      const equipmentData = [
        ['机器编号', '机器名称', '状态', '操作员', '工号', '运行工时(小时)', '停机工时(小时)'],
        ...data.equipment.map((item: any) => [
          item.id || '-',
          item.name || '-',
          item.status === 'running' ? '运行中' : item.status === 'setup' ? '调机中' : item.status === 'stopped' ? '修机' : '空闲',
          item.operator || '-',
          item.operatorNo || '-',
          item.runningHours || 0,
          item.stoppedHours || 0
        ])
      ]
      const equipmentSheet = XLSX.utils.aoa_to_sheet(equipmentData)
      XLSX.utils.book_append_sheet(workbook, equipmentSheet, '设备统计')
    } else {
      const emptySheet = XLSX.utils.aoa_to_sheet([['暂无设备数据']])
      XLSX.utils.book_append_sheet(workbook, emptySheet, '设备统计')
    }

    // Sheet 3: 物料统计
    if (data.material && data.material.length > 0) {
      const materialData = [
        ['料号', '工序', '机器编号', '机器名称', '操作员', '模穴数', '当班产量', '总产量', '装夹时间(秒)', '生产时间(秒)', '上机时间'],
        ...data.material.map((item: any) => [
          item.partNumber || '-',
          item.processName || '-',
          item.machineNo || '-',
          item.machineName || '-',
          item.operatorName || '-',
          item.cavityCount || 0,
          item.quantity || 0,
          item.realQuantity || 0,
          item.setupTime || 0,
          item.productionTime || 0,
          item.useTime || '-'
        ])
      ]
      const materialSheet = XLSX.utils.aoa_to_sheet(materialData)
      XLSX.utils.book_append_sheet(workbook, materialSheet, '物料统计')
    } else {
      const emptySheet = XLSX.utils.aoa_to_sheet([['暂无物料数据']])
      XLSX.utils.book_append_sheet(workbook, emptySheet, '物料统计')
    }

    // Sheet 4: 汇总统计
    const summaryData = [
      ['统计项目', '数量', '备注'],
      ['总员工数', data.summary.totalEmployees || 0, '当日有打卡记录的员工数'],
      ['出勤人数', data.summary.attendedEmployees || 0, '已上班人数'],
      ['未出勤人数', data.summary.absentEmployees || 0, '未上班人数'],
      ['总设备数', data.summary.totalEquipment || 0, ''],
      ['运行设备数', data.summary.runningEquipment || 0, ''],
      ['调机设备数', data.summary.setupEquipment || 0, ''],
      ['修机设备数', data.summary.stoppedEquipment || 0, ''],
      ['空闲设备数', data.summary.idleEquipment || 0, ''],
      ['设备运行率', (data.summary.runningRate || 0) + '%', ''],
      ['物料使用次数', data.summary.totalMaterialUsage || 0, ''],
      ['总产量', data.summary.totalProduction || 0, '当班产量×模穴数之和'],
      ['总装夹时间(秒)', data.summary.totalSetupTime || 0, ''],
      ['总生产时间(秒)', data.summary.totalProductionTime || 0, '']
    ]
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData)
    XLSX.utils.book_append_sheet(workbook, summarySheet, '汇总统计')

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`综合统计报表_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    res.send(buffer)
  }

  // 获取装夹时间统计报表
  @Get('setup-time')
  async getSetupTimeReport(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('employeeId') employeeId?: string,
    @Query('operatorNo') operatorNo?: string,
    @Query('operatorName') operatorName?: string
  ) {
    // 参数校验：startDate 和 endDate 必填
    if (!startDate || !endDate) {
      return { dailyData: [], summary: {}, trendData: [] };
    }
    const employeeIdNum = employeeId ? parseInt(employeeId, 10) : undefined;
    return this.reportsService.getSetupTimeReport(startDate, endDate, employeeIdNum, operatorNo, operatorName);
  }

  @Get('setup-time-ranking')
  async getSetupTimeRanking(
    @Query('days') days?: string,
    @Query('operatorNo') operatorNo?: string,
    @Query('operatorName') operatorName?: string
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    return this.reportsService.getSetupTimeRanking(daysNum, operatorNo ?? undefined, operatorName ?? undefined);
  }
}