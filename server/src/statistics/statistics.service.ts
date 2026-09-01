import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { calculateEffectiveWorkMinutesOptimized } from '../utils/work-hours.util';

// 管理员账号列表，不计入统计报表
const ADMIN_EMPLOYEE_NOS = ['HM001', 'HM002', 'HM003', 'HM004', 'HM005'];

@Injectable()
export class StatisticsService {
  private getClient() {
    return getSupabaseClient();
  }

  // 检查是否为管理员账号
  private isAdmin(employeeNo: string): boolean {
    return ADMIN_EMPLOYEE_NOS.includes(employeeNo);
  }

  /**
   * 获取每日打卡统计
   */
  async getDailyAttendanceStats(date: string) {
    const supabase = this.getClient();

    // 获取当天所有打卡记录
    const { data: records, error } = await supabase
      .from('attendance_records')
      .select(`
        *,
        employee:employees(name, employee_no)
      `)
      .eq('date', date)
      .order('clock_in_time', { ascending: true });

    if (error) throw error;

    // 获取所有员工（排除管理员）
    const { data: employees, error: empError } = await supabase
      .from('employees')
      .select('id, name, employee_no')
      .eq('is_active', true)
      .not('employee_no', 'in', `(${ADMIN_EMPLOYEE_NOS.map(n => `"${n}"`).join(',')})`);

    if (empError) throw empError;

    // 获取所有机台信息（用于显示机台编号）
    const { data: machines } = await supabase
      .from('cnc_machines')
      .select('id, name, machine_no');

    const machineMap = new Map(machines?.map(m => [m.id, m]) || []);

    // 过滤掉管理员的打卡记录
    const filteredRecords = records?.filter(r => 
      r.employee && !this.isAdmin((r.employee as any).employee_no)
    ) || [];

    const totalEmployees = employees?.length || 0;
    const attendedEmployees = new Set(filteredRecords.map(r => r.employee_id)).size;
    const absentCount = totalEmployees - attendedEmployees;

    // 统计迟到和早退
    let lateCount = 0;
    let earlyLeaveCount = 0;
    const standardClockIn = '08:00:00';
    const standardClockOut = '17:00:00';

    const recordsWithMachine = filteredRecords?.map(record => ({
      ...record,
      machine: record.machine_id ? machineMap.get(record.machine_id) || null : null
    }));

    filteredRecords?.forEach(record => {
      if (record.clock_in_time) {
        const clockInTime = record.clock_in_time.split('T')[1] || record.clock_in_time;
        if (clockInTime > standardClockIn) {
          lateCount++;
        }
      }
      if (record.clock_out_time) {
        const clockOutTime = record.clock_out_time.split('T')[1] || record.clock_out_time;
        if (clockOutTime < standardClockOut) {
          earlyLeaveCount++;
        }
      }
    });

    return {
      date,
      totalEmployees,
      attendedEmployees,
      absentCount,
      lateCount,
      earlyLeaveCount,
      attendanceRate: totalEmployees > 0 ? ((attendedEmployees / totalEmployees) * 100).toFixed(1) : '0',
      records: recordsWithMachine || [],
    };
  }

