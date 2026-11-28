import { Controller, Get, Post, Put, Delete, Body, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { PurchaseService } from './purchase.service';

@Controller('purchase')
export class PurchaseController {
  constructor(private readonly purchaseService: PurchaseService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async findAll() {
    const data = await this.purchaseService.findAll();
    return { code: 200, msg: 'success', data };
  }

  @Get('inventory')
  @HttpCode(HttpStatus.OK)
  async getInventory() {
    const data = await this.purchaseService.getInventory();
    return { code: 200, msg: 'success', data };
  }

  /** 采购明细台账导入（一表多单，按采购单号分组） POST /api/purchase/import */
  @Post('import')
  @HttpCode(HttpStatus.OK)
  async importLedger(
    @Body()
    body: {
      groups?: Array<{
        po_no: string;
        supplier_name?: string;
        order_date?: string;
        remark?: string;
        lines?: any[];
      }>;
    },
  ) {
    const data = await this.purchaseService.importLedger(body?.groups || []);
    return {
      code: 200,
      msg: `导入完成：新建 ${data.orders_created} 张采购单 / 更新 ${data.orders_updated} 张 / 新增 ${data.lines_created} 条明细${
        data.lines_skipped ? `（跳过重复 ${data.lines_skipped} 条）` : ''
      }`,
      data,
    };
  }

  /** 新增采购明细行 POST /api/purchase/lines */
  @Post('lines')
  @HttpCode(HttpStatus.OK)
  async createLine(@Body() body: any) {
    const data = await this.purchaseService.createLine(body || {});
    return { code: 200, msg: '明细已新增', data };
  }

  /** 更新采购明细行 PUT /api/purchase/lines/:id */
  @Put('lines/:id')
  async updateLine(@Param('id') id: string, @Body() body: any) {
    const data = await this.purchaseService.updateLine(Number(id), body || {});
    return { code: 200, msg: '明细已更新', data };
  }

  /** 删除采购明细行 DELETE /api/purchase/lines/:id */
  @Delete('lines/:id')
  async removeLine(@Param('id') id: string) {
    const data = await this.purchaseService.removeLine(Number(id));
    return { code: 200, msg: '明细已删除', data };
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async findOne(@Param('id') id: number) {
    const data = await this.purchaseService.findOne(id);
    return { code: 200, msg: 'success', data };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Body() purchaseOrder: {
    po_no: string;
    supplier_id: number;
    order_date?: string;
    assigned_to?: string;
    remark?: string;
    lines?: Array<{
      material?: string;
      material_size?: string;
      color?: string;
      quantity?: number;
      unit?: string;
      amount?: number;
      weight_kg?: number;
      delivery_date?: string;
    }>;
  }) {
    const data = await this.purchaseService.create(purchaseOrder);
    return { code: 200, msg: '创建成功', data };
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  async update(@Param('id') id: number, @Body() purchaseOrder: Partial<{
    po_no: string;
    supplier_id: number;
    order_date: string;
    status: string;
    assigned_to: string;
    remark: string;
  }>) {
    const data = await this.purchaseService.update(id, purchaseOrder);
    return { code: 200, msg: '更新成功', data };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async delete(@Param('id') id: number) {
    await this.purchaseService.delete(id);
    return { code: 200, msg: '删除成功' };
  }

  @Post('lines/:id/receipt')
  @HttpCode(HttpStatus.OK)
  async receiptLine(@Param('id') id: number, @Body('receipt_by') receiptBy: string) {
    const data = await this.purchaseService.receiptLine(id, receiptBy);
    return { code: 200, msg: '入库成功', data };
  }

  @Put(':id/status')
  @HttpCode(HttpStatus.OK)
  async updateStatus(@Param('id') id: number, @Body('status') status: string) {
    const data = await this.purchaseService.updateStatus(id, status);
    return { code: 200, msg: '状态更新成功', data };
  }

  @Post('batch')
  @HttpCode(HttpStatus.OK)
  async batchCreate(@Body() body: { orders: Array<{
    po_no: string;
    supplier_id: number;
    order_date?: string;
    assigned_to?: string;
    remark?: string;
  }> }) {
    const data = await this.purchaseService.batchCreate(body.orders);
    return { code: 200, msg: '批量创建成功', data };
  }
}
