import { Controller, Post, Body, Get, Query } from '@nestjs/common'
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
}