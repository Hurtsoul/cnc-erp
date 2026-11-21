import {
  Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Param, Patch, Post, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import * as fs from 'fs';
import { PurchaseRow, PurchaseService } from './purchase.service';
import { AuthService } from '../auth/auth.service';

const EXCEL_LIMIT = 10 * 1024 * 1024;

@Controller('purchase')
export class PurchaseController {
  constructor(
    private readonly purchaseService: PurchaseService,
    private readonly authService: AuthService,
  ) {}

  private readFileBuffer(file?: Express.Multer.File): Buffer | null {
    if (file?.buffer && file.buffer.length > 0) return file.buffer;
    if (file?.path && fs.existsSync(file.path)) return fs.readFileSync(file.path);
    return null;
  }

  private async assertManage(operatorId?: number) {
    if (!operatorId) return;
    const permission = await this.authService.checkManagePermission(operatorId);
    if (!permission.hasPermission) {
      throw new HttpException(permission.reason || '您没有管理权限', HttpStatus.FORBIDDEN);
    }
  }

  /** 解析采购明细 Excel（仅预览） POST /api/purchase/parse */
  @Post('parse')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: EXCEL_LIMIT } }))
  async parse(@UploadedFile() file: Express.Multer.File) {
    const buffer = this.readFileBuffer(file);
    if (!buffer) throw new HttpException('请上传有效的 Excel 文件', HttpStatus.BAD_REQUEST);
    const data = await this.purchaseService.parseSheet(buffer);
    return { code: 200, msg: '解析成功', data };
  }

  /** 提交采购明细 POST /api/purchase/import */
  @Post('import')
  @HttpCode(HttpStatus.OK)
  async import(@Body() body: {
    po_no?: string;
    category?: string;
    replace?: boolean;
    items?: PurchaseRow[];
    operator_id?: number;
  }) {
    await this.assertManage(body?.operator_id);
    const data = await this.purchaseService.commitImport(body || {});
    return { code: 200, msg: '导入成功', data };
  }

  /** 有采购记录的 PO 列表 GET /api/purchase/po-list */
  @Get('po-list')
  async poList() {
    const data = await this.purchaseService.listPurchaseOrders();
    return { code: 200, msg: 'success', data };
  }

  /** 成本核算 GET /api/purchase/costing?po_no=PO-xxx */
  @Get('costing')
  async costing(@Query('po_no') poNo?: string) {
    const data = await this.purchaseService.getCosting(poNo?.trim() || undefined);
    return { code: 200, msg: 'success', data };
  }

  /** 采购明细 GET /api/purchase/items?po_no=&line_no=&category= */
  @Get('items')
  async items(
    @Query('po_no') poNo?: string,
    @Query('line_no') lineNo?: string,
    @Query('category') category?: string,
  ) {
    const data = await this.purchaseService.listItems({ poNo: poNo?.trim(), lineNo: lineNo?.trim(), category });
    return { code: 200, msg: 'success', data };
  }

  /** 手工新增一条采购成本 POST /api/purchase/items */
  @Post('items')
  @HttpCode(HttpStatus.OK)
  async create(@Body() body: PurchaseRow & { operator_id?: number }) {
    await this.assertManage(body?.operator_id);
    const data = await this.purchaseService.createItem(body || {});
    return { code: 200, msg: '新增成功', data };
  }

  /** 批量新增采购明细 POST /api/purchase/items/bulk */
  @Post('items/bulk')
  @HttpCode(HttpStatus.OK)
  async bulkCreate(@Body() body: { rows?: PurchaseRow[]; operator_id?: number }) {
    await this.assertManage(body?.operator_id);
    const data = await this.purchaseService.bulkCreateItems(body?.rows || []);
    return { code: 200, msg: `新增 ${data.created} 条采购明细`, data };
  }

  /** 批量修改采购明细 PATCH /api/purchase/items/batch（必须声明在 items/:id 之前） */
  @Patch('items/batch')
  @HttpCode(HttpStatus.OK)
  async batchUpdate(@Body() body: { ids?: number[]; patch?: PurchaseRow; operator_id?: number }) {
    await this.assertManage(body?.operator_id);
    const data = await this.purchaseService.batchUpdate(body?.ids || [], body?.patch || {});
    return { code: 200, msg: '批量修改成功', data };
  }

  /** 批量删除采购明细 POST /api/purchase/items/batch-delete */
  @Post('items/batch-delete')
  @HttpCode(HttpStatus.OK)
  async batchDelete(@Body() body: { ids?: number[]; operator_id?: number }) {
    await this.assertManage(body?.operator_id);
    const data = await this.purchaseService.batchDelete(body?.ids || []);
    return { code: 200, msg: '批量删除成功', data };
  }

  /** 更新采购明细 PATCH /api/purchase/items/:id */
  @Patch('items/:id')
  async update(@Param('id') id: string, @Body() body: PurchaseRow & { operator_id?: number }) {
    const itemId = Number(id);
    if (!itemId) throw new HttpException('无效的采购明细 ID', HttpStatus.BAD_REQUEST);
    await this.assertManage(body?.operator_id);
    const data = await this.purchaseService.updateItem(itemId, body || {});
    return { code: 200, msg: '更新成功', data };
  }

  /** 删除采购明细 DELETE /api/purchase/items/:id */
  @Delete('items/:id')
  async remove(@Param('id') id: string, @Query('operator_id') operatorId?: string) {
    const itemId = Number(id);
    if (!itemId) throw new HttpException('无效的采购明细 ID', HttpStatus.BAD_REQUEST);
    await this.assertManage(operatorId ? Number(operatorId) : undefined);
    const data = await this.purchaseService.deleteItem(itemId);
    return { code: 200, msg: '删除成功', data };
  }
}
