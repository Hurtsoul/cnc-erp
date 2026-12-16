import { Controller, Get, Post, Query, Body, HttpCode } from '@nestjs/common'
import { TraceService } from './trace.service'

/**
 * 追踪码相关接口
 * 所有路由由 main.ts 的全局前缀 /api 自动加上
 */
@Controller('trace')
export class TraceController {
  constructor(private readonly traceService: TraceService) {}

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
}
