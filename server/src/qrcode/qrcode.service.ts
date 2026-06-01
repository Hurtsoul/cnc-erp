import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class QrcodeService {
  /**
   * 生成单个机台的二维码
   * 
   * 二维码内容格式: /pages/index/index?machine_id=1
   * 用户在小程序内使用"扫一扫"功能扫描后，会自动跳转到打卡页面并处理参数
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
    
    // 生成小程序内可识别的自定义协议格式
    // 用户在小程序内扫描后，前端会解析这个格式并执行上机操作
    const qrContent = `cnc://clock-in?machine_id=${machineId}`;
    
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
      // 小程序内可识别的自定义协议格式
      const qrContent = `cnc://clock-in?machine_id=${machine.id}`;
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
