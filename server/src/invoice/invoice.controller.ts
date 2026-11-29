import { Controller, Get, Post, Put, Delete, Param, Query, Body } from '@nestjs/common';
import { InvoiceService, InvoiceImportGroup } from './invoice.service';

@Controller('invoices')
export class InvoiceController {
  constructor(private readonly invoiceService: InvoiceService) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.invoiceService.findAll(filters);
  }

  /** 导入开票回款表格（重复零件号自动替换） */
  @Post('import')
  importOrders(@Body() body: { groups?: InvoiceImportGroup[] }) {
    return this.invoiceService.importOrders(body?.groups || []);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.invoiceService.findOne(id);
  }

  @Post()
  create(@Body() body: any) {
    return this.invoiceService.create(body);
  }

  @Put(':id')
  update(@Param('id') id: number, @Body() body: any) {
    return this.invoiceService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: number) {
    return this.invoiceService.remove(id);
  }

  @Post(':id/status')
  updateStatus(@Param('id') id: number, @Body() body: any) {
    return this.invoiceService.updateStatus(id, body.status);
  }
}
