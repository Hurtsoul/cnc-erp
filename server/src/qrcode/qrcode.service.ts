import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { S3Storage } from 'coze-coding-dev-sdk';
import { getSupabaseClient } from '../storage/database/supabase-client';

const QR_CODE_URL_EXPIRE = 30 * 24 * 3600; // 30 天

let storageClient: S3Storage | null = null;
function getStorage(): S3Storage {
  if (!storageClient) {
    storageClient = new S3Storage({
      endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
      accessKey: '',
      secretKey: '',
      bucketName: process.env.COZE_BUCKET_NAME,
      region: 'cn-beijing',
    });
  }
  return storageClient;
}

@Injectable()
export class QrcodeService {
  /**
   * 获取 H5 站点基础地址
   * 优先 PROJECT_DOMAIN，其次 COZE_PROJECT_DOMAIN_ALL（Coze 平台注入的 JSON 数组）
   */
  private getH5BaseUrl(): string {
    if (process.env.PROJECT_DOMAIN) {
      return process.env.PROJECT_DOMAIN.replace(/\/+$/, '');
    }
    try {
      const all = JSON.parse(process.env.COZE_PROJECT_DOMAIN_ALL || '[]');
      if (Array.isArray(all) && all.length > 0) {
        return String(all[0]).replace(/\/+$/, '');
      }
    } catch {
      // 解析失败走兜底
    }
    return '';
  }

  /**
   * 将数据库中的小程序码存储引用解析为可访问 URL
   * - key（如 qrcodes/machine_1_xxx.png）：通过对象存储生成签名 URL
   * - 已经是完整 URL：直接返回
   */
  private async resolveWeappQrcodeUrl(storeRef: string | null): Promise<string | null> {
    if (!storeRef) return null;
    if (/^https?:\/\//.test(storeRef)) return storeRef;
    try {
      return await getStorage().generatePresignedUrl({
        key: storeRef,
        expireTime: QR_CODE_URL_EXPIRE,
      });
    } catch {
      return null;
    }
  }

  /**
   * 实时生成机台二维码（dataURL）
   * 内容为 H5 首页带 machine_id 参数，扫码打开后首页会自动执行上机
   */
  private async buildClockInQrcode(simplifiedId: number, machineId: number): Promise<string> {
    const base = this.getH5BaseUrl();
    const qrContent = base
      ? `${base}/#/pages/index/index?machine_id=${simplifiedId}`
      : `cnc://clock-in?machine_id=${machineId}`;

    return QRCode.toDataURL(qrContent, {
      width: 300,
      margin: 2,
      color: {
        dark: '#1E40AF',
        light: '#FFFFFF'
      }
    });
  }

  /**
   * 生成单个机台的二维码
   * 
   * 二维码内容格式: /pages/index/index?machine_id=1
   * 用户在小程序内使用"扫一扫"功能扫描后，会自动跳转到打卡页面并处理参数
   */
  async generateMachineQrcode(machineId: number): Promise<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string; weappQrcodeUrl: string | null; sceneParam: string }> {
    const client = getSupabaseClient();
    
    // 查询机台信息，包括小程序码URL
    const { data: machine, error } = await client
      .from('cnc_machines')
      .select('id, name, machine_no, weapp_qrcode_url')
      .eq('id', machineId)
      .single();
    
    if (error || !machine) {
      throw new Error(`机台不存在: ${machineId}`);
    }
    
    // 从机台编号提取简化ID（如 CNC-01 -> 1, CNC-02 -> 2）
    const simplifiedId = parseInt(machine.machine_no.replace('CNC-', ''), 10);
    const sceneParam = `machine_id=${simplifiedId}`;

    // 优先使用数据库中已上传的微信小程序码（扫码直达小程序并自动上机）
    const weappQrcodeUrl = await this.resolveWeappQrcodeUrl(machine.weapp_qrcode_url || null);

    // 实时生成 H5 二维码（作为小程序码缺失时的兜底）
    const qrcodeDataUrl = await this.buildClockInQrcode(simplifiedId, machine.id);

    return {
      machineId: machine.id,
      machineNo: machine.machine_no,
      machineName: machine.name,
      qrcodeDataUrl,
      weappQrcodeUrl,
      sceneParam
    };
  }

  /**
   * 批量获取所有机台的微信小程序码
   * 返回数据库中已存储的小程序码图片URL
   */
  async generateAllQrcodes(): Promise<Array<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string; weappQrcodeUrl: string | null; sceneParam: string }>> {
    const client = getSupabaseClient();
    
    // 查询所有活跃机台，包括小程序码URL
    const { data: machines, error } = await client
      .from('cnc_machines')
      .select('id, name, machine_no, weapp_qrcode_url')
      .eq('is_active', true)
      .order('machine_no', { ascending: true });
    
    if (error) {
      throw new Error(`查询机台失败: ${error.message}`);
    }
    
    // 返回结果，二维码实时生成（不依赖数据库中可能失效的历史图片URL）
    const results: Array<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string; weappQrcodeUrl: string | null; sceneParam: string }> = [];

    for (const machine of machines) {
      // 从机台编号提取简化ID（如 CNC-01 -> 1, CNC-02 -> 2）
      const simplifiedId = parseInt(machine.machine_no.replace('CNC-', ''), 10);

      // 优先使用数据库中已上传的微信小程序码
      const weappQrcodeUrl = await this.resolveWeappQrcodeUrl(machine.weapp_qrcode_url || null);

      // 实时生成 H5 二维码（作为小程序码缺失时的兜底）
      const qrcodeDataUrl = await this.buildClockInQrcode(simplifiedId, machine.id);

      // scene参数使用简化ID（1-40）
      const sceneParam = `machine_id=${simplifiedId}`;

      results.push({
        machineId: machine.id,
        machineNo: machine.machine_no,
        machineName: machine.name,
        qrcodeDataUrl,
        weappQrcodeUrl,
        sceneParam
      });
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
