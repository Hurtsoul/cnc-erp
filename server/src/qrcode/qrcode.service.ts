import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class QrcodeService {
  /**
   * 生成单个机台的二维码
   * 
   * 二维码内容格式: pages/index/index?scene=machine_1
   * 扫码后直接打开小程序首页，scene参数包含机器ID，首页自动解析并上机
   */
  async generateMachineQrcode(machineId: number): Promise<{ machineId: number; machineNo: string; machineName: string; qrcodeContent: string; qrcodeDataUrl: string }> {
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
    
    // 生成小程序页面路径格式
    // scene参数格式: machine_<machineId>，例如 machine_1
    // 微信扫码后会直接打开小程序并携带scene参数
    const qrContent = `pages/index/index?scene=machine_${machineId}`;
    
    // 生成二维码 Data URL
    const qrcodeDataUrl = await QRCode.toDataURL(qrContent, {
      width: 300,
      margin: 2,
      color: {
        dark: '#1E40AF', // 蓝色
        light: '#FFFFFF'
      }
    });
    
    return {
      machineId: machine.id,
      machineNo: machine.machine_no,
      machineName: machine.name,
      qrcodeContent: qrContent,
      qrcodeDataUrl
    };
  }

  /**
   * 批量生成所有机台的二维码
   */
  async generateAllQrcodes(): Promise<Array<{ machineId: number; machineNo: string; machineName: string; qrcodeContent: string; qrcodeDataUrl: string }>> {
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
    const results: Array<{ machineId: number; machineNo: string; machineName: string; qrcodeContent: string; qrcodeDataUrl: string }> = [];
    for (const machine of machines) {
      // 小程序页面路径格式，扫码直接打开小程序
      const qrContent = `pages/index/index?scene=machine_${machine.id}`;
      const qrcodeDataUrl = await QRCode.toDataURL(qrContent, {
        width: 300,
        margin: 2,
        color: {
          dark: '#1E40AF',
          light: '#FFFFFF'
        }
      });
      
      results.push({
        machineId: machine.id,
        machineNo: machine.machine_no,
        machineName: machine.name,
        qrcodeContent: qrContent,
        qrcodeDataUrl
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
