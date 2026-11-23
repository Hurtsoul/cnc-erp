import { Controller, Get, Post, Put, Delete, Param, Body } from '@nestjs/common';
import { PartCostService } from './part-cost.service';

@Controller('part-costs')
export class PartCostController {
  constructor(private readonly partCostService: PartCostService) {}

  @Get()
  findAll() {
    return this.partCostService.findAll();
  }

  @Get(':partId')
  findOne(@Param('partId') partId: string) {
    return this.partCostService.findOne(partId);
  }

  @Post()
  upsert(@Body() body: any) {
    return this.partCostService.upsert(body);
  }

  @Put(':partId')
  update(@Param('partId') partId: string, @Body() body: any) {
    return this.partCostService.upsert({ ...body, part_id: partId });
  }

  @Delete(':partId')
  remove(@Param('partId') partId: string) {
    return this.partCostService.remove(partId);
  }
}
