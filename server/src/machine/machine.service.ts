import { Injectable, NotFoundException } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { NotificationService } from '../notification/notification.service';

@Injectable()
export class MachineService {
  constructor(private readonly notificationService: NotificationService) {}
  async getMachines() {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('cnc_machines')
      .select('*')
      .eq('is_active', true)
      .order('machine_no', { ascending: true });

    if (error) {
      throw new Error(`查询设备失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async getMachineById(id: number) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('cnc_machines')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`查询设备失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  // 根据机台编号查询（支持简化ID：1=CNC-01, 2=CNC-02, ...）
  async getMachineByNo(machineNo: string) {
    const client = getSupabaseClient();
    
    // 如果传入的是纯数字（如 "1", "2"），转换为 CNC-01, CNC-02 格式
    if (/^\d+$/.test(machineNo)) {
      const num = parseInt(machineNo);
      machineNo = `CNC-${num.toString().padStart(2, '0')}`;
    }
    
    const { data, error } = await client
      .from('cnc_machines')
      .select('*')
      .eq('machine_no', machineNo)
      .eq('is_active', true)
      .single();

    if (error) {
      throw new Error(`查询设备失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async createMachine(body: {
    name: string;
    machine_no: string;
    description?: string;
  }) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('cnc_machines')
      .insert({
        name: body.name,
        machine_no: body.machine_no,
        description: body.description,
        status: 'idle'
      })
      .select()
      .single();

    if (error) {
      throw new Error(`创建设备失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '创建成功',
      data
    };
  }

  async updateMachine(
    id: number,
    body: {
      name?: string;
      status?: string;
      description?: string;
    }
  ) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('cnc_machines')
      .update(body)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`更新设备失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '更新成功',
      data
    };
  }

  async deleteMachine(id: number) {
    const client = getSupabaseClient();
    
    // 软删除：设置为不活跃
    const { error } = await client
      .from('cnc_machines')
      .update({ is_active: false })
      .eq('id', id);

    if (error) {
      throw new Error(`删除设备失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '删除成功'
    };
  }

  // 更新机器状态（开机、调机、修机）
  async updateMachineStatus(id: number, machine_status: string) {
    const client = getSupabaseClient();
    
    // 验证状态值
    const validStatuses = ['开机', '调机', '修机'];
    if (!validStatuses.includes(machine_status)) {
      throw new Error(`无效的机器状态，必须是：${validStatuses.join('、')}`);
    }
    
    const { data, error } = await client
      .from('cnc_machines')
      .update({ machine_status })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`更新机器状态失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '机器状态更新成功',
      data
    };
  }

  // 获取所有机器状态和当前操作员工
  async getMachinesWithOperators() {
    const client = getSupabaseClient();
    
    // 1. 获取所有活跃机器
    const { data: machines, error: machineError } = await client
      .from('cnc_machines')
      .select('*')
      .eq('is_active', true)
      .order('machine_no', { ascending: true });

    if (machineError) {
      throw new Error(`查询设备失败: ${machineError.message}`);
    }

    // 2. 获取机器的生产信息（从新的machine_production_info表，独立存储，不受上下机影响）
    const { data: productionInfo, error: prodError } = await client
      .from('machine_production_info')
      .select('*');

    console.log('查询生产信息:', { 
      total: productionInfo?.length,
      error: prodError?.message,
      sample: productionInfo?.[0]
    });

    // 3. 获取当前正在操作机器的员工（从employee_machines表）
    const { data: activeOperations, error: opError } = await client
      .from('employee_machines')
      .select('id, machine_id, employee_id, start_time, end_time')
      .eq('status', 'active')
      .is('end_time', null);

    console.log('查询activeOperations:', { 
      total: activeOperations?.length,
      error: opError?.message
    });

    // 4. 获取相关员工信息
    const employeeIds = activeOperations?.map(op => op.employee_id).filter(Boolean) || [];
    let employeesMap = new Map();
    
    if (employeeIds.length > 0) {
      const { data: employees } = await client
        .from('employees')
        .select('id, name, employee_no')
        .in('id', employeeIds);
      
      if (employees) {
        employees.forEach((emp: any) => employeesMap.set(emp.id, emp));
      }
    }

    // 5. 构建机器状态映射（合并生产信息和员工上机信息）
    const machineStatusMap = new Map();
    
    // 先添加生产信息（持久保存，不受上下机影响）
    if (productionInfo) {
      for (const info of productionInfo) {
        machineStatusMap.set(info.machine_id, {
          productionInfo: {
            partNumber: info.part_number,
            processName: info.process_name,
            cavityCount: info.cavity_count,
            setupTime: info.setup_time,
            outputQuantity: info.output_quantity,
            productionTime: info.production_time,
            orderId: info.order_id,
            orderNo: info.order_no,
            processId: info.process_id
          },
          operator: null
        });
      }
    }

    // 再添加员工上机信息（动态变化）
    if (activeOperations) {
      for (const op of activeOperations) {
        if (op.machine_id && op.employee_id) {
          const existing = machineStatusMap.get(op.machine_id) || { productionInfo: null, operator: null };
          const employee = employeesMap.get(op.employee_id);
          existing.operator = {
            employeeId: op.employee_id,
            employeeName: employee?.name || '未知',
            employeeNo: employee?.employee_no || '',
            startTime: op.start_time
          };
          machineStatusMap.set(op.machine_id, existing);
        }
      }
    }

    console.log('machineStatusMap内容:', Array.from(machineStatusMap.entries()).slice(0, 3));

    // 6. 组装返回数据
    const result = machines.map((machine: any) => {
      const status = machineStatusMap.get(machine.id);
      return {
        ...machine,
        // 生产信息：持久保存，展示上一次填写的内容
        productionInfo: status?.productionInfo || null,
        // 当前操作员工：动态变化，下机后清空
        currentOperator: status?.operator || null,
        // 是否运行中：有员工上机才算运行
        isRunning: !!(status?.operator?.employeeId)
      };
    });

    return {
      code: 200,
      msg: 'success',
      data: result,
      summary: {
        total: machines.length,
        running: activeOperations?.filter(op => op.employee_id).length || 0,
        idle: machines.length - (activeOperations?.filter(op => op.employee_id).length || 0)
      }
    };
  }

  // 更新机器生产信息（无需员工关联）
  // 保存生产信息到独立的生产信息表（不再与员工上机记录混淆）
  async updateProductionInfo(machineId: number, data: {
    part_number?: string;
    process_name?: string;
    cavity_count?: number;
    setup_time?: number;
    output_quantity?: number;
    production_time?: number;
    order_id?: number;
    order_no?: string;
    process_id?: number;
    process_ids?: number[];
    updated_by?: number;
  }) {
    const client = getSupabaseClient();
    
    // 使用upsert直接更新或插入生产信息（每台机器只有一条记录）
    const savedAt = new Date().toISOString();
    const updateData: any = {
      machine_id: machineId,
      updated_at: savedAt
      // 注意：production_info_saved_at 字段在 employee_machines 表中，不在 machine_production_info 表
    };
    
    // 只更新提供的字段
    if (data.part_number !== undefined) updateData.part_number = data.part_number;
    if (data.process_name !== undefined) updateData.process_name = data.process_name;
    if (data.cavity_count !== undefined) updateData.cavity_count = data.cavity_count;
    if (data.setup_time !== undefined) updateData.setup_time = data.setup_time;
    if (data.output_quantity !== undefined) updateData.output_quantity = data.output_quantity;
    if (data.production_time !== undefined) updateData.production_time = data.production_time;
    if (data.order_id !== undefined) updateData.order_id = data.order_id;
    if (data.order_no !== undefined) updateData.order_no = data.order_no;
    if (data.process_id !== undefined) updateData.process_id = data.process_id;
    if (data.updated_by !== undefined) updateData.updated_by = data.updated_by;
    
    const { data: result, error } = await client
      .from('machine_production_info')
      .upsert(updateData, { onConflict: 'machine_id' })
      .select()
      .single();

    if (error) {
      throw new Error(`保存生产信息失败: ${error.message}`);
    }

    // 同步更新当前活跃的 employee_machines 记录
    const employeeMachineUpdateData: any = {
      production_info_saved_at: savedAt  // 记录填写保存时间
    };
    if (data.part_number !== undefined) employeeMachineUpdateData.part_number = data.part_number;
    if (data.process_name !== undefined) employeeMachineUpdateData.process_name = data.process_name;
    if (data.cavity_count !== undefined) employeeMachineUpdateData.cavity_count = data.cavity_count;
    if (data.setup_time !== undefined) employeeMachineUpdateData.setup_time = data.setup_time;
    if (data.output_quantity !== undefined) employeeMachineUpdateData.output_quantity = data.output_quantity;
    if (data.production_time !== undefined) employeeMachineUpdateData.production_time = data.production_time;
    if (data.updated_by !== undefined) employeeMachineUpdateData.updated_by = data.updated_by;

    if (Object.keys(employeeMachineUpdateData).length > 0) {
      // 获取当前机器状态并一起保存
      const { data: machineData } = await client
        .from('cnc_machines')
        .select('machine_status')
        .eq('id', machineId)
        .single();
      
      if (machineData?.machine_status) {
        employeeMachineUpdateData.machine_status = machineData.machine_status;
      }
      
      // 优先更新活跃的上机记录（end_time 为 null），只更新最新的一条
      const { data: activeRecords } = await client
        .from('employee_machines')
        .select('id, employee_id')
        .eq('machine_id', machineId)
        .is('end_time', null)
        .order('start_time', { ascending: false })
        .limit(1);
      
      let targetRecordId: number | null = null;
      let targetEmployeeId: number | null = null;
      
      if (activeRecords && activeRecords.length > 0) {
        targetRecordId = activeRecords[0].id;
        targetEmployeeId = activeRecords[0].employee_id;
        await client
          .from('employee_machines')
          .update(employeeMachineUpdateData)
          .eq('id', targetRecordId);
        console.log(`更新活跃上机记录: machine_id=${machineId}, record_id=${targetRecordId}`);
      } else {
        // 如果没有活跃记录，查找并更新当天该机器的最新记录
        const today = new Date().toISOString().split('T')[0];
        const { data: todayRecords } = await client
          .from('employee_machines')
          .select('id, employee_id')
          .eq('machine_id', machineId)
          .gte('start_time', `${today} 00:00:00`)
          .lte('start_time', `${today} 23:59:59`)
          .order('start_time', { ascending: false })
          .limit(1);
        
        if (todayRecords && todayRecords.length > 0) {
          targetRecordId = todayRecords[0].id;
          targetEmployeeId = todayRecords[0].employee_id;
          await client
            .from('employee_machines')
            .update(employeeMachineUpdateData)
            .eq('id', targetRecordId);
          console.log(`更新当天已结束的上机记录: machine_id=${machineId}, record_id=${targetRecordId}`);
        }
      }
      
      // 当更新了 output_quantity 时，清除该员工在该机器上当天其他记录的 output_quantity
      // 确保同一个员工在同一天同一台机器上，只有一条记录有当班产量
      if (data.output_quantity !== undefined && targetRecordId && targetEmployeeId) {
        const today = new Date().toISOString().split('T')[0];
        const { data: otherRecords } = await client
          .from('employee_machines')
          .select('id')
          .eq('machine_id', machineId)
          .eq('employee_id', targetEmployeeId)
          .gte('start_time', `${today} 00:00:00`)
          .lte('start_time', `${today} 23:59:59`)
          .neq('id', targetRecordId);
        
        if (otherRecords && otherRecords.length > 0) {
          const otherIds = otherRecords.map(r => r.id);
          await client
            .from('employee_machines')
            .update({ output_quantity: 0 })
            .in('id', otherIds);
          console.log(`清除其他记录的当班产量: machine_id=${machineId}, employee_id=${targetEmployeeId}, cleared_count=${otherIds.length}`);
        }
      }
    }

    // 同步更新订单工序信息
    if (data.process_id) {
      const processUpdateData: any = {
        status: 'producing',
        machine_id: machineId,
        employee_id: data.updated_by || null,
        updated_at: new Date().toISOString()
      };
      
      if (data.output_quantity !== undefined) {
        processUpdateData.output_quantity = data.output_quantity;
      }
      if (data.cavity_count !== undefined) {
        processUpdateData.cavity_count = data.cavity_count;
      }
      
      await client
        .from('order_processes')
        .update(processUpdateData)
        .eq('id', data.process_id);
      
      // 更新订单完成数量
      if (data.order_id) {
        const { data: allProcesses } = await client
          .from('order_processes')
          .select('output_quantity')
          .eq('order_id', data.order_id);
        
        if (allProcesses && allProcesses.length > 0) {
          const minOutput = Math.min(...allProcesses.map(p => p.output_quantity || 0));
          await client
            .from('orders')
            .update({ completed_quantity: minOutput, updated_at: new Date().toISOString() })
            .eq('id', data.order_id);
        }
      }
    }

    // 发送企业微信机器人通知给管理员
    try {
      const client = getSupabaseClient();
      const { data: notificationConfig } = await client
        .from('notification_settings')
        .select('webhook_url')
        .eq('id', 1)
        .single();

      if (notificationConfig?.webhook_url) {
        // 获取机器信息（包括状态）
        const { data: machineInfo } = await client
          .from('cnc_machines')
          .select('machine_no, name, machine_status')
          .eq('id', machineId)
          .single();

        // 获取提交人信息（从 employees 表查询）
        const updatedBy = data.updated_by;
        const { data: submitterData } = await client
          .from('employees')
          .select('name, employee_no')
          .eq('id', updatedBy)
          .single();

        const submitterName = submitterData?.name || `员工${updatedBy}`;
        const submitterNo = submitterData?.employee_no || '';

        // 获取操作员信息（从 employee_machines 表查询当前机器的操作员）
        const { data: operatorRecords } = await client
          .from('employee_machines')
          .select('employee_id')
          .eq('machine_id', machineId)
          .is('end_time', null)
          .order('start_time', { ascending: false })
          .limit(1);

        let operatorName = '未知';
        let operatorNo = '';
        if (operatorRecords && operatorRecords.length > 0 && operatorRecords[0].employee_id) {
          const { data: operatorData } = await client
            .from('employees')
            .select('name, employee_no')
            .eq('id', operatorRecords[0].employee_id)
            .single();
          if (operatorData) {
            operatorName = operatorData.name || '未知';
            operatorNo = operatorData.employee_no || '';
          }
        }

        // 获取料号和工序
        const partNumber = data.part_number || '';
        const processName = data.process_name || '';

        // 获取北京时间当前时间
        const now = new Date();
        const beijingTimeStr = now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
        const beijingHour = parseInt(beijingTimeStr.split(' ')[1].split(':')[0]);
        
        // 判断当前班次：8:00-20:00为白班，20:00-8:00为夜班
        const isDayShift = beijingHour >= 8 && beijingHour < 20;
        const shiftName = isDayShift ? '白班' : '夜班';
        
        // 计算北京时间的班次开始和结束时间
        const beijingDate = beijingTimeStr.split(' ')[0]; // YYYY-MM-DD
        let shiftStart: Date;
        let shiftEnd: Date;
        
        if (isDayShift) {
          // 白班：当天8:00 - 当天20:00
          shiftStart = new Date(`${beijingDate}T08:00:00+08:00`);
          shiftEnd = new Date(`${beijingDate}T20:00:00+08:00`);
        } else {
          // 夜班：需要判断是前一天20:00还是当天20:00
          if (beijingHour >= 20) {
            // 当天20:00 - 次日8:00
            const nextDate = new Date(new Date(`${beijingDate}T00:00:00+08:00`).getTime() + 86400000);
            const nextDateStr = nextDate.toISOString().split('T')[0];
            shiftStart = new Date(`${beijingDate}T20:00:00+08:00`);
            shiftEnd = new Date(`${nextDateStr}T08:00:00+08:00`);
          } else {
            // 前一天20:00 - 当天8:00
            const prevDate = new Date(new Date(`${beijingDate}T00:00:00+08:00`).getTime() - 86400000);
            const prevDateStr = prevDate.toISOString().split('T')[0];
            shiftStart = new Date(`${prevDateStr}T20:00:00+08:00`);
            shiftEnd = new Date(`${beijingDate}T08:00:00+08:00`);
          }
        }
        
        // 查询当前机器在当前班次的所有生产记录
        const { data: shiftRecords } = await client
          .from('employee_machines')
          .select(`
            id,
            start_time,
            end_time,
            output_quantity,
            setup_time,
            production_time,
            cavity_count,
            part_number,
            process_name
          `)
          .eq('machine_id', machineId)
          .gte('start_time', shiftStart.toISOString())
          .lt('start_time', shiftEnd.toISOString())
          .order('start_time', { ascending: true });
        
        // 计算班次累计数据
        let totalSetupTimeSeconds = 0; // 装夹时间总和（秒）
        let totalProductionTimeSeconds = 0; // 生产时间总和（秒）
        let totalOutputQuantity = 0; // 当班产量总和
        let totalSetupHours = 0; // 装夹时间和（小时）
        let totalProductionHours = 0; // 生产时间和（小时）
        
        (shiftRecords || []).forEach((record: any) => {
          const setupTime = record.setup_time ? parseFloat(record.setup_time) : 0;
          const productionTime = record.production_time ? parseFloat(record.production_time) : 0;
          const outputQty = record.output_quantity || 0;
          
          totalSetupTimeSeconds += setupTime;
          totalProductionTimeSeconds += productionTime;
          totalOutputQuantity += outputQty;
          
          // 装夹时间和 = 装夹时间（秒）× 当班产量 / 3600
          totalSetupHours += (setupTime * outputQty) / 3600;
          // 生产时间和 = 生产时间（秒）× 当班产量 / 3600
          totalProductionHours += (productionTime * outputQty) / 3600;
        });
        
        // 获取当前提交的装夹时间和生产时间（秒）
        const setupTimeSeconds = data.setup_time ? parseFloat(data.setup_time as any) : 0;
        const productionTimeSeconds = data.production_time ? parseFloat(data.production_time as any) : 0;
        const cavityCount = data.cavity_count;
        const outputQuantity = data.output_quantity || 0;

        const messageContent = `##  生产信息提交通知\n\n` +
          `**提交时间**: ${beijingTimeStr}\n\n` +
          `**当前班次**: ${shiftName}\n\n` +
          `**提交人**: ${submitterName} (${submitterNo})\n\n` +
          `**机台号**: ${machineInfo?.machine_no || '未知'}\n\n` +
          `**机器状态**: ${machineInfo?.machine_status || '未知'}\n\n` +
          `**操作员**: ${operatorName} (${operatorNo})\n\n` +
          `**料号**: ${partNumber || '无'}\n\n` +
          `**工序**: ${processName || '无'}\n\n` +
          `**一模出**: ${cavityCount || 0}\n\n` +
          `**本次装夹时间**: ${setupTimeSeconds} 秒\n\n` +
          `**本次产量**: ${outputQuantity}\n\n` +
          `**本次生产时间**: ${productionTimeSeconds} 秒\n\n` +
          `---\n\n` +
          `**【班次累计统计】**\n\n` +
          `**当班总产量**: ${totalOutputQuantity}\n\n` +
          `**装夹时间总和**: ${totalSetupTimeSeconds} 秒\n\n` +
          `**装夹时间和**: ${totalSetupHours.toFixed(2)} 小时\n\n` +
          `**生产时间总和**: ${totalProductionTimeSeconds} 秒\n\n` +
          `**生产时间和**: ${totalProductionHours.toFixed(2)} 小时\n\n` +
          `---\n\n` +
          `> 请及时查看生产进度`;

        await this.notificationService.sendWechatNotification(notificationConfig.webhook_url, messageContent);
      }
    } catch (notifyError) {
      console.error('发送通知失败:', notifyError);
    }

    return {
      code: 200,
      msg: '生产信息保存成功',
      data: result
    };
  }

