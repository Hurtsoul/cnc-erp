import { Module } from '@nestjs/common'
import { OperationLogController } from './operation-log.controller'
import { OperationLogService } from './operation-log.service'
import { AuthModule } from '../auth/auth.module'

@Module({
  imports: [AuthModule],
  controllers: [OperationLogController],
  providers: [OperationLogService],
  exports: [OperationLogService],
})
export class OperationLogModule {}
