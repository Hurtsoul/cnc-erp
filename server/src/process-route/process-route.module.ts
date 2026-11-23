import { Module } from '@nestjs/common';
import { ProcessRouteService } from './process-route.service';
import { ProcessRouteController } from './process-route.controller';

@Module({
  controllers: [ProcessRouteController],
  providers: [ProcessRouteService],
  exports: [ProcessRouteService],
})
export class ProcessRouteModule {}
