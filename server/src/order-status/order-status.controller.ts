import { Controller, Post, Get, Param, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { OrderStatusService } from './order-status.service';

@Controller('order-status')
export class OrderStatusController {
  constructor(private readonly orderStatusService: OrderStatusService) {}

  /**
   * 获取订单当前状态
   */
  @Get(':orderId/status')
  @HttpCode(HttpStatus.OK)
  async getStatus(@Param('orderId') orderId: string) {
    const data = await this.orderStatusService.getOrderStatus(Number(orderId));
    return {
      code: 200,
      msg: 'success',
      data,
    };
  }

  /**
   * 推进订单状态
   */
  @Post(':orderId/advance')
  @HttpCode(HttpStatus.OK)
  async advanceStatus(
    @Param('orderId') orderId: string,
    @Body() body: { operator: string; note?: string },
  ) {
    return this.orderStatusService.advanceStatus(
      Number(orderId),
      body.operator,
      body.note,
    );
  }

  /**
   * 暂停订单
   */
  @Post(':orderId/pause')
  @HttpCode(HttpStatus.OK)
  async pauseOrder(
    @Param('orderId') orderId: string,
    @Body() body: { operator: string; note?: string },
  ) {
    return this.orderStatusService.pauseOrder(
      Number(orderId),
      body.operator,
      body.note,
    );
  }

  /**
   * 取消订单
   */
  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelOrder(
    @Param('orderId') orderId: string,
    @Body() body: { operator: string; note: string },
  ) {
    return this.orderStatusService.cancelOrder(
      Number(orderId),
      body.operator,
      body.note,
    );
  }

  /**
   * 获取订单状态日志
   */
  @Get(':orderId/logs')
  @HttpCode(HttpStatus.OK)
  async getStatusLogs(@Param('orderId') orderId: string) {
    return this.orderStatusService.getStatusLogs(Number(orderId));
  }
}
