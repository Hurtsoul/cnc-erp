import { Controller, Get, Post, Put, Delete, Body, Query, Param } from '@nestjs/common';
import { ScheduleService } from './schedule.service';

@Controller('schedules')
export class ScheduleController {
  constructor(private readonly scheduleService: ScheduleService) {}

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
    }
  ) {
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
    return await this.scheduleService.updateSchedule(parseInt(id), body);
  }

  @Delete(':id')
  async deleteSchedule(@Param('id') id: string) {
    return await this.scheduleService.deleteSchedule(parseInt(id));
  }
}
