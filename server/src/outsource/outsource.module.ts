import { Module } from '@nestjs/common';
import { OutsourceService } from './outsource.service';
import { OperationLogModule } from '../operation-log/operation-log.module';
import { OutsourceController } from './outsource.controller';


@Module({
  imports: [OperationLogModule],
  controllers: [OutsourceController],
  providers: [OutsourceService],
  exports: [OutsourceService],
})
export class OutsourceModule {}
