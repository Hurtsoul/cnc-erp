import { Module } from '@nestjs/common';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import { OrderItemsController } from './order-items.controller';
import { OrderItemsService } from './order-items.service';
import { AuthModule } from '../auth/auth.module';
import { OperationLogModule } from '../operation-log/operation-log.module';
import { TraceModule } from '../trace/trace.module';

@Module({
  imports: [AuthModule, OperationLogModule, TraceModule],
  controllers: [OrderController, OrderItemsController],
  providers: [OrderService, OrderItemsService],
  exports: [OrderService, OrderItemsService],
})
export class OrderModule {}
