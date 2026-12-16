import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query, Req, Res, HttpCode, HttpException, HttpStatus, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OrderService } from './order.service';
import { AuthService } from '../auth/auth.service';
import { OperationLogService } from '../operation-log/operation-log.service';
import { Request, Response } from 'express';
import * as fs from 'fs';

@Controller('orders')
export class OrderController {
  constructor(
    private readonly orderService: OrderService,
    private readonly authService: AuthService,
    private readonly operationLog: OperationLogService
  ) {}

  /** 领取订单：领取人取自登录账号 */
  @Post(':id/claim')
  @HttpCode(HttpStatus.OK)
  async claimOrder(@Param('id') id: string, @Req() req: Request) {
    try {
      const operator = await this.operationLog.resolveOperator(req as any);
      return await this.orderService.claimOrder(Number(id), operator);
    } catch (err: any) {
      return { code: 400, msg: err?.message || '领取失败' };
    }
  }

  /** 退出接取：默认只退出本人记录，管理员可指定 employee_id 移除他人 */
  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  async releaseOrder(
    @Param('id') id: string,
    @Body() body: { employee_id?: number },
    @Req() req: Request,
  ) {
    try {
      const operator = await this.operationLog.resolveOperator(req as any);
      return await this.orderService.releaseOrder(Number(id), operator, body || {});
    } catch (err: any) {
      return { code: 400, msg: err?.message || '释放失败' };
    }
  }

  /** 转交订单给其他接单人 */
  @Post(':id/transfer')
  @HttpCode(HttpStatus.OK)
  async transferOrder(
    @Param('id') id: string,
    @Body() body: { employee_id?: number; employee_name?: string },
    @Req() req: Request,
  ) {
    try {
      const operator = await this.operationLog.resolveOperator(req as any);
      return await this.orderService.transferOrder(Number(id), body || {}, operator);
    } catch (err: any) {
      return { code: 400, msg: err?.message || '转交失败' };
    }
  }

  /**
   * 订单结单（允许工序未全部完成的动态平衡场景）
   * 未完成项只作为确认项返回（code=409 + blockers），用户确认后带 force 继续
   */
  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  async closeOrder(
    @Param('id') id: string,
    @Body() body: { quantity?: number; note?: string; force?: boolean },
    @Req() req: Request,
  ) {
    try {
      const operator = await this.operationLog.resolveOperator(req as any);
      return await this.orderService.closeOrder(Number(id), body || {}, operator);
    } catch (err: any) {
      if (err?.name === 'ConfirmRequiredError') {
        return {
          code: 409,
          msg: err?.blockers?.[0] || '当前还有未完成项，确认后可继续',
          data: { needConfirm: true, blockers: err?.blockers || [] },
        };
      }
      return { code: 400, msg: err?.message || '结单失败' };
    }
  }

  /** 来料入库对账 */
  @Post(':id/material-reconcile')
  @HttpCode(HttpStatus.OK)
  async reconcileMaterial(
    @Param('id') id: string,
    @Body()
    body: {
      expected_quantity?: number | string;
      received_quantity?: number | string;
      diff_quantity?: number | string;
      note?: string;
    },
    @Req() req: Request,
  ) {
    try {
      const operator = await this.operationLog.resolveOperator(req as any);
      return await this.orderService.reconcileMaterial(Number(id), body || {}, operator);
    } catch (err: any) {
      return { code: 400, msg: err?.message || '来料对账失败' };
    }
  }

  @Get()
  async getOrders(@Query('status') status?: string) {
    return await this.orderService.getOrders(status);
  }

  // 获取订单概览统计数据
  @Get('overview')
  async getOrderOverview() {
    return await this.orderService.getOrderOverview();
  }

  // 搜索订单 - 支持多条件筛选
  @Get('search')
  async searchOrders(
    @Query('keyword') keyword?: string,
    @Query('part_number') partNumber?: string,
    @Query('customer_name') customerName?: string,
    @Query('priority') priority?: string,
    @Query('status') status?: string
  ) {
    return await this.orderService.searchOrders(keyword, partNumber, customerName, priority, status);
  }

