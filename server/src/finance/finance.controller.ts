import {
  Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Param, Patch, Post, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import * as fs from 'fs';
import { FinanceService, StatementItem } from './finance.service';
import { AuthService } from '../auth/auth.service';

const EXCEL_LIMIT = 10 * 1024 * 1024;

@Controller('finance')
export class FinanceController {
  constructor(
    private readonly financeService: FinanceService,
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

  /** 解析对账单 Excel（不落库） */
  @Post('statements/parse')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: EXCEL_LIMIT } }))
  async parseStatement(@UploadedFile() file?: Express.Multer.File) {
    const buffer = this.readFileBuffer(file);
    if (!buffer) throw new HttpException('请上传对账单 Excel 文件', HttpStatus.BAD_REQUEST);
    return { code: 200, msg: 'success', data: this.financeService.parseStatement(buffer) };
  }

  /** 导入对账单（自动与系统核对） */
  @Post('statements/import')
  @HttpCode(HttpStatus.OK)
  async importStatement(
    @Body() body: { file_name?: string; statement_no?: string; period?: string; items?: StatementItem[]; operator_id?: number },
  ) {
    await this.assertManage(body?.operator_id);
    return { code: 200, msg: 'success', data: await this.financeService.importStatement(body) };
  }

  /** 批量删除对账单 POST /api/finance/statements/batch-delete */
  @Post('statements/batch-delete')
  @HttpCode(HttpStatus.OK)
  async bulkDeleteStatements(@Body() body: { ids?: number[]; operator_id?: number }) {
    await this.assertManage(body?.operator_id);
    const data = await this.financeService.bulkDeleteStatements(body?.ids || []);
    return { code: 200, msg: `已删除 ${data.deleted} 张对账单`, data };
  }

  /** 对账单列表 */
  @Get('statements')
  async listStatements(@Query('period') period?: string) {
    return { code: 200, msg: 'success', data: await this.financeService.listStatements(period) };
  }

  /** 删除对账单（同时删除明细） */
  @Delete('statements/:id')
  async deleteStatement(@Param('id') id: string, @Query('operator_id') operatorId?: string) {
    await this.assertManage(operatorId ? Number(operatorId) : undefined);
    return { code: 200, msg: 'success', data: await this.financeService.deleteStatement(Number(id)) };
  }

  /** 对账明细 + 差异 + 系统侧漏对账项 */
  @Get('reconcile')
  async getReconcile(
    @Query('period') period?: string,
    @Query('start_date') startDate?: string,
    @Query('end_date') endDate?: string,
    @Query('date_field') dateField?: string,
  ) {
    return { code: 200, msg: 'success', data: await this.financeService.getReconcile({ period, start: startDate, end: endDate, dateField }) };
  }

  /** 财务统计（销售额 / 成本 / 毛利） */
  @Get('summary')
  async getSummary(
    @Query('period') period?: string,
    @Query('start_date') startDate?: string,
    @Query('end_date') endDate?: string,
    @Query('date_field') dateField?: string,
  ) {
    return { code: 200, msg: 'success', data: await this.financeService.getSummary({ period, start: startDate, end: endDate, dateField }) };
  }

  /** 员工贡献统计 */
  @Get('employee-contribution')
  async getEmployeeContribution(
    @Query('period') period?: string,
    @Query('start_date') startDate?: string,
    @Query('end_date') endDate?: string,
  ) {
    return { code: 200, msg: 'success', data: await this.financeService.getEmployeeContribution({ period, start: startDate, end: endDate }) };
  }

  /** 人工修正对账明细 */
  @Patch('statements/items/:id')
  @HttpCode(HttpStatus.OK)
  async updateItem(
    @Param('id') id: string,
    @Body() body: { check_status?: string; check_note?: string; quantity?: number; unit_price?: number; amount?: number },
  ) {
    return { code: 200, msg: 'success', data: await this.financeService.updateItem(Number(id), body) };
  }
}
