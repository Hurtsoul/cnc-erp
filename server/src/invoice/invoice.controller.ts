import { Controller, Get, Post, Put, Delete, Param, Query, Body, Req } from '@nestjs/common';
import { Request } from 'express';
import { InvoiceService, InvoiceImportGroup } from './invoice.service';
import { OperationLogService } from '../operation-log/operation-log.service';

@Controller('invoices')
export class InvoiceController {
  constructor(
    private readonly invoiceService: InvoiceService,
    private readonly operationLog: OperationLogService,
  ) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.invoiceService.findAll(filters);
  }

  /** 导入开票回款表格（重复零件号自动替换） */
  @Post('import')
  importOrders(@Body() body: { groups?: InvoiceImportGroup[] }) {
    return this.invoiceService.importOrders(body?.groups || []);
  }

  /** 全量对齐：有开票日期的订单自动标记为已开票（已确认回款） */
  @Post('sync')
  syncInvoiced() {
    return this.invoiceService.syncInvoicedOrders();
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.invoiceService.findOne(id);
  }

  @Post()
  async create(@Req() req: Request, @Body() body: any) {
    const data = await this.invoiceService.create(body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'invoice',
      entity_id: (data as any)?.id ?? null,
      entity_no: (data as any)?.invoice_no ?? null,
      action: 'create',
      summary: `新建开票记录 ${(data as any)?.invoice_no ?? ''}`,
    });
    return data;
  }

  @Put(':id')
  async update(@Param('id') id: number, @Req() req: Request, @Body() body: any) {
    const data = await this.invoiceService.update(id, body);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'invoice',
      entity_id: id,
      entity_no: (data as any)?.invoice_no ?? null,
      action: 'update',
      summary: `修改开票记录 #${id}`,
      field_changes: Object.fromEntries(Object.entries(body || {}).map(([k, v]) => [k, { before: null, after: v }])),
    });
    return data;
  }

  @Delete(':id')
  async remove(@Param('id') id: number, @Req() req: Request) {
    const data = await this.invoiceService.remove(id);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'invoice',
      entity_id: id,
      action: 'delete',
      summary: `删除开票记录 #${id}`,
    });
    return data;
  }

  @Post(':id/status')
  async updateStatus(@Param('id') id: number, @Req() req: Request, @Body() body: any) {
    const data = await this.invoiceService.updateStatus(id, body.status, body.paid_date);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'invoice',
      entity_id: id,
      entity_no: (data as any)?.invoice_no ?? null,
      action: 'confirm',
      summary: `开票记录 #${id} 状态变更为 ${body.status}`,
      field_changes: { 状态: { before: null, after: body.status } },
    });
    return data;
  }
}
