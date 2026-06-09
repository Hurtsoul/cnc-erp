import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class MachineService {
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

    // 2. 获取当前正在操作的机器（employee_machines中状态为active的记录）
    const { data: activeOperations, error: opError } = await client
      .from('employee_machines')
      .select('id, machine_id, employee_id, start_time, part_number, process_name, cavity_count, setup_time, output_quantity, production_time, order_id, order_no, end_time')
      .eq('status', 'active');

    // 过滤end_time为null或空字符串的记录
    const filteredOperations = activeOperations?.filter(op => 
      op.end_time === null || op.end_time === undefined || op.end_time === '' || op.end_time === 'null'
    ) || [];

    console.log('查询activeOperations:', { 
      total: activeOperations?.length, 
      filtered: filteredOperations.length,
      error: opError?.message,
      sample: filteredOperations[0]
    });

    if (opError) {
      console.error('查询操作记录失败:', opError);
    }

    // 3. 获取相关员工信息
    const employeeIds = filteredOperations?.map(op => op.employee_id).filter(Boolean) || [];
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

    // 4. 构建机器状态映射
    const machineOperatorMap = new Map();
    if (filteredOperations) {
      for (const op of filteredOperations) {
        if (op.machine_id) {
          const emp = op.employee_id ? employeesMap.get(op.employee_id) : null;
          machineOperatorMap.set(op.machine_id, {
            recordId: op.id,
            employeeId: op.employee_id,
            employeeName: emp?.name || null,
            employeeNo: emp?.employee_no || null,
            startTime: op.start_time,
            partNumber: op.part_number,
            processName: op.process_name,
            cavityCount: op.cavity_count,
            setupTime: op.setup_time,
            outputQuantity: op.output_quantity,
            productionTime: op.production_time,
            orderId: op.order_id,
            orderNo: op.order_no
          });
        }
      }
    }

    console.log('machineOperatorMap内容:', Array.from(machineOperatorMap.entries()).slice(0, 3));

    // 5. 组装返回数据
    const result = machines.map((machine: any) => {
      const operator = machineOperatorMap.get(machine.id);
      return {
        ...machine,
        currentOperator: operator || null,
        isRunning: !!(operator && operator.employeeId)  // 有员工才算运行中
      };
    });

    return {
      code: 200,
      msg: 'success',
      data: result,
      summary: {
        total: machines.length,
        running: machineOperatorMap.size,
        idle: machines.length - machineOperatorMap.size
      }
    };
  }

  // 更新机器生产信息（无需员工关联）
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
    process_ids?: number[]; // 多选工序ID列表
    updated_by?: number;
  }) {
    const client = getSupabaseClient();
    
    // 查找该机器最近的记录（不限制状态，用于继承生产信息）
    const { data: recentRecords, error: queryError } = await client
      .from('employee_machines')
      .select('*')
      .eq('machine_id', machineId)
      .order('created_at', { ascending: false })
      .limit(1);

    if (queryError) {
      throw new Error(`查询记录失败: ${queryError.message}`);
    }

    // 查找当前活跃记录（有employee_id的正在操作的记录）
    // 先查询status=active的记录，然后在代码中过滤end_time
    const { data: activeRecordsRaw, error: activeError } = await client
      .from('employee_machines')
      .select('*')
      .eq('machine_id', machineId)
      .eq('status', 'active');

    if (activeError) {
      throw new Error(`查询活跃记录失败: ${activeError.message}`);
    }

    // 在代码中过滤end_time为null或空的记录
    const activeRecords = (activeRecordsRaw || []).filter((r: any) => 
      r.end_time === null || r.end_time === '' || r.end_time === undefined
    );

    // 确定要更新的记录：优先活跃记录，否则最近的记录
    let targetRecord: any = null;
    if (activeRecords && activeRecords.length > 0) {
      // 有活跃记录，更新它
      targetRecord = activeRecords[0];
    } else if (recentRecords && recentRecords.length > 0) {
      // 没有活跃记录，使用最近的记录并更新状态为active（作为纯生产信息记录）
      targetRecord = recentRecords[0];
    }

    let recordId: number;

    if (targetRecord) {
      // 更新现有记录，保留未修改字段的原值，并确保状态正确
      const updateData: Record<string, unknown> = {
        status: 'active', // 保持活跃状态
        end_time: null // 清空结束时间，确保可以作为当前记录
      };
      // 只更新传入了值的字段，未传入的字段保留原值
      if (data.part_number !== undefined) updateData.part_number = data.part_number;
      else if (targetRecord.part_number) updateData.part_number = targetRecord.part_number; // 保留原值
      if (data.process_name !== undefined) updateData.process_name = data.process_name;
      else if (targetRecord.process_name) updateData.process_name = targetRecord.process_name;
      if (data.cavity_count !== undefined) updateData.cavity_count = data.cavity_count;
      else if (targetRecord.cavity_count) updateData.cavity_count = targetRecord.cavity_count;
      if (data.setup_time !== undefined) updateData.setup_time = data.setup_time;
      else if (targetRecord.setup_time) updateData.setup_time = targetRecord.setup_time;
      if (data.output_quantity !== undefined) updateData.output_quantity = data.output_quantity;
      else if (targetRecord.output_quantity) updateData.output_quantity = targetRecord.output_quantity;
      if (data.production_time !== undefined) updateData.production_time = data.production_time;
      else if (targetRecord.production_time) updateData.production_time = targetRecord.production_time;
      if (data.order_id !== undefined) updateData.order_id = data.order_id;
      else if (targetRecord.order_id) updateData.order_id = targetRecord.order_id;
      if (data.order_no !== undefined) updateData.order_no = data.order_no;
      else if (targetRecord.order_no) updateData.order_no = targetRecord.order_no;
      if (data.process_id !== undefined) updateData.process_id = data.process_id;
      else if (targetRecord.process_id) updateData.process_id = targetRecord.process_id;
      if (data.process_ids !== undefined) updateData.process_ids = data.process_ids;
      else if (targetRecord.process_ids) updateData.process_ids = targetRecord.process_ids;
      if (data.updated_by !== undefined) updateData.updated_by = data.updated_by;

      const { error: updateError } = await client
        .from('employee_machines')
        .update(updateData)
        .eq('id', targetRecord.id);

      if (updateError) {
        throw new Error(`更新失败: ${updateError.message}`);
      }

      recordId = targetRecord.id;
    } else {
      // 创建新的记录（无员工关联）
      const newRecord = {
        machine_id: machineId,
        employee_id: null,
        date: new Date().toISOString().split('T')[0],
        start_time: new Date().toISOString(),
        status: 'active',
        part_number: data.part_number || null,
        process_name: data.process_name || null,
        cavity_count: data.cavity_count || 1,
        setup_time: data.setup_time || 0,
        output_quantity: data.output_quantity || 0,
        production_time: data.production_time || 0,
        order_id: data.order_id || null,
        order_no: data.order_no || null,
        process_id: data.process_id || null,
        process_ids: data.process_ids || null // 多选工序ID列表
      };

      const { data: result, error: insertError } = await client
        .from('employee_machines')
        .insert(newRecord)
        .select()
        .single();

      if (insertError) {
        throw new Error(`创建失败: ${insertError.message}`);
      }

      recordId = result.id;
    }

    // 更新工序进度和订单完成数量
    // 支持多选工序：将产量更新到所有选中的工序
    const processIdsToUpdate = data.process_ids || (data.process_id ? [data.process_id] : []);
    
    if (processIdsToUpdate.length > 0) {
      // 有工序ID时，更新工序进度
      for (const processId of processIdsToUpdate) {
        const { data: processData } = await client
          .from('order_processes')
          .select('output_quantity')
          .eq('id', processId)
          .single();

        const currentOutput = processData?.output_quantity || 0;
        const newOutput = currentOutput + (parseInt(String(data.output_quantity || 0)));

        await client
          .from('order_processes')
          .update({
            output_quantity: newOutput,
            status: 'producing',
            machine_id: machineId,
            employee_id: data.updated_by || null,
            start_time: new Date().toISOString()
          })
          .eq('id', processId);
      }

      // 重新计算订单完成数量：取所有工序产量的最小值（瓶颈工序）
      const { data: allProcesses } = await client
        .from('order_processes')
        .select('output_quantity, status')
        .eq('order_id', data.order_id);

      if (allProcesses && allProcesses.length > 0) {
        // 计算所有工序的最小产量
        const minOutput = Math.min(...allProcesses.map(p => p.output_quantity || 0));
        
        // 检查是否所有工序都已完成（达到订单数量）
        const { data: orderData } = await client
          .from('orders')
          .select('quantity')
          .eq('id', data.order_id)
          .single();
        
        const orderQuantity = orderData?.quantity || 0;
        const allCompleted = allProcesses.every(p => (p.output_quantity || 0) >= orderQuantity);

        await client
          .from('orders')
          .update({ 
            completed_quantity: minOutput,
            status: allCompleted ? 'completed' : 'producing'
          })
          .eq('id', data.order_id);
      }

      // 保存订单进度记录
      if (data.order_id && data.output_quantity && parseInt(String(data.output_quantity)) > 0) {
        await client
          .from('order_progress')
          .insert({
            order_id: data.order_id,
            machine_id: machineId,
            employee_id: data.updated_by || null,
            part_number: data.part_number || null,
            process_name: data.process_name || null,
            output_quantity: parseInt(String(data.output_quantity)),
            cavity_count: data.cavity_count || 1,
            setup_time: data.setup_time || 0,
            start_time: new Date().toISOString(),
            status: 'active'
          });
      }
    } else if (data.order_id && data.output_quantity && parseInt(String(data.output_quantity)) > 0) {
      // 没有工序时，直接累加到订单
      const { data: orderData } = await client
        .from('orders')
        .select('completed_quantity')
        .eq('id', data.order_id)
        .single();

      const currentCompleted = orderData?.completed_quantity || 0;
      const newCompleted = currentCompleted + parseInt(String(data.output_quantity));

      await client
        .from('orders')
        .update({ 
          completed_quantity: newCompleted,
          status: newCompleted > 0 ? 'producing' : 'pending'
        })
        .eq('id', data.order_id);

      // 保存订单进度记录
      await client
        .from('order_progress')
        .insert({
          order_id: data.order_id,
          machine_id: machineId,
          employee_id: data.updated_by || null,
          part_number: data.part_number || null,
          process_name: data.process_name || null,
          output_quantity: parseInt(String(data.output_quantity)),
          cavity_count: data.cavity_count || 1,
          setup_time: data.setup_time || 0,
          start_time: new Date().toISOString(),
          status: 'active'
        });
    }

    return { 
      code: 200,
      msg: '生产信息已保存',
      data: { recordId }
    };
  }
}
