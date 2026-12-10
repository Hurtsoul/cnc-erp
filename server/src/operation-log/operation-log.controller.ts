import { Controller, Get, Query, UseGuards, Req } from '@nestjs/common'
import { OperationLogService } from './operation-log.service'
import { JwtAuthGuard } from '../auth/auth.guard'

@Controller('operation-logs')
@UseGuards(JwtAuthGuard)
export class OperationLogController {
  constructor(private readonly service: OperationLogService) {}

  /** 留痕列表（支持环节 / 操作人 / 动作 / 关键词 / 时间范围 / 分页） */
  @Get()
  async list(
    @Query('entity_type') entityType?: string,
    @Query('entity_no') entityNo?: string,
    @Query('operator_id') operatorId?: string,
    @Query('action') action?: string,
    @Query('keyword') keyword?: string,
    @Query('start') startTime?: string,
    @Query('end') endTime?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.query({
      entityType,
      entityNo,
      operatorId: operatorId ? Number(operatorId) : undefined,
      action,
      keyword,
      startTime,
      endTime,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    })
  }

  /** 汇总统计 */
  @Get('stats')
  async stats(
    @Query('entity_type') entityType?: string,
    @Query('operator_id') operatorId?: string,
    @Query('action') action?: string,
    @Query('keyword') keyword?: string,
    @Query('start') startTime?: string,
    @Query('end') endTime?: string,
  ) {
    return this.service.stats({
      entityType,
      operatorId: operatorId ? Number(operatorId) : undefined,
      action,
      keyword,
      startTime,
      endTime,
    })
  }

  /** 操作人下拉 */
  @Get('operators')
  async operators() {
    return this.service.operators()
  }

  /** 当前登录人（用于页面显示“以谁的身份操作”） */
  @Get('me')
  async me(@Req() request: { user?: { employee_id?: number; role?: string }; headers?: Record<string, unknown> }) {
    const operator = await this.service.resolveOperator(request)
    return {
      code: 200,
      msg: 'success',
      data: {
        id: operator.id,
        name: operator.name,
        role: operator.role,
        verified: operator.source === 'token' || operator.source === 'header',
        source: operator.source,
      },
    }
  }
}
