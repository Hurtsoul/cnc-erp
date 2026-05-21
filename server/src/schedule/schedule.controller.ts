import { Controller, Get, Post, Put, Delete, Body, Query, Param, HttpException, HttpStatus } from '@nestjs/common';
import { ScheduleService } from './schedule.service';
import { AuthService } from '../auth/auth.service';

@Controller('schedules')
export class ScheduleController {
  constructor(
    private readonly scheduleService: ScheduleService,
    private readonly authService: AuthService
  ) {}

  @Get()
  async getSchedules(@Query('date') date?: string) {
    return await this.scheduleService.getSchedules(date);
  }

  @Get(':id')
  async getSchedule(@Param('id') id: string) {
    return await this.scheduleService.getScheduleById(parseInt(id));
  }

  @Post()
  async createSchedule(
    @Body() body: {
      order_id: number;
      machine_id: number;
      process_name: string;
      start_time: string;
      end_time: string;
      assigned_employee_id?: number;
      note?: string;
      operator_id?: number;
    }
  ) {
    // 权限验证
    if (body.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    return await this.scheduleService.createSchedule(body);
  }

  @Put(':id')
  async updateSchedule(
    @Param('id') id: string,
    @Body() body: {
      process_name?: string;
      start_time?: string;
      end_time?: string;
      status?: string;
      progress?: string;
      assigned_employee_id?: number;
      note?: string;
      updated_by?: number;
    }
  ) {
    // 权限验证
    if (body.updated_by) {
      const permission = await this.authService.checkManagePermission(body.updated_by)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    return await this.scheduleService.updateSchedule(parseInt(id), body);
  }

  @Delete(':id')
  async deleteSchedule(@Param('id') id: string) {
    return await this.scheduleService.deleteSchedule(parseInt(id));
  }
}
