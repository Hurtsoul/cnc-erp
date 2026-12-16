import { Controller, Get, Post, Query, Body, HttpCode, Req } from '@nestjs/common'
import type { Request } from 'express'
import { TraceService } from './trace.service'
import { ConfirmRequiredError, TraceFlowService } from './trace-flow.service'
import { OperationLogService } from '../operation-log/operation-log.service'

/**
 * 追踪码相关接口
 * 所有路由由 main.ts 的全局前缀 /api 自动加上
 */
@Controller('trace')
export class TraceController {
  constructor(
    private readonly traceService: TraceService,
    private readonly flowService: TraceFlowService,
    private readonly operationLog: OperationLogService,
  ) {}

  /** 扫码/输码定位：支持 trace_code、订单号、PO号 */
  @Get('search')
  @HttpCode(200)
  async search(@Query('keyword') keyword: string) {
    const data = await this.traceService.locate(keyword)
    if (data.matchedBy === 'none') {
      return { code: 404, msg: '没找到对应的追踪码 / 订单号 / PO号，请确认后重试', data }
    }
    return { code: 200, msg: 'success', data }
  }

  /** 单张追踪卡 */
  /** 批量取追踪码摘要：GET /api/trace/codes?order_ids=1,2 */
  @Get('codes')
  async getCodes(@Query('order_ids') orderIds?: string) {
    const ids = String(orderIds || '')
      .split(',')
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v > 0);
    return await this.traceService.getCodesByOrderIds(ids);
  }

  @Get('card')
  @HttpCode(200)
  async card(@Query('code') code: string) {
    const data = await this.traceService.getCard(code)
    if (!data) {
      return { code: 404, msg: '追踪码不存在', data: null }
    }
    return { code: 200, msg: 'success', data }
  }

  /** 打印标签数据：单张 / 整张 PO / 指定订单 */
  @Get('labels')
  @HttpCode(200)
  async labels(
    @Query('code') code?: string,
    @Query('poNo') poNo?: string,
    @Query('orderIds') orderIds?: string,
  ) {
    const ids = String(orderIds || '')
      .split(',')
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v > 0)
    const data = await this.traceService.getLabels({ code, poNo, orderIds: ids })
    return { code: 200, msg: 'success', data }
  }

  /** 补生成追踪码（历史订单/漏生成时用） */
  @Post('ensure')
  @HttpCode(200)
  async ensure(@Body() body: { orderIds?: number[]; poNo?: string }) {
    if (body?.poNo) {
      const rows = await this.traceService.ensureForPo(body.poNo)
      return { code: 200, msg: `已补齐 ${rows.length} 个追踪码`, data: rows }
    }
    const rows = await this.traceService.ensureForOrders(body?.orderIds || [])
    return { code: 200, msg: `已补齐 ${rows.length} 个追踪码`, data: rows }
  }

  /** 标签打印后回写打印次数 */
  @Post('printed')
  @HttpCode(200)
  async printed(@Body() body: { codes?: string[] }) {
    const count = await this.traceService.markPrinted(body?.codes || [])
    return { code: 200, msg: `已记录 ${count} 张标签打印`, data: { count } }
  }

  // ------------------------------------------------ 第 4 步：追踪卡快捷流转动作

  /** 确认到料 */
  @Post('actions/arrival')
  @HttpCode(200)
  async arrival(@Body() body: { code?: string }, @Req() req: Request) {
    return this.run(async () => {
      const operator = await this.operationLog.resolveOperator(req as any)
      const result = await this.flowService.confirmArrival(String(body?.code || ''), operator)
      return { msg: result.msg, data: result.data }
    })
  }

  /** 首件确认（result: pass / fail） */
  @Post('actions/first-article')
  @HttpCode(200)
  async firstArticle(
    @Body() body: { code?: string; result?: string; quantity?: number; note?: string },
    @Req() req: Request,
  ) {
    return this.run(async () => {
      const operator = await this.operationLog.resolveOperator(req as any)
      const result = await this.flowService.confirmFirstArticle(String(body?.code || ''), body, operator)
      return { msg: result.msg, data: result.data }
    })
  }

  /** 工序报工 */
  @Post('actions/report')
  @HttpCode(200)
  async report(
    @Body()
    body: {
      code?: string
      processId?: number
      qualified?: number
      defective?: number
      defectReason?: string
      setupNote?: string
      machineName?: string
    },
    @Req() req: Request,
  ) {
    return this.run(async () => {
      const operator = await this.operationLog.resolveOperator(req as any)
      const result = await this.flowService.reportProcess(String(body?.code || ''), body, operator)
      return { msg: result.msg, data: result.data }
    })
  }

  /** 外协发出 */
  @Post('actions/outsource-out')
  @HttpCode(200)
  async outsourceOut(
    @Body()
    body: {
      code?: string
      supplierId?: number
      supplierName?: string
      quantity?: number
      expectedReturnDate?: string
      processName?: string
      note?: string
    },
    @Req() req: Request,
  ) {
    return this.run(async () => {
      const operator = await this.operationLog.resolveOperator(req as any)
      const result = await this.flowService.sendOutsource(String(body?.code || ''), body, operator)
      return { msg: result.msg, data: result.data }
    })
  }

  /** 外协回厂验收 */
  @Post('actions/outsource-in')
  @HttpCode(200)
  async outsourceIn(
    @Body() body: { code?: string; outsourceOrderId?: number; qualified?: number; defective?: number; note?: string },
    @Req() req: Request,
  ) {
    return this.run(async () => {
      const operator = await this.operationLog.resolveOperator(req as any)
      const result = await this.flowService.receiveOutsource(String(body?.code || ''), body, operator)
      return { msg: result.msg, data: result.data }
    })
  }

  /** 完工入库 */
  @Post('actions/inbound')
  @HttpCode(200)
  async inbound(
    @Body()
    body: {
      code?: string
      quantity?: number
      note?: string
      force?: boolean
      closeOrder?: boolean
    },
    @Req() req: Request,
  ) {
    return this.run(async () => {
      const operator = await this.operationLog.resolveOperator(req as any)
      const result = await this.flowService.stockIn(String(body?.code || ''), body, operator)
      return { msg: result.msg, data: result.data }
    })
  }

  /** 统一包装：业务异常统一返回 code=400 + 可读原因，HTTP 始终 200 */
  private async run(
    handler: () => Promise<{ msg: string; data: any }>,
  ): Promise<{ code: number; msg: string; data: any }> {
    try {
      const result = await handler()
      return { code: 200, msg: result.msg, data: result.data }
    } catch (err: any) {
      // 软拦截：把「未完成工序 / 首件未确认 / 外协未闭环 / 差额结单」变成确认项，用户确认后带 force 继续
      if (err instanceof ConfirmRequiredError) {
        return {
          code: 409,
          msg: err.blockers[0] || '当前还有未完成项，确认后可继续',
          data: { needConfirm: true, blockers: err.blockers },
        }
      }
      return { code: 400, msg: err?.message || '操作失败，请稍后重试', data: null }
    }
  }
}