  /**
   * 获取每日设备使用统计
   */
  async getDailyMachineStats(date: string) {
    const supabase = this.getClient();

    // 获取所有设备
    const { data: machines, error: machineError } = await supabase
      .from('cnc_machines')
      .select('id, name, machine_no, status');

    if (machineError) throw machineError;

    // 获取当天的排程（schedules表没有外键关联cnc_machines，需要单独查询）
    const { data: schedules, error: scheduleError } = await supabase
      .from('schedules')
      .select('*')
      .gte('start_time', `${date}T00:00:00+08:00`)
      .lte('start_time', `${date}T23:59:59+08:00`);

    if (scheduleError) throw scheduleError;

    // 创建machine_id到machine的映射
    const machineMap = new Map(machines?.map(m => [m.id, m]) || []);

    // 获取当天的生产记录（包含员工和生产信息）
    // 使用日期范围查询，兼容时区问题
    const startDate = new Date(date);
    startDate.setHours(0, 0, 0, 0);
    const endDate = new Date(date);
    endDate.setHours(23, 59, 59, 999);

    const { data: productionRecords, error: prodError } = await supabase
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        start_time,
        end_time,
        status,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        output_quantity,
        production_time,
        updated_by,
        employees!employee_machines_employee_id_employees_id_fk(name, employee_no),
        cnc_machines!employee_machines_machine_id_cnc_machines_id_fk(machine_no, name),
        updater:employees!employee_machines_updated_by_fkey(name, employee_no)
      `)
      .gte('start_time', startDate.toISOString())
      .lte('start_time', endDate.toISOString());

    if (prodError) {
      console.error('[StatisticsService] 查询生产记录失败:', prodError);
    }

    // 过滤掉管理员账号（HM001-HM005）的生产记录
    const filteredProductionRecords = (productionRecords || []).filter(record => {
      const employee = record.employees as { employee_no?: string };
      const employeeNo = employee?.employee_no || '';
      return !employeeNo.startsWith('HM') || !/^HM00[1-5]$/.test(employeeNo);
    });


    // 统计每个设备的使用情况
    const machineStats = machines?.map(machine => {
      const machineSchedules = schedules?.filter(s => s.machine_id === machine.id) || [];
      
      // 使用有效工时计算（排除休息时间）
      const totalMinutes = machineSchedules.reduce((sum, s) => {
        const start = new Date(s.start_time);
        const end = new Date(s.end_time);
        return sum + calculateEffectiveWorkMinutesOptimized(start, end);
      }, 0);

      const completedTasks = machineSchedules.filter(s => s.status === 'completed').length;
      const inProgressTasks = machineSchedules.filter(s => s.status === 'in_progress').length;
      const pendingTasks = machineSchedules.filter(s => s.status === 'pending').length;

      return {
        ...machine,
        totalTasks: machineSchedules.length,
        completedTasks,
        inProgressTasks,
        pendingTasks,
        workHours: (totalMinutes / 60).toFixed(1),
        utilizationRate: ((totalMinutes / (8 * 60)) * 100).toFixed(1), // 假设标准工作日8小时
      };
    }) || [];

    const totalMachines = machines?.length || 0;
    const activeMachines = machineStats.filter(m => m.totalTasks > 0).length;
    const totalWorkHours = machineStats.reduce((sum, m) => sum + parseFloat(m.workHours), 0);

    return {
      date,
      totalMachines,
      activeMachines,
      idleMachines: totalMachines - activeMachines,
      totalWorkHours: totalWorkHours.toFixed(1),
      avgUtilizationRate: totalMachines > 0 
        ? (machineStats.reduce((sum, m) => sum + parseFloat(m.utilizationRate), 0) / totalMachines).toFixed(1)
        : '0',
      machines: machineStats,
      // 新增：生产记录详情（关联员工和生产信息，排除管理员）
      productionRecords: filteredProductionRecords.map(r => ({
        id: r.id,
        machineId: r.machine_id,
        machineNo: (r.cnc_machines as any)?.machine_no,
        machineName: (r.cnc_machines as any)?.name,
        employeeId: r.employee_id,
        employeeName: (r.employees as any)?.name,
        employeeNo: (r.employees as any)?.employee_no,
        startTime: r.start_time,
        endTime: r.end_time,
        status: r.status,
        partNumber: r.part_number,
        processName: r.process_name,
        cavityCount: r.cavity_count,
        setupTime: r.setup_time,
        outputQuantity: r.output_quantity,
        productionTime: r.production_time,
        updatedBy: r.updated_by,
        updaterName: (r.updater as any)?.name,
        updaterNo: (r.updater as any)?.employee_no,
      })),
    };
  }

  /**
   * 获取每日订单进度统计
   */
  async getDailyOrderStats(date: string) {
    const supabase = this.getClient();

    // 获取当天创建的订单
    const { data: todayOrders, error: orderError } = await supabase
      .from('orders')
      .select('*')
      .gte('created_at', `${date}T00:00:00+08:00`)
      .lte('created_at', `${date}T23:59:59+08:00`);

    if (orderError) throw orderError;

    // 获取所有进行中的订单
    const { data: activeOrders, error: activeError } = await supabase
      .from('orders')
      .select('*')
      .in('status', ['pending', 'in_progress']);

    if (activeError) throw activeError;

    // 获取当天完成的工序
    const { data: completedTasks, error: taskError } = await supabase
      .from('schedules')
      .select(`
        *,
        order:orders(order_no, customer_name, product_name)
      `)
      .eq('status', 'completed')
      .gte('end_time', `${date}T00:00:00`)
      .lte('end_time', `${date}T23:59:59`);

    if (taskError) throw taskError;

    return {
      date,
      todayOrdersCount: todayOrders?.length || 0,
      todayOrdersTotal: todayOrders?.reduce((sum, o) => sum + (o.quantity || 0), 0) || 0,
      activeOrdersCount: activeOrders?.length || 0,
      completedTasksCount: completedTasks?.length || 0,
      todayOrders: todayOrders || [],
      activeOrders: activeOrders || [],
      completedTasks: completedTasks || [],
    };
  }

  /**
   * 获取每日排程统计
   */
  async getDailyScheduleStats(date: string) {
    const supabase = this.getClient();

    // 获取当天的排程
    const { data: schedules, error } = await supabase
      .from('schedules')
      .select(`
        *,
        orders(order_no, customer_name, product_name),
        cnc_machines(name, machine_no)
      `)
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`)
      .order('start_time', { ascending: true });

