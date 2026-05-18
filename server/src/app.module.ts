import { Module } from '@nestjs/common';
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

@Module({
  imports: [AttendanceModule, ScheduleModule, MachineModule, OrderModule, QrcodeModule, StatisticsModule, AuthModule, ExportModule, ProductionModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
