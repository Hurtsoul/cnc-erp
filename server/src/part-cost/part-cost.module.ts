import { Module } from '@nestjs/common';
import { PartCostService } from './part-cost.service';
import { PartCostController } from './part-cost.controller';

@Module({
  controllers: [PartCostController],
  providers: [PartCostService],
  exports: [PartCostService],
})
export class PartCostModule {}
