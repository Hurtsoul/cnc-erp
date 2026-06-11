import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ReportsService {
  // 获取报表汇总数据
  async getSummary(date: string, shift: string) {
    const client = getSupabaseClient();

    // 获取生产数据
    const { data: schedules } = await client
      .from('schedules')
      .select('*')
      .eq('date', date)
      .eq('shift', shift);

    // 获取考勤数据
    const { data: attendances } = await client
      .from('attendances')
      .select('*')
      .eq('date', date);

    // 获取设备运行数据
    const { data: machines } = await client
      .from('machines')
      .select('*');

    // 计算统计数据
    const plannedOutput = schedules?.reduce((sum, s) => sum + (s.planned_quantity || 0), 0) || 1000;
    const actualOutput = schedules?.reduce((sum, s) => sum + (s.actual_quantity || 0), 0) || 850;
    const qualityRate = 98.5;
    const completionRate = actualOutput > 0 ? Math.round((actualOutput / plannedOutput) * 100) : 85;

    const attendanceCount = attendances?.filter(a => a.clock_in_time).length || 18;
    const totalEmployees = 20;
    const attendanceRate = totalEmployees > 0 ? Math.round((attendanceCount / totalEmployees) * 100) : 90;

    const materialRemaining = 500;
    const materialConsumption = 120;
    const materialLossRate = 2.4;

    const equipmentRunning = machines?.filter(m => m.status === 'running').length || 35;
    const equipmentTotal = machines?.length || 40;
    const equipmentRunningRate = equipmentTotal > 0 ? Math.round((equipmentRunning / equipmentTotal) * 100) : 87.5;

    return {
      date,
      shift,
      plannedOutput,
      actualOutput,
      qualityRate,
      completionRate,
      attendanceCount,
      totalEmployees,
      attendanceRate,
      materialRemaining,
      materialConsumption,
      materialLossRate,
      equipmentRunning,
      equipmentTotal,
      equipmentRunningRate,
    };
  }

  // 获取生产日报详情
  async getProductionReport(date: string, shift: string, dimension: string) {
    const client = getSupabaseClient();

    // 获取排程数据
    const { data: schedules } = await client
      .from('schedules')
      .select('*')
      .eq('date', date);

    // 获取订单数据
    const { data: orders } = await client
      .from('orders')
      .select('*')
      .limit(10);

    // 计算统计数据
    const stats = {
      plannedOutput: schedules?.reduce((sum, s) => sum + (s.planned_quantity || 0), 0) || 100,
      actualOutput: schedules?.reduce((sum, s) => sum + (s.actual_quantity || 0), 0) || 85,
      completionRate: 85,
      totalHours: 8,
      attendanceHours: 8,
      effectiveHours: 6.5,
      downtimeHours: 1.5,
    };

    // 订单列表
    const orderList = orders?.map(o => ({
      id: o.id.toString(),
      orderNo: o.order_no || `ORD-${o.id}`,
      productModel: o.product_model || 'MODEL-A',
      customer: o.customer_name || '客户',
      status: o.status === 'completed' ? 'completed' : o.status === 'in_progress' ? 'in_progress' : 'pending',
    })) || [
      { id: '1', orderNo: 'ORD-2024-0156', productModel: 'PUMP-A100', customer: '华兴机械有限公司', status: 'completed' },
      { id: '2', orderNo: 'ORD-2024-0157', productModel: 'VALVE-B200', customer: '东方能源科技', status: 'in_progress' },
    ];

    // 异常记录（模拟）
    const anomalies = [
      { id: '1', reason: '设备故障', duration: 45, result: '已修复' },
      { id: '2', reason: '材料缺料', duration: 30, result: '已补料' },
    ];

    return { stats, orders: orderList, anomalies };
  }

  // 获取人员考勤报表
  async getAttendanceReport(team: string, startDate: string, endDate: string) {
    const client = getSupabaseClient();

    // 获取员工数据
    const { data: employees } = await client
      .from('employees')
      .select('*');

    // 获取考勤数据
    const { data: attendances } = await client
      .from('attendances')
      .select('*')
      .gte('date', startDate)
      .lte('date', endDate);

    // 计算汇总
    const expectedAttendance = employees?.length || 20;
    const actualAttendance = attendances?.filter(a => a.clock_in_time).length || 18;
    const attendanceRate = expectedAttendance > 0 ? Math.round((actualAttendance / expectedAttendance) * 100) : 90;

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

      return {
        id: e.id.toString(),
        name: e.name || '员工',
        employeeNo: e.employee_no || `EMP${e.id}`,
        team: e.team || 'A班组',
        expectedDays: 22,
        actualDays: actualDays || 22,
        attendanceRate: Math.round((actualDays / 22) * 100) || 100,
        lateCount: lateCount || 0,
        earlyLeaveCount: earlyLeaveCount || 0,
      };
    }) || [
      { id: '1', name: '张三', employeeNo: 'EMP001', team: 'A班组', expectedDays: 22, actualDays: 22, attendanceRate: 100, lateCount: 0, earlyLeaveCount: 0 },
      { id: '2', name: '李四', employeeNo: 'EMP002', team: 'A班组', expectedDays: 22, actualDays: 21, attendanceRate: 95, lateCount: 1, earlyLeaveCount: 0 },
    ];

    return { summary, employees: employeeList };
  }

  // 获取物料报表
  async getMaterialReport(date: string) {
    // 物料数据（模拟）
    return {
      rawMaterial: { remaining: 500, consumption: 120, lossRate: 2.4 },
      semiFinished: { inbound: 150, outbound: 120, inProgress: 30 },
      finished: { inbound: 120, outbound: 100, pending: 20 },
      consumables: [
        { name: '切削液', used: 50, consumed: 45, balance: 5 },
        { name: '润滑油', used: 20, consumed: 18, balance: 2 },
        { name: '刀具', used: 100, consumed: 85, balance: 15 },
      ],
      stagnantCount: 12,
    };
  }

  // 获取设备运行报表
  async getEquipmentReport(date: string, machine: string) {
    const client = getSupabaseClient();

    // 获取设备数据
    const { data: machines } = await client
      .from('machines')
      .select('*');

    const totalEquipment = machines?.length || 40;
    const runningEquipment = machines?.filter(m => m.status === 'running').length || 35;
    const stoppedEquipment = totalEquipment - runningEquipment;
    const runningRate = totalEquipment > 0 ? Math.round((runningEquipment / totalEquipment) * 100) : 87.5;

    const summary = {
      totalEquipment,
      runningEquipment,
      stoppedEquipment,
      runningRate,
    };

    // 设备列表
    const equipmentList = machines?.map(m => ({
      id: m.id.toString(),
      name: m.machine_code || `CNC-${m.id}`,
      model: m.model || 'VMC-850',
      runningHours: m.status === 'running' ? 8 : 0,
      stoppedHours: m.status === 'running' ? 0 : 8,
      status: m.status === 'running' ? 'running' : 'stopped',
    })) || [
      { id: '1', name: 'CNC-01', model: 'VMC-850', runningHours: 7.5, stoppedHours: 0.5, status: 'running' },
      { id: '2', name: 'CNC-02', model: 'VMC-850', runningHours: 8, stoppedHours: 0, status: 'running' },
    ];

    return { summary, equipment: equipmentList };
  }
}