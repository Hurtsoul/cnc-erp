import { Controller, Get, Post, Put, Delete, Param, Query, Body } from '@nestjs/common';
import { OutsourceService } from './outsource.service';

@Controller('outsource-orders')
export class OutsourceController {
  constructor(private readonly outsourceService: OutsourceService) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.outsourceService.findAll(filters);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.outsourceService.findOne(id);
  }

  @Post()
  create(@Body() body: any) {
    return this.outsourceService.create(body);
  }

  @Put(':id')
  update(@Param('id') id: number, @Body() body: any) {
    return this.outsourceService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: number) {
    return this.outsourceService.remove(id);
  }

  @Post(':id/status')
  updateStatus(@Param('id') id: number, @Body() body: any) {
    return this.outsourceService.updateStatus(id, body.status, body);
  }
}