    if (error) throw error;

    // 获取提交者信息
    const updatedByIds = schedules?.map(s => s.updated_by).filter((id): id is number => id !== null && id !== undefined) || [];
    const assignedEmployeeIds = schedules?.map(s => s.assigned_employee_id).filter((id): id is number => id !== null && id !== undefined) || [];
    const allEmployeeIds = [...new Set([...updatedByIds, ...assignedEmployeeIds])];
    
    let employeesMap = new Map<number, { name: string; employee_no: string }>();
    
    if (allEmployeeIds.length > 0) {
      const { data: employees } = await supabase
        .from('employees')
        .select('id, name, employee_no')
        .in('id', allEmployeeIds);
      
      if (employees) {
        employees.forEach((e: any) => employeesMap.set(e.id, e));
      }
    }

    // 添加提交者和分配员工信息到排程数据
    const schedulesWithDetails = schedules?.map(s => ({
      ...s,
      updater: s.updated_by ? employeesMap.get(s.updated_by) || null : null,
      assigned_employee: s.assigned_employee_id ? employeesMap.get(s.assigned_employee_id) || null : null
    }));

    // 统计各状态的排程数量
    const totalSchedules = schedules?.length || 0;
    const completedSchedules = schedules?.filter(s => s.status === 'completed').length || 0;
    const inProgressSchedules = schedules?.filter(s => s.status === 'in_progress').length || 0;
    const pendingSchedules = schedules?.filter(s => s.status === 'pending').length || 0;

