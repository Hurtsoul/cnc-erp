import { Controller, Get, Post, Put, Delete, Param, Query, Body, Req } from '@nestjs/common';
import { Request } from 'express';
import { DeliveryService } from './delivery.service';
import { OperationLogService } from '../operation-log/operation-log.service';

@Controller('deliveries')
export class DeliveryController {
  constructor(
    private readonly deliveryService: DeliveryService,
    private readonly operationLog: OperationLogService,
  ) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.deliveryService.findAll(filters);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.deliveryService.findOne(id);
  }

  @Post()
  async create(@Req() req: Request, @Body() body: any) {
    const data = await this.deliveryService.create(body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'delivery',
      entity_id: (data as any)?.id ?? null,
      entity_no: (data as any)?.delivery_no ?? null,
      action: 'create',
      summary: `新建包装发货单 ${(data as any)?.delivery_no ?? ''}`,
    });
    return data;
  }

  @Put(':id')
  async update(@Param('id') id: number, @Req() req: Request, @Body() body: any) {
    const data = await this.deliveryService.update(id, body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'delivery',
      entity_id: id,
      entity_no: (data as any)?.delivery_no ?? null,
      action: 'update',
      summary: `修改包装发货单 #${id}`,
      field_changes: Object.fromEntries(Object.entries(body || {}).map(([k, v]) => [k, { before: null, after: v }])),
    });
    return data;
  }

  @Delete(':id')
  async remove(@Param('id') id: number, @Req() req: Request) {
    const data = await this.deliveryService.remove(id);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'delivery',
      entity_id: id,
      action: 'delete',
      summary: `删除包装发货单 #${id}`,
    });
    return data;
  }

  @Post(':id/status')
  async updateStatus(@Param('id') id: number, @Req() req: Request, @Body() body: any) {
    const data = await this.deliveryService.updateStatus(id, body.status, body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'delivery',
      entity_id: id,
      entity_no: (data as any)?.delivery_no ?? null,
      action: 'confirm',
      summary: `包装发货单 #${id} 状态变更为 ${body.status}`,
      field_changes: { 状态: { before: null, after: body.status } },
    });
    return data;
  }
}
