import { Module } from '@nestjs/common';
import { DeliveryService } from './delivery.service';
import { OperationLogModule } from '../operation-log/operation-log.module';
import { DeliveryController } from './delivery.controller';


@Module({
  imports: [OperationLogModule],
  controllers: [DeliveryController],
  providers: [DeliveryService],
  exports: [DeliveryService],
})
export class DeliveryModule {}
