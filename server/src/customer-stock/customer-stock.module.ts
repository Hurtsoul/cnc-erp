import { Module } from '@nestjs/common';
import { CustomerStockService } from './customer-stock.service';
import { CustomerStockController } from './customer-stock.controller';
import { ErpEnnerService } from './erp-enner.service';
import { OperationLogModule } from '../operation-log/operation-log.module';

@Module({
  imports: [OperationLogModule],
  controllers: [CustomerStockController],
  providers: [CustomerStockService, ErpEnnerService],
  exports: [CustomerStockService, ErpEnnerService],
})
export class CustomerStockModule {}
