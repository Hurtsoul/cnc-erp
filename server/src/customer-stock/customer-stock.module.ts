import { Module } from '@nestjs/common';
import { CustomerStockService } from './customer-stock.service';
import { CustomerStockController } from './customer-stock.controller';
import { ErpEnnerService } from './erp-enner.service';

@Module({
  controllers: [CustomerStockController],
  providers: [CustomerStockService, ErpEnnerService],
  exports: [CustomerStockService, ErpEnnerService],
})
export class CustomerStockModule {}
