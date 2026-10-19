import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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

    // 3. 获取当前正在操作机器的员工（从employee_machines表）
    const { data: activeOperations, error: opError } = await client
      .from('employee_machines')
      .select('id, machine_id, employee_id, start_time, end_time')
      .eq('status', 'active')
      .is('end_time', null);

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
            processId: info.process_id,
            setupPerson: info.setup_person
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
    setup_person?: string;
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
    if (data.setup_person !== undefined) updateData.setup_person = data.setup_person;
    if (data.updated_by !== undefined) updateData.updated_by = data.updated_by;
    
    const { data: result, error } = await client
      .from('machine_production_info')
      .upsert(updateData, { onConflict: 'machine_id' })
      .select()
      .single();

    if (error) {
      throw new Error(`保存生产信息失败: ${error.message}`);
    }

    // 同步更新当前操作员的 employee_machines 记录
    // 核心逻辑：只有当前操作员本人填写生产信息时，才同步到其上机会话记录
    // 换班场景：如果填写人不是当前操作员，数据只保存到 machine_production_info，不影响他人的上机记录
    const employeeMachineUpdateData: any = {
      production_info_saved_at: savedAt
    };
    if (data.part_number !== undefined) employeeMachineUpdateData.part_number = data.part_number;
    if (data.process_name !== undefined) employeeMachineUpdateData.process_name = data.process_name;
    if (data.cavity_count !== undefined) employeeMachineUpdateData.cavity_count = data.cavity_count;
    if (data.setup_time !== undefined) employeeMachineUpdateData.setup_time = data.setup_time;
    if (data.output_quantity !== undefined) employeeMachineUpdateData.output_quantity = data.output_quantity;
    if (data.production_time !== undefined) employeeMachineUpdateData.production_time = data.production_time;
    if (data.setup_person !== undefined) employeeMachineUpdateData.setup_person = data.setup_person;
    if (data.updated_by !== undefined) employeeMachineUpdateData.updated_by = data.updated_by;

    if (Object.keys(employeeMachineUpdateData).length > 0) {
      // 获取当前机器状态
      const { data: machineData } = await client
        .from('cnc_machines')
        .select('machine_status')
        .eq('id', machineId)
        .single();
      
      if (machineData?.machine_status) {
        employeeMachineUpdateData.machine_status = machineData.machine_status;
      }
      
      // 定位该员工在该机器上的最新上机记录（含活跃或已结束），写入本次生产信息
      // 支持多次上机下机：每次填写对应一条独立的上机记录，各自保留产量供报表统计
      const saverId = data.updated_by;
      
      let targetRecordId: number | null = null;
      let targetEmployeeId: number | null = null;
      
      // 1. 优先查找该员工在该机器上“当前活跃”的上机记录（end_time 为 null）
      const { data: activeRecords } = await client
        .from('employee_machines')
        .select('id, employee_id')
        .eq('machine_id', machineId)
        .is('end_time', null)
        .order('start_time', { ascending: false })
        .limit(1);
      
      if (activeRecords && activeRecords.length > 0) {
        const activeOperatorId = activeRecords[0].employee_id;
        if (saverId && activeOperatorId && saverId === activeOperatorId) {
          // 填写人就是当前操作员 → 同步到其上机记录
          targetRecordId = activeRecords[0].id;
          targetEmployeeId = activeRecords[0].employee_id;
        }
        // 填写人不是当前活跃操作员：不污染他人记录，下方按“填写人自己的记录”兜底
      }
      
      // 2. 若未命中活跃记录，查找该员工在该机器上“当天最新”的上机记录
      //    （员工下机后再次上机，形成新的独立记录，每次填写保存到最新一条）
      if (!targetRecordId && saverId) {
        const today = new Date().toISOString().split('T')[0];
        const { data: latestRecords } = await client
          .from('employee_machines')
          .select('id, employee_id')
          .eq('machine_id', machineId)
          .eq('employee_id', saverId)
          .gte('start_time', `${today} 00:00:00`)
          .order('start_time', { ascending: false })
          .limit(1);
        
        if (latestRecords && latestRecords.length > 0) {
          targetRecordId = latestRecords[0].id;
          targetEmployeeId = latestRecords[0].employee_id;
        }
      }
      
      // 3. 若仍无记录，按“该机器当天最新记录”兜底（无员工纬度时）
      if (!targetRecordId) {
        const today = new Date().toISOString().split('T')[0];
        const { data: fallbackRecords } = await client
          .from('employee_machines')
          .select('id, employee_id')
          .eq('machine_id', machineId)
          .gte('start_time', `${today} 00:00:00`)
          .order('start_time', { ascending: false })
          .limit(1);
        
        if (fallbackRecords && fallbackRecords.length > 0) {
          targetRecordId = fallbackRecords[0].id;
          targetEmployeeId = fallbackRecords[0].employee_id;
        }
      }
      
      if (targetRecordId) {
        await client
          .from('employee_machines')
          .update(employeeMachineUpdateData)
          .eq('id', targetRecordId);
      } else if (data.part_number && String(data.part_number).trim()) {
        // 时序兜底：操作员先在排程页填写并保存生产信息、之后才上机（保存时当天尚无上机记录），
        // 三级查找均落空会导致生产信息永远无法进入物料台账。
        // 此时为该填写人/机器补建一条当天的生产记录，确保物料台账按 start_time 当天可统计到。
        const beijingNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
        const dateStr = beijingNow.toISOString().split('T')[0];
        const { error: createEmError } = await client
          .from('employee_machines')
          .insert({
            employee_id: saverId || null,
            machine_id: machineId,
            date: dateStr,
            start_time: savedAt,
            // 标记为已结束的生产填报记录，end_time=保存时间，避免被上机逻辑误判为“机器已有操作员在机”
            end_time: savedAt,
            status: 'ended',
            machine_status: employeeMachineUpdateData.machine_status || '开机',
            order_id: data.order_id ?? null,
            order_no: data.order_no ?? null,
            part_number: data.part_number,
            process_name: data.process_name ?? null,
            cavity_count: data.cavity_count ?? null,
            setup_time: data.setup_time ?? null,
            output_quantity: data.output_quantity ?? 0,
            production_time: data.production_time ?? null,
            setup_person: data.setup_person ?? null,
            updated_by: data.updated_by ?? null,
            production_info_saved_at: savedAt
          });
        if (createEmError) {
          console.error('补建生产记录失败:', createEmError.message);
        }
      }
      
      // 注意：不再清除该员工该机器当天其他记录的产量
      // 员工多次上机下机的每次填写都应独立保留产量，由报表按机器聚合累加
    }

    // 同步更新订单工序信息
    // 工序选择为多选（process_ids），前端兼容字段 process_id 为第一个工序 ID。
    // 统一采用“累加”口径：每次提交的产量累加到对应工序的已完成数量（output_quantity），避免覆盖/翻倍。
    if (data.process_ids && data.process_ids.length > 0) {
      await this.updateProcessOutput(
        data.process_ids,
        data.output_quantity || 0,
        machineId,
        data.order_id,
        data.updated_by
      );
      // 多选时也尝试更新腔数（对每个选中工序，仅当 cavity_count 提供时回填设计腔数）
      if (data.cavity_count !== undefined) {
        for (const pid of data.process_ids) {
          await client
            .from('order_processes')
            .update({ cavity_count: data.cavity_count, updated_at: new Date().toISOString() })
            .eq('id', pid);
        }
      }
    } else if (data.process_id) {
      // 兼容旧接口：仅有单选 process_id 时，同样累加（原有直接覆盖行为已弃用，避免重复提交翻倍/回退）
      const { data: singleProcess } = await client
        .from('order_processes')
        .select('output_quantity')
        .eq('id', data.process_id)
        .single();
      const newSingleOutput = (singleProcess?.output_quantity || 0) + (data.output_quantity || 0);
      await client
        .from('order_processes')
        .update({
          output_quantity: newSingleOutput,
          status: 'producing',
          machine_id: machineId,
          employee_id: data.updated_by || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', data.process_id);
      if (data.process_id && data.order_id) {
        await this.recalcOrderCompletedQuantity(data.order_id);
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
          .select('employee_id, start_time')
          .eq('machine_id', machineId)
          .is('end_time', null)
          .order('start_time', { ascending: false })
          .limit(1);

        let operatorName = '未知';
        let operatorNo = '';
        let scanDuration = '';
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
          // 计算扫码时长（从上机开始到当前提交时间）
          if (operatorRecords[0].start_time) {
            const scanStart = new Date(operatorRecords[0].start_time);
            const now = new Date();
            const diffMs = now.getTime() - scanStart.getTime();
            const diffMinutes = Math.floor(diffMs / 60000);
            const diffHours = Math.floor(diffMinutes / 60);
            const remainMinutes = diffMinutes % 60;
            if (diffHours > 0) {
              scanDuration = `${diffHours}小时${remainMinutes}分钟`;
            } else {
              scanDuration = `${remainMinutes}分钟`;
            }
          }
        }

        // 获取料号和工序
        const partNumber = data.part_number || '';
        const processName = data.process_name || '';
        // 调机员
        const setupPerson = data.setup_person || '';

        // 计算装夹时间和生产时间
        const setupTime = data.setup_time;
        const outputQuantity = data.output_quantity;
        const productionTime = data.production_time; // 生产时间（秒）
        const cavityCount = data.cavity_count;
        
        // 装夹时间（秒）
        const setupTimeSeconds = setupTime ? parseFloat(setupTime as any) : 0;
        
        // 生产时间（秒）
        const productionTimeSeconds = productionTime ? parseFloat(productionTime as any) : 0;

        // 获取操作员ID（用于查询时间总和）
        const operatorId = operatorRecords && operatorRecords.length > 0 ? operatorRecords[0].employee_id : null;

        // 计算装夹时间和（小时）= 装夹时间（秒）× 当班产量 / 3600
        const outputQty = outputQuantity || 0;
        const totalSetupHours = outputQty > 0 
          ? ((setupTimeSeconds * outputQty) / 3600).toFixed(2)
          : '0';

        // 计算生产时间和（小时）= 生产时间（秒）× 当班产量 / 3600
        const totalProductionHours = outputQty > 0
          ? ((productionTimeSeconds * outputQty) / 3600).toFixed(2)
          : '0';
        
        // 获取北京时间
        const beijingTime = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });

        const messageContent = `## 📋 生产信息提交通知\n\n` +
          `**机台号**: ${machineInfo?.machine_no || '未知'}\n\n` +
          `**调机员**: ${setupPerson || '无'}\n\n` +
          `**操作员**: ${operatorName} (${operatorNo})\n\n` +
          `**料号**: ${partNumber || '无'}\n\n` +
          `**装夹时间和**: ${totalSetupHours} 小时\n\n` +
          `**当班产量**: ${outputQuantity || 0}\n\n` +
          `**扫码时长**: ${scanDuration || '未知'}\n\n` +
          `**提交时间**: ${beijingTime}\n\n` +
          `**提交人**: ${submitterName} (${submitterNo})\n\n` +
          `**机器状态**: ${machineInfo?.machine_status || '未知'}\n\n` +
          `**工序**: ${processName || '无'}\n\n` +
          `**一模出**: ${cavityCount || 0}\n\n` +
          `**装夹时间**: ${setupTimeSeconds} 秒\n\n` +
          `**生产时间**: ${productionTimeSeconds} 秒\n\n` +
          `**生产时间和**: ${totalProductionHours} 小时\n\n` +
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
        await this.recalcOrderCompletedQuantity(orderId);
      }
    }
  }

  // 重新计算订单完成数量 = 各工序已完成数量（output_quantity）的最小值（瓶颈工序）
  private async recalcOrderCompletedQuantity(orderId: number) {
    const client = getSupabaseClient();
    const { data: allProcesses } = await client
      .from('order_processes')
      .select('output_quantity')
      .eq('order_id', orderId);

    if (allProcesses && allProcesses.length > 0) {
      const minOutput = Math.min(...allProcesses.map(p => p.output_quantity || 0));
      await client
        .from('orders')
        .update({ completed_quantity: minOutput, updated_at: new Date().toISOString() })
        .eq('id', orderId);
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
    
    
    return {
      code: 200,
      msg: '重置成功',
      data: {
        endedRecords: endedCount,
        resetMachines: machineCount || 40
      }
    };
  }

  // 管理员直接上机（为指定机器分配操作员）
  async assignOperator(machineId: number, employeeId: number, adminId: number, skipEndPrevious: boolean = false) {
    const client = getSupabaseClient();
    
    // 1. 验证机器存在
    const { data: machine, error: machineError } = await client
      .from('cnc_machines')
      .select('id, machine_no, name')
      .eq('id', machineId)
      .single();
    
    if (machineError || !machine) {
      throw new NotFoundException(`机器ID ${machineId} 不存在`);
    }
    
    // 2. 验证员工存在
    const { data: employee, error: employeeError } = await client
      .from('employees')
      .select('id, name, employee_no')
      .eq('id', employeeId)
      .single();
    
    if (employeeError || !employee) {
      throw new NotFoundException(`员工ID ${employeeId} 不存在`);
    }
    
    // 3. 检查员工今日是否已上班打卡，未打卡则无法上机
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    let autoClockIn = false;
    
    const { data: activeAttendance } = await client
      .from('attendance_records')
      .select('id')
      .eq('employee_id', employeeId)
      .eq('date', dateStr)
      .is('clock_out_time', null)
      .single();
    
    if (!activeAttendance) {
      throw new BadRequestException('员工今日未上班打卡，无法上机，请先让员工打卡');
    }
    
    // 4. 检查该员工是否已在其他机器上机（同一时间只能在一台机器上，批量模式跳过）
    if (!skipEndPrevious) {
      const { data: existingActive } = await client
        .from('employee_machines')
        .select('id, machine_id')
        .eq('employee_id', employeeId)
        .is('end_time', null)
        .eq('status', 'active')
        .single();
      
      if (existingActive) {
        // 先结束之前的上机记录
        await client
          .from('employee_machines')
          .update({
            status: 'ended',
            end_time: new Date().toISOString()
          })
          .eq('id', existingActive.id);
      }
    }
    
    // 5. 检查该机器是否已有操作员（如果有，先结束）
    const { data: existingOperator } = await client
      .from('employee_machines')
      .select('id, employee_id')
      .eq('machine_id', machineId)
      .is('end_time', null)
      .eq('status', 'active')
      .single();
    
    if (existingOperator) {
      // 结束之前的操作员记录
      await client
        .from('employee_machines')
        .update({
          status: 'ended',
          end_time: new Date().toISOString()
        })
        .eq('id', existingOperator.id);
    }
    
    // 6. 创建新的上机记录（与扫码上机保持一致，写入 machine_status）
    const { data: newRecord, error: insertError } = await client
      .from('employee_machines')
      .insert({
        employee_id: employeeId,
        machine_id: machineId,
        date: dateStr,
        start_time: now.toISOString(),
        status: 'active',
        machine_status: '开机'
      })
      .select()
      .single();
    
    if (insertError) {
      throw new Error(`上机失败: ${insertError.message}`);
    }
    
    // 7. 更新机器状态为运行中，机器状态为开机（与扫码上机保持一致）
    await client
      .from('cnc_machines')
      .update({ status: 'running', machine_status: '开机' })
      .eq('id', machineId);
    
    return {
      code: 200,
      msg: '上机成功',
      data: {
        record: newRecord,
        machine: machine,
        employee: employee,
        auto_clock_in: false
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
