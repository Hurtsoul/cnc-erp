import { Controller, Get, Post, Param, Body, Query, HttpCode, HttpStatus } from '@nestjs/common'
import { WorkflowService } from './workflow.service'

@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  /**
   * 推进订单状态
   * POST /api/workflow/:id/advance
   */
  @Post(':id/advance')
  @HttpCode(HttpStatus.OK)
  async advanceStatus(
    @Param('id') id: string,
    @Body() body: { target_status: string; operator_id?: number; note?: string }
  ) {
    const result = await this.workflowService.advanceStatus(
      parseInt(id),
      body.target_status,
      body.operator_id,
      body.note
    )
    return { code: 200, msg: '状态更新成功', data: result }
  }

  /**
   * 获取订单状态变更历史
   * GET /api/workflow/:id/logs
   */
  @Get(':id/logs')
  async getStatusLogs(@Param('id') id: string) {
    const data = await this.workflowService.getStatusLogs(parseInt(id))
    return { code: 200, msg: 'success', data }
  }

  /**
   * 全流程看板概览
   * GET /api/workflow/pipeline
   */
  @Get('pipeline')
  async getPipelineOverview() {
    const data = await this.workflowService.getPipelineOverview()
    return { code: 200, msg: 'success', data }
  }

  /**
   * 物料跟踪查询
   * GET /api/workflow/track/:trackingNo
   */
  @Get('track/:trackingNo')
  async trackMaterial(@Param('trackingNo') trackingNo: string) {
    const data = await this.workflowService.trackMaterial(trackingNo)
    return { code: 200, msg: 'success', data }
  }
}
