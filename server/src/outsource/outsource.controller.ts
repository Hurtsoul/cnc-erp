import { Controller, Get, Post, Put, Delete, Param, Query, Body, HttpCode, HttpStatus, Req } from '@nestjs/common';
import { Request } from 'express';
import { OutsourceService } from './outsource.service';
import { OperationLogService } from '../operation-log/operation-log.service';

@Controller('outsource-orders')
export class OutsourceController {
  constructor(
    private readonly outsourceService: OutsourceService,
    private readonly operationLog: OperationLogService,
  ) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.outsourceService.findAll(filters);
  }

  /** 待外发任务（必须声明在 :id 之前，否则会被 :id 路由吃掉） */
  @Get('pending')
  @HttpCode(HttpStatus.OK)
  findPending() {
    return this.outsourceService.findPending();
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.outsourceService.findOne(id);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Req() req: Request, @Body() body: any) {
    const data = await this.outsourceService.create(body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'outsource',
      entity_id: (data as any)?.id ?? null,
      entity_no: (data as any)?.outsource_no ?? null,
      action: 'create',
      summary: `新建外发单 ${(data as any)?.outsource_no ?? ''}`,
    });
    return data;
  }

  /** 批量导入外发单（Excel / 粘贴） */
  @Post('batch')
  @HttpCode(HttpStatus.OK)
  batchCreate(@Body() body: { rows?: any[] }) {
    return this.outsourceService.batchCreate(body?.rows || []);
  }

  @Put(':id')
  async update(@Param('id') id: number, @Req() req: Request, @Body() body: any) {
    const data = await this.outsourceService.update(id, body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'outsource',
      entity_id: id,
      entity_no: (data as any)?.outsource_no ?? null,
      action: 'update',
      summary: `修改外发单 #${id}`,
      field_changes: Object.fromEntries(Object.entries(body || {}).map(([k, v]) => [k, { before: null, after: v }])),
    });
    return data;
  }

  @Delete(':id')
  async remove(@Param('id') id: number, @Req() req: Request) {
    const data = await this.outsourceService.remove(id);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'outsource',
      entity_id: id,
      action: 'delete',
      summary: `删除外发单 #${id}`,
    });
    return data;
  }

  @Post(':id/status')
  async updateStatus(@Param('id') id: number, @Req() req: Request, @Body() body: any) {
    const data = await this.outsourceService.updateStatus(id, body.status, body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'outsource',
      entity_id: id,
      entity_no: (data as any)?.outsource_no ?? null,
      action: 'confirm',
      summary: `外发单 #${id} 状态变更为 ${body.status}`,
      field_changes: { 状态: { before: null, after: body.status } },
    });
    return data;
  }
}
