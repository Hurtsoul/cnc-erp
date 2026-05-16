import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class AttendanceService {
  async getTodayRecord(employeeId: number, date: string) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('attendance_records')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('date', date)
      .maybeSingle();

    if (error) {
      throw new Error(`查询打卡记录失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async clockIn(employeeId: number, date: string, machineId?: number, note?: string) {
    const client = getSupabaseClient();
    
    // 如果指定了机台，验证机台是否存在
    if (machineId) {
      const { data: machine, error: machineError } = await client
        .from('cnc_machines')
        .select('id, name, machine_no')
        .eq('id', machineId)
        .single();
      
      if (machineError || !machine) {
        throw new Error(`机台不存在: ${machineId}`);
      }
    }
    
    // 检查是否已打卡
    const { data: existingRecord, error: checkError } = await client
      .from('attendance_records')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('date', date)
      .maybeSingle();

    if (checkError) {
      throw new Error(`检查打卡记录失败: ${checkError.message}`);
    }

    const clockInData: any = {
      clock_in_time: new Date().toISOString(),
      note
    };
    
    if (machineId) {
      clockInData.machine_id = machineId;
    }

    if (existingRecord) {
      // 已有记录，更新上班时间
      const { data, error } = await client
        .from('attendance_records')
        .update(clockInData)
        .eq('id', existingRecord.id)
        .select()
        .single();

      if (error) {
        throw new Error(`更新打卡记录失败: ${error.message}`);
      }

      return {
        code: 200,
        msg: machineId ? `上班打卡成功（已关联机台）` : '上班打卡成功',
        data
      };
    } else {
      // 创建新记录
      const insertData: any = {
        employee_id: employeeId,
        date,
        clock_in_time: new Date().toISOString(),
        note
      };
      
      if (machineId) {
        insertData.machine_id = machineId;
      }
      
      const { data, error } = await client
        .from('attendance_records')
        .insert(insertData)
        .select()
        .single();

      if (error) {
        throw new Error(`创建打卡记录失败: ${error.message}`);
      }

      return {
        code: 200,
        msg: machineId ? `上班打卡成功（已关联机台）` : '上班打卡成功',
        data
      };
    }
  }

  async clockOut(recordId: number) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('attendance_records')
      .update({ 
        clock_out_time: new Date().toISOString()
      })
      .eq('id', recordId)
      .select()
      .single();

    if (error) {
      throw new Error(`下班打卡失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '下班打卡成功',
      data
    };
  }
}
