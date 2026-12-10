import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { CustomerStockService } from './customer-stock.service';
import { OperationLogService } from '../operation-log/operation-log.service';

@Controller('customer-stock')
export class CustomerStockController {
  constructor(
    private readonly customerStockService: CustomerStockService,
    private readonly operationLog: OperationLogService,
  ) {}

  /** 手动触发从恩耐尔 ERP 同步在库数据 POST /api/customer-stock/sync */
  @Post('sync')
  @HttpCode(HttpStatus.OK)
  sync() {
    return this.customerStockService.sync();
  }

  /** 在库明细 + 汇总 GET /api/customer-stock/rows?keyword= */
  @Get('rows')
  getRows(@Query('keyword') keyword?: string) {
    return this.customerStockService.getRows(keyword);
  }

  /** 差异核对 GET /api/customer-stock/diff */
  @Get('diff')
  getDiff() {
    return this.customerStockService.getDiff();
  }

  /** 单价列表 GET /api/customer-stock/prices */
  @Get('prices')
  getPrices() {
    return this.customerStockService.getPrices();
  }

  /** 批量保存单价 POST /api/customer-stock/prices */
  @Post('prices')
  @HttpCode(HttpStatus.OK)
  async savePrices(
    @Req() req: Request,
    @Body() body: { items?: Array<{ part_number?: string; unit_price?: number | string | null; price_source?: string; remark?: string }> },
  ) {
    const items = body?.items || [];
    const result = await this.customerStockService.savePrices(items);
    await this.operationLog.logFromRequest(req, {
      entity_type: 'customer-stock',
      action: 'update',
      summary: `维护客户单价 ${items.length} 个料号`,
      batch_id: `stock-price-${Date.now()}`,
    });
    return result;
  }

  /** 表格批量提交对账修改 POST /api/customer-stock/batch-update */
  @Post('batch-update')
  @HttpCode(HttpStatus.OK)
  async batchUpdate(
    @Req() req: Request,
    @Body()
    body: {
      items?: Array<{
        part_number?: string;
        tw_no?: string;
        unit_price?: number | string | null;
        reconcile_qty?: number | string | null;
        reconcile_status?: string;
        remark?: string;
      }>;
    },
  ) {
    const items = body?.items || [];
    const result = await this.customerStockService.batchUpdate(items);
    const batchId = `stock-reconcile-${Date.now()}`;
    const operator = await this.operationLog.resolveOperator(req as any);
    await this.operationLog.logBatch(
      items.map((item) => ({
        entity_type: 'customer-stock',
        entity_no: item.tw_no || item.part_number || null,
        action: 'reconcile',
        summary: `${operator.name} 对账 ${item.part_number || ''}${item.tw_no ? ` / ${item.tw_no}` : ''}`,
        field_changes: {
          对账数量: { before: null, after: item.reconcile_qty ?? null },
          对账状态: { before: null, after: item.reconcile_status ?? null },
        },
        batch_id: batchId,
      })),
      operator,
    );
    return result;
  }

  /** 同步日志 GET /api/customer-stock/logs */
  @Get('logs')
  getLogs() {
    return this.customerStockService.getLogs();
  }

  /** ERP 连接信息（脱敏） GET /api/customer-stock/erp-config */
  @Get('erp-config')
  getErpConfig() {
    return this.customerStockService.getErpConfig();
  }
}
