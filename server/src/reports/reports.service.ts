import { Injectable } from '@nestjs/common';

/** 校验 YYYY-MM-DD，缺省/非法时回退到北京时间今天，避免 new Date(undefined) 抛 RangeError */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
function safeDay(d?: string): string {
  if (d && DATE_RE.test(d)) return d
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}
import { getSupabaseClient } from '../storage/database/supabase-client';
import { calculateWorkingHours } from '../utils/time';
import * as PDFDocument from 'pdfkit';
import * as path from 'path';
import * as QRCode from 'qrcode';

/** 按出勤筛选员工：仅保留所选日期范围内实际有出勤记录（actualDays > 0）的员工 */
export function filterAttendedEmployees<T extends { actualDays: number }>(list: T[]): T[] {
  return list.filter((e) => e.actualDays > 0);
}

/** 计算生产日（前一天20:00 ~ 当天20:00）的日期窗口，返回前一天 YYYY-MM-DD */
export function productionPrevDate(date: string): string {
  const d = new Date(date);
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
}

// 格式化时间为 YYYY-MM-DD HH:mm:ss
function formatDateTime(date: Date | string | null): string {
  if (!date) return '-';
  const d = new Date(date);
  // 转换为北京时间
  const beijingDate = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
  const year = beijingDate.getFullYear();
  const month = String(beijingDate.getMonth() + 1).padStart(2, '0');
  const day = String(beijingDate.getDate()).padStart(2, '0');
  const hours = String(beijingDate.getHours()).padStart(2, '0');
  const minutes = String(beijingDate.getMinutes()).padStart(2, '0');
  const seconds = String(beijingDate.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

// 获取北京时间的小时数
function getBeijingHour(date: Date | string): number {
  const d = new Date(date);
  const beijingDate = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
  return beijingDate.getHours();
}

// 获取北京时间的分钟数
function getBeijingMinute(date: Date | string): number {
  const d = new Date(date);
  const beijingDate = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
  return beijingDate.getMinutes();
}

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

  // 获取所有订单列表（用于物料台账筛选）
  async getAllOrders() {
    const client = getSupabaseClient();
    const { data: orders, error } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, part_number, quantity, completed_quantity, status')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('获取订单列表错误:', error);
      return [];
    }
    return orders || [];
  }

  // 获取生产日报详情
  async getProductionReport(date: string, shift: string, dimension: string) {
    const client = getSupabaseClient();

    // 当前北京时间
    const nowBeijing = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
    
    // 获取机器总数
    const { data: machines } = await client
      .from('cnc_machines')
      .select('id, machine_no');
    const totalMachines = machines?.length || 40;

    // 获取员工数据
    const { data: employees } = await client
      .from('employees')
      .select('id, name, employee_no');

    // 辅助函数：根据班次获取时间范围
    const getShiftTimeRange = (targetDate: string, shiftType: string): { start: string; end: string } => {
      if (shiftType === '全天' || shiftType === 'all') {
        // 全天：00:00-24:00
        return { start: `${targetDate} 00:00:00`, end: `${targetDate} 23:59:59` };
      } else if (shiftType === '白班' || shiftType === 'day') {
        // 白班：8:00-20:00
        return { start: `${targetDate} 08:00:00`, end: `${targetDate} 20:00:00` };
      } else if (shiftType === '夜班' || shiftType === 'night') {
        // 夜班：20:00-次日8:00（需要跨天查询）
        const nextDate = new Date(targetDate);
        nextDate.setDate(nextDate.getDate() + 1);
        const nextDateStr = `${nextDate.getUTCFullYear()}-${String(nextDate.getUTCMonth() + 1).padStart(2, '0')}-${String(nextDate.getUTCDate()).padStart(2, '0')}`;
        return { start: `${targetDate} 20:00:00`, end: `${nextDateStr} 08:00:00` };
      }
      // 默认全天
      return { start: `${targetDate} 00:00:00`, end: `${targetDate} 23:59:59` };
    };

    // ========== 1. 计算30天生产趋势 ==========
    const trendData: Array<{
      date: string;
      dateDisplay: string;
      startupRate: number;
      productionHours: number;
      totalOutput: number;
      activeMachines: number;
    }> = [];
    for (let i = 29; i >= 0; i--) {
      const trendDate = new Date(nowBeijing);
      trendDate.setDate(trendDate.getDate() - i);
      // 使用北京时间生成日期字符串
      const beijingDateStr = `${trendDate.getUTCFullYear()}-${String(trendDate.getUTCMonth() + 1).padStart(2, '0')}-${String(trendDate.getUTCDate()).padStart(2, '0')}`;
      
      // 根据班次获取时间范围
      const shiftRange = getShiftTimeRange(beijingDateStr, shift);
      
      // 获取班次时间范围内的机器操作数据
      const { data: dayMachineOps } = await client
        .from('employee_machines')
        .select('*')
        .gte('start_time', shiftRange.start)
        .lte('start_time', shiftRange.end);

      // 计算当天活动的机器数量（开机率）
      const activeMachineIds = new Set(dayMachineOps?.map(m => m.machine_id) || []);
      const activeMachineCount = activeMachineIds.size;
      const startupRate = totalMachines > 0 ? Math.round((activeMachineCount / totalMachines) * 100) : 0;

      // 计算当天的生产时间总和（扣除休息时段）
      let totalMinutes = 0;
      dayMachineOps?.forEach(m => {
        if (m.start_time) {
          const start = new Date(m.start_time);
          const end = m.end_time ? new Date(m.end_time) : nowBeijing;
          // 使用 calculateWorkingHours 计算实际工时（扣除休息时段）
          const workHours = calculateWorkingHours(start, end);
          totalMinutes += workHours * 60;
        }
      });
      const productionHours = Math.round(totalMinutes / 60 * 10) / 10;

      // 计算当天的产量总和
      const totalOutput = dayMachineOps?.reduce((sum, m) => sum + (m.output_quantity || 0), 0) || 0;

      trendData.push({
        date: beijingDateStr,
        dateDisplay: `${trendDate.getUTCMonth() + 1}/${trendDate.getUTCDate()}`,
        startupRate,
        productionHours,
        totalOutput,
        activeMachines: activeMachineCount
      });
    }

    // ========== 2. 当天详细统计 ==========
    // 根据班次获取时间范围
    const todayShiftRange = getShiftTimeRange(date, shift);
    
    // 获取当天班次时间范围内的机器操作数据
    const { data: machineOps } = await client
      .from('employee_machines')
      .select('*')
      .gte('start_time', todayShiftRange.start)
      .lte('start_time', todayShiftRange.end);

    // 获取当天的排程数据
    const { data: schedules } = await client
      .from('schedules')
      .select('*')
      .eq('schedule_date', date);

    // 当天的开始和结束时间
    const dayStart = new Date(`${safeDay(date)}T00:00:00+08:00`);
    const dayEnd = new Date(`${safeDay(date)}T23:59:59+08:00`);

    // 计算开机率（当天有活动的机器数 / 总机器数）
    const todayActiveMachineIds = new Set(machineOps?.map(m => m.machine_id) || []);
    const todayActiveMachines = todayActiveMachineIds.size;
    const startupRate = totalMachines > 0 ? Math.round((todayActiveMachines / totalMachines) * 100) : 0;

    // 计算生产时间总和（扣除休息时段）
    let todayTotalMinutes = 0;
    machineOps?.forEach(m => {
      if (m.start_time) {
        const start = new Date(m.start_time);
        const end = m.end_time ? new Date(m.end_time) : nowBeijing;
        // 使用 calculateWorkingHours 计算实际工时（扣除休息时段）
        const workHours = calculateWorkingHours(start, end);
        todayTotalMinutes += workHours * 60;
      }
    });
    const totalProductionHours = Math.round(todayTotalMinutes / 60 * 10) / 10;

    // ========== 3. 员工产量总和 ==========
    const employeeOutputMap = new Map<number, { name: string; employeeNo: string; totalOutput: number; totalHours: number }>();
    machineOps?.forEach(m => {
      const empId = m.employee_id;
      if (!empId) return;
      
      const employee = employees?.find(e => e.id === empId);
      const existing = employeeOutputMap.get(empId) || { 
        name: employee?.name || '未知', 
        employeeNo: employee?.employee_no || '-', 
        totalOutput: 0,
        totalHours: 0 
      };
      
      const cavityCount = m.cavity_count || 1;
      existing.totalOutput += (m.output_quantity || 0) * cavityCount;
      
      // 计算工时（扣除休息时段）
      if (m.start_time) {
        const start = new Date(m.start_time);
        const end = m.end_time ? new Date(m.end_time) : nowBeijing;
        const effectiveStart = start < dayStart ? dayStart : start;
        const effectiveEnd = end > dayEnd ? dayEnd : end;
        if (effectiveStart < effectiveEnd) {
          existing.totalHours += calculateWorkingHours(effectiveStart, effectiveEnd);
        }
      }
      
      employeeOutputMap.set(empId, existing);
    });

    const employeeOutput = Array.from(employeeOutputMap.entries()).map(([id, data]) => ({
      employeeId: id,
      employeeName: data.name,
      employeeNo: data.employeeNo,
      totalOutput: data.totalOutput,
      totalHours: Math.round(data.totalHours * 10) / 10
    })).sort((a, b) => b.totalOutput - a.totalOutput);

    // ========== 4. 每个料号所用机台数量 ==========
    const partNumberMachineMap = new Map<string, { 
      partNumber: string; 
      machines: Set<number>; 
      totalOutput: number;          // 当班产量(模)
      totalRealOutput: number;      // 真实个数(一模出 × 当班产量)
      cavityCount: number;          // 一模出(用于显示)
      totalHours: number 
    }>();
    machineOps?.forEach(m => {
      const partNumber = m.part_number || '未指定';
      const machineId = m.machine_id;
      const cavityCount = m.cavity_count || 1;
      
      const existing = partNumberMachineMap.get(partNumber) || { 
        partNumber, 
        machines: new Set<number>(), 
        totalOutput: 0,
        totalRealOutput: 0,
        cavityCount: cavityCount,
        totalHours: 0
      };
      
      if (machineId) {
        existing.machines.add(machineId);
      }
      existing.totalOutput += m.output_quantity || 0;
      // 计算真实个数 = 当班产量 × 一模出
      existing.totalRealOutput += (m.output_quantity || 0) * cavityCount;
      // 更新一模出（取最新值）
      existing.cavityCount = cavityCount;
      
      // 计算工时（扣除休息时段）
      if (m.start_time) {
        const start = new Date(m.start_time);
        const end = m.end_time ? new Date(m.end_time) : nowBeijing;
        const effectiveStart = start < dayStart ? dayStart : start;
        const effectiveEnd = end > dayEnd ? dayEnd : end;
        if (effectiveStart < effectiveEnd) {
          existing.totalHours += calculateWorkingHours(effectiveStart, effectiveEnd);
        }
      }
      
      partNumberMachineMap.set(partNumber, existing);
    });

    const partNumberStats = Array.from(partNumberMachineMap.values()).map(data => ({
      partNumber: data.partNumber,
      machineCount: data.machines.size,
      totalOutput: data.totalOutput,          // 当班产量(模)
      cavityCount: data.cavityCount,          // 一模出(个)
      totalRealOutput: data.totalRealOutput,  // 真实个数(个)
      totalHours: Math.round(data.totalHours * 10) / 10
    })).sort((a, b) => b.machineCount - a.machineCount);

    // ========== 5. 机器操作详情 ==========
    const machineOperations = machineOps?.map(m => {
      const machine = machines?.find(mac => mac.id === m.machine_id);
      const employee = employees?.find(emp => emp.id === m.employee_id);
      const start = m.start_time ? new Date(m.start_time) : null;
      const end = m.end_time ? new Date(m.end_time) : nowBeijing;
      let hours = 0;
      if (start) {
        hours = Math.round((end.getTime() - start.getTime()) / 3600000 * 10) / 10;
      }
      return {
        id: m.id.toString(),
        machineId: m.machine_id,
        machineNo: machine?.machine_no || `CNC-${m.machine_id}`,
        employeeId: m.employee_id,
        employeeName: employee?.name || '未知',
        employeeNo: employee?.employee_no || '-',
        status: m.status,
        startTime: formatDateTime(m.start_time),
        endTime: formatDateTime(m.end_time),
        hours,
        partNumber: m.part_number || '-',
        processName: m.process_name || '-',
        outputQuantity: m.output_quantity || 0
      };
    }) || [];


    // 实际产量 = 当班产量 × 一模出几个
    const actualOutput = machineOps?.reduce((sum, m) => {
      const cavityCount = m.cavity_count || 1;
      return sum + (m.output_quantity || 0) * cavityCount;
    }, 0) || 0;

    return {
      // 概览统计
      stats: {
        startupRate,
        activeMachines: todayActiveMachines,
        totalMachines,
        totalOutput: actualOutput,
        totalHours: totalProductionHours,
        effectiveHours: Math.round(totalProductionHours * 0.8 * 10) / 10,
        employeeCount: employeeOutput.length,
        partNumberCount: partNumberStats.length,
        recordCount: machineOps?.length || 0
      },
      // 30天生产趋势
      trendData,
      // 员工产量统计
      employeeOutput,
      // 料号机台统计
      partNumberStats,
      // 机器操作详情
      machineOperations,
      // 甘特图数据
      ganttData: machineOps?.map(m => {
        const machine = machines?.find(mac => mac.id === m.machine_id);
        const employee = employees?.find(emp => emp.id === m.employee_id);
        const start = m.start_time ? new Date(m.start_time) : null;
        const end = m.end_time ? new Date(m.end_time) : nowBeijing;
        
        // 计算相对于当天0点的分钟数
        let startMinute = 0;
        let duration = 0;
        
        if (start) {
          const hours = getBeijingHour(start);
          const minutes = getBeijingMinute(start);
          startMinute = hours * 60 + minutes;
          
          const durationMs = end.getTime() - start.getTime();
          duration = Math.max(0, Math.round(durationMs / 60000)); // 分钟
        }
        
        return {
          id: m.id.toString(),
          machineNo: machine?.machine_no || `CNC-${m.machine_id}`,
          machineName: `设备 ${machine?.machine_no || m.machine_id}`,
          operatorName: employee?.name || '未知',
          startTime: formatDateTime(m.start_time),
          endTime: formatDateTime(m.end_time),
          status: m.status === 'active' ? '运行中' : '修机',
          startMinute,
          duration,
          color: m.status === 'active' ? '#22c55e' : '#6b7280',
        };
      }) || [],
    };
  }

  // 获取人员考勤报表
  async getAttendanceReport(team: string, startDate: string, endDate: string) {
    const client = getSupabaseClient();

    // 管理员工号列表（只排除HM前缀的管理员）
    const adminEmployeeNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];

    // 获取员工数据 - 过滤管理员，并根据班组筛选
    let employeesQuery = client
      .from('employees')
      .select('*')
      .not('employee_no', 'in', `("${adminEmployeeNos.join('","')}")`);
    
    // 如果指定了班组，进行过滤（兼容前端传入的 all / 全部班组 / 空值）
    const teamFilter = (team || '').trim();
    const skipTeamFilter = !teamFilter || teamFilter === '全部班组' || teamFilter.toLowerCase() === 'all';
    if (!skipTeamFilter) {
      const teamValue = teamFilter.replace('班组', '');
      employeesQuery = employeesQuery.eq('team', teamValue);
    }
    
    const { data: employees } = await employeesQuery;

    // 获取考勤数据 - 使用正确的表名，并转换为北京时间过滤
    const { data: attendances } = await client
      .from('attendance_records')
      .select('*')
      .gte('clock_in_time', `${startDate} 00:00:00`)
      .lte('clock_in_time', `${endDate} 23:59:59`);

    // 计算日期范围内的天数（使用北京时间）
    const start = new Date(startDate + 'T00:00:00+08:00');
    const end = new Date(endDate + 'T23:59:59+08:00');
    const daysDiff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
    // 应出勤人天 = 员工数量 × 日期天数
    const expectedDays = (employees?.length || 0) * daysDiff;
    
    // 实际出勤人天：统计每个员工每天的打卡记录
    const attendanceDays = new Set<string>();
    attendances?.forEach(a => {
      if (a.clock_in_time) {
        // 将打卡时间转换为北京时间
        const utcDate = new Date(a.clock_in_time);
        const beijingDate = new Date(utcDate.getTime() + 8 * 60 * 60 * 1000);
        const dateStr = beijingDate.toISOString().split('T')[0];
        attendanceDays.add(`${a.employee_id}_${dateStr}`);
      }
    });
    const actualDays = attendanceDays.size;
    
    // 实际出勤人数：有打卡记录的员工数
    const employeeIdsWithAttendance = new Set(attendances?.filter(a => a.clock_in_time).map(a => a.employee_id) || []);
    const actualEmployees = employeeIdsWithAttendance.size;
    
    // 当前开机人员数量和当前总工时：查询当前活跃的 employee_machines 记录
    const { data: activeMachines } = await client
      .from('employee_machines')
      .select('employee_id, machine_id, start_time')
      .is('end_time', null)
      .eq('status', 'active');
    const currentWorkingEmployees = new Set(activeMachines?.map(m => m.employee_id) || []).size;
    
    // 获取正在开机人员详细信息（姓名+机台号）
    let activeEmployeeList: Array<{ employeeName: string; employeeNo: string; machineNo: string }> = [];
    if (activeMachines && activeMachines.length > 0) {
      // 获取所有相关员工信息
      const employeeIds = [...new Set(activeMachines.map(m => m.employee_id))];
      const { data: employeesData } = await client
        .from('employees')
        .select('id, name, employee_no')
        .in('id', employeeIds);
      const employeeMap = new Map(employeesData?.map(e => [e.id, { name: e.name, employee_no: e.employee_no }]) || []);
      
      // 获取所有相关机台信息
      const machineIds = activeMachines.map(m => m.machine_id);
      const { data: machinesData } = await client
        .from('cnc_machines')
        .select('id, machine_no')
        .in('id', machineIds);
      const machineMap = new Map(machinesData?.map(m => [m.id, { machine_no: m.machine_no }]) || []);
      
      // 按员工分组，合并机台号
      const employeeMachinesMap = new Map<number, { name: string; employeeNo: string; machines: string[] }>();
      activeMachines.forEach(am => {
        const emp = employeeMap.get(am.employee_id);
        const mac = machineMap.get(am.machine_id);
        const key = am.employee_id;
        if (!employeeMachinesMap.has(key)) {
          employeeMachinesMap.set(key, {
            name: emp?.name || '未知',
            employeeNo: emp?.employee_no || '',
            machines: [],
          });
        }
        if (mac?.machine_no) {
          employeeMachinesMap.get(key)!.machines.push(mac.machine_no);
        }
      });
      
      activeEmployeeList = Array.from(employeeMachinesMap.values()).map(emp => ({
        employeeName: emp.name,
        employeeNo: emp.employeeNo,
        machineNo: emp.machines.join(', '),
      }));
    }
    
    // 计算当前总工时（当前活跃的机器的工时总和）
    let currentTotalHours = 0;
    const now = new Date();
    activeMachines?.forEach(m => {
      if (m.start_time) {
        const start = new Date(m.start_time);
        const workHours = calculateWorkingHours(start, now);
        currentTotalHours += workHours;
      }
    });
    currentTotalHours = Math.round(currentTotalHours * 10) / 10;
    
    const attendanceRate = expectedDays > 0 ? Math.round((actualDays / expectedDays) * 100) : 0;

    // 统计迟到和早退次数
    const lateCount = attendances?.filter(a => a.is_late).length || 0;
    const earlyLeaveCount = attendances?.filter(a => a.is_early_leave).length || 0;

    // 计算加班工时（超过8小时的部分，扣除休息时段）
    let overtimeHours = 0;
    attendances?.forEach(a => {
      if (a.clock_in_time && a.clock_out_time) {
        const start = new Date(a.clock_in_time);
        const end = new Date(a.clock_out_time);
        // 使用扣除休息时段后的实际工时
        const workHours = calculateWorkingHours(start, end);
        if (workHours > 8) {
          overtimeHours += workHours - 8;
        }
      }
    });

    const summary = {
      expectedDays,
      actualDays,
      actualEmployees,
      currentWorkingEmployees,
      currentTotalHours,
      attendanceRate,
      lateCount,
      earlyLeaveCount,
      overtimeHours: Math.round(overtimeHours * 10) / 10,
      activeEmployeeList,
    };

    // 员工考勤列表
    const employeeList = employees?.map(e => {
      const empAttendances = attendances?.filter(a => a.employee_id === e.id) || [];
      
      // 计算实际出勤天数（按日期去重）
      const attendanceDateSet = new Set<string>();
      empAttendances.forEach(a => {
        if (a.clock_in_time) {
          // 将打卡时间转换为北京时间
          const utcDate = new Date(a.clock_in_time);
          const beijingDate = new Date(utcDate.getTime() + 8 * 60 * 60 * 1000);
          const dateStr = beijingDate.toISOString().split('T')[0];
          attendanceDateSet.add(dateStr);
        }
      });
      const actualDays = attendanceDateSet.size;
      
      const lateCount = empAttendances.filter(a => a.is_late).length;
      const earlyLeaveCount = empAttendances.filter(a => a.is_early_leave).length;

      // 计算总工作时长 - 每天独立计算，扣除休息时段
      const totalHours = empAttendances.reduce((sum, a) => {
        if (a.clock_in_time && a.clock_out_time) {
          const start = new Date(a.clock_in_time);
          const end = new Date(a.clock_out_time);
          
          // 使用扣除休息时段后的实际工时
          const workHours = calculateWorkingHours(start, end);
          return sum + workHours;
        }
        return sum;
      }, 0);

      // 根据打卡时间自动判断班次
      // 白班：8:00-20:00，夜班：20:00-8:00
      let shift = 'day'; // 默认白班
      if (empAttendances.length > 0) {
        // 统计白班和夜班的打卡次数
        let dayShiftCount = 0;
        let nightShiftCount = 0;
        
        empAttendances.forEach(a => {
          if (a.clock_in_time) {
            // clock_in_time 已经是北京时间（带时区 +0800 CST）
            const beijingDate = new Date(a.clock_in_time);
            // 使用 getHours() 获取本地时间的小时数（北京时间）
            const hour = beijingDate.getHours();
            
            // 白班：8:00-20:00 打卡（北京时间）
            if (hour >= 8 && hour < 20) {
              dayShiftCount++;
            }
            // 夜班：20:00-8:00 打卡（北京时间）
            else if (hour >= 20 || hour < 8) {
              nightShiftCount++;
            }
          }
        });
        
        // 根据打卡次数判断主要班次
        if (nightShiftCount > dayShiftCount) {
          shift = 'night';
        } else {
          shift = 'day';
        }
      }

      return {
        id: e.id.toString(),
        name: e.name || '员工',
        employeeNo: e.employee_no || `EMP${e.id}`,
        team: e.team || 'A班组',
        shift: shift, // 使用自动判断的班次
        expectedDays: daysDiff,
        actualDays: actualDays || 0,
        attendanceRate: daysDiff > 0 ? Math.round((actualDays / daysDiff) * 100) : 0,
        lateCount: lateCount || 0,
        earlyLeaveCount: earlyLeaveCount || 0,
        totalHours: Math.round(totalHours * 10) / 10,
      };
    }) || [];

    // 只保留所选日期范围内实际有出勤记录（actualDays > 0）的员工，
    // 从而实现"按日期筛选出勤人员"
    const filteredEmployeeList = filterAttendedEmployees(employeeList);

    // 统计白班和夜班人数（排除管理人员）
    const dayShiftCount = filteredEmployeeList.filter(e => e.shift === 'day' && e.team !== '管理').length;
    const nightShiftCount = filteredEmployeeList.filter(e => e.shift === 'night' && e.team !== '管理').length;

    // 应出勤/实际出勤人数与出勤人员列表保持一致（仅统计范围内有出勤者）
    const filteredEmployeeCount = filteredEmployeeList.length;

    return { 
      summary: {
        ...summary,
        dayShiftCount,
        nightShiftCount,
        actualEmployees: filteredEmployeeCount,
      }, 
      employees: filteredEmployeeList 
    };
  }

  // 获取物料报表 - 关联订单数据
  async getMaterialReport(date: string, orderId?: string, partNumber?: string, endDate?: string) {
    const client = getSupabaseClient();
    const startDay = safeDay(date);
    const endDay = endDate && DATE_RE.test(endDate) && endDate >= startDay ? endDate : startDay;

    // 构建查询 - 从员工机器操作记录获取实际生产数据
    let query = client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        order_id,
        order_no,
        part_number,
        process_name,
        output_quantity,
        cavity_count,
        start_time,
        end_time,
        status
      `)
      // 使用北京时间（UTC+8）进行查询
      .gte('start_time', new Date(`${startDay}T00:00:00+08:00`).toISOString())
      .lte('start_time', new Date(`${endDay}T23:59:59+08:00`).toISOString())
      .order('start_time', { ascending: false });

    // 按订单筛选
    if (orderId) {
      query = query.eq('order_id', orderId);
    }

    // 按料号筛选
    if (partNumber) {
      query = query.eq('part_number', partNumber);
    }

    const { data: machineOps, error } = await query;

    if (error) {
      console.error('获取物料报表失败:', error);
    }

    // 获取关联的订单信息
    const orderIds = [...new Set(machineOps?.map(op => op.order_id).filter(Boolean))];
    const { data: orders } = await client
      .from('orders')
      .select('id, order_no, customer_name, product_name, part_number, quantity, completed_quantity, status')
      .in('id', orderIds.length > 0 ? orderIds : [0]);

    // 获取员工信息
    const employeeIds = [...new Set(machineOps?.map(op => op.employee_id).filter(Boolean))];
    const { data: employees } = await client
      .from('employees')
      .select('id, name, employee_no')
      .in('id', employeeIds.length > 0 ? employeeIds : [0]);

    // 获取机器信息
    const machineIds = [...new Set(machineOps?.map(op => op.machine_id).filter(Boolean))];
    const { data: machines } = await client
      .from('cnc_machines')
      .select('id, machine_no, name')
      .in('id', machineIds.length > 0 ? machineIds : [0]);

    // 创建映射
    const orderMap = new Map(orders?.map(o => [o.id, o]));
    const employeeMap = new Map(employees?.map(e => [e.id, e]));
    const machineMap = new Map(machines?.map(m => [m.id, m]));

    // 构建物料明细列表
    const materialList = (machineOps || []).map(op => {
      const order = orderMap.get(op.order_id);
      const employee = employeeMap.get(op.employee_id);
      const machine = machineMap.get(op.machine_id);
      
      return {
        id: op.id,
        // 订单信息
        orderId: op.order_id,
        orderNo: op.order_no || order?.order_no || '-',
        customerName: order?.customer_name || '-',
        productName: order?.product_name || '-',
        // 物料信息
        partNumber: op.part_number || '-',
        processName: op.process_name || '-',
        cavityCount: op.cavity_count || 0,
        // 数量信息
        plannedQuantity: order?.quantity || 0,
        outputQuantity: op.output_quantity || 0,
        orderCompletedQuantity: order?.completed_quantity || 0,
        orderStatus: order?.status || '-',
        // 操作信息
        machineNo: machine?.machine_no || '-',
        machineName: machine?.name || '-',
        operatorName: employee?.name || '-',
        operatorNo: employee?.employee_no || '-',
        startTime: formatDateTime(op.start_time),
        endTime: formatDateTime(op.end_time),
        status: op.status,
      };
    });

    // 统计汇总
    const summary = {
      totalRecords: materialList.length,
      totalOutput: materialList.reduce((sum, m) => sum + (m.outputQuantity || 0) * (m.cavityCount || 1), 0),
      uniqueOrders: new Set(materialList.map(m => m.orderId).filter(Boolean)).size,
      uniqueParts: new Set(materialList.map(m => m.partNumber).filter(p => p !== '-')).size,
      byOrder: [] as { orderNo: string; customerName: string; totalOutput: number; plannedQuantity: number; progress: number }[],
      byPartNumber: [] as { 
        partNumber: string; 
        totalOutput: number; 
        machines: string[];
        operators: string[];
        dates: string[];
      }[],
    };

    // 按订单统计
    const orderStats = new Map<string, { orderNo: string; customerName: string; totalOutput: number; plannedQuantity: number }>();
    materialList.forEach(m => {
      if (m.orderId) {
        const key = m.orderId.toString();
        const existing = orderStats.get(key) || { orderNo: m.orderNo, customerName: m.customerName, totalOutput: 0, plannedQuantity: m.plannedQuantity };
        existing.totalOutput += (m.outputQuantity || 0) * (m.cavityCount || 1);
        orderStats.set(key, existing);
      }
    });

    summary.byOrder = Array.from(orderStats.values()).map(stat => ({
      ...stat,
      progress: stat.plannedQuantity > 0 ? Math.round((stat.totalOutput / stat.plannedQuantity) * 100) : 0,
    }));

    // 按料号统计（显示每个料号的总产量、机器+产量+操作员、日期）
    const partStats = new Map<string, { 
      partNumber: string; 
      totalOutput: number; 
      machines: Set<string>;
      dates: Set<string>;
    }>();
    
    materialList.forEach(m => {
      if (m.partNumber && m.partNumber !== '-') {
        const existing = partStats.get(m.partNumber) || { 
          partNumber: m.partNumber, 
          totalOutput: 0, 
          machines: new Set(),
          dates: new Set()
        };
        existing.totalOutput += (m.outputQuantity || 0) * (m.cavityCount || 1);
        // 机器编号后加上产量、操作员和工序
        if (m.machineNo && m.machineNo !== '-') {
          const output = (m.outputQuantity || 0) * (m.cavityCount || 1);
          const operator = m.operatorName && m.operatorName !== '-' ? m.operatorName : '未知';
          const process = m.processName && m.processName !== '-' ? m.processName : '未知';
          const machineWithOutputAndOperator = `${m.machineNo}(${output}个, ${operator}, ${process})`;
          existing.machines.add(machineWithOutputAndOperator);
        }
        if (m.startTime) {
          const dateStr = m.startTime.split(' ')[0];
          existing.dates.add(dateStr);
        }
        partStats.set(m.partNumber, existing);
      }
    });

    summary.byPartNumber = Array.from(partStats.values()).map(stat => ({
      partNumber: stat.partNumber,
      totalOutput: stat.totalOutput,
      machines: Array.from(stat.machines),
      operators: [], // 不再单独显示操作员，已合并到机器信息中
      dates: Array.from(stat.dates),
    }));

    return {
      records: materialList,
      summary,
    };
  }

  // 获取设备运行报表 - 返回所有操作记录
  async getEquipmentReport(date: string, machine: string, operatorNo?: string, operatorName?: string) {
    const client = getSupabaseClient();

    // 获取机器操作数据
    let { data: machineOps } = await client
      .from('employee_machines')
      .select('*')
      .gte('start_time', `${date} 00:00:00`)
      .lte('start_time', `${date} 23:59:59`)
      .order('start_time', { ascending: false });

    // 如果当天没有数据，查找最近有数据的日期
    let suggestedDate: string | null = null;
    if (!machineOps || machineOps.length === 0) {
      const { data: recentOps } = await client
        .from('employee_machines')
        .select('start_time')
        .order('start_time', { ascending: false })
        .limit(1);
      
      if (recentOps && recentOps.length > 0 && recentOps[0].start_time) {
        // 提取日期部分（北京时间）
        const recentDate = new Date(recentOps[0].start_time);
        const beijingDate = new Date(recentDate.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
        suggestedDate = `${beijingDate.getFullYear()}-${String(beijingDate.getMonth() + 1).padStart(2, '0')}-${String(beijingDate.getDate()).padStart(2, '0')}`;
      }
    }

    // 获取员工数据
    const { data: employees } = await client
      .from('employees')
      .select('id, name, employee_no, team, shift');

    // 获取机器数据
    const machinesResult = await client
      .from('cnc_machines')
      .select('id, machine_no, name, machine_status');
    const machines = machinesResult.data;

    if (machines && machines.length > 0) {
    }

    // 当前北京时间
    const nowBeijing = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
    
    // 统计各状态数量
    let runningCount = 0;
    let setupCount = 0;
    let completedCount = 0;
    const machineSet = new Set<number>();

    // 构建操作记录列表
    const records = machineOps?.map(op => {
      const emp = employees?.find(e => e.id === op.employee_id);
      const machineData = machines?.find(m => m.id === op.machine_id);
      
      // 计算工时（扣除休息时段）
      let workHours = 0;
      if (op.start_time) {
        const start = new Date(op.start_time);
        const end = op.end_time ? new Date(op.end_time) : nowBeijing;
        workHours = calculateWorkingHours(start, end);
        workHours = Math.min(workHours, 24); // 限制最大24小时
      }

      // 确定记录状态：先看作业记录是否仍在进行中（end_time 为空）
      // 注意 machine_status（开机/调机/修机）是人工标记，员工下机后不会自动复位，
      // 不能单独用它判断「运行中」，否则已下机的机台会一直显示运行中。
      const isOperating = !op.end_time;
      let recordStatus: string;
      if (machineData?.machine_status === '调机') {
        recordStatus = '调机中';
        setupCount++;
      } else if (machineData?.machine_status === '修机' || machineData?.machine_status === '维修') {
        recordStatus = '修机';
        completedCount++;
      } else if (isOperating) {
        recordStatus = '运行中';
        runningCount++;
      } else {
        recordStatus = '空闲';
        completedCount++;
      }
      
      machineSet.add(op.machine_id);

      // 装夹时间总和 = 当班产量 × 装夹时间（与报表页 /pages/reports 公式一致）
      const setupTimeTotal = (op.output_quantity && op.setup_time)
        ? Number(op.output_quantity) * Number(op.setup_time)
        : 0;

      return {
        id: op.id,
        machineId: op.machine_id,
        machineNo: machineData?.machine_no || `CNC-${op.machine_id}`,
        machineName: machineData?.name || `CNC-${op.machine_id}`,
        machineStatus: machineData?.machine_status || '未知',
        status: recordStatus,
        operatorName: emp?.name || '',
        operatorNo: emp?.employee_no || '',
        team: emp?.team || '',
        teamName: emp?.team
          ? ({ A: '管理', B: '班组B', C: '班组C', D: '后处理组' } as Record<string, string>)[emp.team] || `班组${emp.team}`
          : '',
        shift: (emp as { shift?: string | null } | null | undefined)?.shift || '',
        shiftName: (() => {
          const s = (emp as { shift?: string | null } | null | undefined)?.shift;
          if (!s) return '';
          return ({ day: '白班', night: '夜班', rotating: '轮班' } as Record<string, string>)[s] || s;
        })(),
        partNumber: op.part_number || '',
        processName: op.process_name || '',
        cavityCount: op.cavity_count || 0,
        setupTime: op.setup_time || 0,
        setupTimeTotal,
        outputQuantity: op.output_quantity || 0,
        productionTime: op.production_time || 0,
        submitter: op.updated_by || '',
        setupPerson: op.setup_person || '',
        startTime: formatDateTime(op.start_time),
        endTime: formatDateTime(op.end_time),
        workHours: Math.round(workHours * 1000) / 1000
      };
    }) || [];

    // 统计设备状态（基于机器状态 machine_status 判定，与设备列表口径一致）
    // 机器状态语义：开机→运行中、调机→调机中、修机/维修→修机、其他→停机/空闲
    const totalEquipment = machines?.length || 40;
    const runningMachineIds = new Set<number>();  // 开机（运行中）
    const setupMachineIds = new Set<number>();  // 调机中
    const repairMachineIds = new Set<number>();  // 修机/维修
    const idleMachineIds = new Set<number>();  // 停机/空闲

    // 以「是否有进行中作业」判定运行中：调机 / 修机 以人工标记优先
    const activeMachineIds = new Set<number>();
    machineOps?.forEach(op => {
      if (!op.end_time) activeMachineIds.add(op.machine_id);
    });
    // 补充跨天未下机的作业（当天查询条件可能取不到）
    const { data: openOps } = await client
      .from('employee_machines')
      .select('machine_id')
      .filter('end_time', 'is', null);
    openOps?.forEach((op: { machine_id: number }) => activeMachineIds.add(op.machine_id));

    machines?.forEach(m => {
      if (m.machine_status === '调机') {
        setupMachineIds.add(m.id);
        return;
      }
      if (m.machine_status === '修机' || m.machine_status === '维修') {
        repairMachineIds.add(m.id);
        return;
      }
      if (activeMachineIds.has(m.id)) {
        runningMachineIds.add(m.id);
        return;
      }
      idleMachineIds.add(m.id);
    });

    // 运行设备：开机状态机器；调机设备：调机状态机器
    // 修机设备：修机/维修状态机器；停机/空闲设备：其余设备
    const runningEquipment = runningMachineIds.size;
    const setupEquipment = setupMachineIds.size;
    const repairEquipment = repairMachineIds.size;
    const idleEquipment = idleMachineIds.size;

    const runningRate = totalEquipment > 0 ? Math.round(((runningEquipment + setupEquipment) / totalEquipment) * 100) : 0;

    const summary = {
      totalEquipment,
      runningEquipment,
      setupEquipment,
      stoppedEquipment: repairEquipment,
      idleEquipment,
      runningRate,
      totalRecords: records.length,
      runningRecords: runningCount,
      setupRecords: setupCount,
      completedRecords: completedCount
    };

    // 统计留痕：记录本次设备运行报表统计访问（不阻塞主流程）
    void this.logReportAccess(
      'equipment',
      operatorNo,
      operatorName,
      { date, machine: machine ?? null },
      { ...summary, suggestedDate: suggestedDate ?? null }
    ).catch(err => console.error('统计留痕写入失败:', err));

    return {
      summary,
      records,
      suggestedDate, // 当天无数据时返回最近有数据的日期
      equipment: machines?.map(m => {
        const machineStatus = m.machine_status;
        let status: 'running' | 'setup' | 'stopped' = 'stopped';
        if (machineStatus === '开机') {
          status = 'running';
        } else if (machineStatus === '调机') {
          status = 'setup';
        }

        return {
          id: m.id.toString(),
          name: m.machine_no || `CNC-${m.id}`,
          model: 'VMC-850',
          status
        };
      }) || []
    };
  }

  /**
   * 生成单条设备操作记录的 80×50mm 标签 PDF（Buffer）。
   * 适用于热敏/条码标签打印机，页面尺寸即标签物理尺寸。
   */
  async generateEquipmentLabelPdf(recordId: number): Promise<Buffer> {
    const client = getSupabaseClient();

    const { data: op, error } = await client
      .from('employee_machines')
      .select(`
        id, machine_id, employee_id, start_time, end_time,
        part_number, process_name, cavity_count, setup_time,
        output_quantity, production_time, updated_by, created_at, setup_person,
        status
      `)
      .eq('id', recordId)
      .maybeSingle();

    if (error) {
      console.error('查询标签记录失败:', error);
      throw new Error('查询操作记录失败');
    }
    if (!op) {
      throw new Error('操作记录不存在');
    }

    const [{ data: emp }, { data: updater }, { data: machine }] = await Promise.all([
      op.employee_id
        ? client.from('employees').select('name, employee_no, team, shift').eq('id', op.employee_id).maybeSingle()
        : Promise.resolve({ data: null }),
      op.updated_by
        ? client.from('employees').select('name').eq('id', op.updated_by).maybeSingle()
        : Promise.resolve({ data: null }),
      op.machine_id
        ? client.from('cnc_machines').select('machine_no, name').eq('id', op.machine_id).maybeSingle()
        : Promise.resolve({ data: null })
    ]);

    const machineNo = machine?.machine_no || `CNC-${op.machine_id}`;
    const output = op.output_quantity ?? 0;
    const cavity = op.cavity_count ?? 0;
    const realQty = cavity > 0 ? output * cavity : output;
    const fmtDuration = (mins: number | null) => {
      if (mins === null || mins === undefined) return '-';
      const h = Math.floor(mins / 60);
      const m = Math.round(mins % 60);
      return h > 0 ? `${h}小时${m > 0 ? m + '分' : ''}` : `${m}分`;
    };
    const teamNameMap: Record<string, string> = { A: '管理', B: '班组B', C: '班组C', D: '后处理组' };
    const shiftNameMap: Record<string, string> = { day: '白班', night: '夜班', rotating: '轮班' };
    const teamName = emp?.team ? teamNameMap[emp.team] || `班组${emp.team}` : '-';
    const rawShift = (emp as { shift?: string | null } | null)?.shift || '';
    const shiftName = rawShift ? shiftNameMap[rawShift] || rawShift : '-';
    const statusMap: Record<string, string> = { running: '运行中', idle: '空闲', offline: '离线' };
    const statusText = statusMap[op.status] || (op.end_time ? '已完成' : '在机中');

    // 80mm x 50mm -> pt (1mm ≈ 2.83465pt)
    const W = 226.77;
    const H = 141.73;
    const doc = new PDFDocument({ size: [W, H], margin: 0 });

    try {
      doc.registerFont('cn', path.join(__dirname, 'assets', 'wqy-microhei.ttf'));
    } catch (e) {
      console.error('标签字体加载失败，回退内置字体:', e);
    }
    const font = (f: string) => { try { doc.font(f); } catch { /* noop */ } return doc; };

    const M = 8; // 边距
    // 外边框
    doc.lineWidth(0.8).rect(M / 2, M / 2, W - M, H - M).stroke('#111111');

    // 标签二维码：精简为记录短码（扫码后由后端按记录ID回填明细，从而可直接生成订单明细），不再内嵌冗长中文快照
    // 标签二维码：紧凑 JSON，扫码即可读出机台/料号/操作员/时长/产量，并保留记录ID(rid)用于生成订单
    const qrData = {
      v: 1,
      ty: 'em',
      rid: recordId,
      m: machineNo,
      p: op.part_number || '',
      o: emp ? emp.name : '',
      s: op.setup_time || 0,
      pt: op.production_time || 0,
      t: realQty,
      c: cavity || 0,
    };
    const qrPayload = JSON.stringify(qrData);
    let qrPng: Buffer | null = null;
    try {
      qrPng = await QRCode.toBuffer(qrPayload, { type: 'png', width: 680, margin: 1, errorCorrectionLevel: 'H' });
    } catch (e) {
      console.error('标签二维码生成失败:', e);
    }

    // 顶部标题条：左侧机台号，右侧当班产量（通栏黑底白字），料号放到信息区，避免标题文字重叠
    const titleH = 17;
    doc.rect(M / 2, M / 2, W - M, titleH).fill('#111111');
    font('cn').fontSize(11).fill('#ffffff').text(
      `机台 ${machineNo}`,
      M, M / 2 + 2.6,
      { width: W - 2 * M - 70, height: titleH - 3, align: 'left', lineBreak: false }
    );
    font('cn').fontSize(10).fill('#ffffff').text(
      `产量 ${realQty}个`,
      W / 2, M / 2 + 3,
      { width: W / 2 - M, height: titleH - 3, align: 'right', lineBreak: false }
    );

    // 信息区布局：左信息列 + 右侧大二维码（二维码约占一半版面）
    const labelColor = '#6b7280';
    const valColor = '#111827';
    const contentTop = M / 2 + titleH + 4;
    const footerH = 13;
    const footerTop = H - M / 2 - footerH;
    // 预留 3pt 安全间距，确保最后一行文字底部不越过页脚分隔线
    const contentBottom = footerTop - 3;

    // 二维码净尺寸（pt，≈31mm）：大二维码便于扫码
    const qrBox = 88;
    const qrPad = 4;                               // 白底留白
    const qrX = W - M - qrBox - qrPad;
    const qrOuter = qrBox + qrPad * 2;             // 含白边 ≈96pt

    const infoX = M;
    const infoW = qrX - 6 - infoX;                 // 左侧信息可用宽
    const fontSize = 7;
    const labelW = 24;

    const fullLine = (label: string, value: string, yy: number, color = valColor, fs = fontSize) => {
      font('cn').fontSize(fontSize).fill(labelColor).text(label, infoX, yy, { width: labelW, lineBreak: false });
      font('cn').fontSize(fs).fill(color).text(
        value || '-', infoX + labelW + 1, yy,
        { width: infoW - labelW - 1, lineBreak: false, ellipsis: true }
      );
    };

    // 左侧信息 8 行（料号…时段）在摘要区下方均分，避免覆盖摘要；产量已移至顶部标题条
    const lineCount = 8;
    const lineH = fontSize + 0.4;                 // 单行文字实际高度（含字高余量）
    const gridTop = contentTop;                   // 网格起始 y：标题条之后
    const gap = (contentBottom - gridTop - lineH) / (lineCount - 1);
    const yRows = Array.from({ length: lineCount }, (_, i) => gridTop + i * gap);
    let ri = 0;
    fullLine('料号', op.part_number || '无料号', yRows[ri++]);
    fullLine('工序', op.process_name || '-', yRows[ri++]);
    fullLine('状态', statusText, yRows[ri++], '#c0392b');
    fullLine('班次', `${teamName}·${shiftName}`, yRows[ri++]);
    fullLine('操作员', emp ? `${emp.name}${emp.employee_no ? `/${emp.employee_no}` : ''}` : '-', yRows[ri++]);
    fullLine('调机', op.setup_person || '-', yRows[ri++]);
    fullLine('时长', `${fmtDuration(op.setup_time)}/${fmtDuration(op.production_time)}`, yRows[ri++]);
    const endStr = op.end_time ? formatDateTime(op.end_time).slice(5, 16) : '在机';
    fullLine('时段', `${formatDateTime(op.start_time).slice(5, 16)}~${endStr}`, yRows[ri++], op.end_time ? valColor : '#c0392b', op.end_time ? fontSize : 6.6);

    // 右侧大二维码（白底+边框，底部与内容区对齐，避免越过页脚分隔线）
    if (qrPng) {
      const qrTop = contentBottom - qrOuter;
      doc.lineWidth(0.6).rect(qrX - qrPad, qrTop, qrOuter, qrOuter).fillAndStroke('#ffffff', '#9aa0aa');
      doc.image(qrPng, qrX, qrTop + qrPad, { width: qrBox, height: qrBox });
    }

    // 底部记录号 + 填报人（分隔线）
    doc.lineWidth(0.4).moveTo(M, footerTop).lineTo(W - M, footerTop).stroke('#d8dbe0');
    font('cn').fontSize(6).fill('#8a8f99').text(
      `#${op.id}${updater?.name ? `  填报:${updater.name}` : ''}  ${formatDateTime(op.created_at).slice(5, 16)}`,
      M, footerTop + 3.2, { width: W - 2 * M, lineBreak: false, ellipsis: true }
    );

    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c as Buffer));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.end();
    });
    return pdfBuffer;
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
    
    await Promise.all(employees.map(async (emp) => {
      const { error } = await client
        .from('employees')
        .update({ team: emp.team, shift: emp.shift })
        .eq('id', emp.id);
      
      if (error) {
        console.error(`更新员工${emp.id}班次失败:`, error);
      } else {
        results.push(emp.id);
      }
    }));

    return {
      success: true,
      updatedCount: results.length
    };
  }

  // 导出生产日报Excel
  async exportProductionReport(date: string, shift: string) {
    const data = await this.getProductionReport(date, shift, 'day');
    const XLSX = require('xlsx');
    
    const wb = XLSX.utils.book_new();
    
    // 生产统计表
    const statsData = [
      ['生产日报统计'],
      ['日期', date],
      ['班次', shift === 'day' ? '白班' : '夜班'],
      [],
      ['指标', '数值'],
      ['开机率(%)', data.stats?.startupRate || 0],
      ['活动机台(台)', data.stats?.activeMachines || 0],
      ['总产量(件)', data.stats?.totalOutput || 0],
      ['生产时间(小时)', data.stats?.totalHours || 0],
      ['参与员工(人)', data.stats?.employeeCount || 0],
      ['生产料号(种)', data.stats?.partNumberCount || 0],
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(statsData);
    XLSX.utils.book_append_sheet(wb, ws1, '生产统计');
    
    // 机器操作记录
    if (data.machineOperations && data.machineOperations.length > 0) {
      const opsData = [
        ['机器编号', '操作员', '工号', '状态', '开始时间', '结束时间', '工时(小时)']
      ];
      data.machineOperations.forEach((op: any) => {
        opsData.push([
          op.machineNo,
          op.operatorName,
          op.operatorNo,
          op.status === 'running' ? '运行中' : '修机',
          op.startTime,
          op.endTime || '',
          op.hours || 0
        ]);
      });
      const ws2 = XLSX.utils.aoa_to_sheet(opsData);
      XLSX.utils.book_append_sheet(wb, ws2, '机器操作记录');
    }
    
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  // 导出人员考勤Excel
  async exportAttendanceReport(startDate: string, endDate: string, team: string) {
    const client = getSupabaseClient();
    
    // 计算最近60天的日期范围
    const today = new Date();
    const day60Ago = new Date(today);
    day60Ago.setDate(day60Ago.getDate() - 59);
    const dateRangeStart = day60Ago.toISOString().split('T')[0];
    const dateRangeEnd = today.toISOString().split('T')[0];
    
    // 获取员工数据
    const adminEmployeeNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];
    let employeesQuery = client
      .from('employees')
      .select('*')
      .not('employee_no', 'in', `("${adminEmployeeNos.join('","')}")`);
    
    if (team && team !== '全部班组') {
      const teamValue = team.replace('班组', '');
      employeesQuery = employeesQuery.eq('team', teamValue);
    }
    
    const { data: employees } = await employeesQuery;
    
    // 获取60天内的考勤数据
    const { data: attendances } = await client
      .from('attendance_records')
      .select('*')
      .gte('clock_in_time', `${dateRangeStart} 00:00:00`)
      .lte('clock_in_time', `${dateRangeEnd} 23:59:59`);
    
    // 生成60天日期列表
    const dateList: string[] = [];
    for (let i = 59; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      dateList.push(d.toISOString().split('T')[0]);
    }
    
    // 计算真实工时的函数 - 剔除休息时间
    const calculateRealHours = (clockIn: Date, clockOut: Date): number => {
      let totalMs = clockOut.getTime() - clockIn.getTime();
      
      // 遍历每一小时，检查是否需要扣除休息时间
      const tempStart = new Date(clockIn);
      while (tempStart < clockOut) {
        const hour = getBeijingHour(tempStart);
        const tempEnd = new Date(tempStart);
        tempEnd.setHours(getBeijingHour(tempStart) + 1, 0, 0, 0);
        
        if (tempEnd > clockOut) {
          break;
        }
        
        // 检查这一小时是否包含休息时段
        // 12点休息半小时 (12:00-12:30)
        if (hour === 12) {
          const restStart = new Date(tempStart);
          restStart.setHours(12, 0, 0, 0);
          const restEnd = new Date(tempStart);
          restEnd.setHours(12, 30, 0, 0);
          
          if (clockIn < restEnd && clockOut > restStart) {
            const overlapStart = restStart > clockIn ? restStart : clockIn;
            const overlapEnd = restEnd < clockOut ? restEnd : clockOut;
            totalMs -= overlapEnd.getTime() - overlapStart.getTime();
          }
        }
        
        // 17:30休息半小时 (17:30-18:00) - 下午五点半
        if (hour === 17) {
          const restStart = new Date(tempStart);
          restStart.setHours(17, 30, 0, 0);
          const restEnd = new Date(tempStart);
          restEnd.setHours(18, 0, 0, 0);
          
          if (clockIn < restEnd && clockOut > restStart) {
            const overlapStart = restStart > clockIn ? restStart : clockIn;
            const overlapEnd = restEnd < clockOut ? restEnd : clockOut;
            totalMs -= overlapEnd.getTime() - overlapStart.getTime();
          }
        }
        
        // 0点休息1小时 (00:00-01:00)
        if (hour === 0) {
          const restStart = new Date(tempStart);
          restStart.setHours(0, 0, 0, 0);
          const restEnd = new Date(tempStart);
          restEnd.setHours(1, 0, 0, 0);
          
          if (clockIn < restEnd && clockOut > restStart) {
            const overlapStart = restStart > clockIn ? restStart : clockIn;
            const overlapEnd = restEnd < clockOut ? restEnd : clockOut;
            totalMs -= overlapEnd.getTime() - overlapStart.getTime();
          }
        }
        
        tempStart.setTime(tempEnd.getTime());
      }
      
      return totalMs / 3600000; // 转换为小时
    };
    
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    
    // 考勤汇总
    const summaryData = [
      ['人员考勤报表'],
      ['日期范围', `${startDate} 至 ${endDate}`],
      ['班组', team || '全部'],
      [],
      ['汇总项目', '数值'],
      ['应出勤人数', employees?.length || 0],
      ['实出勤人数', attendances?.filter(a => a.clock_in_time).length || 0],
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, ws1, '考勤汇总');
    
    // 人员明细（含60天每日工时）
    if (employees && employees.length > 0) {
      // 表头：基本信息 + 每日工时 + 汇总
      const headers = ['姓名', '工号', '班组', '班次', ...dateList.map(d => d.slice(5)), '总工时(小时)', '真实工时(小时)', '迟到次数', '早退次数'];
      const empData = [headers];
      
      employees.forEach((e: any) => {
        const empAttendances = attendances?.filter(a => a.employee_id === e.id) || [];
        
        // 计算每日工时
        const dailyHours: { [date: string]: number } = {};
        const dailyRealHours: { [date: string]: number } = {};
        
        empAttendances.forEach((a: any) => {
          if (a.clock_in_time && a.clock_out_time) {
            const recordDate = new Date(a.clock_in_time).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
            const start = new Date(a.clock_in_time);
            const end = new Date(a.clock_out_time);
            
            // 总工时也扣除休息时段
            const hours = calculateWorkingHours(start, end);
            const realHours = calculateRealHours(start, end);
            
            dailyHours[recordDate] = (dailyHours[recordDate] || 0) + hours;
            dailyRealHours[recordDate] = (dailyRealHours[recordDate] || 0) + realHours;
          }
        });
        
        // 计算汇总
        const totalHours = Object.values(dailyHours).reduce((a, b) => a + b, 0);
        const realTotalHours = Object.values(dailyRealHours).reduce((a, b) => a + b, 0);
        const lateCount = empAttendances.filter(a => a.is_late).length;
        const earlyLeaveCount = empAttendances.filter(a => a.is_early_leave).length;
        
        const row = [
          e.name || '员工',
          e.employee_no || `EMP${e.id}`,
          e.team || 'A',
          e.shift === 'day' ? '白班' : e.shift === 'night' ? '夜班' : '轮班',
          ...dateList.map(d => (dailyHours[d] || 0).toFixed(1)),
          totalHours.toFixed(1),
          realTotalHours.toFixed(1),
          lateCount,
          earlyLeaveCount
        ];
        
        empData.push(row);
      });
      
      const ws2 = XLSX.utils.aoa_to_sheet(empData);
      
      // 设置列宽
      ws2['!cols'] = [
        { wch: 10 }, // 姓名
        { wch: 10 }, // 工号
        { wch: 6 },  // 班组
        { wch: 6 },  // 班次
        ...dateList.map(() => ({ wch: 5 })), // 每日工时
        { wch: 12 }, // 总工时
        { wch: 12 }, // 真实工时
        { wch: 8 },  // 迟到次数
        { wch: 8 },  // 早退次数
      ];
      
      XLSX.utils.book_append_sheet(wb, ws2, '人员明细');
    }
    
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  // 导出物料台账Excel
  async exportMaterialReport(date: string, category: string, orderId?: string) {
    const data = await this.getMaterialReport(date, orderId);
    const XLSX = require('xlsx');
    
    const wb = XLSX.utils.book_new();
    
    // 物料明细表
    const detailHeaders = ['订单号', '客户名称', '产品名称', '料号', '工序', '一模出(个)', '当班产量(模)', '真实个数(个)', '机器', '操作员', '生产时间'];
    const detailData = [detailHeaders];
    
    if (data.records && data.records.length > 0) {
      data.records.forEach((m: any) => {
        const cavityCount = m.cavityCount || 0; // 一模出
        const outputQuantity = m.outputQuantity || 0; // 当班产量(模)
        const realQuantity = cavityCount * outputQuantity; // 真实个数 = 一模出 × 当班产量
        detailData.push([
          m.orderNo || '-',
          m.customerName || '-',
          m.productName || '-',
          m.partNumber || '-',
          m.processName || '-',
          cavityCount,
          outputQuantity,
          realQuantity,
          m.machineNo || '-',
          m.operatorName || '-',
          m.startTime || '-',
        ]);
      });
    }
    
    const ws1 = XLSX.utils.aoa_to_sheet(detailData);
    // 设置列宽
    ws1['!cols'] = [
      { wch: 15 }, // 订单号
      { wch: 15 }, // 客户名称
      { wch: 20 }, // 产品名称
      { wch: 15 }, // 料号
      { wch: 10 }, // 工序
      { wch: 10 }, // 一模出(个)
      { wch: 12 }, // 当班产量(模)
      { wch: 12 }, // 真实个数(个)
      { wch: 15 }, // 机器
      { wch: 10 }, // 操作员
      { wch: 20 }, // 生产时间
    ];
    XLSX.utils.book_append_sheet(wb, ws1, '物料明细');
    
    // 物料汇总表
    const summaryData = [
      ['物料台账报表'],
      ['日期', date],
      [],
      ['汇总统计', '数量'],
      ['总记录数', data.summary?.totalRecords || 0],
      ['总生产数量(模)', data.summary?.totalOutput || 0],
      ['总真实个数(个)', data.records?.reduce((sum: number, m: any) => sum + (m.cavityCount || 0) * (m.outputQuantity || 0), 0) || 0],
      ['涉及订单数', data.summary?.uniqueOrders || 0],
      ['涉及料号数', data.summary?.uniqueParts || 0],
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, ws2, '物料汇总');
    
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  // 导出设备运行Excel
  async exportEquipmentReport(date: string, days: number = 30) {
    const client = getSupabaseClient();
    const XLSX = require('xlsx');
    
    const trendDays = Math.min(Math.max(Number(days) || 30, 1), 90);
    
    const wb = XLSX.utils.book_new();
    
    // ===== 先创建趋势表（即使当天无数据也应显示，默认30天） =====
    const totalEquipment = 40;
    const thirtyDaysAgo = new Date(date);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - (trendDays - 1));
    const startDate = thirtyDaysAgo.toISOString().split('T')[0];
    
    // 查询范围需要包含夜班数据：夜班从前一天20:00开始
    // 所以查询范围从前一天20:00开始
    const dayBefore = new Date(date);
    dayBefore.setDate(dayBefore.getDate() - trendDays - 1);
    const queryStartDate = dayBefore.toISOString().split('T')[0];
    
    const { data: monthlyRecords } = await client
      .from('employee_machines')
      .select(`
        machine_id,
        output_quantity,
        cavity_count,
        production_time,
        setup_time,
        start_time,
        end_time,
        part_number,
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no, name)
      `)
      .gte('start_time', `${queryStartDate}T20:00:00`)
      .lte('start_time', `${date}T23:59:59`);

    // 按日期统计趋势（包含夜班和白班）
    // 班次划分：夜班(00:00-08:00和20:00-24:00)，白班(08:00-20:00)
    const dailyStats: Record<string, {
      date: string;
      output: number;
      production_time: number;
      production_time_sum: number;
      setup_time_sum: number;
      work_hours: number;
      part_number_count: number;
      idle_time: number;
      utilization_rate: number;
      record_count: number;
      night_shift_output: number;
      day_shift_output: number;
      night_shift_hours: number;
      day_shift_hours: number;
    }> = {};
    const dailyPartNumbers: Record<string, Set<string>> = {};

    // 初始化趋势日期
    const WORK_SECONDS_PER_DAY = 79200; // 22小时（扣除休息时间）
    for (let i = 0; i < trendDays; i++) {
      const d = new Date(date);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      dailyStats[dateStr] = {
        date: dateStr,
        output: 0,
        production_time: 0,
        production_time_sum: 0,
        setup_time_sum: 0,
        work_hours: 0,
        part_number_count: 0,
        idle_time: WORK_SECONDS_PER_DAY,
        utilization_rate: 0,
        record_count: 0,
        night_shift_output: 0,
        day_shift_output: 0,
        night_shift_hours: 0,
        day_shift_hours: 0
      };
      dailyPartNumbers[dateStr] = new Set();
    }

    // 处理月度数据，按班次分配到日期
    for (const record of monthlyRecords || []) {
      if (record.start_time) {
        const startTime = new Date(record.start_time);
        const startHour = getBeijingHour(startTime);
        const recordDate = startTime.toISOString().split('T')[0];
        const outputQty = Number(record.output_quantity) || 0;
        const cavityCount = Number(record.cavity_count) || 1;
        const actualOutput = outputQty * cavityCount; // 真实产量 = 产量 × 一模出几个
        const prodTime = Number(record.production_time) || 0;
        const setupTime = Number(record.setup_time) || 0;

        // 判断班次：
        // 00:00-08:00 -> 夜班下半段，归属到recordDate
        // 08:00-20:00 -> 白班，归属到recordDate
        // 20:00-24:00 -> 夜班上半段，归属到recordDate
        const isNightShift = startHour < 8 || startHour >= 20;
        const isDayShift = startHour >= 8 && startHour < 20;

        if (dailyStats[recordDate]) {
          dailyStats[recordDate].output += actualOutput;
          dailyStats[recordDate].production_time += prodTime;
          dailyStats[recordDate].production_time_sum += outputQty * prodTime;
          dailyStats[recordDate].setup_time_sum += outputQty * setupTime;
          dailyStats[recordDate].record_count += 1;

          if (isNightShift) {
            dailyStats[recordDate].night_shift_output += actualOutput;
          }
          if (isDayShift) {
            dailyStats[recordDate].day_shift_output += actualOutput;
          }

          if (record.start_time) {
            const startTime = new Date(record.start_time);
            const endTime = record.end_time ? new Date(record.end_time) : new Date();
            const hours = calculateWorkingHours(startTime, endTime);
            dailyStats[recordDate].work_hours += hours;
            
            if (isNightShift) {
              dailyStats[recordDate].night_shift_hours += hours;
            }
            if (isDayShift) {
              dailyStats[recordDate].day_shift_hours += hours;
            }
          }

          if (record.part_number && dailyPartNumbers[recordDate]) {
            dailyPartNumbers[recordDate].add(record.part_number);
          }
        }
      }
    }

    // 计算每天的料号数量和利用率
    for (const d of Object.keys(dailyStats)) {
      dailyStats[d].part_number_count = dailyPartNumbers[d]?.size || 0;
      const maxWorkHoursPerDay = totalEquipment * 22; // 22小时工作时间
      const workTimeHours = dailyStats[d].work_hours;
      dailyStats[d].utilization_rate = maxWorkHoursPerDay > 0 
        ? Math.round((workTimeHours / maxWorkHoursPerDay) * 100 * 100) / 100 
        : 0;
      dailyStats[d].idle_time = Math.max(0, maxWorkHoursPerDay - workTimeHours) * 3600;
    }

    // ===== 生成趋势表（天数可由通知设置配置，默认30天）=====
    const trendSheetName = `${trendDays}天趋势`;
    const trendData: (string | number)[][] = [
      [`设备运行趋势（最近${trendDays}天）`],
      ['日期', '产量(个)', '生产时间(秒)', '装夹时间(秒)', '工时(小时)', '料号数', '记录数', '稼动率(%)', '夜班产量', '白班产量'],
    ];
    const sortedTrendDates = Object.keys(dailyStats).sort();
    for (const d of sortedTrendDates) {
      const s = dailyStats[d];
      trendData.push([
        d,
        s.output,
        Math.round(s.production_time),
        Math.round(s.setup_time_sum),
        Math.round(s.work_hours * 100) / 100,
        s.part_number_count,
        s.record_count,
        s.utilization_rate,
        s.night_shift_output,
        s.day_shift_output,
      ]);
    }
    const wsTrend = XLSX.utils.aoa_to_sheet(trendData);
    wsTrend['!cols'] = [
      { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(wb, wsTrend, trendSheetName);

	    // ===== 直接查询当天记录（分夜班和白班）=====
    // 生产日：前一天20:00到当天20:00，构成完整24小时
    // 夜班：前一天20:00到当天08:00（隔夜夜班归属当天报表）
    // 白班：当天08:00到当天20:00
    const prevDateStr = productionPrevDate(date);
    
    // 夜班数据查询（前一天20:00 ~ 当天08:00）
    const { data: nightRecords, error: nightError } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        status,
        start_time,
        end_time,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        output_quantity,
        production_time,
        updated_by,
        note,
        machine_status,
        production_info_saved_at,
        setup_person,
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no, name, machine_status),
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no, team),
        updater:employees!employee_machines_updated_by_fkey(name)
      `)
      .gte('start_time', `${prevDateStr}T20:00:00`)
      .lt('start_time', `${date}T08:00:00`)
      .order('machine_id', { ascending: true });

    // 白班数据查询
    const { data: dayRecords, error: dayError } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        status,
        start_time,
        end_time,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        output_quantity,
        production_time,
        updated_by,
        note,
        machine_status,
        production_info_saved_at,
        setup_person,
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no, name, machine_status),
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no, team),
        updater:employees!employee_machines_updated_by_fkey(name)
      `)
      .gte('start_time', `${date}T08:00:00`)
      .lt('start_time', `${date}T20:00:00`)
      .order('machine_id', { ascending: true });

    if (nightError) {
      console.error('查询夜班设备记录失败:', nightError);
    }
    if (dayError) {
      console.error('查询白班设备记录失败:', dayError);
    }

    // 合并夜班和白班记录，添加班组标识
    const nightRecordsWithShift = (nightRecords || []).map((r: any) => ({ ...r, shift: '夜班' }));
    const dayRecordsWithShift = (dayRecords || []).map((r: any) => ({ ...r, shift: '白班' }));
    const allRecords = [...nightRecordsWithShift, ...dayRecordsWithShift];

    // 不去重，显示所有记录
    // 员工可以多次扫码上机/下机，每次都会创建一条记录
    // 班长提交生产信息时，只更新当前 active 的记录（end_time 为 null）
    // 产量只计算在班长提交的那条记录上（即 production_info_saved_at 不为空的记录）
    const recordsList = allRecords;

    // 使用所有记录进行后续处理
    const machineIds = recordsList.map((r: any) => r.machine_id);
    
    // 批量查询 machine_production_info 表中的 updated_by 与调机员
    let productionUpdaters: Record<number, { updater_id: number; updater_name: string; setup_person: string }> = {};
    if (machineIds.length > 0) {
      const { data: productionInfo } = await client
        .from('machine_production_info')
        .select('machine_id, updated_by, setup_person, updater:employees!machine_production_info_updated_by_fkey(name)')
        .in('machine_id', machineIds)
        .not('updated_by', 'is', null);
      
      if (productionInfo) {
        for (const pi of productionInfo) {
          if (pi.updated_by && !productionUpdaters[pi.machine_id]) {
            productionUpdaters[pi.machine_id] = {
              updater_id: pi.updated_by,
              updater_name: (pi.updater as any)?.name || '',
              setup_person: pi.setup_person || ''
            };
          }
        }
      }
    }

    // 设备汇总数据（将合并到设备效率统计表中）
    // totalEquipment 已在前面定义
    const runningCount = recordsList.filter((r: any) => r.status === 'active' && (r.cnc_machines as any)?.machine_status === '开机')?.length || 0;
    const setupCount = recordsList.filter((r: any) => (r.cnc_machines as any)?.machine_status === '调机')?.length || 0;
    const stoppedCount = totalEquipment - runningCount - setupCount;
    
    // 设备明细（按用户要求的字段顺序）
    // 基础信息：机器编号、设备名称、机器运行状态、上机人员、班组
    // 生产核心：料号、工序、一模出(个)
    // 时间数据：装夹时间(秒)、装夹时间总和(秒)、生产时间(秒)、生产时间总和(秒)
    // 产量数据：当班产量
    // 其他：开始时间、结束时间、工时(秒)、填写人员、保存时间、备注
    // 使用去重后的数据，避免同一员工同一机器重复统计
    if (recordsList && recordsList.length > 0) {
      const detailData = [
        ['=== 基础信息 ===', '', '', '', '', '', '=== 生产核心 ===', '', '', '=== 时间数据 ===', '', '', '=== 产量数据 ===', '', '=== 其他信息 ===', '', '', '', '', '', ''],
        ['机器编号', '设备名称', '机器状态', '上机人员', '班组', '调机员', '料号', '工序', '一模出(个)', '装夹时间(秒)', '装夹时间总和(秒)', '生产时间(秒)', '生产时间总和(秒)', '当班产量(模)', '真实个数(个)', '开始时间', '结束时间', '工时(秒)', '填写人员', '保存时间', '备注']
      ];
      
      for (const record of recordsList) {
        const machine = (record.cnc_machines || {}) as { machine_no?: string; name?: string; machine_status?: string };
        const employee = (record.employees || {}) as { name?: string; employee_no?: string; team?: string };
        const updater = (record.updater || {}) as { name?: string };
        
        // 优先使用 employee_machines.updated_by，否则从 machine_production_info 获取
        let updaterName = updater.name || '';
        if (!updaterName && record.machine_id && productionUpdaters[record.machine_id]) {
          updaterName = productionUpdaters[record.machine_id].updater_name;
        }
        
        // 调机员：优先记录上的 setup_person，否则从 machine_production_info 获取
        let setupPerson = (record as any).setup_person || '';
        if (!setupPerson && record.machine_id && productionUpdaters[record.machine_id]) {
          setupPerson = productionUpdaters[record.machine_id].setup_person;
        }
        
        // 计算工时（扣除休息时段）
        let workHours = 0;
        if (record.start_time) {
          const startTime = new Date(record.start_time);
          const endTime = record.end_time ? new Date(record.end_time) : new Date();
          workHours = Math.min(calculateWorkingHours(startTime, endTime), 24);
        }
        
        // 机器状态：优先使用保存的历史状态，否则使用当前机器状态
        const machineStatus = record.machine_status || machine.machine_status || '开机';
        
        // 格式化时间（北京时间）
        const formatTime = (time: string | null) => {
          if (!time) return '';
          try {
            const d = new Date(time);
            return d.toLocaleString('zh-CN', {
              timeZone: 'Asia/Shanghai',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false
            }).replace(/\//g, '-');
          } catch {
            return '';
          }
        };
        
        // 计算时间总和（转换为秒，取整）
        const outputQty = Number(record.output_quantity) || 0;
        const setupTimeSeconds = Math.round(Number(record.setup_time) || 0); // 装夹时间(秒)
        const productionTimeSeconds = Math.round(Number(record.production_time) || 0); // 生产时间(秒)
        const setupTimeTotalSeconds = outputQty * setupTimeSeconds; // 装夹时间总和(秒)
        const productionTimeTotalSeconds = outputQty * productionTimeSeconds; // 生产时间总和(秒)
        const cavityCount = Number(record.cavity_count) || 0; // 一模出
        const realQuantity = cavityCount * outputQty; // 真实个数 = 一模出 × 当班产量
        const workHoursSeconds = Math.round(workHours * 3600); // 工时(秒)
        
        // 格式化保存时间
        const savedTime = record.production_info_saved_at ? formatTime(record.production_info_saved_at) : '';
        
        detailData.push([
          // 基础信息
          machine.machine_no || '',
          machine.name || '',
          machineStatus,
          employee.name || '',
          record.shift || '', // 班组（夜班/白班）
          setupPerson, // 调机员
          // 生产核心
          record.part_number || '',
          record.process_name || '',
          cavityCount,
          // 时间数据（秒，整数）
          setupTimeSeconds || '',
          setupTimeTotalSeconds || '',
          productionTimeSeconds || '',
          productionTimeTotalSeconds || '',
          // 产量数据
          outputQty,
          realQuantity,
          // 其他信息
          formatTime(record.start_time),
          formatTime(record.end_time),
          workHoursSeconds || '',
          updaterName,
          savedTime,
          record.note || ''
        ]);
      }
      
      const ws2 = XLSX.utils.aoa_to_sheet(detailData);
      // 合并标题行单元格
      ws2['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },  // 基础信息（含调机员）
        { s: { r: 0, c: 6 }, e: { r: 0, c: 8 } },  // 生产核心
        { s: { r: 0, c: 9 }, e: { r: 0, c: 12 } },  // 时间数据
        { s: { r: 0, c: 13 }, e: { r: 0, c: 14 } },  // 产量数据（当班产量+真实个数）
        { s: { r: 0, c: 15 }, e: { r: 0, c: 20 } }, // 其他信息
      ];
      // 设置列宽
      ws2['!cols'] = [
        { wch: 10 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 12 },
        { wch: 14 }, { wch: 12 }, { wch: 10 },
        { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 },
        { wch: 10 }, { wch: 12 },
        { wch: 18 }, { wch: 18 }, { wch: 10 }, { wch: 10 }, { wch: 20 }, { wch: 20 }
      ];
      XLSX.utils.book_append_sheet(wb, ws2, '设备明细');
      
      // 员工汇总统计，包含每台机器的装夹数据（用于计算装夹效率）
      const employeeStats: Record<string, {
        name: string;
        employee_no: string;
        team: string;
        machine_count: number;
        total_output: number;
        total_production_time: number;
        total_production_time_total: number;
        total_setup_time: number;
        total_setup_time_total: number;
        total_work_hours: number;
        machines: string[];
        // 每台机器的装夹数据：{ 装夹时间总和, 装夹次数 }
        perMachineSetup: Record<string, { total_setup_time: number; setup_count: number }>;
      }> = {};
      
      for (const record of recordsList) {
        const employee = (record.employees || {}) as { name?: string; employee_no?: string; team?: string };
        const machine = (record.cnc_machines || {}) as { machine_no?: string };
        const key = employee.employee_no || 'unknown';
        
        if (!employeeStats[key]) {
          employeeStats[key] = {
            name: employee.name || '',
            employee_no: employee.employee_no || '',
            team: employee.team || '',
            machine_count: 0,
            total_output: 0,
            total_production_time: 0,
            total_production_time_total: 0,
            total_setup_time: 0,
            total_setup_time_total: 0,
            total_work_hours: 0,
            machines: [],
            perMachineSetup: {}
          };
        }
        
        // 统计机台数（去重）
        const machineNo = machine.machine_no || '';
        if (machineNo && !employeeStats[key].machines.includes(machineNo)) {
          employeeStats[key].machines.push(machineNo);
          employeeStats[key].machine_count++;
        }
        
        // 累计产量（实际产量 = 当班产量 × 一模出几个）
        const cavityCount = Number(record.cavity_count) || 1;
        if (record.output_quantity) {
          employeeStats[key].total_output += Number(record.output_quantity) * cavityCount;
        }
        
        // 累计生产时间（原值）
        if (record.production_time) {
          employeeStats[key].total_production_time += Number(record.production_time);
        }
        
        // 累计装夹时间（原值）
        if (record.setup_time) {
          employeeStats[key].total_setup_time += Number(record.setup_time);
          
          // 追踪每台机器的装夹数据（用于计算装夹效率）
          if (machineNo) {
            if (!employeeStats[key].perMachineSetup[machineNo]) {
              employeeStats[key].perMachineSetup[machineNo] = { total_setup_time: 0, setup_count: 0 };
            }
            employeeStats[key].perMachineSetup[machineNo].total_setup_time += Number(record.setup_time);
            employeeStats[key].perMachineSetup[machineNo].setup_count += 1;
          }
        }
        
        // 累计生产时间总和（产量 × 生产时间）
        if (record.production_time && record.output_quantity) {
          employeeStats[key].total_production_time_total += Number(record.output_quantity) * Number(record.production_time);
        }
        
        // 累计装夹时间总和（产量 × 装夹时间）
        if (record.setup_time && record.output_quantity) {
          employeeStats[key].total_setup_time_total += Number(record.output_quantity) * Number(record.setup_time);
        }
        
        // 累加工时总和（使用calculateWorkingHours扣除休息时段）
        if (record.start_time) {
          const startTime = new Date(record.start_time);
          const endTime = record.end_time ? new Date(record.end_time) : new Date();
          const hours = Math.min(calculateWorkingHours(startTime, endTime), 24);
          employeeStats[key].total_work_hours += hours;
        }
      }
      
      // 机器效率统计
      const machineEfficiency: Record<string, {
        machine_no: string;
        machine_name: string;
        total_output: number;
        total_production_time: number;
        total_setup_time: number;
        total_production_time_total: number;
        total_setup_time_total: number;
        efficiency: number;
      }> = {};
      
      for (const record of recordsList) {
        const machine = (record.cnc_machines || {}) as { machine_no?: string; name?: string };
        const machineNo = machine.machine_no || '';
        
        if (!machineNo) continue;
        
        if (!machineEfficiency[machineNo]) {
          machineEfficiency[machineNo] = {
            machine_no: machineNo,
            machine_name: machine.name || '',
            total_output: 0,
            total_production_time: 0,
            total_setup_time: 0,
            total_production_time_total: 0,
            total_setup_time_total: 0,
            efficiency: 0
          };
        }
        
        if (record.output_quantity) {
          machineEfficiency[machineNo].total_output += Number(record.output_quantity);
        }
        if (record.production_time) {
          machineEfficiency[machineNo].total_production_time += Number(record.production_time);
        }
        if (record.setup_time) {
          machineEfficiency[machineNo].total_setup_time += Number(record.setup_time);
        }
        // 生产时间总和 = 产量 × 生产时间
        if (record.production_time && record.output_quantity) {
          machineEfficiency[machineNo].total_production_time_total += Number(record.output_quantity) * Number(record.production_time);
        }
        // 装夹时间总和 = 产量 × 装夹时间
        if (record.setup_time && record.output_quantity) {
          machineEfficiency[machineNo].total_setup_time_total += Number(record.output_quantity) * Number(record.setup_time);
        }
      }
      
      // 计算效率（产量/生产时间，每小时产量）
      for (const key of Object.keys(machineEfficiency)) {
        const m = machineEfficiency[key];
        if (m.total_production_time > 0) {
          m.efficiency = Math.round((m.total_output / (m.total_production_time / 3600)) * 100) / 100;
        }
      }
      
      // 员工汇总表
      const employeeSummaryData = [
        ['员工汇总统计'],
        ['日期', date],
        [],
        ['序号', '工号', '姓名', '班组', '操作机台数', '产量汇总(件)', '生产时间(秒)', '生产时间总和(秒)', '装夹时间(秒)', '装夹时间总和(秒)', '平均效率(件/小时)', '装夹效率', '工时总和(小时)']
      ];
      
      let empIndex = 1;
      for (const key of Object.keys(employeeStats)) {
        const emp = employeeStats[key];
        const avgEfficiency = emp.total_production_time_total > 0 
          ? Math.round((emp.total_output / (emp.total_production_time_total / 3600)) * 100) / 100 
          : 0;
        
        // 装夹效率计算：
        // 单个机台装夹效率 = 该机台的总装夹时间 ÷ 装夹次数
        // 员工最终装夹效率 = 所有机台装夹效率的平均值
        let setupEfficiency = 0;
        const machineSetupEfficiencies: number[] = [];
        for (const machineNo of Object.keys(emp.perMachineSetup)) {
          const machineData = emp.perMachineSetup[machineNo];
          if (machineData.setup_count > 0) {
            const machineSetupEff = machineData.total_setup_time / machineData.setup_count;
            machineSetupEfficiencies.push(machineSetupEff);
          }
        }
        if (machineSetupEfficiencies.length > 0) {
          const sum = machineSetupEfficiencies.reduce((a, b) => a + b, 0);
          setupEfficiency = Math.round((sum / machineSetupEfficiencies.length) * 100) / 100;
        }
        
        employeeSummaryData.push([
          String(empIndex++),
          emp.employee_no,
          emp.name,
          emp.team || '',
          String(emp.machine_count),
          String(emp.total_output),
          String(emp.total_production_time),
          String(emp.total_production_time_total),
          String(emp.total_setup_time),
          String(emp.total_setup_time_total),
          String(avgEfficiency),
          String(setupEfficiency),
          String(emp.total_work_hours)
        ] as string[]);
      }
      
      const ws3 = XLSX.utils.aoa_to_sheet(employeeSummaryData);
      ws3['!cols'] = [
        { wch: 6 }, { wch: 10 }, { wch: 10 }, { wch: 8 },
        { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }
      ];
      XLSX.utils.book_append_sheet(wb, ws3, '员工汇总');
      
      
      // 料号工序统计表（合并：按料号分组，每个料号下显示各工序统计）
      // key: `${partNumber}|||${processName}`
      const partProcessStats: Record<string, {
        part_number: string;
        process_name: string;
        total_output: number;
        total_production_time: number;
        total_production_time_sum: number;
        total_setup_time: number;
        total_setup_time_sum: number;
        record_count: number;
      }> = {};

      // 统计料号和工序数据（实际产量 = 当班产量 × 一模出几个）
      for (const record of (recordsList || [])) {
        const cavityCount = Number(record.cavity_count) || 1;
        const output = (record.output_quantity || 0) * cavityCount;
        const rawOutput = record.output_quantity || 0; // 当班产量（用于时间计算）
        const prodTime = record.production_time || 0;
        const setupTime = record.setup_time || 0;
        const partNumber = record.part_number || '未知料号';
        const processName = record.process_name || '未知工序';
        const key = `${partNumber}|||${processName}`;

        if (!partProcessStats[key]) {
          partProcessStats[key] = {
            part_number: partNumber,
            process_name: processName,
            total_output: 0,
            total_production_time: 0,
            total_production_time_sum: 0,
            total_setup_time: 0,
            total_setup_time_sum: 0,
            record_count: 0
          };
        }
        partProcessStats[key].total_output += output; // 实际产量
        partProcessStats[key].total_production_time += prodTime;
        partProcessStats[key].total_production_time_sum += rawOutput * prodTime; // 生产时间总和 = 当班产量 × 生产时间
        partProcessStats[key].total_setup_time += setupTime;
        partProcessStats[key].total_setup_time_sum += rawOutput * setupTime; // 装夹时间总和 = 当班产量 × 装夹时间
        partProcessStats[key].record_count += 1;
      }

      // 按料号分组，每个料号下显示各工序
      const partNumberGroup: Record<string, typeof partProcessStats[string][]> = {};
      for (const stat of Object.values(partProcessStats)) {
        if (!partNumberGroup[stat.part_number]) {
          partNumberGroup[stat.part_number] = [];
        }
        partNumberGroup[stat.part_number].push(stat);
      }

      // 料号工序统计表
      const partProcessData = [
        ['料号工序统计'],
        ['日期', date],
        [],
        ['序号', '料号', '工序名称', '生产数量(件)', '生产时间(秒)', '生产时间总和(秒)', '装夹时间(秒)', '装夹时间总和(秒)', '记录数']
      ];
      
      let ppIndex = 1;
      // 按料号排序（按总产量降序）
      const sortedPartNumbers = Object.entries(partNumberGroup)
        .sort((a, b) => {
          const aTotal = a[1].reduce((sum, s) => sum + s.total_output, 0);
          const bTotal = b[1].reduce((sum, s) => sum + s.total_output, 0);
          return bTotal - aTotal;
        });
      
      for (const [partNumber, processes] of sortedPartNumbers) {
        // 按工序产量排序
        processes.sort((a, b) => b.total_output - a.total_output);
        for (const proc of processes) {
          partProcessData.push([
            String(ppIndex++),
            partNumber,
            proc.process_name,
            String(proc.total_output),
            String(proc.total_production_time),
            String(proc.total_production_time_sum),
            String(proc.total_setup_time),
            String(proc.total_setup_time_sum),
            String(proc.record_count)
          ] as string[]);
        }
      }
      
      const ws4 = XLSX.utils.aoa_to_sheet(partProcessData);
      ws4['!cols'] = [
        { wch: 6 }, { wch: 16 }, { wch: 12 },
        { wch: 12 }, { wch: 12 }, { wch: 14 },
        { wch: 12 }, { wch: 14 }, { wch: 8 }
      ];
      XLSX.utils.book_append_sheet(wb, ws4, '料号工序统计');
      
      // 设备效率统计表（合并设备汇总）
      // 每天工作时间22小时（扣除休息时间），79200秒 = 22 * 3600
      const WORK_SECONDS_PER_DAY = 79200; // 22小时
      const deviceSummaryData = [
        ['设备效率统计'],
        ['日期', date],
        ['公式说明：利用率(%) = (生产时间总和 + 装夹时间总和) / 22小时 × 100%'],
        ['效率说明：效率(件/小时) = 产量 / 生产时间总和(小时)'],
        [],
        ['=== 设备汇总 ==='],
        ['总设备数', totalEquipment],
        ['运行中', runningCount],
        ['调机中', setupCount],
        ['已停机', stoppedCount],
        ['运行率(%)', Math.round((runningCount / totalEquipment) * 100)],
        [],
        ['=== 设备明细 ==='],
        ['序号', '机器编号', '设备名称', '调机员', '产量(件)', '生产时间(小时)', '生产时间总和(小时)', '装夹时间(秒)', '装夹时间总和(秒)', '空置时间(小时)', '效率(件/小时)', '利用率(%)']
      ];
      
      // 使用当天数据计算设备效率
      const deviceSummaryFull: Record<string, {
        machine_no: string;
        machine_name: string;
        setup_person: string;
        total_output: number;
        total_production_time: number;
        total_production_time_sum: number;
        total_setup_time: number;
        total_setup_time_sum: number;
        idle_time: number;
        efficiency: number;
        utilization_rate: number;
      }> = {};
      
      for (const record of recordsList) {
        const machine = (record.cnc_machines || {}) as { machine_no?: string; name?: string };
        const machineNo = machine.machine_no || '';
        if (!machineNo) continue;
        
        const outputQty = Number(record.output_quantity) || 0;
        const prodTime = Number(record.production_time) || 0;
        const setupTime = Number(record.setup_time) || 0;
        
        if (!deviceSummaryFull[machineNo]) {
          const machineSetupPerson = (record as any).setup_person || (record.machine_id && productionUpdaters[record.machine_id]?.setup_person) || '';
          deviceSummaryFull[machineNo] = {
            machine_no: machineNo,
            machine_name: machine.name || '',
            setup_person: machineSetupPerson,
            total_output: 0,
            total_production_time: 0,
            total_production_time_sum: 0,
            total_setup_time: 0,
            total_setup_time_sum: 0,
            idle_time: WORK_SECONDS_PER_DAY,
            efficiency: 0,
            utilization_rate: 0
          };
        } else if (!deviceSummaryFull[machineNo].setup_person) {
          deviceSummaryFull[machineNo].setup_person = (record as any).setup_person || (record.machine_id && productionUpdaters[record.machine_id]?.setup_person) || '';
        }
        
        deviceSummaryFull[machineNo].total_output += outputQty;
        deviceSummaryFull[machineNo].total_production_time += prodTime;
        deviceSummaryFull[machineNo].total_production_time_sum += outputQty * prodTime;
        deviceSummaryFull[machineNo].total_setup_time += setupTime;
        deviceSummaryFull[machineNo].total_setup_time_sum += outputQty * setupTime;
      }
      
      // 计算空置时间和效率
      for (const key of Object.keys(deviceSummaryFull)) {
        const d = deviceSummaryFull[key];
        const totalWorkTime = d.total_production_time_sum + d.total_setup_time_sum;
        d.idle_time = Math.max(0, WORK_SECONDS_PER_DAY - totalWorkTime);
        d.utilization_rate = Math.round((totalWorkTime / WORK_SECONDS_PER_DAY) * 100 * 100) / 100;
        if (d.total_production_time_sum > 0) {
          d.efficiency = Math.round((d.total_output / (d.total_production_time_sum / 3600)) * 100) / 100;
        }
      }
      
      let deviceIndex = 1;
      const sortedDevices = Object.values(deviceSummaryFull).sort((a, b) => a.machine_no.localeCompare(b.machine_no, undefined, { numeric: true }));
      for (const d of sortedDevices) {
        deviceSummaryData.push([
          String(deviceIndex++),
          d.machine_no,
          d.machine_name,
          d.setup_person || '',
          String(d.total_output),
          String(Math.round(d.total_production_time / 36) / 100),
          String(Math.round(d.total_production_time_sum / 36) / 100),
          String(d.total_setup_time),
          String(d.total_setup_time_sum),
          String(Math.round(d.idle_time / 36) / 100),
          String(d.efficiency),
          String(d.utilization_rate)
        ] as string[]);
      }
      
      // 添加汇总行
      const totalOutput = sortedDevices.reduce((sum, d) => sum + d.total_output, 0);
      const totalProdTime = sortedDevices.reduce((sum, d) => sum + d.total_production_time, 0);
      const totalProdTimeSum = sortedDevices.reduce((sum, d) => sum + d.total_production_time_sum, 0);
      const totalSetupTime = sortedDevices.reduce((sum, d) => sum + d.total_setup_time, 0);
      const totalSetupTimeSum = sortedDevices.reduce((sum, d) => sum + d.total_setup_time_sum, 0);
      const totalIdleTime = sortedDevices.reduce((sum, d) => sum + d.idle_time, 0);
      const avgEfficiency = totalProdTimeSum > 0 ? Math.round((totalOutput / (totalProdTimeSum / 3600)) * 100) / 100 : 0;
      const avgUtilization = sortedDevices.length > 0 
        ? Math.round(sortedDevices.reduce((sum, d) => sum + d.utilization_rate, 0) / sortedDevices.length * 100) / 100 
        : 0;
      
      deviceSummaryData.push([]);
      deviceSummaryData.push(['合计', '', '', '', String(totalOutput), String(Math.round(totalProdTime / 36) / 100), String(Math.round(totalProdTimeSum / 36) / 100), String(totalSetupTime), String(totalSetupTimeSum), String(Math.round(totalIdleTime / 36) / 100), String(avgEfficiency), String(avgUtilization)]);
      
      const wsDeviceEfficiency = XLSX.utils.aoa_to_sheet(deviceSummaryData);
      wsDeviceEfficiency['!cols'] = [
        { wch: 6 }, { wch: 10 }, { wch: 14 },
        { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 10 }
      ];
      XLSX.utils.book_append_sheet(wb, wsDeviceEfficiency, '设备效率统计');
    } else {
      // 无当天数据时，趋势表已在前面创建，此处创建带表头的完整统计表（保持导出结构一致）
      // 设备明细表（空数据提示）
      const emptyData = [
        ['提示'],
        [`当日无操作记录，${trendDays}天趋势数据请查看"${trendDays}天趋势"工作表`]
      ];
      const wsEmpty2 = XLSX.utils.aoa_to_sheet(emptyData);
      XLSX.utils.book_append_sheet(wb, wsEmpty2, '设备明细');

      // 员工汇总表（空数据）
      const emptySummaryData = [
        ['员工汇总统计'],
        ['日期', date],
        [],
        ['序号', '工号', '姓名', '班组', '操作机台数', '产量汇总(件)', '生产时间(秒)', '生产时间总和(秒)', '装夹时间(秒)', '装夹时间总和(秒)', '平均效率(件/小时)', '装夹效率', '工时总和(小时)']
      ];
      const wsEmpty3 = XLSX.utils.aoa_to_sheet(emptySummaryData);
      wsEmpty3['!cols'] = [
        { wch: 6 }, { wch: 10 }, { wch: 10 }, { wch: 8 },
        { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }
      ];
      XLSX.utils.book_append_sheet(wb, wsEmpty3, '员工汇总');

      // 料号工序统计表（空数据）
      const emptyPartData = [
        ['料号工序统计'],
        ['日期', date],
        [],
        ['序号', '料号', '工序名称', '生产数量(件)', '生产时间(秒)', '生产时间总和(秒)', '装夹时间(秒)', '装夹时间总和(秒)', '记录数']
      ];
      const wsEmpty4 = XLSX.utils.aoa_to_sheet(emptyPartData);
      wsEmpty4['!cols'] = [
        { wch: 6 }, { wch: 16 }, { wch: 12 },
        { wch: 12 }, { wch: 12 }, { wch: 14 },
        { wch: 12 }, { wch: 14 }, { wch: 8 }
      ];
      XLSX.utils.book_append_sheet(wb, wsEmpty4, '料号工序统计');

      // 设备效率统计表（空数据，保留汇总头）
      const emptyDeviceData = [
        ['设备效率统计'],
        ['日期', date],
        ['公式说明：利用率(%) = (生产时间总和 + 装夹时间总和) / 22小时 × 100%'],
        ['效率说明：效率(件/小时) = 产量 / 生产时间总和(小时)'],
        [],
        ['=== 设备汇总 ==='],
        ['总设备数', totalEquipment],
        ['运行中', runningCount],
        ['调机中', setupCount],
        ['已停机', stoppedCount],
        ['运行率(%)', Math.round((runningCount / totalEquipment) * 100)],
        [],
        ['=== 设备明细 ==='],
        ['序号', '机器编号', '设备名称', '调机员', '产量(件)', '生产时间(小时)', '生产时间总和(小时)', '装夹时间(秒)', '装夹时间总和(秒)', '空置时间(小时)', '效率(件/小时)', '利用率(%)']
      ];
      const wsEmpty5 = XLSX.utils.aoa_to_sheet(emptyDeviceData);
      wsEmpty5['!cols'] = [
        { wch: 6 }, { wch: 10 }, { wch: 14 },
        { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 10 }
      ];
      XLSX.utils.book_append_sheet(wb, wsEmpty5, '设备效率统计');
    }
    
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  // 获取排程报表
  async getScheduleReport(date: string) {
    const client = getSupabaseClient();
    
    // 获取当天所有机器操作记录
    const { data: records, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        status,
        start_time,
        end_time,
        output_quantity,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        production_time,
        note,
        updated_by,
        machine_status,
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no, team),
        updater:employees!employee_machines_updated_by_fkey(name),
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no, name, machine_status)
      `)
      .gte('start_time', `${date} 00:00:00`)
      .lte('start_time', `${date} 23:59:59`)
      .order('machine_id')
      .order('start_time', { ascending: false });

    if (error) {
      console.error('获取排程记录失败:', error);
      return [];
    }

    // 获取所有需要查询填写人员的机器ID
    const machineIds = (records || []).map((r: any) => r.machine_id);
    
    // 批量查询 machine_production_info 表中的 updated_by
    let productionUpdaters: Record<number, { updater_id: number; updater_name: string }> = {};
    if (machineIds.length > 0) {
      const { data: productionInfo } = await client
        .from('machine_production_info')
        .select('machine_id, updated_by, updater:employees!machine_production_info_updated_by_fkey(name)')
        .in('machine_id', machineIds)
        .not('updated_by', 'is', null);
      
      if (productionInfo) {
        for (const pi of productionInfo) {
          if (pi.updated_by && !productionUpdaters[pi.machine_id]) {
            productionUpdaters[pi.machine_id] = {
              updater_id: pi.updated_by,
              updater_name: (pi.updater as any)?.name || ''
            };
          }
        }
      }
    }

    // 计算工时（扣除休息时段）
    return records?.map((r: any) => {
      const startTime = new Date(r.start_time);
      const endTime = r.end_time ? new Date(r.end_time) : new Date();
      
      // 限制在当天范围内
      const dayStart = new Date(`${safeDay(date)}T00:00:00`);
      const dayEnd = new Date(`${safeDay(date)}T23:59:59`);
      
      const effectiveStart = startTime < dayStart ? dayStart : startTime;
      const effectiveEnd = endTime > dayEnd ? dayEnd : endTime;
      
      const hours = effectiveEnd > effectiveStart 
        ? Math.round(calculateWorkingHours(effectiveStart, effectiveEnd) * 10) / 10 
        : 0;

      // 优先使用 employee_machines.updated_by，否则从 machine_production_info 获取
      let updaterName = r.updater?.name || '';
      if (!updaterName && r.machine_id && productionUpdaters[r.machine_id]) {
        updaterName = productionUpdaters[r.machine_id].updater_name;
      }

      return {
        id: r.id,
        machineId: r.machine_id,
        machineNo: r.cnc_machines?.machine_no || `CNC-${String(r.machine_id).padStart(2, '0')}`,
        machineName: r.cnc_machines?.name || `CNC加工中心-${String(r.machine_id).padStart(2, '0')}`,
        machineStatus: r.machine_status || r.cnc_machines?.machine_status || '-',
        employeeId: r.employee_id,
        operatorName: r.employees?.name || '-',
        operatorNo: r.employees?.employee_no || '-',
        team: r.employees?.team || '-',
        status: r.status,
        startTime: formatDateTime(r.start_time),
        endTime: formatDateTime(r.end_time),
        hours,
        outputQuantity: r.output_quantity,
        partNumber: r.part_number,
        processName: r.process_name,
        cavityCount: r.cavity_count,
        setupTime: r.setup_time,
        productionTime: r.production_time,
        note: r.note,
        updaterName: updaterName || '-'
      };
    }) || [];
  }

  // 获取综合统计报表数据（打卡记录+设备统计+物料统计）
  async getDailySummaryReport(date: string) {
    const client = getSupabaseClient();

    // 排除管理人员
    const adminEmployeeNos = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];

    // 0. 获取全部非管理员工（用于计算应出勤人数）
    const { data: allEmployees } = await client
      .from('employees')
      .select('id, name, employee_no, team, shift')
      .not('employee_no', 'in', `("${adminEmployeeNos.join('","')}")`);

    // 1. 获取打卡记录
    const { data: attendanceRecords, error: attendanceError } = await client
      .from('attendance_records')
      .select(`
        id,
        clock_in_time,
        clock_out_time,
        date,
        note,
        is_auto_clock_out,
        employee:employees!attendance_records_employee_id_employees_id_fk (
          id,
          name,
          employee_no,
          team,
          shift
        )
      `)
      .eq('date', date)
      .order('clock_in_time', { ascending: true });

    if (attendanceError) {
      console.error('查询打卡记录失败:', attendanceError);
    }

    // 处理打卡记录
    const attendance = (attendanceRecords || []).map((record: any) => {
      const clockInTime = record.clock_in_time ? new Date(record.clock_in_time) : null;
      const clockOutTime = record.clock_out_time ? new Date(record.clock_out_time) : null;
      
      let workHours = 0;
      if (clockInTime && clockOutTime) {
        workHours = Math.round((clockOutTime.getTime() - clockInTime.getTime()) / (1000 * 60 * 60) * 10) / 10;
      }

      const shiftMap: Record<string, string> = { 'day': '白班', 'night': '夜班' };
      
      return {
        employeeNo: record.employee?.employee_no || '-',
        employeeName: record.employee?.name || '-',
        team: record.employee?.team || '-',
        shiftDisplay: shiftMap[record.employee?.shift] || '-',
        clockInTime: formatDateTime(clockInTime),
        clockOutTime: formatDateTime(clockOutTime),
        workHours,
        status: clockOutTime ? '已下班' : '在岗',
        note: record.note || (record.is_auto_clock_out ? '自动下班' : '-')
      };
    });

    // 打卡人数（去重）
    const attendedEmployeeIds = new Set(
      (attendanceRecords || []).map((r: any) => r.employee?.id).filter(Boolean)
    );
    // 白班/夜班人数
    const dayShiftEmployees = (allEmployees || []).filter((e: any) => e.shift === 'day');
    const nightShiftEmployees = (allEmployees || []).filter((e: any) => e.shift === 'night');

    // 2. 获取设备统计数据
    const { data: machines, error: machinesError } = await client
      .from('cnc_machines')
      .select('id, machine_no, name, machine_status');

    if (machinesError) {
      console.error('查询机器失败:', machinesError);
    }

    // 获取当天机器操作记录（北京时间）
    const { data: machineOperations, error: operationsError } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        status,
        start_time,
        end_time,
        output_quantity,
        cavity_count,
        setup_time,
        production_time,
        part_number,
        process_name,
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no)
      `)
      .gte('start_time', `${date}T00:00:00+08:00`)
      .lte('start_time', `${date}T23:59:59+08:00`);

    if (operationsError) {
      console.error('查询机器操作记录失败:', operationsError);
    }

    // 处理设备数据 - 使用与设备报表相同的逻辑（基于机器状态 machine_status 判定）
    const runningMachineIds = new Set<number>();  // 开机（运行中）
    const setupMachineIds = new Set<number>();  // 调机中
    const repairMachineIds = new Set<number>();  // 修机/维修
    (machines || []).forEach((m: any) => {
      switch (m.machine_status) {
        case '开机':
          runningMachineIds.add(m.id);
          break;
        case '调机':
          setupMachineIds.add(m.id);
          break;
        case '修机':
        case '维修':
          repairMachineIds.add(m.id);
          break;
      }
    });
    const totalEquipmentCount = (machines || []).length;
    const runningEquipmentCount = runningMachineIds.size;
    const setupEquipmentCount = setupMachineIds.size;
    const repairEquipmentCount = repairMachineIds.size;
    const idleEquipmentCount = totalEquipmentCount - runningEquipmentCount - setupEquipmentCount - repairEquipmentCount;

    // 一次性按 machine_id 分组操作记录，避免每台机对全量 operations filter（O(N²) -> O(N)）
    const operationsByMachine = new Map<number, any[]>();
    (machineOperations || []).forEach((op: any) => {
      if (!op.machine_id) return;
      const list = operationsByMachine.get(op.machine_id);
      if (list) {
        list.push(op);
      } else {
        operationsByMachine.set(op.machine_id, [op]);
      }
    });

    const equipment = (machines || []).map((machine: any) => {
      const operations = operationsByMachine.get(machine.id) || [];
      const lastOp = operations[operations.length - 1] as any;
      
      // 状态判断：优先用运行状态，否则用 machine_status
      let status = 'idle';
      if (runningMachineIds.has(machine.id)) status = 'running';
      else if (setupMachineIds.has(machine.id)) status = 'setup';
      else if (repairMachineIds.has(machine.id)) status = 'stopped';

      // 计算运行工时（扣除休息时段）
      let runningHours = 0;
      operations.forEach((op: any) => {
        if (op.start_time) {
          const start = new Date(op.start_time);
          const end = op.end_time ? new Date(op.end_time) : new Date();
          runningHours += calculateWorkingHours(start, end);
        }
      });
      runningHours = Math.round(runningHours * 10) / 10;

      return {
        id: machine.machine_no || machine.id,
        name: machine.name || `CNC-${String(machine.id).padStart(2, '0')}`,
        status,
        operator: lastOp?.employees?.name || '-',
        operatorNo: lastOp?.employees?.employee_no || '-',
        runningHours,
        stoppedHours: Math.round((24 - runningHours) * 10) / 10
      };
    });

    // 3. 获取物料统计 - 包含所有有产量的记录
    const { data: materialRecords, error: materialError } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        part_number,
        process_name,
        cavity_count,
        output_quantity,
        setup_time,
        production_time,
        start_time,
        employees!employee_machines_employee_id_employees_id_fk(name),
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk (machine_no, name)
      `)
      .gte('start_time', `${date}T00:00:00+08:00`)
      .lt('start_time', `${date}T23:59:59+08:00`);

    if (materialError) {
      console.error('查询物料记录失败:', materialError);
    }

    const material = (materialRecords || []).map((record: any) => {
      const cavityCount = Number(record.cavity_count) || 0;
      const outputQty = Number(record.output_quantity) || 0;
      const realQuantity = cavityCount * outputQty;
      return {
        partNumber: record.part_number || '-',
        processName: record.process_name || '-',
        machineNo: record.cnc_machines?.machine_no || '-',
        machineName: record.cnc_machines?.name || '-',
        operatorName: record.employees?.name || '-',
        cavityCount,
        quantity: outputQty,
        realQuantity,
        setupTime: Number(record.setup_time) || 0,
        productionTime: Number(record.production_time) || 0,
        useTime: formatDateTime(record.start_time ? new Date(record.start_time) : null)
      };
    });

    // 4. 汇总统计 - 使用与设备报表一致的逻辑
    const summaryIdleCount = equipment.filter((e: any) => e.status === 'idle').length;

    const summary = {
      totalEmployees: attendance.length,
      attendedEmployees: attendance.filter((a: any) => a.clockInTime !== '-').length,
      absentEmployees: attendance.filter((a: any) => a.clockInTime === '-').length,
      totalEquipment: totalEquipmentCount,
      runningEquipment: runningEquipmentCount,
      setupEquipment: setupEquipmentCount,
      stoppedEquipment: repairEquipmentCount,
      idleEquipment: summaryIdleCount,
      runningRate: totalEquipmentCount > 0 ? Math.round(((runningEquipmentCount + setupEquipmentCount) / totalEquipmentCount) * 100) : 0,
      totalMaterialUsage: material.length,
      totalProduction: material.reduce((sum: number, m: any) => sum + (m.realQuantity || m.quantity || 0), 0),
      totalSetupTime: material.reduce((sum: number, m: any) => sum + (m.setupTime || 0), 0),
      totalProductionTime: material.reduce((sum: number, m: any) => sum + (m.productionTime || 0), 0)
    };

    return {
      attendance,
      equipment,
      material,
      summary
    };
  }

  // 获取装夹时间统计报表
  // 计算公式：员工每天装夹时间总和 = Σ(output_quantity × setup_time) 秒
  async getSetupTimeReport(startDate: string, endDate: string, employeeId?: number, operatorNo?: string, operatorName?: string) {
    const client = getSupabaseClient();

    // 使用北京时间（UTC+8）进行查询
    // 将北京时间转换为 UTC 时间进行查询
    const beijingStart = new Date(`${safeDay(startDate)}T00:00:00+08:00`)
    const beijingEnd = new Date(`${safeDay(endDate)}T23:59:59+08:00`)

    // 从 employee_machines 表查询装夹时间记录
    // 使用 start_time 字段进行日期过滤（与打卡界面保持一致）
    let query = client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        date,
        setup_time,
        output_quantity,
        start_time,
        cnc_machines(id, machine_no, name)
      `)
      .not('setup_time', 'is', null)
      .gte('start_time', beijingStart.toISOString())
      .lte('start_time', beijingEnd.toISOString());

    if (employeeId) {
      query = query.eq('employee_id', employeeId);
    }

    const { data: records, error } = await query;

    if (error) {
      console.error('查询装夹时间记录失败:', error);
      return { dailyData: [], summary: {}, trendData: [] };
    }

    if (!records || records.length === 0) {
      return { dailyData: [], summary: {}, trendData: [] };
    }

    // 获取所有员工ID，查询员工信息
    const employeeIds = [...new Set(records.map((r: any) => r.employee_id))];
    const { data: employees } = await client
      .from('employees')
      .select('id, name, employee_no')
      .in('id', employeeIds);
    
    const employeeMap = new Map();
    if (employees) {
      employees.forEach((emp: any) => {
        employeeMap.set(emp.id, { name: emp.name, employee_no: emp.employee_no });
      });
    }

    // 计算每条记录的装夹时间（秒）= 产量 × 单件装夹时间
    // 公式：每台机器的装夹时间 = output_quantity × setup_time
    // 员工总装夹时间 = Σ(每台机器的产量 × 该机器的装夹时间)
    const recordsWithSetupTime = records.map((record: any) => {
      const outputQty = record.output_quantity || 0;
      const setupTimePerUnit = record.setup_time || 0; // 单位：秒（每件产品的装夹时间）
      const totalSetupTime = outputQty * setupTimePerUnit; // 总装夹时间（秒）= 产量 × 装夹时间
      
      // 使用北京时间作为日期
      const utcDate = new Date(record.start_time);
      const beijingDate = new Date(utcDate.getTime() + 8 * 60 * 60 * 1000);
      const recordDate = `${beijingDate.getUTCFullYear()}-${String(beijingDate.getUTCMonth() + 1).padStart(2, '0')}-${String(beijingDate.getUTCDate()).padStart(2, '0')}`;
      
      const employee = employeeMap.get(record.employee_id);
      
      return {
        id: record.id,
        employeeId: record.employee_id,
        employeeName: employee?.name || `员工${record.employee_id}`,
        employeeNo: employee?.employee_no || `E${record.employee_id}`,
        date: recordDate,
        machineId: record.machine_id,
        machineName: record.cnc_machines?.name || '-',
        partNumber: '-',
        outputQuantity: outputQty,
        setupTimePerUnit: setupTimePerUnit,
        totalSetupTimeSeconds: totalSetupTime,
        totalSetupTimeHours: Math.round((totalSetupTime / 3600) * 1000) / 1000 // 转换为小时，保留3位小数
      };
    });

    // 按员工+日期分组，汇总装夹时间
    const employeeDailyMap = new Map();
    recordsWithSetupTime.forEach((record) => {
      const key = `${record.employeeId}-${record.date}`;
      const existing = employeeDailyMap.get(key);
      if (existing) {
        existing.totalSetupTimeSeconds += record.totalSetupTimeSeconds;
        existing.totalSetupTimeHours += record.totalSetupTimeHours;
        existing.recordCount += 1;
        // 同一台设备当天多次上机（如中途休息返回）去重，避免重复计数
        if (!existing.machines.includes(record.machineName)) {
          existing.machines.push(record.machineName);
        }
      } else {
        employeeDailyMap.set(key, {
          employeeId: record.employeeId,
          employeeName: record.employeeName,
          employeeNo: record.employeeNo,
          date: record.date,
          totalSetupTimeSeconds: record.totalSetupTimeSeconds,
          totalSetupTimeHours: record.totalSetupTimeHours,
          recordCount: 1,
          machines: [record.machineName]
        });
      }
    });

    // 转换为数组并格式化
    const dailyData = Array.from(employeeDailyMap.values())
      .map(item => ({
        ...item,
        totalSetupTimeHours: Math.round(item.totalSetupTimeHours * 1000) / 1000,
        machinesDisplay: item.machines.join(', ')
      }))
      .sort((a, b) => {
        // 按装夹时间降序（从高到低）
        return b.totalSetupTimeHours - a.totalSetupTimeHours;
      });

    // 汇总统计
    const totalSetupTimeSeconds = dailyData.reduce((sum, item) => sum + item.totalSetupTimeSeconds, 0);
    const totalSetupTimeHours = Math.round((totalSetupTimeSeconds / 3600) * 1000) / 1000;
    const uniqueEmployees = new Set(dailyData.map(item => item.employeeId)).size;
    const uniqueDays = new Set(dailyData.map(item => item.date)).size;
    // 当日(按天)去重后的涉及机台数：同一台设备当天多次上机(如中途休息返回)只计一次
    const uniqueMachines = new Set(
      recordsWithSetupTime.map(record => record.machineId)
    ).size;
    const avgSetupTimePerEmployee = uniqueEmployees > 0 ? Math.round((totalSetupTimeHours / uniqueEmployees) * 1000) / 1000 : 0;
    const avgSetupTimePerDay = uniqueDays > 0 ? Math.round((totalSetupTimeHours / uniqueDays) * 1000) / 1000 : 0;

    // 按员工汇总
    const employeeSummary = new Map();
    dailyData.forEach(item => {
      const existing = employeeSummary.get(item.employeeId);
      if (existing) {
        existing.totalSetupTimeHours += item.totalSetupTimeHours;
        existing.dayCount += 1;
      } else {
        employeeSummary.set(item.employeeId, {
          employeeId: item.employeeId,
          employeeName: item.employeeName,
          employeeNo: item.employeeNo,
          totalSetupTimeHours: item.totalSetupTimeHours,
          dayCount: 1
        });
      }
    });
    const employeeSummaryList = Array.from(employeeSummary.values())
      .map(item => ({
        ...item,
        totalSetupTimeHours: Math.round(item.totalSetupTimeHours * 1000) / 1000,
        avgSetupTimePerDay: Math.round((item.totalSetupTimeHours / item.dayCount) * 1000) / 1000
      }))
      .sort((a, b) => b.totalSetupTimeHours - a.totalSetupTimeHours);

    // 生成趋势数据（按日期汇总）
    const dateMap = new Map();
    dailyData.forEach(item => {
      const existing = dateMap.get(item.date);
      if (existing) {
        existing.totalSetupTimeHours += item.totalSetupTimeHours;
        existing.employeeCount += 1;
      } else {
        dateMap.set(item.date, {
          date: item.date,
          totalSetupTimeHours: item.totalSetupTimeHours,
          employeeCount: 1
        });
      }
    });
    const trendData = Array.from(dateMap.values())
      .map(item => ({
        ...item,
        totalSetupTimeHours: Math.round(item.totalSetupTimeHours * 1000) / 1000
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // 统计留痕：记录本次装夹时间统计访问（不阻塞主流程）
    void this.logReportAccess(
      'setup-time',
      operatorNo,
      operatorName,
      { startDate, endDate, employeeId: employeeId ?? null },
      { totalSetupTimeHours, uniqueEmployees, uniqueMachines, uniqueDays }
    ).catch(err => console.error('统计留痕写入失败:', err));

    return {
      dailyData,       // 每位员工每天的装夹时间明细
      employeeSummary: employeeSummaryList, // 按员工汇总
      trendData,       // 按日期汇总趋势
      summary: {
        totalSetupTimeHours,
        totalSetupTimeSeconds,
        uniqueEmployees,
        uniqueDays,
        uniqueMachines,
        avgSetupTimePerEmployee,
        avgSetupTimePerDay
      }
    };
  }

  /**
   * 获取员工装夹时间排行（近N天）
   */
  async getSetupTimeRanking(days: number = 30, operatorNo?: string, operatorName?: string) {
    // 计算日期范围（北京时间）
    const now = new Date();
    const bjOffset = 8 * 60 * 60 * 1000; // +08:00
    const bjNow = new Date(now.getTime() + bjOffset);
    const endDateStr = bjNow.toISOString().split('T')[0];
    const startDate = new Date(bjNow);
    startDate.setDate(startDate.getDate() - days + 1);
    const startDateStr = startDate.toISOString().split('T')[0];


    // 查询时间范围内的所有生产记录
    const client = getSupabaseClient();
    const { data: machineOps, error: opsError } = await client
      .from('employee_machines')
      .select(`
        employee_id,
        setup_time,
        output_quantity,
        employees!employee_machines_employee_id_employees_id_fk(id, name, employee_no, team),
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(id, machine_no)
      `)
      .gte('start_time', `${startDateStr} 00:00:00+08:00`)
      .lte('start_time', `${endDateStr} 23:59:59+08:00`);

    if (opsError) {
      console.error('查询装夹时间排行失败:', opsError);
      throw new Error('查询装夹时间排行失败');
    }

    // 按员工汇总装夹时间
    const employeeMap = new Map<number, {
      employeeId: number;
      employeeName: string;
      employeeNo: string;
      team: string;
      totalSetupTimeSeconds: number;
      totalRecords: number;
      machineSet: Set<string>;
    }>();

    for (const op of (machineOps || [])) {
      const empId = op.employee_id;
      const setupTime = Number(op.setup_time) || 0;
      const quantity = Number(op.output_quantity) || 0;
      const effectiveSetupTime = setupTime * quantity; // 装夹时间 × 当班产量

      const emp = op.employees as any;
      const machine = op.cnc_machines as any;

      if (!employeeMap.has(empId)) {
        employeeMap.set(empId, {
          employeeId: empId,
          employeeName: emp?.name || '未知',
          employeeNo: emp?.employee_no || '-',
          team: emp?.team || '-',
          totalSetupTimeSeconds: 0,
          totalRecords: 0,
          machineSet: new Set<string>(),
        });
      }

      const entry = employeeMap.get(empId)!;
      entry.totalSetupTimeSeconds += effectiveSetupTime;
      if (effectiveSetupTime > 0) entry.totalRecords++;
      if (machine?.machine_no) entry.machineSet.add(machine.machine_no);
    }

    // 转换为排行列表，按装夹时间降序
    const ranking = Array.from(employeeMap.values())
      .filter(e => e.totalSetupTimeSeconds > 0)
      .map(e => ({
        employeeId: e.employeeId,
        employeeName: e.employeeName,
        employeeNo: e.employeeNo,
        team: e.team,
        totalSetupTimeSeconds: e.totalSetupTimeSeconds,
        totalSetupTimeHours: (e.totalSetupTimeSeconds / 3600).toFixed(2),
        totalRecords: e.totalRecords,
        machineCount: e.machineSet.size,
      }))
      .sort((a, b) => b.totalSetupTimeSeconds - a.totalSetupTimeSeconds);

    // 汇总
    const totalSetupTime = ranking.reduce((sum, e) => sum + e.totalSetupTimeSeconds, 0);
    const avgSetupTime = ranking.length > 0 ? totalSetupTime / ranking.length : 0;

    // 统计留痕：记录本次装夹排行统计访问（不阻塞主流程）
    void this.logReportAccess(
      'setup-ranking',
      operatorNo,
      operatorName,
      { days, startDate: startDateStr, endDate: endDateStr },
      { totalEmployees: ranking.length, totalSetupTimeSeconds: totalSetupTime, avgSetupTimeSeconds: avgSetupTime }
    ).catch(err => console.error('统计留痕写入失败:', err));

    return {
      days,
      startDate: startDateStr,
      endDate: endDateStr,
      summary: {
        totalEmployees: ranking.length,
        totalSetupTimeSeconds: totalSetupTime,
        totalSetupTimeHours: (totalSetupTime / 3600).toFixed(2),
        avgSetupTimeHours: (avgSetupTime / 3600).toFixed(2),
      },
      ranking,
    };
  }

  /**
   * 统计留痕：记录每次数据统计访问
   * 用于审计"谁在何时查看了哪个统计报表"，保证数据统计可追溯
   */
  private async logReportAccess(
    reportType: string,
    operatorNo?: string,
    operatorName?: string,
    params?: Record<string, unknown>,
    resultSummary?: Record<string, unknown>
  ) {
    try {
      const client = getSupabaseClient();
      await client.from('report_access_log').insert({
        report_type: reportType,
        operator_no: operatorNo || null,
        operator_name: operatorName || null,
        query_params: params || {},
        result_summary: resultSummary || {},
      });
    } catch (err) {
      // 留痕失败不影响主流程，仅记录错误
      console.error('[report-log] 统计留痕写入失败', reportType, err);
    }
  }
}
