import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { OperationLogModule } from '../operation-log/operation-log.module'
import { TraceModule } from '../trace/trace.module'
import { ImportController } from './import.controller'
import { OrderDraftController } from './order-draft.controller'
import { ImportTemplateService } from './template.service'
import { ImportCommitService } from './commit.service'
import { OrderDraftService } from './order-draft.service'

@Module({
  imports: [AuthModule, OperationLogModule, TraceModule],
  controllers: [ImportController, OrderDraftController],
  providers: [ImportTemplateService, ImportCommitService, OrderDraftService],
  exports: [ImportTemplateService, ImportCommitService, OrderDraftService],
})
export class ImportModule {}
