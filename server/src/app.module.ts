import { Module } from '@nestjs/common';
import { ScheduleModule as NestScheduleModule } from '@nestjs/schedule';
import { AppController } from '@/app.controller';
import { AppService } from '@/app.service';
import { AttendanceModule } from '@/attendance/attendance.module';
import { ScheduleModule } from '@/schedule/schedule.module';
import { MachineModule } from '@/machine/machine.module';
import { OrderModule } from '@/order/order.module';
import { QrcodeModule } from '@/qrcode/qrcode.module';
import { StatisticsModule } from '@/statistics/statistics.module';
import { AuthModule } from '@/auth/auth.module';
import { ExportModule } from '@/export/export.module';
import { ProductionModule } from '@/production/production.module';
import { NotificationModule } from '@/notification/notification.module';
import { ProcessModule } from '@/process/process.module';
import { ReportsModule } from '@/reports/reports.module';
import { CustomerModule } from '@/customer/customer.module';
import { WorkflowModule } from '@/workflow/workflow.module';
import { ShipmentModule } from '@/shipment/shipment.module';
import { FeedbackModule } from '@/feedback/feedback.module';
import { SyncModule } from '@/sync/sync.module';
import { PurchaseModule } from '@/purchase/purchase.module';
import { FinanceModule } from '@/finance/finance.module';
import { PartsModule } from '@/parts/parts.module';
import { SuppliersModule } from '@/suppliers/suppliers.module';
import { OrderStatusModule } from '@/order-status/order-status.module';
import { ProcessRouteModule } from '@/process-route/process-route.module';
import { OutsourceModule } from '@/outsource/outsource.module';
import { DeliveryModule } from '@/delivery/delivery.module';
import { InvoiceModule } from '@/invoice/invoice.module';
import { PartCostModule } from '@/part-cost/part-cost.module';
import { CustomerStockModule } from '@/customer-stock/customer-stock.module';
import { OperationLogModule } from '@/operation-log/operation-log.module';
import { ImportModule } from '@/import/import.module';
import { TraceModule } from '@/trace/trace.module';

@Module({
  imports: [
    NestScheduleModule.forRoot(),
    AttendanceModule,
    ScheduleModule,
    MachineModule,
    OrderModule,
    QrcodeModule,
    StatisticsModule,
    AuthModule,
    ExportModule,
    ProductionModule,
    NotificationModule,
    ProcessModule,
    ReportsModule,
    CustomerModule,
    WorkflowModule,
    ShipmentModule,
    FeedbackModule,
    SyncModule,
    PurchaseModule,
    FinanceModule,
    PartsModule,
    SuppliersModule,
    OrderStatusModule,
    ProcessRouteModule,
    OutsourceModule,
    DeliveryModule,
    InvoiceModule,
    PartCostModule,
    CustomerStockModule,
    OperationLogModule,
    ImportModule,
    TraceModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
