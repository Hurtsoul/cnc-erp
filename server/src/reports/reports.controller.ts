import { Controller, Post, Body, Get, Query, Put, Param } from '@nestjs/common'
import { ReportsService } from './reports.service'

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
}