  /**
   * 批量修改订单
   * body: { ids: number[], operator_id?: number, fields?: {...}, replace_part_number?: { old_part_number, new_part_number } }
   */
  /** 批量新增订单 POST /api/orders/bulk */
  @Post('backfill-processes')
  @HttpCode(HttpStatus.OK)
  async backfillProcesses(@Body() body: { limit?: number }) {
    const data = await this.orderService.backfillDefaultProcesses(body?.limit ?? 500);
    return {
      code: 200,
      msg: `已为 ${data.filled_orders} 个订单补齐 ${data.filled_processes} 条默认工序`,
      data,
    };
  }

  @Post('bulk')
  @HttpCode(HttpStatus.OK)
  async bulkCreateOrders(@Body() body: { rows?: Array<Record<string, any>>; operator_id?: number }) {
    if (body.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    const data = await this.orderService.bulkCreateOrders(body.rows || [])
    return { code: 200, msg: `新增 ${data.created} 个订单`, data }
  }

  /** 批量删除订单 POST /api/orders/batch-delete */
  @Post('batch-delete')
  @HttpCode(HttpStatus.OK)
  async bulkDeleteOrders(@Req() req: Request, @Body() body: { ids?: number[]; operator_id?: number }) {
    if (body.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    const data = await this.orderService.bulkDeleteOrders(body.ids || [], body.operator_id)
    await this.operationLog.logFromRequest(req, {
      entity_type: 'order',
      action: 'delete',
      summary: `批量删除 ${data.deleted} 个订单`,
      batch_id: `order-del-${Date.now()}`,
    })
    return { code: 200, msg: `已删除 ${data.deleted} 个订单`, data }
  }

  @Post('batch-update')
  @HttpCode(HttpStatus.OK)
  async batchUpdateOrders(
    @Req() req: Request,
    @Body() body: {
      ids: number[];
      operator_id?: number;
      fields?: {
        customer_name?: string;
        product_name?: string;
        quantity?: number;
        priority?: number;
        status?: string;
        description?: string;
        deadline?: string;
        part_number?: string;
      };
      replace_part_number?: { old_part_number?: string; new_part_number?: string };
    }
  ) {
    // 权限验证
    const operatorId = body?.operator_id;
    if (operatorId) {
      const permission = await this.authService.checkManagePermission(operatorId)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }

    const result = await this.orderService.batchUpdateOrders(body?.ids || [], body?.fields, body?.replace_part_number, operatorId);
    const batchId = `order-bulk-${Date.now()}`;
    await this.operationLog.logFromRequest(req, {
      entity_type: 'order',
      action: 'update',
      summary: `批量修改 ${(body?.ids || []).length} 个订单`,
      field_changes: Object.fromEntries(
        Object.entries(body?.fields || {}).map(([k, v]) => [k, { before: null, after: v }]),
      ),
      batch_id: batchId,
    });
    return result;
  }

  // 通过跟踪码查询订单
  @Get('tracking/:trackingNo')
  async getOrderByTrackingNo(@Param('trackingNo') trackingNo: string) {
    return await this.orderService.getOrderByTrackingNo(trackingNo);
  }

  // 物料到料确认，生成跟踪码
  @Post(':id/arrive')
  async confirmArrival(@Param('id') id: string) {
    return await this.orderService.confirmArrival(this.parseId(id));
  }

  // 导出所有订单
  @Get('export')
  async exportOrders(
    @Res() res: Response,
    @Query('status') status?: string,
    @Query('ids') ids?: string,
  ) {
    const buffer = await this.orderService.exportOrders(status, ids);
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=orders_export.xlsx');
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer, 'binary');
  }

  @Get('timeline')
  async getTimeline(@Query('limit') limit?: string) {
    return await this.orderService.getTimeline(limit ? parseInt(limit) : 50);
  }

  /**
   * 下载导入模板
   * GET /api/orders/template
   */
  @Get('template')
  async downloadTemplate(@Res() res: Response) {
    const buffer = this.orderService.generateTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename=order-import-template.xlsx',
    });
    res.send(buffer);
  }

  /**
   * 交期预警
   * GET /api/orders/delivery-warning?days=7
   */
  @Get('delivery-warning')
  async getDeliveryWarning(@Query('days') days?: string) {
    return this.orderService.getDeliveryWarning(days ? parseInt(days) : 7);
  }

  // 订单操作记录（含已删除订单）。须声明在 @Get(':id') 之前，避免被参数路由吞掉
  @Get('operation-logs')
  async getOperationLogs(
    @Query('orderNo') orderNo?: string,
    @Query('action') action?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return await this.orderService.getOperationLogs({
      orderNo,
      action,
      page: page ? parseInt(page) : 1,
      pageSize: pageSize ? parseInt(pageSize) : 20,
    });
  }

  // 扫码回填：根据设备生产记录生成订单明细预填（须声明在 @Get(':id') 之前，避免被参数路由吞掉）
  @Get('from-record/:id')
  async getOrderFromRecord(@Param('id') id: string) {
    const recordId = parseInt(id, 10);
    if (isNaN(recordId)) {
      throw new HttpException('记录ID无效', HttpStatus.BAD_REQUEST);
    }
    return await this.orderService.getRecordForOrder(recordId);
  }

  @Get(':id')
  async getOrder(@Param('id') id: string) {
    const orderId = this.parseId(id);
    return await this.orderService.getOrderById(orderId);
  }

  // 获取订单的生产记录
  @Get(':id/production-records')
  async getOrderProductionRecords(@Param('id') id: string) {
    const orderId = this.parseId(id);
    return await this.orderService.getProductionByOrderId(orderId);
  }

  // 获取订单生命周期
  @Get(':id/lifecycle')
  async getLifecycle(@Param('id') id: string) {
    const orderId = this.parseId(id);
    const data = await this.orderService.getLifecycle(orderId)
    return { code: 200, msg: 'success', data }
  }

  // 统一校验路径参数 id，非数字抛 BadRequest 而非让数据库 500
  private parseId(id: string): number {
    const num = Number(id);
    if (!Number.isInteger(num) || num <= 0) {
      throw new BadRequestException('订单ID必须为正整数');
    }
    return num;
  }

  // 推进订单生命周期
  @Post(':id/advance')
  @HttpCode(HttpStatus.OK)
  async advanceLifecycle(
    @Param('id') id: string,
    @Req() req: Request,
    @Body() body: { target_status: string; operator_name?: string; operator_id?: number; remark?: string }
  ) {
    try {
      const data = await this.orderService.advanceLifecycle(
        this.parseId(id),
        body.target_status,
        body.operator_name,
        body.operator_id,
        body.remark,
      )
      await this.operationLog.logFromRequest(req, {
        entity_type: 'order',
        entity_id: this.parseId(id),
        action: 'update',
        summary: `订单状态推进至 ${body.target_status}${body.remark ? `｜${body.remark}` : ''}`,
        field_changes: { 状态: { before: null, after: body.target_status } },
      })
      return data
    } catch (err: any) {
      return { code: 400, msg: err.message }
    }
  }

  @Post()
  async createOrder(
    @Req() req: Request,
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
      operator_id?: number;
    }
  ) {
    // 权限验证
    if (body.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    const result = await this.orderService.createOrder(body);
    const created = (result as any)?.data ?? result;
    await this.operationLog.logFromRequest(req, {
      entity_type: 'order',
      entity_id: created?.id ?? null,
      entity_no: created?.order_no ?? body.order_no,
      action: 'create',
      summary: `新建订单 ${created?.order_no ?? body.order_no}`,
    });
    return result;
  }

  @Put(':id')
  async updateOrder(
    @Param('id') id: string,
    @Req() req: Request,
    @Body() body: {
      order_no?: string;
      customer_name?: string;
      product_name?: string;
      part_number?: string;
      quantity?: number;
      priority?: number;
      status?: string;
      description?: string;
      deadline?: string;
      arrival_date?: string;
      operator_id?: number;
    }
  ) {
    // 权限验证
    if (body.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    // operator_id 不写入 orders 表，仅用于审计日志
    const { operator_id, ...updateData } = body;
    const result = await this.orderService.updateOrder(this.parseId(id), { ...updateData, operator_id });
    const changed = (result as any)?.data ?? result;
    await this.operationLog.logFromRequest(req, {
      entity_type: 'order',
      entity_id: this.parseId(id),
      entity_no: changed?.order_no ?? updateData.order_no ?? null,
      action: 'update',
      summary: `修改订单 ${changed?.order_no ?? this.parseId(id)}`,
      field_changes: Object.fromEntries(
        Object.entries(updateData).map(([k, v]) => [k, { before: null, after: v }]),
      ),
    });
    return result;
  }

  @Patch(':id/status')
  async updateOrderStatus(
    @Param('id') id: string,
    @Req() req: Request,
    @Body() body: { status: string; operator_id?: number }
  ) {
    // 权限验证
    if (body.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    const result = await this.orderService.updateOrderStatus(this.parseId(id), body.status, body.operator_id);
    const changed = (result as any)?.data ?? result;
    await this.operationLog.logFromRequest(req, {
      entity_type: 'order',
      entity_id: this.parseId(id),
      entity_no: changed?.order_no ?? null,
      action: 'update',
      summary: `订单 ${changed?.order_no ?? this.parseId(id)} 状态变更为 ${body.status}`,
      field_changes: { 状态: { before: changed?.status ?? null, after: body.status } },
    });
    return result;
  }

  @Delete(':id')
  async deleteOrder(@Param('id') id: string, @Req() req: Request, @Body() body?: { operator_id?: number }) {
    // 权限验证
    if (body?.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    const result = await this.orderService.deleteOrder(this.parseId(id), body?.operator_id);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'order',
      entity_id: this.parseId(id),
      entity_no: (result as any)?.order_no ?? null,
      action: 'delete',
      summary: `删除订单 ${(result as any)?.order_no ?? this.parseId(id)}`,
    });
    return result;
  }

  /**
   * 批量导入订单
   */
  @Post('import')
  @UseInterceptors(FileInterceptor('file'))
  async importOrders(
    @UploadedFile() file: Express.Multer.File,
    @Body() body?: { operator_id?: number }
  ) {
    // 权限验证
    const operatorId = body?.operator_id;
    if (operatorId) {
      const permission = await this.authService.checkManagePermission(operatorId)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }
    
    // 支持 file.buffer 和 file.path 两种方式读取文件
    let fileBuffer: Buffer;
    if (file?.buffer && file.buffer.length > 0) {
      fileBuffer = file.buffer;
    } else if (file?.path && fs.existsSync(file.path)) {
      fileBuffer = fs.readFileSync(file.path);
    } else {
      return { code: 400, msg: '请上传有效的Excel文件' };
    }
    
    return await this.orderService.importOrders(fileBuffer, operatorId);
  }

  /**
   * 文本导入订单
   * 格式：订单号,客户名称,产品名称,料号,数量,优先级,截止日期
   * 每行一条订单
   */
  @Post('import-text')
  async importOrdersFromText(@Body() body: { text: string; operator_id?: number }) {
    // 权限验证
    const operatorId = body?.operator_id;
    if (operatorId) {
      const permission = await this.authService.checkManagePermission(operatorId)
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN)
      }
    }

    if (!body.text) {
      throw new HttpException('请提供订单文本内容', HttpStatus.BAD_REQUEST)
    }

    return await this.orderService.importOrdersFromText(body.text, operatorId);
  }
}
