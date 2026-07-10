import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { ProcessService } from './process.service';

@Controller('processes')
export class ProcessController {
  constructor(private readonly processService: ProcessService) {}

  // 获取订单的所有工序
  @Get('order/:orderId')
  async getProcessesByOrderId(@Param('orderId') orderId: string) {
    const data = await this.processService.getProcessesByOrderId(parseInt(orderId));
    return { code: 200, msg: 'success', data };
  }

  // 获取进行中的工序（供排程选择）
  @Get('active')
  async getActiveProcesses() {
    return this.processService.getActiveProcesses();
  }

  // 获取所有工序（供排程选择）
  @Get()
  async getAllProcesses() {
    const data = await this.processService.getAllProcesses();
    return { code: 200, msg: 'success', data };
  }

  // 创建工序
  @Post('order/:orderId')
  async createProcess(
    @Param('orderId') orderId: string,
    @Body() processData: {
      process_name: string;
      sequence?: number;
      machine_id?: number;
      cavity_count?: number;
      notes?: string;
    },
  ) {
    return this.processService.createProcess(parseInt(orderId), processData);
  }

  // 更新工序
  @Put(':id')
  async updateProcess(
    @Param('id') id: string,
    @Body() updateData: Partial<{
      process_name: string;
      sequence: number;
      status: string;
      machine_id: number;
      output_quantity: number;
      notes: string;
    }>,
  ) {
    return this.processService.updateProcess(parseInt(id), updateData);
  }

  // 删除工序
  @Delete(':id')
  async deleteProcess(@Param('id') id: string) {
    return this.processService.deleteProcess(parseInt(id));
  }

  // 开始工序
  @Post(':id/start')
  async startProcess(
    @Param('id') id: string,
    @Body() body: { machineId: number; employeeId: number },
  ) {
    return this.processService.startProcess(parseInt(id), body.machineId, body.employeeId);
  }

  // 完成工序
  @Post(':id/complete')
  async completeProcess(
    @Param('id') id: string,
    @Body() body: { outputQuantity: number },
  ) {
    return this.processService.completeProcess(parseInt(id), body.outputQuantity);
  }
}
