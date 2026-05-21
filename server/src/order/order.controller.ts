import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query } from '@nestjs/common';
import { OrderService } from './order.service';

@Controller('orders')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  async getOrders(@Query('status') status?: string) {
    return await this.orderService.getOrders(status);
  }

  @Get(':id')
  async getOrder(@Param('id') id: string) {
    return await this.orderService.getOrderById(parseInt(id));
  }

  @Post()
  async createOrder(
    @Body() body: {
      order_no: string;
      customer_name: string;
      product_name?: string;
      part_number?: string;
      quantity?: number;
      priority?: number;
      description?: string;
      deadline?: string;
      arrival_date?: string;
    }
  ) {
    return await this.orderService.createOrder(body);
  }

  @Put(':id')
  async updateOrder(
    @Param('id') id: string,
    @Body() body: {
      customer_name?: string;
      product_name?: string;
      quantity?: number;
      priority?: number;
      status?: string;
      description?: string;
      deadline?: string;
    }
  ) {
    return await this.orderService.updateOrder(parseInt(id), body);
  }

  @Patch(':id/status')
  async updateOrderStatus(
    @Param('id') id: string,
    @Body() body: { status: string }
  ) {
    return await this.orderService.updateOrderStatus(parseInt(id), body.status);
  }

  @Delete(':id')
  async deleteOrder(@Param('id') id: string) {
    return await this.orderService.deleteOrder(parseInt(id));
  }
}
