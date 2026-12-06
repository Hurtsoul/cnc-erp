import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { CustomerStockService } from './customer-stock.service';

@Controller('customer-stock')
export class CustomerStockController {
  constructor(private readonly customerStockService: CustomerStockService) {}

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
  savePrices(
    @Body() body: { items?: Array<{ part_number?: string; unit_price?: number | string | null; price_source?: string; remark?: string }> },
  ) {
    return this.customerStockService.savePrices(body?.items || []);
  }

  /** 表格批量提交对账修改 POST /api/customer-stock/batch-update */
  @Post('batch-update')
  @HttpCode(HttpStatus.OK)
  batchUpdate(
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
    return this.customerStockService.batchUpdate(body?.items || []);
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
