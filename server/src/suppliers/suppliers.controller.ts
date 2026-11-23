import { Controller, Get, Post, Put, Delete, Body, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { SuppliersService } from './suppliers.service';

@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliersService: SuppliersService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async findAll() {
    const data = await this.suppliersService.findAll();
    return { code: 200, msg: 'success', data };
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async findOne(@Param('id') id: number) {
    const data = await this.suppliersService.findOne(id);
    return { code: 200, msg: 'success', data };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Body() supplier: {
    name: string;
    alias?: string[];
    contact?: string;
    phone?: string;
    remark?: string;
  }) {
    const data = await this.suppliersService.create(supplier);
    return { code: 200, msg: '创建成功', data };
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  async update(@Param('id') id: number, @Body() supplier: {
    name?: string;
    alias?: string[];
    contact?: string;
    phone?: string;
    remark?: string;
  }) {
    const data = await this.suppliersService.update(id, supplier);
    return { code: 200, msg: '更新成功', data };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async delete(@Param('id') id: number) {
    await this.suppliersService.delete(id);
    return { code: 200, msg: '删除成功' };
  }

  @Post('extract-from-orders')
  @HttpCode(HttpStatus.OK)
  async extractFromOrders() {
    const data = await this.suppliersService.extractFromOrders();
    return { code: 200, msg: '提取成功', data };
  }
}
