import { Controller, Get, Param, Res } from '@nestjs/common';
import { Response } from 'express';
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
    return await this.qrcodeService.getMachineList();
  }

  /**
   * 生成单个机台的二维码
   * GET /api/qrcode/machine/:id
   */
  @Get('machine/:id')
  async getMachineQrcode(@Param('id') id: string) {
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
    const results = await this.qrcodeService.generateAllQrcodes();
    return {
      code: 200,
      msg: '生成成功',
      data: results,
      total: results.length
    };
  }

  /**
   * 下载二维码图片（代理接口）
   * GET /api/qrcode/download/:id
   * 返回正确的图片 Content-Type 与文件名，保证小程序 saveImageToPhotosAlbum 可识别
   */
  @Get('download/:id')
  async downloadQrcode(@Param('id') id: string, @Res() res: Response) {
    // 获取二维码信息
    const qrcode = await this.qrcodeService.generateMachineQrcode(parseInt(id));
    const imageUrl = qrcode.weappQrcodeUrl || qrcode.qrcodeDataUrl;

    if (!imageUrl) {
      res.status(404).json({ code: 404, msg: '二维码图片不存在' });
      return;
    }

    let buffer: Buffer;
    let ext = 'jpg';
    let mime = 'image/jpeg';

    if (imageUrl.startsWith('data:')) {
      // 兼容备用二维码（base64 dataURL）
      const match = imageUrl.match(/^data:([^;]+);base64,(.*)$/s);
      if (!match) {
        res.status(500).json({ code: 500, msg: '二维码数据格式错误' });
        return;
      }
      mime = match[1] || 'image/png';
      ext = mime.includes('png') ? 'png' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'png';
      buffer = Buffer.from(match[2], 'base64');
    } else {
      // 远程图片：先取内容，再以文件魔数为准判断真实格式（上游 Content-Type 可能与实际不符）
      const response = await fetch(imageUrl);
      if (!response.ok) {
        res.status(502).json({ code: 502, msg: '二维码图片拉取失败' });
        return;
      }
      const arrayBuffer = await response.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      const sig = buffer.subarray(0, 4).toString('hex');
      if (sig.startsWith('89504e47')) { mime = 'image/png'; ext = 'png'; }
      else if (sig.startsWith('ffd8ff')) { mime = 'image/jpeg'; ext = 'jpg'; }
      else if (sig.startsWith('474946')) { mime = 'image/gif'; ext = 'gif'; }
      else if (sig.startsWith('52494646') && buffer.subarray(8, 12).toString('ascii') === 'WEBP') { mime = 'image/webp'; ext = 'webp'; }
      else {
        // 魔数无法识别时，退回上游 Content-Type
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('png')) { mime = 'image/png'; ext = 'png'; }
        else if (contentType.includes('gif')) { mime = 'image/gif'; ext = 'gif'; }
        else if (contentType.includes('webp')) { mime = 'image/webp'; ext = 'webp'; }
        else { mime = 'image/jpeg'; ext = 'jpg'; }
      }
    }

    const filename = `qrcode_${qrcode.machineNo || id}.${ext}`;
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-cache');
    res.status(200).send(buffer);
  }
}
