import { Controller, Get, Post, Put, Delete, Body, Param, Query, HttpCode, HttpStatus } from '@nestjs/common'
import { CustomerService } from './customer.service'

@Controller('customers')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Get()
  async getAll(@Query('active_only') activeOnly?: string) {
    const data = await this.customerService.getAll(activeOnly === 'true')
    return { code: 200, msg: 'success', data }
  }

  @Get(':id')
  async getById(@Param('id') id: string) {
    const data = await this.customerService.getById(parseInt(id))
    return { code: 200, msg: 'success', data }
  }

  @Get(':id/stats')
  async getOrderStats(@Param('id') id: string) {
    const customer = await this.customerService.getById(parseInt(id))
    if (!customer) return { code: 404, msg: '客户不存在' }
    const stats = await this.customerService.getOrderStats(customer.name)
    return { code: 200, msg: 'success', data: stats }
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Body() body: { name: string; contact_person?: string; phone?: string; email?: string; address?: string; remark?: string }) {
    if (!body.name?.trim()) {
      return { code: 400, msg: '客户名称不能为空' }
    }
    const data = await this.customerService.create(body)
    return { code: 200, msg: '创建成功', data }
  }

  @Post('batch-update')
  @HttpCode(HttpStatus.OK)
  async batchUpdate(@Body() body: { ids?: number[]; patch?: Record<string, unknown> }) {
    const data = await this.customerService.batchUpdate(body.ids || [], body.patch || {})
    return { code: 200, msg: '批量更新成功', data }
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  async update(@Param('id') id: string, @Body() body: Partial<{ name: string; contact_person: string; phone: string; email: string; address: string; remark: string; is_active: boolean }>) {
    const data = await this.customerService.update(parseInt(id), body)
    return { code: 200, msg: '更新成功', data }
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async delete(@Param('id') id: string) {
    await this.customerService.delete(parseInt(id))
    return { code: 200, msg: '删除成功' }
  }
}
