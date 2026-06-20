import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { InboundService } from './inbound.service';

@Controller('inbound')
export class InboundController {
  constructor(private readonly inboundService: InboundService) {}

  // 生成入库单号
  @Get('order-no')
  async generateOrderNo() {
    return this.inboundService.generateOrderNo();
  }

  // 获取供应商列表
  @Get('suppliers')
  async getSuppliers() {
    return this.inboundService.getSuppliers();
  }

  // 获取物料列表
  @Get('materials')
  async getMaterials(@Query('keyword') keyword?: string) {
    return this.inboundService.getMaterials(keyword);
  }

  // 获取物料详情（包含库存）
  @Get('materials/:id')
  async getMaterialDetail(@Param('id') id: string) {
    return this.inboundService.getMaterialDetail(Number(id));
  }

  // 保存草稿
  @Post('draft')
  async saveDraft(@Body() data: any) {
    return this.inboundService.saveDraft(data);
  }

  // 更新草稿
  @Put('draft/:id')
  async updateDraft(@Param('id') id: string, @Body() data: any) {
    return this.inboundService.updateDraft(Number(id), data);
  }

  // 提交入库
  @Post('submit/:id')
  async submitInbound(@Param('id') id: string, @Body('operator_id') operatorId?: number) {
    return this.inboundService.submitInbound(Number(id), operatorId);
  }

  // 获取入库单详情
  @Get(':id')
  async getDetail(@Param('id') id: string) {
    return this.inboundService.getDetail(Number(id));
  }

  // 获取入库单列表
  @Get()
  async getList(@Query() query: any) {
    return this.inboundService.getList(query);
  }

  // 作废入库单
  @Post('void/:id')
  async voidInbound(@Param('id') id: string, @Body() body: { reason?: string; operator_id?: number }) {
    return this.inboundService.voidInbound(Number(id), body.reason, body.operator_id);
  }

  // 删除草稿
  @Delete(':id')
  async deleteDraft(@Param('id') id: string) {
    return this.inboundService.deleteDraft(Number(id));
  }
}
