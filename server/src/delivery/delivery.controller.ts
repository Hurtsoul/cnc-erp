import { Controller, Get, Post, Put, Delete, Param, Query, Body } from '@nestjs/common';
import { DeliveryService } from './delivery.service';

@Controller('deliveries')
export class DeliveryController {
  constructor(private readonly deliveryService: DeliveryService) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.deliveryService.findAll(filters);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.deliveryService.findOne(id);
  }

  @Post()
  create(@Body() body: any) {
    return this.deliveryService.create(body);
  }

  @Put(':id')
  update(@Param('id') id: number, @Body() body: any) {
    return this.deliveryService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: number) {
    return this.deliveryService.remove(id);
  }

  @Post(':id/status')
  updateStatus(@Param('id') id: number, @Body() body: any) {
    return this.deliveryService.updateStatus(id, body.status, body);
  }
}
