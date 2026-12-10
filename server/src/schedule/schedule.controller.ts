import { Controller, Get, Post, Put, Delete, Body, Query, Param, HttpException, HttpStatus, Req } from '@nestjs/common';
import { Request } from 'express';
import { ScheduleService } from './schedule.service';
import { AuthService } from '../auth/auth.service';
import { OperationLogService } from '../operation-log/operation-log.service';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Controller('schedules')
export class ScheduleController {
  constructor(
    private readonly scheduleService: ScheduleService,
    private readonly authService: AuthService,
    private readonly operationLog: OperationLogService
  ) {}

  /** 分配人姓名（排程负责人留痕展示用） */
  private async resolveAssigneeName(employeeId?: number | null): Promise<string | null> {
    if (!employeeId) return null;
    const client = getSupabaseClient();
    const { data } = await client.from('employees').select('name').eq('id', employeeId).maybeSingle();
    return (data as { name?: string } | null)?.name || null;
  }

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
    @Req() req: Request,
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
    
    const result = await this.scheduleService.createSchedule(body);
    const created = (result as any)?.data ?? result;
    const assigneeName = await this.resolveAssigneeName(body.assigned_employee_id);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'schedule',
      entity_id: created?.id ?? null,
      entity_no: created?.part_number ?? body.process_name,
      action: 'create',
      summary: `新建排程 ${body.process_name ?? ''}${assigneeName ? `，分配给 ${assigneeName}` : ''}`,
      field_changes: assigneeName ? { 负责人: { before: null, after: assigneeName } } : undefined,
    });
    return result;
  }

  @Put(':id')
  async updateSchedule(
    @Param('id') id: string,
    @Req() req: Request,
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
    
    const result = await this.scheduleService.updateSchedule(parseInt(id), body);
    const changed = (result as any)?.data ?? result;
    const assigneeName = await this.resolveAssigneeName(body.assigned_employee_id);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'schedule',
      entity_id: parseInt(id),
      entity_no: changed?.part_number ?? changed?.process_name ?? null,
      action: 'update',
      summary: `修改排程 #${id}${assigneeName ? `，分配给 ${assigneeName}` : ''}`,
      field_changes: Object.fromEntries(
        Object.entries(body || {}).map(([k, v]) => [k, { before: null, after: v }]),
      ),
    });
    return result;
  }

  @Delete(':id')
  async deleteSchedule(@Param('id') id: string, @Req() req: Request) {
    const result = await this.scheduleService.deleteSchedule(parseInt(id));
    await this.operationLog.logFromRequest(req, {
      entity_type: 'schedule',
      entity_id: parseInt(id),
      action: 'delete',
      summary: `删除排程 #${id}`,
    });
    return result;
  }
}
