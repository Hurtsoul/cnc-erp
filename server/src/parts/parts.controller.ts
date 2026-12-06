import { Controller, Get, Post, Put, Delete, Body, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { PartsService } from './parts.service';

@Controller('parts')
export class PartsController {
  constructor(private readonly partsService: PartsService) {}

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
