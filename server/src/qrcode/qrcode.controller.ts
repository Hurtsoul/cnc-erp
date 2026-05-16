import { Controller, Get, Param, Query } from '@nestjs/common';
import { QrcodeService } from './qrcode.service';

@Controller('qrcode')
export class QrcodeController {
  constructor(private readonly qrcodeService: QrcodeService) {}

  /**
   * 获取所有机台列表
   * GET /api/qrcode/machines
   */
  @Get('machines')
  async getMachineList() {
    console.log('获取机台列表');
    return await this.qrcodeService.getMachineList();
  }

  /**
   * 生成单个机台的二维码
   * GET /api/qrcode/machine/:id
   */
  @Get('machine/:id')
  async getMachineQrcode(@Param('id') id: string) {
    console.log('生成机台二维码:', { machineId: id });
    const result = await this.qrcodeService.generateMachineQrcode(parseInt(id));
    return {
      code: 200,
      msg: '生成成功',
      data: result
    };
  }

  /**
   * 批量生成所有机台的二维码
   * GET /api/qrcode/all
   */
  @Get('all')
  async getAllQrcodes() {
    console.log('批量生成所有机台二维码');
    const results = await this.qrcodeService.generateAllQrcodes();
    return {
      code: 200,
      msg: '生成成功',
      data: results,
      total: results.length
    };
  }
}
