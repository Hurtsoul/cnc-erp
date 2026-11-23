import { Controller, Get, Post, Put, Delete, Param, Query, Body } from '@nestjs/common';
import { ProcessRouteService } from './process-route.service';

@Controller('process-routes')
export class ProcessRouteController {
  constructor(private readonly processRouteService: ProcessRouteService) {}

  @Get()
  findAll(@Query('partId') partId?: string) {
    return this.processRouteService.findAll(partId);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.processRouteService.findOne(id);
  }

  @Post()
  create(@Body() body: any) {
    return this.processRouteService.create(body);
  }

  @Put(':id')
  update(@Param('id') id: number, @Body() body: any) {
    return this.processRouteService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: number) {
    return this.processRouteService.remove(id);
  }
}