  // 更新工序进度和订单完成数量的辅助方法
  private async updateProcessOutput(processIds: number[], outputQuantity: number, machineId?: number, orderId?: number, updatedBy?: number) {
    const client = getSupabaseClient();
    
    if (processIds.length > 0) {
      for (const processId of processIds) {
        const { data: processData } = await client
          .from('order_processes')
          .select('output_quantity')
          .eq('id', processId)
          .single();

        const currentOutput = processData?.output_quantity || 0;
        const newOutput = currentOutput + outputQuantity;

        await client
          .from('order_processes')
          .update({
            output_quantity: newOutput,
            status: 'producing',
            machine_id: machineId,
            employee_id: updatedBy || null,
            start_time: new Date().toISOString()
          })
          .eq('id', processId);
      }

      if (orderId) {
        // 重新计算订单完成数量
        const { data: allProcesses } = await client
          .from('order_processes')
          .select('output_quantity')
          .eq('order_id', orderId);

        if (allProcesses && allProcesses.length > 0) {
          const minOutput = Math.min(...allProcesses.map(p => p.output_quantity || 0));
          await client
            .from('orders')
            .update({ completed_quantity: minOutput })
            .eq('id', orderId);
        }
      }
    }
  }

  // 强制重置所有机台状态
  async resetAllMachines() {
    const client = getSupabaseClient();
    
    // 1. 结束所有active状态的employee_machines记录
    const { data: activeRecords, error: queryError } = await client
      .from('employee_machines')
      .select('id, machine_id')
      .eq('status', 'active')
      .filter('end_time', 'is', null);
    
    if (queryError) {
      console.error('[resetAllMachines] 查询活跃记录失败:', queryError);
    }
    
    let endedCount = 0;
    if (activeRecords && activeRecords.length > 0) {
      const { error: updateError } = await client
        .from('employee_machines')
        .update({
          status: 'ended',
          end_time: new Date().toISOString()
        })
        .in('id', activeRecords.map(r => r.id));
      
      if (updateError) {
        console.error('[resetAllMachines] 更新操作记录失败:', updateError);
      } else {
        endedCount = activeRecords.length;
      }
    }
    
    // 2. 将所有机器状态设置为idle
    const { error: machineError, count: machineCount } = await client
      .from('cnc_machines')
      .update({ status: 'idle' })
      .eq('is_active', true);
    
    if (machineError) {
      throw new Error(`重置机器状态失败: ${machineError.message}`);
    }
    
    console.log(`[resetAllMachines] 完成: 结束${endedCount}条操作记录, 重置${machineCount || 40}台机器`);
    
    return {
      code: 200,
      msg: '重置成功',
      data: {
        endedRecords: endedCount,
        resetMachines: machineCount || 40
      }
    };
  }

