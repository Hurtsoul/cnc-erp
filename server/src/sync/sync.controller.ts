import { Controller, Get, Header, Query } from '@nestjs/common';
import { SyncService } from './sync.service';

@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  /**
   * 数据变更探测：返回关键表的最新版本号（几十字节）
   * GET /api/sync/version?scope=orders,schedules
   */
  @Get('version')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getVersion(@Query('scope') scope?: string) {
    const data = await this.syncService.getVersion(scope);
    return { code: 200, msg: 'ok', data };
  }
}