    return {
      date,
      totalSchedules,
      completedSchedules,
      inProgressSchedules,
      pendingSchedules,
      schedules: schedulesWithDetails || [],
    };
  }

  /**
   * 获取综合统计日报
   */
  async getDailyReport(date: string) {
    const [attendance, machine, order] = await Promise.all([
      this.getDailyAttendanceStats(date),
      this.getDailyMachineStats(date),
      this.getDailyOrderStats(date),
    ]);

    return {
      date,
      attendance,
      machine,
      order,
    };
  }

  /**
   * 获取日期范围内的统计数据
   */
  async getRangeStats(startDate: string, endDate: string) {
    const supabase = this.getClient();

    // 获取范围内每天的打卡统计
    const { data: attendanceRecords, error: attError } = await supabase
      .from('attendance_records')
      .select('date, employee_id, clock_in_time, clock_out_time')
      .gte('date', startDate)
      .lte('date', endDate);

    if (attError) throw attError;

    // 按日期分组统计
    const dailyStats: Record<string, any> = {};
    
    attendanceRecords?.forEach(record => {
      if (!dailyStats[record.date]) {
        dailyStats[record.date] = {
          date: record.date,
          attendedEmployees: new Set(),
          lateCount: 0,
          earlyLeaveCount: 0,
        };
      }
      dailyStats[record.date].attendedEmployees.add(record.employee_id);
      
      if (record.clock_in_time) {
        const time = record.clock_in_time.split('T')[1] || record.clock_in_time;
        if (time > '08:00:00') {
          dailyStats[record.date].lateCount++;
        }
      }
      if (record.clock_out_time) {
        const time = record.clock_out_time.split('T')[1] || record.clock_out_time;
        if (time < '17:00:00') {
          dailyStats[record.date].earlyLeaveCount++;
        }
      }
    });

    // 获取员工总数
    const { data: employees } = await supabase
      .from('employees')
      .select('id')
      .eq('is_active', true);

    const totalEmployees = employees?.length || 0;

    // 转换为数组并计算
    const result = Object.values(dailyStats).map((stat: any) => ({
      date: stat.date,
      attendedEmployees: stat.attendedEmployees.size,
      absentEmployees: totalEmployees - stat.attendedEmployees.size,
      lateCount: stat.lateCount,
      earlyLeaveCount: stat.earlyLeaveCount,
      attendanceRate: totalEmployees > 0 
        ? ((stat.attendedEmployees.size / totalEmployees) * 100).toFixed(1)
        : '0',
    }));

    return result.sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * 获取历史日报记录列表（最近60天）
   */
  async getReportHistory() {
    const supabase = this.getClient();
    
    // 计算日期范围：过去60天
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - 59); // 包括今天共60天
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = today.toISOString().split('T')[0];

    // 并行查询各表数据
    const [attendanceResult, machineResult, scheduleResult] = await Promise.all([
      // 打卡记录
      supabase
        .from('attendance_records')
        .select('date')
        .gte('date', startDateStr)
        .lte('date', endDateStr),
      // 机台使用记录
      supabase
        .from('employee_machines')
        .select('start_time')
        .gte('start_time', startDateStr + 'T00:00:00')
        .lte('start_time', endDateStr + 'T23:59:59'),
      // 排程记录
      supabase
        .from('schedules')
        .select('start_time')
        .gte('start_time', startDateStr + 'T00:00:00')
        .lte('start_time', endDateStr + 'T23:59:59'),
    ]);

    // 构建每天的记录统计
    const dailyRecords: Record<string, { hasAttendance: boolean; hasMachine: boolean; hasSchedule: boolean; totalRecords: number }> = {};

    // 初始化所有日期
    for (let i = 0; i < 60; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];
      dailyRecords[dateStr] = {
        hasAttendance: false,
        hasMachine: false,
        hasSchedule: false,
        totalRecords: 0,
      };
    }

    // 统计打卡记录
    attendanceResult.data?.forEach((record: any) => {
      if (dailyRecords[record.date]) {
        dailyRecords[record.date].hasAttendance = true;
        dailyRecords[record.date].totalRecords++;
      }
    });

    // 统计机台记录
    machineResult.data?.forEach((record: any) => {
      const date = record.start_time.split('T')[0];
      if (dailyRecords[date]) {
        dailyRecords[date].hasMachine = true;
        dailyRecords[date].totalRecords++;
      }
    });

    // 统计排程记录
    scheduleResult.data?.forEach((record: any) => {
      const date = record.start_time.split('T')[0];
      if (dailyRecords[date]) {
        dailyRecords[date].hasSchedule = true;
        dailyRecords[date].totalRecords++;
      }
    });

    // 转换为数组，按日期降序排列
    const result = Object.entries(dailyRecords)
      .map(([date, stats]) => ({
        date,
        ...stats,
      }))
      .sort((a, b) => b.date.localeCompare(a.date));

    return result;
  }

  /**
   * 获取甘特图数据 - 展示机台使用时间线
   */
  async getGanttData(date: string) {
    const supabase = this.getClient();

    // 获取所有CNC机台
    const { data: machines, error: machineError } = await supabase
      .from('cnc_machines')
      .select('id, machine_no, name, machine_status')
      .order('machine_no');

    if (machineError) throw machineError;

    // 获取当天所有机台使用记录（排除管理员 HM001-HM005）
    // 使用日期函数比较，避免时区问题
    const startOfDay = `${date}T00:00:00+08:00`;
    const endOfDay = `${date}T23:59:59+08:00`;

    // 先获取管理员ID列表
    const { data: adminEmployees, error: adminError } = await supabase
      .from('employees')
      .select('id')
      .in('employee_no', ['HM001', 'HM002', 'HM003', 'HM004', 'HM005']);

    if (adminError) {
      console.error('查询管理员失败:', adminError);
    }

    const adminIds = (adminEmployees || []).map((e: any) => e.id);

    const { data: machineUsage, error: usageError } = await supabase
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        start_time,
        end_time,
        status,
        part_number,
        output_quantity,
        process_name,
        cavity_count,
        setup_time,
        production_time,
        updated_by,
        employees!employee_machines_employee_id_employees_id_fk (
          name,
          employee_no
        ),
        updater:employees!employee_machines_updated_by_fkey (
          name,
          employee_no
        )
      `)
      .gte('start_time', startOfDay)
      .lte('start_time', endOfDay)
      .order('start_time', { ascending: true });

    if (usageError) {
      console.error('查询机台使用记录失败:', usageError);
    }

    // 过滤掉管理员的记录
    const filteredMachineUsage = (machineUsage || []).filter((u: any) => !adminIds.includes(u.employee_id));

    // 构建甘特图数据
    const ganttData = (machines || []).map((machine: any) => {
      const usageRecords = (filteredMachineUsage || [])
        .filter((u: any) => u.machine_id === machine.id)
        .map((u: any) => ({
          id: u.id,
          employeeId: u.employee_id,
          employeeName: u.employees?.name || '未知',
          employeeNo: u.employees?.employee_no || '',
          startTime: u.start_time,
          endTime: u.end_time,
          status: u.status,
          // 排程细节
          partNumber: u.part_number,
          process: u.process_name,
          piecesPerMold: u.cavity_count,
          setupTime: u.setup_time,
          outputQuantity: u.output_quantity,
          productionTime: u.production_time,
          updatedBy: u.updater?.name || null,
          updaterNo: u.updater?.employee_no || null,
        }));

      // 将中文状态映射为英文状态
      const mapMachineStatus = (status: string): string => {
        switch (status) {
          case '开机': return 'running';
          case '调机': return 'setup';
          case '修机': return 'repair';
          case '停机': return 'stopped';
          default: return 'idle';
        }
      };

      return {
        machineId: machine.id,
        machineNo: machine.machine_no,
        machineName: machine.name,
        machineStatus: mapMachineStatus(machine.machine_status),
        usageRecords,
      };
    });

    return {
      date,
      totalMachines: machines?.length || 0,
      activeMachines: (filteredMachineUsage || []).filter((u: any) => u.status === 'active').length,
      ganttData,
    };
  }

  /**
   * 获取近 N 天趋势数据
   */
  async getTrend(days: number = 7) {
    const supabase = this.getClient();
    const today = new Date();
    const dates: { date: string; label: string; orders: number; output: number; attendance: number }[] = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const label = `${d.getMonth() + 1}/${d.getDate()}`;
      dates.push({ date: dateStr, label, orders: 0, output: 0, attendance: 0 });
    }

    // 订单趋势
    const { data: orderData } = await supabase
      .from('orders')
      .select('created_at')
      .gte('created_at', dates[0].date + 'T00:00:00')
      .lte('created_at', dates[dates.length - 1].date + 'T23:59:59');

    orderData?.forEach((o: any) => {
      const date = (o.created_at || '').split('T')[0];
      const entry = dates.find(d => d.date === date);
      if (entry) entry.orders++;
    });

    // 产出趋势
    const { data: outputData } = await supabase
      .from('machine_usage_records')
      .select('start_time, parts_completed')
      .gte('start_time', dates[0].date + 'T00:00:00')
      .lte('start_time', dates[dates.length - 1].date + 'T23:59:59');

    outputData?.forEach((r: any) => {
      const date = (r.start_time || '').split('T')[0];
      const entry = dates.find(d => d.date === date);
      if (entry) entry.output += (r.parts_completed || 0);
    });

    // 考勤趋势
    for (const entry of dates) {
      const { count } = await supabase
        .from('attendance_records')
        .select('id', { count: 'exact', head: true })
        .eq('date', entry.date);
      entry.attendance = count || 0;
    }

    return {
      labels: dates.map(d => d.label),
      orders: dates.map(d => d.orders),
      output: dates.map(d => d.output),
      attendance: dates.map(d => d.attendance),
    };
  }
}
