import { Module, Global } from '@nestjs/common';
import { NotificationService } from './notification.service';
import { NotificationController } from './notification.controller';
import { ExportModule } from '../export/export.module';
import { StatisticsModule } from '../statistics/statistics.module';

@Global()
@Module({
  imports: [
    ExportModule,
    StatisticsModule,
  ],
  controllers: [NotificationController],
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationModule {}
