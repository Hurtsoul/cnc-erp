import { Module } from '@nestjs/common';
import { OutsourceService } from './outsource.service';
import { OutsourceController } from './outsource.controller';

@Module({
  controllers: [OutsourceController],
  providers: [OutsourceService],
  exports: [OutsourceService],
})
export class OutsourceModule {}
