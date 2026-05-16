import { Controller, Get, Post, Body, Query } from '@nestjs/common';
import { AttendanceService } from './attendance.service';

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get('today')
  async getTodayRecord(
    @Query('employee_id') employeeId: string,
    @Query('date') date: string
  ) {
    return await this.attendanceService.getTodayRecord(
      parseInt(employeeId),
      date
    );
  }

  @Post('clock-in')
  async clockIn(
    @Body() body: { employee_id: number; date: string; note?: string }
  ) {
    return await this.attendanceService.clockIn(
      body.employee_id,
      body.date,
      body.note
    );
  }

  @Post('clock-out')
  async clockOut(@Body() body: { record_id: number }) {
    return await this.attendanceService.clockOut(body.record_id);
  }
}
