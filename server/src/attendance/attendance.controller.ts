import { Controller, Get, Post, Body, Query, Param, BadRequestException } from '@nestjs/common';
import { AttendanceService } from './attendance.service';

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  // 解析并校验员工ID，非法时抛 400，避免 NaN 流入数据库导致 500
  private parseEmployeeId(employeeId: string): number {
    const id = parseInt(employeeId, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('employee_id 参数无效');
    }
    return id;
  }

  // 获取今日打卡记录和当前操作的机器
  @Get('today')
  async getTodayRecord(
    @Query('employee_id') employeeId: string,
    @Query('date') date: string
  ) {
    return await this.attendanceService.getTodayRecord(
      this.parseEmployeeId(employeeId),
      date
    );
  }

  // 获取员工当前正在操作的机器列表
  @Get('machines')
  async getEmployeeMachines(
    @Query('employee_id') employeeId: string,
    @Query('date') date: string
  ) {
    return await this.attendanceService.getEmployeeMachines(
      this.parseEmployeeId(employeeId),
      date
    );
  }

  // 获取当前所有上机中的员工ID列表
  @Get('active-employees')
  async getActiveEmployees() {
    return await this.attendanceService.getActiveEmployees();
  }

  // 获取员工今日所有机器操作记录（包括已结束的）
  @Get('machine-history')
  async getEmployeeMachineHistory(
    @Query('employee_id') employeeId: string,
    @Query('date') date: string
  ) {
    return await this.attendanceService.getEmployeeMachineHistory(
      this.parseEmployeeId(employeeId),
      date
    );
  }

  // 上班打卡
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

  // 下班打卡
  @Post('clock-out')
  async clockOut(
    @Body() body: { employee_id: number; date: string }
  ) {
    return await this.attendanceService.clockOut(
      body.employee_id,
      body.date
    );
  }

  // 扫码添加机器
  @Post('add-machine')
  async addMachine(
    @Body() body: { employee_id: number; machine_id: number; date?: string; note?: string }
  ) {
    // 如果没有传递日期，使用当前本地日期（格式：YYYY-MM-DD）
    const date = body.date || (() => {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    })();
    return await this.attendanceService.addMachine(
      body.employee_id,
      body.machine_id,
      date,
      body.note
    );
  }

  // 结束操作机器
  @Post('remove-machine')
  async removeMachine(@Body() body: { record_id: number }) {
    return await this.attendanceService.removeMachine(body.record_id);
  }

  // 更新机器生产信息
  @Post('update-machine-info')
  async updateMachineInfo(
    @Body() body: {
      record_id: number;
      employee_id?: number;  // 填写人员ID
      part_number?: string;
      process_name?: string;
      cavity_count?: number;
      setup_time?: number;
      production_time?: number;
      output_quantity?: number;
    }
  ) {
    return await this.attendanceService.updateMachineInfo(body.record_id, {
      employee_id: body.employee_id,
      part_number: body.part_number,
      process_name: body.process_name,
      cavity_count: body.cavity_count,
      setup_time: body.setup_time,
      production_time: body.production_time,
      output_quantity: body.output_quantity,
    });
  }

  // 获取员工历史操作过的机台
  @Get('history-machines')
  async getHistoryMachines(@Query('employee_id') employeeId: string) {
    return await this.attendanceService.getHistoryMachines(this.parseEmployeeId(employeeId));
  }

  // 获取员工打卡记录历史
  @Get('history')
  async getAttendanceHistory(
    @Query('employee_id') employeeId: string,
    @Query('limit') limit?: string
  ) {
    return await this.attendanceService.getAttendanceHistory(
      this.parseEmployeeId(employeeId),
      limit ? parseInt(limit) : 30
    );
  }

  // 清理孤立的 active 记录（管理员接口）
  @Post('clean-orphan-records')
  async cleanOrphanActiveRecords() {
    return await this.attendanceService.cleanOrphanActiveRecords();
  }

  // 获取个人工作统计（7天趋势）
  @Get('personal-stats')
  async getPersonalWorkStats(@Query('employee_id') employeeId: string) {
    return await this.attendanceService.getPersonalWorkStats(this.parseEmployeeId(employeeId));
  }

  // 获取今日工作统计
  @Get('today-stats')
  async getTodayWorkStats(
    @Query('employee_id') employeeId: string,
    @Query('date') date: string
  ) {
    return await this.attendanceService.getTodayWorkStats(this.parseEmployeeId(employeeId), date);
  }
}
