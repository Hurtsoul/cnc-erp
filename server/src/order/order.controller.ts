import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query, Req, Res } from '@nestjs/common';
import { OrderService } from './order.service';
import { Request, Response } from 'express';

@Controller('orders')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  async getOrders(@Query('status') status?: string) {
    return await this.orderService.getOrders(status);
  }

  // 模板下载路由必须放在 :id 之前，否则会被 :id 匹配
  @Get('template')
  async downloadTemplate(@Res() res: Response) {
    const buffer = await this.orderService.downloadTemplate();
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=order_template.xlsx');
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer, 'binary');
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

  /**
   * 批量导入订单
   */
  @Post('import')
  async importOrders(@Req() req: Request) {
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return { code: 400, msg: '请上传有效的Excel文件' };
    }
    return await this.orderService.importOrders(buffer);
  }
}
