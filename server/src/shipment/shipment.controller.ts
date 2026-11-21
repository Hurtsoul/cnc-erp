import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common'
import { ShipmentService } from './shipment.service'

@Controller('shipments')
export class ShipmentController {
  constructor(private readonly shipmentService: ShipmentService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async findAll(@Query() query: { status?: string; keyword?: string }) {
    const data = await this.shipmentService.findAll(query)
    return { code: 200, msg: 'success', data }
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async findOne(@Param('id', ParseIntPipe) id: number) {
    const data = await this.shipmentService.findOne(id)
    return { code: 200, msg: 'success', data }
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(
    @Body()
    body: {
      order_id: number
      shipment_date: string
      quantity?: number
      logistics_company?: string
      tracking_number?: string
      recipient?: string
      recipient_phone?: string
      shipping_address?: string
      remark?: string
    },
  ) {
    const data = await this.shipmentService.create(body)
    return { code: 200, msg: 'success', data }
  }

  /** 批量新增出货 POST /api/shipments/bulk */
  @Post('bulk')
  @HttpCode(HttpStatus.OK)
  async bulkCreate(@Body() body: { rows?: Array<Record<string, unknown>> }) {
    const data = await this.shipmentService.bulkCreate((body.rows || []) as any)
    return { code: 200, msg: `新增 ${data.created} 张出货单`, data }
  }

  /** 批量删除出货 POST /api/shipments/batch-delete */
  @Post('batch-delete')
  @HttpCode(HttpStatus.OK)
  async bulkDelete(@Body() body: { ids?: number[] }) {
    const data = await this.shipmentService.bulkDelete(body.ids || [])
    return { code: 200, msg: `已删除 ${data.deleted} 张出货单`, data }
  }

  @Post('batch-update')
  @HttpCode(HttpStatus.OK)
  async batchUpdate(@Body() body: { ids?: number[]; patch?: Record<string, unknown> }) {
    const data = await this.shipmentService.batchUpdate(body.ids || [], body.patch || {})
    return { code: 200, msg: '批量更新成功', data }
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    const data = await this.shipmentService.update(id, body)
    return { code: 200, msg: 'success', data }
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id', ParseIntPipe) id: number) {
    const data = await this.shipmentService.remove(id)
    return { code: 200, msg: 'success', data }
  }

  @Post(':id/ship')
  @HttpCode(HttpStatus.OK)
  async confirmShipped(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { operator_name?: string },
  ) {
    const data = await this.shipmentService.confirmShipped(id, body?.operator_name)
    return { code: 200, msg: 'success', data }
  }

  @Post(':id/sign')
  @HttpCode(HttpStatus.OK)
  async confirmSigned(@Param('id', ParseIntPipe) id: number) {
    const data = await this.shipmentService.confirmSigned(id)
    return { code: 200, msg: 'success', data }
  }
}
