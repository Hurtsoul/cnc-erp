import { Controller, Get, Post, Put, Delete, Param, Query, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { OutsourceService } from './outsource.service';

@Controller('outsource-orders')
export class OutsourceController {
  constructor(private readonly outsourceService: OutsourceService) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.outsourceService.findAll(filters);
  }

  /** 待外发任务（必须声明在 :id 之前，否则会被 :id 路由吃掉） */
  @Get('pending')
  @HttpCode(HttpStatus.OK)
  findPending() {
    return this.outsourceService.findPending();
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.outsourceService.findOne(id);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  create(@Body() body: any) {
    return this.outsourceService.create(body);
  }

  /** 批量导入外发单（Excel / 粘贴） */
  @Post('batch')
  @HttpCode(HttpStatus.OK)
  batchCreate(@Body() body: { rows?: any[] }) {
    return this.outsourceService.batchCreate(body?.rows || []);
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
