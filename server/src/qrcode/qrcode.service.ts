import { Injectable, Logger } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class QrcodeService {
  private readonly logger = new Logger(QrcodeService.name);
  
  // 微信小程序配置 - 从环境变量读取
  private readonly wechatAppId = process.env.WECHAT_APP_ID || '';
  private readonly wechatAppSecret = process.env.WECHAT_APP_SECRET || '';
  
  // access_token 缓存
  private accessToken: string | null = null;
  private tokenExpiresAt: number = 0;

  /**
   * 获取微信 access_token
   */
  private async getWechatAccessToken(): Promise<string> {
    // 检查缓存是否有效
    if (this.accessToken && Date.now() < this.tokenExpiresAt) {
      return this.accessToken;
    }
    
    // 如果没有配置 appid 和 secret，返回空字符串
    if (!this.wechatAppId || !this.wechatAppSecret) {
      this.logger.warn('未配置微信小程序 APPID 或 SECRET，将使用普通二维码');
      return '';
    }
    
    try {
      const response = await fetch(
        `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${this.wechatAppId}&secret=${this.wechatAppSecret}`
      );
      
      const data = await response.json() as { access_token?: string; expires_in?: number; errcode?: number; errmsg?: string };
      
      if (data.errcode) {
        this.logger.error(`获取 access_token 失败: ${data.errmsg}`);
        return '';
      }
      
      this.accessToken = data.access_token || null;
      // 提前5分钟过期，避免边界问题
      this.tokenExpiresAt = Date.now() + ((data.expires_in || 7200) - 300) * 1000;
      
      this.logger.log('成功获取微信 access_token');
      return this.accessToken || '';
    } catch (error) {
      this.logger.error(`获取 access_token 异常: ${error}`);
      return '';
    }
  }

  /**
   * 使用微信官方API生成小程序码
   */
  private async generateWxaCode(scene: string, page: string = 'pages/index/index'): Promise<Buffer | null> {
    const accessToken = await this.getWechatAccessToken();
    
    if (!accessToken) {
      return null;
    }
    
    try {
      const response = await fetch(
        `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${accessToken}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            scene,
            page,
            width: 280,
            auto_color: false,
            line_color: { r: 30, g: 64, b: 175 }, // 蓝色
            is_hyaline: false,
          }),
        }
      );
      
      // 检查是否返回错误（错误返回的是 JSON）
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const errorData = await response.json() as { errcode?: number; errmsg?: string };
        this.logger.error(`生成小程序码失败: ${JSON.stringify(errorData)}`);
        return null;
      }
      
      // 返回图片 buffer
      const buffer = await response.arrayBuffer();
      return Buffer.from(buffer);
    } catch (error) {
      this.logger.error(`生成小程序码异常: ${error}`);
      return null;
    }
  }

  /**
   * 生成单个机台的二维码
   * 优先使用微信小程序码，失败则使用普通二维码
   */
  async generateMachineQrcode(machineId: number): Promise<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string }> {
    const client = getSupabaseClient();
    
    // 查询机台信息
    const { data: machine, error } = await client
      .from('cnc_machines')
      .select('id, name, machine_no')
      .eq('id', machineId)
      .single();
    
    if (error || !machine) {
      throw new Error(`机台不存在: ${machineId}`);
    }
    
    // scene 参数格式: m=机器ID (微信限制最长32字符)
    const sceneParam = `m=${machineId}`;
    
    // 尝试使用微信官方API生成小程序码
    const wxaCodeBuffer = await this.generateWxaCode(sceneParam);
    
    let qrcodeDataUrl: string;
    
    if (wxaCodeBuffer) {
      // 成功生成小程序码，转为 base64 Data URL
      const base64 = wxaCodeBuffer.toString('base64');
      qrcodeDataUrl = `data:image/png;base64,${base64}`;
      this.logger.log(`成功生成微信小程序码: ${machine.machine_no}`);
    } else {
      // 降级为普通二维码
      this.logger.warn(`使用普通二维码: ${machine.machine_no}`);
      qrcodeDataUrl = await QRCode.toDataURL(sceneParam, {
        width: 300,
        margin: 2,
        color: {
          dark: '#1E40AF',
          light: '#FFFFFF'
        }
      });
    }
    
    return {
      machineId: machine.id,
      machineNo: machine.machine_no,
      machineName: machine.name,
      qrcodeDataUrl
    };
  }

  /**
   * 批量生成所有机台的二维码
   */
  async generateAllQrcodes(): Promise<Array<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string }>> {
    const client = getSupabaseClient();
    
    // 查询所有活跃机台
    const { data: machines, error } = await client
      .from('cnc_machines')
      .select('id, name, machine_no')
      .eq('is_active', true)
      .order('machine_no', { ascending: true });
    
    if (error) {
      throw new Error(`查询机台失败: ${error.message}`);
    }
    
    // 批量生成二维码
    const results: Array<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string }> = [];
    
    for (const machine of machines) {
      // scene 参数格式: m=机器ID
      const sceneParam = `m=${machine.id}`;
      
      // 尝试使用微信官方API生成小程序码
      const wxaCodeBuffer = await this.generateWxaCode(sceneParam);
      
      let qrcodeDataUrl: string;
      
      if (wxaCodeBuffer) {
        const base64 = wxaCodeBuffer.toString('base64');
        qrcodeDataUrl = `data:image/png;base64,${base64}`;
        this.logger.log(`成功生成微信小程序码: ${machine.machine_no}`);
      } else {
        // 降级为普通二维码
        qrcodeDataUrl = await QRCode.toDataURL(sceneParam, {
          width: 300,
          margin: 2,
          color: {
            dark: '#1E40AF',
            light: '#FFFFFF'
          }
        });
      }
      
      results.push({
        machineId: machine.id,
        machineNo: machine.machine_no,
        machineName: machine.name,
        qrcodeDataUrl
      });
      
      // 避免请求过快，稍作延迟
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    return results;
  }

  /**
   * 获取所有机台列表（不含二维码）
   */
  async getMachineList() {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('cnc_machines')
      .select('id, name, machine_no, description, status')
      .eq('is_active', true)
      .order('machine_no', { ascending: true });
    
    if (error) {
      throw new Error(`查询机台列表失败: ${error.message}`);
    }
    
    return {
      code: 200,
      msg: 'success',
      data
    };
  }
}
