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

    // 2. 获取当前正在操作的机器（employee_machines中未结束且状态为active的记录）
    const { data: activeOperations, error: opError } = await client
      .from('employee_machines')
      .select('id, machine_id, employee_id, start_time, part_number, process_name, cavity_count, setup_time, output_quantity')
      .is('end_time', null)
      .eq('status', 'active');

    if (opError) {
      console.error('查询操作记录失败:', opError);
    }

    // 3. 获取相关员工信息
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

    // 4. 构建机器状态映射
    const machineOperatorMap = new Map();
    if (activeOperations) {
      for (const op of activeOperations) {
        if (op.machine_id && op.employee_id) {
          const emp = employeesMap.get(op.employee_id);
          machineOperatorMap.set(op.machine_id, {
            recordId: op.id,
            employeeId: op.employee_id,
            employeeName: emp?.name || '未知',
            employeeNo: emp?.employee_no || '-',
            startTime: op.start_time,
            partNumber: op.part_number,
            processName: op.process_name,
            cavityCount: op.cavity_count,
            setupTime: op.setup_time,
            outputQuantity: op.output_quantity
          });
        }
      }
    }

    // 5. 组装返回数据
    const result = machines.map((machine: any) => {
      const operator = machineOperatorMap.get(machine.id);
      return {
        ...machine,
        currentOperator: operator || null,
        isRunning: !!operator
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
}
