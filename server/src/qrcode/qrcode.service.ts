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
    
    // 如果有微信小程序码URL，优先使用
    let qrcodeDataUrl = '';
    if (machine.weapp_qrcode_url) {
      qrcodeDataUrl = machine.weapp_qrcode_url;
    } else {
      // 备用：生成小程序内可识别的自定义协议格式
      const qrContent = `cnc://clock-in?machine_id=${machine.id}`;
      qrcodeDataUrl = await QRCode.toDataURL(qrContent, {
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
      qrcodeDataUrl,
      weappQrcodeUrl: machine.weapp_qrcode_url,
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
    
    // 返回结果，包含微信小程序码URL和scene参数
    const results: Array<{ machineId: number; machineNo: string; machineName: string; qrcodeDataUrl: string; weappQrcodeUrl: string | null; sceneParam: string }> = [];
    
    for (const machine of machines) {
      // 从机台编号提取简化ID（如 CNC-01 -> 1, CNC-02 -> 2）
      const simplifiedId = parseInt(machine.machine_no.replace('CNC-', ''), 10);
      
      // 如果有微信小程序码URL，优先使用
      // 否则生成小程序内可识别的自定义协议格式二维码作为备用
      let qrcodeDataUrl = '';
      if (machine.weapp_qrcode_url) {
        qrcodeDataUrl = machine.weapp_qrcode_url;
      } else {
        // 备用：生成小程序内可识别的自定义协议格式
        const qrContent = `cnc://clock-in?machine_id=${machine.id}`;
        qrcodeDataUrl = await QRCode.toDataURL(qrContent, {
          width: 300,
          margin: 2,
          color: {
            dark: '#1E40AF',
            light: '#FFFFFF'
          }
        });
      }
      
      // scene参数使用简化ID（1-40）
      const sceneParam = `machine_id=${simplifiedId}`;
      
      results.push({
        machineId: machine.id,
        machineNo: machine.machine_no,
        machineName: machine.name,
        qrcodeDataUrl,
        weappQrcodeUrl: machine.weapp_qrcode_url,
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
