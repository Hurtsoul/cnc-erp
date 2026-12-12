import {
  Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Param, Patch, Post, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import * as fs from 'fs';
import { OrderItemsService, OrderItemRow } from './order-items.service';
import { AuthService } from '../auth/auth.service';

const EXCEL_LIMIT = 10 * 1024 * 1024;
const IMAGE_LIMIT = 5 * 1024 * 1024;

@Controller('order-items')
export class OrderItemsController {
  constructor(
    private readonly orderItemsService: OrderItemsService,
    private readonly authService: AuthService,
  ) {}

  private readFileBuffer(file?: Express.Multer.File): Buffer | null {
    if (file?.buffer && file.buffer.length > 0) return file.buffer;
    if (file?.path && fs.existsSync(file.path)) return fs.readFileSync(file.path);
    return null;
  }

  /**
   * 批量取订单缩略图（订单列表展示用）
   * GET /api/order-items/thumbs?order_ids=1,2,3
   */
  @Get('thumbs')
  async getThumbnails(@Query('order_ids') orderIds: string) {
    const ids = (orderIds || '')
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0)
      .slice(0, 200);
    if (!ids.length) return { code: 200, msg: 'success', data: {} };
    const data = await this.orderItemsService.getThumbnailsByOrders(ids);
    return { code: 200, msg: 'success', data };
  }

  /**
   * 解析零件明细 Excel（仅预览，不落库）
   * POST /api/order-items/parse  multipart: file
   */
  @Post('parse')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: EXCEL_LIMIT } }))
  async parse(@UploadedFile() file: Express.Multer.File) {
    const buffer = this.readFileBuffer(file);
    if (!buffer) throw new HttpException('请上传有效的 Excel 文件', HttpStatus.BAD_REQUEST);
    const data = await this.orderItemsService.parseSheet(buffer);
    return { code: 200, msg: '解析成功', data };
  }

  /**
   * 提交零件明细导入
   * POST /api/order-items/import
   */
  @Post('import')
  @HttpCode(HttpStatus.OK)
  async import(
    @Body() body: {
      order_no?: string;
      customer_name?: string;
      supplier?: string;
      order_date?: string;
      delivery_date?: string;
      items?: OrderItemRow[];
      operator_id?: number;
    },
  ) {
    if (body?.operator_id) {
      const permission = await this.authService.checkManagePermission(body.operator_id);
      if (!permission.hasPermission) {
        throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN);
      }
    }
    const data = await this.orderItemsService.commitImport(body || {});
    const created = Number(data?.created ?? 0);
    const updated = Number(data?.updated ?? 0);
    const parts: string[] = [];
    if (created) parts.push(`新增 ${created} 个料号订单`);
    if (updated) parts.push(`更新 ${updated} 个已有料号订单`);
    const msg = parts.length
      ? `导入成功：${parts.join('，')}，后续外发/发货/开票/成本在订单详情内推进即可`
      : '导入成功：数据与现有订单一致，无需重复导入';
    return {
      code: 200,
      msg,
      data,
    };
  }

  /**
   * 某订单的零件明细
   * GET /api/order-items?order_id=1
   */
  /**
   * 开票回款页用：批量聚合订单的零件号/数量/金额/接单与交期
   * GET /api/order-items/billing-summary?order_ids=1,2,3
   */
  @Get('billing-summary')
  async billingSummary(@Query('order_ids') orderIds: string) {
    const ids = (orderIds || '')
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0)
      .slice(0, 200);
    if (!ids.length) return { code: 200, msg: 'success', data: {} };
    const data = await this.orderItemsService.getBillingSummaryByOrders(ids);
    return { code: 200, msg: 'success', data };
  }

  @Get()
  async list(@Query('order_id') orderId: string) {
    const id = Number(orderId);
    if (!id) throw new HttpException('缺少 order_id', HttpStatus.BAD_REQUEST);
    const data = await this.orderItemsService.getItemsByOrder(id);
    return { code: 200, msg: 'success', data };
  }

  /**
   * 更新单条明细（跟进状态/进度/备注/列内容）
   * PATCH /api/order-items/:id
   */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  async update(@Param('id') id: string, @Body() body: OrderItemRow) {
    const data = await this.orderItemsService.updateItem(Number(id), body || {});
    return { code: 200, msg: '更新成功', data };
  }

  /**
   * 上传零件缩略图
   * POST /api/order-items/:id/thumbnail  multipart: file
   */
  @Post(':id/thumbnail')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: IMAGE_LIMIT } }))
  async uploadThumbnail(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const buffer = this.readFileBuffer(file);
    if (!buffer) throw new HttpException('未接收到图片文件', HttpStatus.BAD_REQUEST);
    const data = await this.orderItemsService.uploadThumbnail(Number(id), buffer, file?.mimetype || '');
    return { code: 200, msg: '上传成功', data };
  }

  /**
   * 删除单条明细
   * DELETE /api/order-items/:id
   */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string) {
    const data = await this.orderItemsService.deleteItem(Number(id));
    return { code: 200, msg: '删除成功', data };
  }
}
