import { Controller, Post, Body, Get, Query, Put, Param, Res } from '@nestjs/common'
import { Response } from 'express'
import { ReportsService } from './reports.service'
import * as XLSX from 'xlsx'

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post('summary')
  async getSummary(@Body() body: { date: string; shift: string }) {
    console.log('获取报表汇总数据:', body)
    return this.reportsService.getSummary(body.date, body.shift)
  }

  @Post('production')
  async getProductionReport(@Body() body: { date: string; shift: string; dimension: string }) {
    console.log('获取生产日报:', body)
    return this.reportsService.getProductionReport(body.date, body.shift, body.dimension)
  }

  @Post('attendance')
  async getAttendanceReport(@Body() body: { team: string; startDate: string; endDate: string }) {
    console.log('获取考勤报表:', body)
    return this.reportsService.getAttendanceReport(body.team, body.startDate, body.endDate)
  }

  @Post('material')
  async getMaterialReport(@Body() body: { date: string }) {
    console.log('获取物料台账:', body)
    return this.reportsService.getMaterialReport(body.date)
  }

  @Post('equipment')
  async getEquipmentReport(@Body() body: { date: string; machineId: string }) {
    console.log('获取设备运行报表:', body)
    return this.reportsService.getEquipmentReport(body.date, body.machineId)
  }

  // 获取所有员工班次安排
  @Get('shifts')
  async getEmployeeShifts() {
    console.log('获取员工班次安排')
    return this.reportsService.getEmployeeShifts()
  }

  // 分配员工班次（前端调用）
  @Post('assign-shift')
  async assignShift(@Body() body: { employeeId: number; team: string; shift: string }) {
    console.log('分配员工班次:', body)
    return this.reportsService.updateEmployeeShift(body.employeeId, body.team, body.shift)
  }

  // 更新单个员工班次
  @Put('shifts/:employeeId')
  async updateEmployeeShift(
    @Param('employeeId') employeeId: string,
    @Body() body: { team: string; shift: string }
  ) {
    console.log('更新员工班次:', employeeId, body)
    return this.reportsService.updateEmployeeShift(Number(employeeId), body.team, body.shift)
  }

  // 批量更新员工班次
  @Post('shifts/batch')
  async batchUpdateShifts(@Body() body: { employees: { id: number; team: string; shift: string }[] }) {
    console.log('批量更新员工班次:', body.employees.length, '人')
    return this.reportsService.batchUpdateShifts(body.employees)
  }

  // 导出生产日报Excel
  @Get('export/production')
  async exportProductionReport(
    @Query('date') date: string,
    @Query('shift') shift: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getProductionReport(date, shift || 'day', 'day')
    const workbook = XLSX.utils.book_new()
    
    // 统计数据sheet
    const statsData = [
      ['生产日报', '', '', ''],
      ['日期:', date, '班次:', shift === 'day' ? '白班' : '夜班'],
      ['', '', '', ''],
      ['指标', '数值', '单位', ''],
      ['总工时', data.stats?.totalHours || 0, '小时', ''],
      ['出勤工时', data.stats?.attendanceHours || 0, '小时', ''],
      ['有效工时', data.stats?.effectiveHours || 0, '小时', ''],
      ['停机工时', data.stats?.downtimeHours || 0, '小时', ''],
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
          op.status === 'active' ? '运行中' : '已结束',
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
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(buffer)
  }

  // 导出人员考勤Excel
  @Get('export/attendance')
  async exportAttendanceReport(
    @Query('team') team: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getAttendanceReport(team, startDate, endDate)
    const workbook = XLSX.utils.book_new()
    
    // 汇总数据sheet
    const summaryData = [
      ['人员考勤报表', '', '', ''],
      ['日期范围:', `${startDate} 至 ${endDate}`, '班组:', team || '全部'],
      ['', '', '', ''],
      ['应出勤人数', data.summary?.expectedAttendance || 0, '人', ''],
      ['实出勤人数', data.summary?.actualAttendance || 0, '人', ''],
      ['出勤率', data.summary?.attendanceRate || 0, '%', ''],
    ]
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData)
    XLSX.utils.book_append_sheet(workbook, summarySheet, '汇总')

    // 员工考勤明细sheet
    if (data.employees?.length > 0) {
      const empData = [
        ['姓名', '工号', '班组', '班次', '出勤天数', '总工时'],
        ...data.employees.map((e: any) => [
          e.name,
          e.employeeNo,
          e.team || 'A',
          e.shift || 'day',
          e.actualDays || 0,
          e.totalHours || 0
        ])
      ]
      const empSheet = XLSX.utils.aoa_to_sheet(empData)
      XLSX.utils.book_append_sheet(workbook, empSheet, '员工考勤明细')
    }

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`人员考勤报表_${startDate}_${endDate}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(buffer)
  }

  // 导出物料台账Excel
  @Get('export/material')
  async exportMaterialReport(
    @Query('date') date: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getMaterialReport(date)
    const workbook = XLSX.utils.book_new()
    
    // 汇总sheet
    const summaryData = [
      ['物料进销存日报', '', ''],
      ['日期:', date, ''],
      ['', '', ''],
      ['类别', '项目', '数值'],
      ['原材料', '剩余库存', data.rawMaterial?.remaining || 0],
      ['原材料', '消耗量', data.rawMaterial?.consumption || 0],
      ['原材料', '损耗率', `${data.rawMaterial?.lossRate || 0}%`],
      ['半成品', '入库', data.semiFinished?.inbound || 0],
      ['半成品', '转出', data.semiFinished?.outbound || 0],
      ['半成品', '在制数量', data.semiFinished?.inProgress || 0],
      ['成品', '完工入库', data.finished?.inbound || 0],
      ['成品', '出库', data.finished?.outbound || 0],
      ['成品', '待发货库存', data.finished?.pending || 0],
    ]
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData)
    XLSX.utils.book_append_sheet(workbook, summarySheet, '汇总')

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`物料台账_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(buffer)
  }

  // 导出设备运行Excel
  @Get('export/equipment')
  async exportEquipmentReport(
    @Query('date') date: string,
    @Query('status') status: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getEquipmentReport(date, '')
    const workbook = XLSX.utils.book_new()
    
    // 汇总sheet
    const summaryData = [
      ['设备运行状态报表', '', ''],
      ['日期:', date, ''],
      ['', '', ''],
      ['总设备数', data.summary?.totalEquipment || 0, '台'],
      ['运行中', data.summary?.runningEquipment || 0, '台'],
      ['调机中', data.summary?.setupEquipment || 0, '台'],
      ['已停机', data.summary?.stoppedEquipment || 0, '台'],
      ['运行率', `${data.summary?.runningRate || 0}%`, ''],
    ]
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData)
    XLSX.utils.book_append_sheet(workbook, summarySheet, '汇总')

    // 设备明细sheet
    let equipmentList = data.equipment || []
    if (status && status !== 'all') {
      equipmentList = equipmentList.filter((e: any) => e.status === status)
    }
    
    if (equipmentList.length > 0) {
      const equipData = [
        ['设备编号', '设备型号', '状态', '操作员', '工号', '运行时长(h)', '停机时长(h)'],
        ...equipmentList.map((e: any) => [
          e.name,
          e.model || '-',
          e.status === 'running' ? '运行中' : e.status === 'setup' ? '调机中' : '已停机',
          e.operator || '-',
          e.operatorNo || '-',
          e.runningHours || 0,
          e.downtimeHours || 0
        ])
      ]
      const equipSheet = XLSX.utils.aoa_to_sheet(equipData)
      XLSX.utils.book_append_sheet(workbook, equipSheet, '设备明细')
    }

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`设备运行报表_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(buffer)
  }

  // 导出排程记录Excel
  @Get('export/schedule')
  async exportScheduleReport(
    @Query('date') date: string,
    @Res() res: Response
  ) {
    const data = await this.reportsService.getScheduleReport(date)
    const workbook = XLSX.utils.book_new()
    
    // 排程记录sheet
    if (data && data.length > 0) {
      const scheduleData = [
        ['机器编号', '机器名称', '操作员', '工号', '状态', '开始时间', '结束时间', '工时(小时)', '生产数量', '物料', '备注'],
        ...data.map((item: any) => [
          item.machineId,
          item.machineName || `CNC-${String(item.machineId).padStart(2, '0')}`,
          item.operatorName || '-',
          item.operatorNo || '-',
          item.status === 'active' ? '运行中' : item.status === 'setup' ? '调机中' : '已结束',
          item.startTime || '-',
          item.endTime || '-',
          item.hours || 0,
          item.productionQty || '-',
          item.material || '-',
          item.remarks || '-'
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
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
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
          item.status === 'running' ? '运行中' : item.status === 'setup' ? '调机中' : '停机',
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
        ['物料编号', '物料名称', '使用机器', '操作员', '生产数量', '使用时间'],
        ...data.material.map((item: any) => [
          item.partNumber || '-',
          item.materialName || '-',
          item.machineName || '-',
          item.operatorName || '-',
          item.quantity || 0,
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
      ['停机设备数', data.summary.stoppedEquipment || 0, ''],
      ['设备运行率', (data.summary.runningRate || 0) + '%', ''],
      ['总物料使用', data.summary.totalMaterialUsage || 0, '物料使用次数'],
      ['总生产数量', data.summary.totalProduction || 0, '']
    ]
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData)
    XLSX.utils.book_append_sheet(workbook, summarySheet, '汇总统计')

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
    const filename = encodeURIComponent(`综合统计报表_${date}.xlsx`)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(buffer)
  }
}