import { Controller, Get, Post, Put, Delete, Param, Body, Query, HttpCode, HttpStatus } from '@nestjs/common';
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

  // 排程列表（数据源：order_processes，与车间/小程序同源）
  @Get('schedule')
  async getScheduleList(
    @Query('date') date?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.processService.getScheduleList({
      date,
      status,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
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

  // 批量新增工序（按订单号，多订单混填）
  @Post('bulk')
  @HttpCode(HttpStatus.OK)
  async bulkCreateByOrderNo(@Body() body: { rows?: Array<Record<string, any>> }) {
    const data = await this.processService.bulkCreateByOrderNo(body.rows || []);
    return { code: 200, msg: `新增 ${data.created} 道工序`, data };
  }

  // 批量新增工序
  @Post('order/:orderId/bulk')
  @HttpCode(HttpStatus.OK)
  async bulkCreateProcesses(
    @Param('orderId') orderId: string,
    @Body() body: { rows?: Array<Record<string, any>> },
  ) {
    const data = await this.processService.bulkCreateProcesses(parseInt(orderId, 10), body.rows || []);
    return { code: 200, msg: `新增 ${data.created} 道工序`, data };
  }

  // 批量删除工序
  @Post('batch-delete')
  @HttpCode(HttpStatus.OK)
  async bulkDeleteProcesses(@Body() body: { ids?: number[] }) {
    const data = await this.processService.bulkDeleteProcesses(body.ids || []);
    return { code: 200, msg: `已删除 ${data.deleted} 道工序`, data };
  }

  // 更新工序
  @Put(':id')
  async updateProcess(
    @Param('id') id: string,
    @Body() updateData: Partial<{
      process_name: string;
      sequence: number;
      status: string;
      machine_id: number | null;
      employee_id: number | null;
      start_time: string | null;
      end_time: string | null;
      output_quantity: number;
      notes: string;
      requirement_checked: boolean;
      requirement_note: string;
      requirement_checked_at: string | null;
      requirement_checked_by: string | null;
    }>,
  ) {
    return this.processService.updateProcess(parseInt(id), updateData);
  }

  // 删除工序
  @Delete(':id')
  async deleteProcess(@Param('id') id: string) {
    return this.processService.deleteProcess(parseInt(id));
  }

  // 批量更新工序（状态/机台/操作人/备注）
  @Post('batch-update')
  @HttpCode(HttpStatus.OK)
  async batchUpdate(
    @Body() body: {
      ids?: number[];
      patch?: Partial<{ status: string; machine_id: number | null; employee_id: number | null; notes: string }>;
    },
  ) {
    const data = await this.processService.batchUpdate(body.ids || [], body.patch || {});
    return { code: 200, msg: '批量更新成功', data };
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

  // 工序报工（开始/完成/产出/异常）
  @Post(':id/report')
  async reportProcess(
    @Param('id') id: string,
    @Body() body: {
      report_type: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'EXCEPTION' | 'OUTPUT';
      operator_name?: string;
      operator_id?: number;
      machine_name?: string;
      machine_id?: number;
      quantity?: number;
      defective_quantity?: number;
      notes?: string;
    },
  ) {
    return this.processService.reportProcess(parseInt(id), body);
  }

  // 获取工序报工记录
  @Get(':id/reports')
  async getProcessReports(@Param('id') id: string) {
    const data = await this.processService.getProcessReports(parseInt(id));
    return { code: 200, msg: 'success', data };
  }
}
