import { Module, Global } from '@nestjs/common';
import { ScheduleModule as NestScheduleModule } from '@nestjs/schedule';
import { NotificationService } from './notification.service';
import { NotificationController } from './notification.controller';
import { ExportModule } from '../export/export.module';
import { StatisticsModule } from '../statistics/statistics.module';

@Global()
@Module({
  imports: [
    NestScheduleModule.forRoot(),
    ExportModule,
    StatisticsModule,
  ],
  controllers: [NotificationController],
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationModule {}
