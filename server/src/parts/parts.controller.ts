import { Controller, Get, Post, Put, Delete, Body, Param, HttpCode, HttpStatus, Req } from '@nestjs/common';
import { Request } from 'express';
import { PartsService } from './parts.service';
import { OperationLogService } from '../operation-log/operation-log.service';

@Controller('parts')
export class PartsController {
  constructor(
    private readonly partsService: PartsService,
    private readonly operationLog: OperationLogService,
  ) {}

  /** 用客户在库料号一键建档 POST /api/parts/from-stock */
  @Post('from-stock')
  @HttpCode(HttpStatus.OK)
  async fromStock(@Req() req: Request, @Body() body: { part_numbers?: string[] }) {
    const data = await this.partsService.fromCustomerStock(body?.part_numbers);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'part',
      action: 'import',
      summary: `从客户在库料号建立零件档案：新增 ${data.created} 个`,
      batch_id: `part-from-stock-${Date.now()}`,
    });
    return { code: 200, msg: `新增 ${data.created} 个零件档案`, data };
  }

  /** 标记历史测试数据 POST /api/parts/mark-test-data */
  @Post('mark-test-data')
  @HttpCode(HttpStatus.OK)
  async markTestData(@Req() req: Request) {
    const data = await this.partsService.markTestData();
    await this.operationLog.logFromRequest(req, {
      entity_type: 'part',
      action: 'update',
      summary: `标记测试零件数据 ${data.marked} 条`,
    });
    return { code: 200, msg: `已标记 ${data.marked} 条测试数据`, data };
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async findAll() {
    const data = await this.partsService.findAll();
    return { code: 200, msg: 'success', data };
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async findOne(@Param('id') id: number) {
    const data = await this.partsService.findOne(id);
    return { code: 200, msg: 'success', data };
  }

  @Get('by-part-id/:partId')
  @HttpCode(HttpStatus.OK)
  async findByPartId(@Param('partId') partId: string) {
    const data = await this.partsService.findByPartId(partId);
    return { code: 200, msg: 'success', data };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Body() part: {
    part_id: string;
    part_no?: string;
    drawing_no?: string;
    part_name?: string;
    material?: string;
    material_color?: string;
    raw_size?: string;
    finished_size?: string;
    weight_g?: number;
    remark?: string;
  }) {
    const data = await this.partsService.create(part);
    return { code: 200, msg: '创建成功', data };
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  async update(@Param('id') id: number, @Body() part: {
    part_id?: string;
    part_no?: string;
    drawing_no?: string;
    part_name?: string;
    material?: string;
    material_color?: string;
    raw_size?: string;
    finished_size?: string;
    weight_g?: number;
    remark?: string;
  }) {
    const data = await this.partsService.update(id, part);
    return { code: 200, msg: '更新成功', data };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async delete(@Param('id') id: number) {
    await this.partsService.delete(id);
    return { code: 200, msg: '删除成功' };
  }

  @Post('batch-delete')
  @HttpCode(HttpStatus.OK)
  async batchDelete(@Body() body: { ids?: number[] }) {
    const ids = (body?.ids || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    if (ids.length === 0) {
      return { code: 200, msg: '未选择要删除的零件', data: { total: 0, deleted: 0, failed: 0, errors: [] } };
    }
    const data = await this.partsService.batchDelete(ids);
    const msg =
      data.failed > 0
        ? `已删除 ${data.deleted} 条，${data.failed} 条失败`
        : `已删除 ${data.deleted} 条零件`;
    return { code: 200, msg, data };
  }

  @Post('extract-from-orders')
  @HttpCode(HttpStatus.OK)
  async extractFromOrders() {
    const data = await this.partsService.extractFromOrders();
    return { code: 200, msg: '提取成功', data };
  }

  @Post('batch-import')
  @HttpCode(HttpStatus.OK)
  async batchImport(@Body() parts: Array<{
    part_id: string;
    part_no?: string;
    drawing_no?: string;
    part_name?: string;
    material?: string;
    material_color?: string;
    raw_size?: string;
    finished_size?: string;
    weight_g?: number;
    remark?: string;
  }>) {
    const data = await this.partsService.batchImport(parts);
    return { code: 200, msg: '导入成功', data };
  }
}
