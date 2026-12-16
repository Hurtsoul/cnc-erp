import { Module } from '@nestjs/common'
import { TraceController } from './trace.controller'
import { TraceService } from './trace.service'
import { TraceFlowService } from './trace-flow.service'
import { OperationLogModule } from '../operation-log/operation-log.module'

@Module({
  imports: [OperationLogModule],
  controllers: [TraceController],
  providers: [TraceService, TraceFlowService],
  exports: [TraceService, TraceFlowService],
})
export class TraceModule {}
