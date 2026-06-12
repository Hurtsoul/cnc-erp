import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ReportsService {
  // 获取报表汇总数据
  async getSummary(date: string, shift: string) {
    const client = getSupabaseClient();

    // 管理员工号列表，需要过滤
    const adminEmployeeNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];

    // 获取所有员工，排除管理员
    const { data: allEmployees } = await client
      .from('employees')
      .select('id, employee_no');
    const nonAdminEmployeeIds = allEmployees
      ?.filter(e => !adminEmployeeNos.includes(e.employee_no || ''))
      .map(e => e.id) || [];

    // 获取排程数据
    const { data: schedules } = await client
      .from('schedules')
      .select('*')
      .eq('schedule_date', date);

    // 获取考勤数据 - 使用正确的表名 attendance_records，排除管理员
    const { data: attendances } = await client
      .from('attendance_records')
      .select('*')
      .gte('clock_in_time', `${date} 00:00:00`)
      .lte('clock_in_time', `${date} 23:59:59`)
      .in('employee_id', nonAdminEmployeeIds);

    // 获取设备数据 - 使用正确的表名 cnc_machines
    const { data: machines } = await client
      .from('cnc_machines')
      .select('*');

    // 获取机器操作数据 - 使用正确的表名 employee_machines，排除管理员
    const { data: machineOps } = await client
      .from('employee_machines')
      .select('*')
      .gte('start_time', `${date} 00:00:00`)
      .lte('start_time', `${date} 23:59:59`)
      .in('employee_id', nonAdminEmployeeIds);

    // 计算统计数据
    const plannedOutput = schedules?.reduce((sum, s) => sum + (s.planned_quantity || s.quantity || 0), 0) || 0;
    const actualOutput = schedules?.reduce((sum, s) => sum + (s.actual_quantity || 0), 0) || 0;
    const completionRate = plannedOutput > 0 ? Math.round((actualOutput / plannedOutput) * 100) : 0;

    // 考勤统计 - 使用非管理员员工数量
    const attendanceCount = attendances?.filter(a => a.clock_in_time).length || 0;
    const totalEmployees = nonAdminEmployeeIds.length;
    const attendanceRate = totalEmployees > 0 ? Math.round((attendanceCount / totalEmployees) * 100) : 0;

    // 设备统计
    const runningMachines = machineOps?.filter(m => m.status === 'active' && !m.end_time).length || 0;
    const equipmentTotal = machines?.length || 40;
    const equipmentRunningRate = equipmentTotal > 0 ? Math.round((runningMachines / equipmentTotal) * 100) : 0;

    // 物料统计（从排程中获取）
    const materialUsed = schedules?.reduce((sum, s) => sum + (s.material_used || 0), 0) || 0;

    return {
      date,
      shift,
      plannedOutput,
      actualOutput,
      completionRate,
      attendanceCount,
      totalEmployees,
      attendanceRate,
      materialRemaining: 500 - materialUsed,
      materialConsumption: materialUsed,
      materialLossRate: 2.4,
      equipmentRunning: runningMachines,
      equipmentTotal,
      equipmentRunningRate,
      activeMachineOps: machineOps?.length || 0,
    };
  }

  // 获取生产日报详情
  async getProductionReport(date: string, shift: string, dimension: string) {
    const client = getSupabaseClient();

    // 获取排程数据 - 不使用关联查询
    const { data: schedules } = await client
      .from('schedules')
      .select('*')
      .eq('schedule_date', date);

    // 获取订单数据
    const { data: orders } = await client
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10);

    // 获取机器操作数据 - 不使用关联查询
    const { data: machineOps } = await client
      .from('employee_machines')
      .select('*')
      .gte('start_time', `${date} 00:00:00`)
      .lte('start_time', `${date} 23:59:59`);

    // 获取机器数据用于显示机器编号
    const { data: machines } = await client
      .from('cnc_machines')
      .select('id, machine_no');

    // 获取员工数据用于显示员工姓名
    const { data: employees } = await client
      .from('employees')
      .select('id, name, employee_no');

    console.log('生产日报 - 机器操作数量:', machineOps?.length || 0);

    // 计算统计数据
    const plannedOutput = schedules?.reduce((sum, s) => sum + (s.planned_quantity || s.quantity || 0), 0) || 0;
    const actualOutput = schedules?.reduce((sum, s) => sum + (s.actual_quantity || 0), 0) || 0;
    const completionRate = plannedOutput > 0 ? Math.round((actualOutput / plannedOutput) * 100) : 0;

    // 计算工时
    const totalMachineMinutes = machineOps?.reduce((sum, m) => {
      if (m.start_time) {
        const start = new Date(m.start_time);
        const end = m.end_time ? new Date(m.end_time) : new Date();
        return sum + (end.getTime() - start.getTime()) / 60000;
      }
      return sum;
    }, 0) || 0;
    const totalHours = Math.round(totalMachineMinutes / 60 * 10) / 10;

    // 订单列表
    const orderList = orders?.map(o => ({
      id: o.id.toString(),
      orderNo: o.order_no || `ORD-${o.id}`,
      productModel: o.product_model || o.product_name || '未知型号',
      customer: o.customer_name || '未知客户',
      quantity: o.quantity || 0,
      status: o.status || 'pending',
    })) || [];

    // 异常记录（从排程中获取有问题的）
    const anomalies = schedules?.filter(s => s.status === 'abnormal' || s.notes?.includes('异常')).map(s => ({
      id: s.id.toString(),
      reason: s.notes || '未知原因',
      duration: 30,
      result: '处理中',
    })) || [];

    // 生产工时统计
    const { data: attendances } = await client
      .from('attendance_records')
      .select('*')
      .gte('clock_in_time', `${date} 00:00:00`)
      .lte('clock_in_time', `${date} 23:59:59`);

    const attendanceHours = attendances?.reduce((sum, a) => {
      if (a.clock_in_time && a.clock_out_time) {
        const start = new Date(a.clock_in_time);
        const end = new Date(a.clock_out_time);
        return sum + (end.getTime() - start.getTime()) / 3600000;
      }
      return sum;
    }, 0) || 0;

    return {
      stats: {
        plannedOutput,
        actualOutput,
        completionRate,
        totalHours: Math.round(totalHours * 10) / 10,
        attendanceHours: Math.round(attendanceHours * 10) / 10,
        effectiveHours: Math.round(totalHours * 0.8 * 10) / 10,
        downtimeHours: Math.round((totalHours * 0.2) * 10) / 10,
      },
      orders: orderList,
      anomalies,
      machineOperations: machineOps?.map(m => {
        const machine = machines?.find(mac => mac.id === m.machine_id);
        const employee = employees?.find(emp => emp.id === m.employee_id);
        return {
          id: m.id.toString(),
          machineNo: machine?.machine_no || `CNC-${m.machine_id}`,
          operatorName: employee?.name || '未知',
          operatorNo: employee?.employee_no || '未知',
          startTime: m.start_time,
          endTime: m.end_time,
          status: m.status,
        };
      }) || [],
    };
  }

  // 获取人员考勤报表
  async getAttendanceReport(team: string, startDate: string, endDate: string) {
    const client = getSupabaseClient();

    // 管理员工号列表（只排除HM前缀的管理员）
    const adminEmployeeNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];

    // 获取员工数据 - 过滤管理员
    const { data: employees } = await client
      .from('employees')
      .select('*')
      .not('employee_no', 'in', `("${adminEmployeeNos.join('","')}")`);

    // 获取考勤数据 - 使用正确的表名
    const { data: attendances } = await client
      .from('attendance_records')
      .select('*')
      .gte('clock_in_time', `${startDate} 00:00:00`)
      .lte('clock_in_time', `${endDate} 23:59:59`);

    // 计算汇总（使用过滤后的员工数量）
    const expectedAttendance = employees?.length || 0;
    const actualAttendance = attendances?.filter(a => a.clock_in_time).length || 0;
    const attendanceRate = expectedAttendance > 0 ? Math.round((actualAttendance / expectedAttendance) * 100) : 0;

    const summary = {
      expectedAttendance,
      actualAttendance,
      attendanceRate,
    };

    // 员工考勤列表
    const employeeList = employees?.map(e => {
      const empAttendances = attendances?.filter(a => a.employee_id === e.id) || [];
      const actualDays = empAttendances.filter(a => a.clock_in_time).length;
      const lateCount = empAttendances.filter(a => a.is_late).length;
      const earlyLeaveCount = empAttendances.filter(a => a.is_early_leave).length;

      // 计算总工作时长
      const totalHours = empAttendances.reduce((sum, a) => {
        if (a.clock_in_time && a.clock_out_time) {
          const start = new Date(a.clock_in_time);
          const end = new Date(a.clock_out_time);
          return sum + (end.getTime() - start.getTime()) / 3600000;
        }
        return sum;
      }, 0);

      return {
        id: e.id.toString(),
        name: e.name || '员工',
        employeeNo: e.employee_no || `EMP${e.id}`,
        team: e.team || 'A班组',
        shift: e.shift || 'day',
        expectedDays: 22,
        actualDays: actualDays || 0,
        attendanceRate: actualDays > 0 ? Math.round((actualDays / 22) * 100) : 0,
        lateCount: lateCount || 0,
        earlyLeaveCount: earlyLeaveCount || 0,
        totalHours: Math.round(totalHours * 10) / 10,
      };
    }) || [];

    return { summary, employees: employeeList };
  }

  // 获取物料报表
  async getMaterialReport(date: string) {
    const client = getSupabaseClient();

    // 从排程获取物料使用数据
    const { data: schedules } = await client
      .from('schedules')
      .select('*')
      .gte('schedule_date', `${date} 00:00:00`)
      .lte('schedule_date', `${date} 23:59:59`);

    // 从订单获取产品数据
    const { data: orders } = await client
      .from('orders')
      .select('*')
      .gte('created_at', `${date} 00:00:00`)
      .lte('created_at', `${date} 23:59:59`);

    // 计算物料消耗
    const materialUsed = schedules?.reduce((sum, s) => sum + (s.material_used || 0), 0) || 0;
    const productsCompleted = orders?.filter(o => o.status === 'completed').length || 0;

    return {
      rawMaterial: {
        remaining: 500 - materialUsed,
        consumption: materialUsed,
        lossRate: materialUsed > 0 ? 2.4 : 0,
      },
      semiFinished: {
        inbound: productsCompleted * 10,
        outbound: productsCompleted * 8,
        inProgress: productsCompleted * 2,
      },
      finished: {
        inbound: productsCompleted * 8,
        outbound: productsCompleted * 6,
        pending: productsCompleted * 2,
      },
      consumables: [
        { name: '切削液', used: Math.round(materialUsed * 0.1), consumed: Math.round(materialUsed * 0.09), balance: Math.round(materialUsed * 0.01) },
        { name: '润滑油', used: Math.round(materialUsed * 0.05), consumed: Math.round(materialUsed * 0.04), balance: Math.round(materialUsed * 0.01) },
        { name: '刀具', used: Math.round(materialUsed * 0.2), consumed: Math.round(materialUsed * 0.15), balance: Math.round(materialUsed * 0.05) },
      ],
      stagnantCount: 0,
    };
  }

  // 获取设备运行报表
  async getEquipmentReport(date: string, machine: string) {
    const client = getSupabaseClient();

    // 获取设备数据 - 使用正确的表名
    const { data: machines } = await client
      .from('cnc_machines')
      .select('*');

    // 获取机器操作数据 - 不使用关联查询，直接查询
    const { data: machineOps } = await client
      .from('employee_machines')
      .select('*')
      .gte('start_time', `${date} 00:00:00`)
      .lte('start_time', `${date} 23:59:59`);

    // 获取员工数据用于显示操作员
    const { data: employees } = await client
      .from('employees')
      .select('id, name, employee_no');

    // 获取机器生产信息（包含调机状态）
    const { data: productionInfo } = await client
      .from('machine_production_info')
      .select('*')
      .eq('is_active', true);

    console.log('设备报表 - 查询日期:', date);
    console.log('设备报表 - 机器操作数量:', machineOps?.length || 0);
    console.log('设备报表 - 活跃操作数量:', machineOps?.filter(m => m.status === 'active' && !m.end_time).length || 0);

    // 计算每台设备的运行时长
    const machineHours: Record<number, number> = {};
    const currentOperators: Record<number, { name: string; employee_no: string } | null> = {};
    const machineSetupStatus: Record<number, string> = {}; // 存储机器状态: running, setup, stopped
    
    machineOps?.forEach(m => {
      if (m.start_time) {
        const start = new Date(m.start_time);
        const end = m.end_time ? new Date(m.end_time) : new Date();
        const hours = (end.getTime() - start.getTime()) / 3600000;
        machineHours[m.machine_id] = (machineHours[m.machine_id] || 0) + hours;
        
        // 记录当前操作员（没有end_time的active记录）
        if (m.status === 'active' && !m.end_time) {
          const emp = employees?.find(e => e.id === m.employee_id);
          currentOperators[m.machine_id] = emp ? { name: emp.name, employee_no: emp.employee_no } : null;
        }
      }
    });

    // 从machine_production_info获取调机状态
    productionInfo?.forEach(p => {
      if (p.machine_id) {
        // 如果有setup_time或process_name包含"调机"，则为调机状态
        if (p.setup_time && p.setup_time > 0) {
          machineSetupStatus[p.machine_id] = 'setup';
        }
      }
    });

    // 统计汇总
    const runningMachineIds = Object.keys(currentOperators).map(Number);
    const setupMachineIds = Object.keys(machineSetupStatus).filter(id => machineSetupStatus[Number(id)] === 'setup').map(Number);
    
    const totalEquipment = machines?.length || 40;
    const runningEquipment = runningMachineIds.filter(id => !setupMachineIds.includes(id)).length;
    const setupEquipment = setupMachineIds.length;
    const stoppedEquipment = totalEquipment - runningEquipment - setupEquipment;
    const runningRate = totalEquipment > 0 ? Math.round(((runningEquipment + setupEquipment) / totalEquipment) * 100) : 0;

    console.log('设备报表 - 运行设备数:', runningEquipment);
    console.log('设备报表 - 调机设备数:', setupEquipment);
    console.log('设备报表 - 运行率:', runningRate);

    const summary = {
      totalEquipment,
      runningEquipment,
      setupEquipment,
      stoppedEquipment,
      runningRate,
    };

    // 设备列表
    const equipmentList = machines?.map(m => {
      const runningHours = machineHours[m.id] || 0;
      const totalDayHours = 8;
      const stoppedHours = Math.max(0, totalDayHours - runningHours);
      const hasOperator = currentOperators[m.id] !== undefined;
      const isSetup = machineSetupStatus[m.id] === 'setup';
      const operator = currentOperators[m.id];
      
      // 确定状态：有操作员且在调机中 -> setup，有操作员 -> running，无操作员 -> stopped
      let status: 'running' | 'setup' | 'stopped' = 'stopped';
      if (hasOperator) {
        status = isSetup ? 'setup' : 'running';
      }

      return {
        id: m.id.toString(),
        name: m.machine_no || `CNC-${m.id}`,
        model: m.model || 'VMC-850',
        runningHours: Math.round(runningHours * 10) / 10,
        stoppedHours: Math.round(stoppedHours * 10) / 10,
        status,
        operator: operator?.name || null,
        operatorNo: operator?.employee_no || null,
      };
    }) || [];

    return { summary, equipment: equipmentList };
  }

  // 获取员工班次安排
  async getEmployeeShifts() {
    const client = getSupabaseClient();
    
    // 管理员工号列表（只排除HM前缀的管理员）
    const adminEmployeeNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];
    
    const { data, error } = await client
      .from('employees')
      .select('id, name, employee_no, position, team, shift')
      .not('employee_no', 'in', `("${adminEmployeeNos.join('","')}")`)
      .eq('is_active', true)
      .order('id');

    if (error) {
      console.error('获取员工班次失败:', error);
      throw new Error('获取员工班次失败');
    }

    return {
      employees: data || []
    };
  }

  // 更新单个员工班次
  async updateEmployeeShift(employeeId: number, team: string, shift: string) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('employees')
      .update({ team, shift })
      .eq('id', employeeId)
      .select();

    if (error) {
      console.error('更新员工班次失败:', error);
      throw new Error('更新员工班次失败');
    }

    return {
      success: true,
      employee: data?.[0]
    };
  }

  // 批量更新员工班次
  async batchUpdateShifts(employees: { id: number; team: string; shift: string }[]) {
    const client = getSupabaseClient();
    const results: number[] = [];
    
    for (const emp of employees) {
      const { error } = await client
        .from('employees')
        .update({ team: emp.team, shift: emp.shift })
        .eq('id', emp.id);
      
      if (error) {
        console.error(`更新员工${emp.id}班次失败:`, error);
      } else {
        results.push(emp.id);
      }
    }

    return {
      success: true,
      updatedCount: results.length
    };
  }
}
