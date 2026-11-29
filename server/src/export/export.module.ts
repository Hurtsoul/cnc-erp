import { Module } from '@nestjs/common';
import { ExportController } from './export.controller';
import { ExportService } from './export.service';
import { ExportDataService } from './export-data.service';

@Module({
  controllers: [ExportController],
  providers: [ExportService, ExportDataService],
  exports: [ExportService, ExportDataService],
})
export class ExportModule {}
