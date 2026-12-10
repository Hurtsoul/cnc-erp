import { Module } from '@nestjs/common';
import { InvoiceService } from './invoice.service';
import { OperationLogModule } from '../operation-log/operation-log.module';
import { InvoiceController } from './invoice.controller';


@Module({
  imports: [OperationLogModule],
  controllers: [InvoiceController],
  providers: [InvoiceService],
  exports: [InvoiceService],
})
export class InvoiceModule {}