  // 强制重置单台机器状态
  async resetMachine(machineId: number) {
    const client = getSupabaseClient();
    
    // 1. 查询机器信息
    const { data: machine, error: machineError } = await client
      .from('cnc_machines')
      .select('id, machine_no, name, status')
      .eq('id', machineId)
      .single();
    
    if (machineError || !machine) {
      throw new NotFoundException(`机器ID ${machineId} 不存在`);
    }
    
    // 2. 结束该机器所有active状态的employee_machines记录
    const { data: activeRecords, error: queryError } = await client
      .from('employee_machines')
      .select('id, employee_id')
      .eq('machine_id', machineId)
      .eq('status', 'active')
      .filter('end_time', 'is', null);
    
    if (queryError) {
      console.error('[resetMachine] 查询活跃记录失败:', queryError);
    }
    
    let endedCount = 0;
    if (activeRecords && activeRecords.length > 0) {
      const { error: updateError } = await client
        .from('employee_machines')
        .update({
          status: 'ended',
          end_time: new Date().toISOString()
        })
        .in('id', activeRecords.map(r => r.id));
      
      if (updateError) {
        console.error('[resetMachine] 更新操作记录失败:', updateError);
      } else {
        endedCount = activeRecords.length;
      }
    }
    
    // 3. 将该机器状态设置为idle
    const { error: statusError } = await client
      .from('cnc_machines')
      .update({ status: 'idle' })
      .eq('id', machineId);
    
    if (statusError) {
      throw new Error(`重置机器状态失败: ${statusError.message}`);
    }
    
    console.log(`[resetMachine] ${machine.machine_no} 重置完成: 结束${endedCount}条操作记录`);
    
    return {
      code: 200,
      msg: `${machine.machine_no} 重置成功`,
      data: {
        machine_no: machine.machine_no,
        previous_status: machine.status,
        endedRecords: endedCount
      }
    };
  }
}
