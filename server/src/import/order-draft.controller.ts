import { Body, Controller, HttpCode, Param, Post, Put, Req } from '@nestjs/common'
import { AuthService } from '../auth/auth.service'
import { OrderDraftService, type OrderHeaderInput, type OrderItemInput } from './order-draft.service'

/**
 * 订单"头 + 明细"统一编辑入口
 *
 * 与 OrderController 的分工：OrderController 保留历史的分步接口（兼容小程序与旧前端），
 * 这里提供网页端使用的一次性提交接口——同一套校验、同一次落库、同一套交期口径。
 */
@Controller('orders')
export class OrderDraftController {
  constructor(
    private readonly draftService: OrderDraftService,
    private readonly authService: AuthService,
  ) {}

  /** 新建：订单头 + 明细一次提交 */
  @Post('full')
  @HttpCode(200)
  async createFull(
    @Req() req: any,
    @Body() body: { header?: OrderHeaderInput; items?: OrderItemInput[]; operator_id?: number; po_no?: string },
  ) {
    const operatorId = body?.operator_id ? Number(body.operator_id) : null
    if (operatorId) {
      const permission = await this.authService.checkManagePermission(operatorId)
      if (!permission.hasPermission) return { code: 403, msg: permission.reason || '您没有管理权限' }
    }
    return this.draftService.createFull({
      header: (body?.header || {}) as OrderHeaderInput,
      items: Array.isArray(body?.items) ? body.items : [],
      operatorId,
      request: req,
      poNo: body?.po_no || null,
    })
  }

  /** 编辑：订单头 + 明细一次提交 */
  @Put(':id/full')
  @HttpCode(200)
  async updateFull(
    @Req() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      header?: OrderHeaderInput
      items?: OrderItemInput[]
      operator_id?: number
      removeMissing?: boolean
    },
  ) {
    const operatorId = body?.operator_id ? Number(body.operator_id) : null
    if (operatorId) {
      const permission = await this.authService.checkManagePermission(operatorId)
      if (!permission.hasPermission) return { code: 403, msg: permission.reason || '您没有管理权限' }
    }
    return this.draftService.updateFull({
      orderId: Number(id),
      header: (body?.header || {}) as OrderHeaderInput,
      items: Array.isArray(body?.items) ? body.items : [],
      operatorId,
      request: req,
      removeMissing: body?.removeMissing === true,
    })
  }

  /** 一键套用工序模板 */
  @Post(':id/apply-process-template')
  @HttpCode(200)
  async applyProcessTemplate(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { mode?: 'replace' | 'append'; templateIds?: number[]; processNames?: string[] },
  ) {
    return this.draftService.applyProcessTemplate({
      orderId: Number(id),
      mode: body?.mode === 'replace' ? 'replace' : 'append',
      templateIds: body?.templateIds,
      processNames: body?.processNames,
      request: req,
    })
  }
}
