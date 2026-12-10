import { Module } from '@nestjs/common'
import { ShipmentController } from './shipment.controller'
import { ShipmentService } from './shipment.service'
import { OrderModule } from '../order/order.module'
import { OperationLogModule } from '../operation-log/operation-log.module'

@Module({
  imports: [OrderModule, OperationLogModule],
  controllers: [ShipmentController],
  providers: [ShipmentService],
  exports: [ShipmentService],
})
export class ShipmentModule {}
