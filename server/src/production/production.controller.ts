import { Controller, Get, Post, Delete, Body, Query, Param } from '@nestjs/common';
import { ProductionService } from './production.service';

@Controller('production')
export class ProductionController {
  constructor(private readonly productionService: ProductionService) {}

  // 记录生产数量
  @Post('record')
  async recordProduction(@Body() body: {
    order_id: number;
    machine_id: number;
    employee_id: number;
    quantity: number;
    date?: string;
    notes?: string;
  }) {
    return this.productionService.recordProduction(body);
  }

  // 查询生产记录
  @Get('records')
  async getProductionRecords(@Query() query: {
    order_id?: number;
    machine_id?: number;
    employee_id?: number;
    date?: string;
    start_date?: string;
    end_date?: string;
  }) {
    return this.productionService.getProductionRecords(query);
  }

  // 获取机器今日生产统计
  @Get('machine/:id/today')
  async getMachineProductionToday(
    @Param('id') machineId: number,
    @Query('date') date?: string
  ) {
    return this.productionService.getMachineProductionToday(+machineId, date);
  }

  // 获取所有机器今日生产统计
  @Get('machines/today')
  async getAllMachinesProductionToday(@Query('date') date?: string) {
    return this.productionService.getAllMachinesProductionToday(date);
  }

  // 获取订单生产进度
  @Get('order/:id/progress')
  async getOrderProgress(@Param('id') orderId: number) {
    return this.productionService.getOrderProgress(+orderId);
  }

  // 删除生产记录
  @Delete('record/:id')
  async deleteProductionRecord(@Param('id') id: number) {
    return this.productionService.deleteProductionRecord(+id);
  }
}
