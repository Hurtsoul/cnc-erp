import { Module } from '@nestjs/common';
import { AppController } from '@/app.controller';
import { AppService } from '@/app.service';
import { AttendanceModule } from '@/attendance/attendance.module';
import { ScheduleModule } from '@/schedule/schedule.module';
import { MachineModule } from '@/machine/machine.module';
import { OrderModule } from '@/order/order.module';

@Module({
  imports: [AttendanceModule, ScheduleModule, MachineModule, OrderModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
