import { Injectable } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { formatBeijingTime, formatBeijingDate, formatBeijingDateTime, calculateWorkingHours } from '../utils/time';

@Injectable()
export class ExportService {
  /**
   * 导出打卡记录Excel
   */
  async exportAttendance(date: string): Promise<Buffer> {
    const supabase = getSupabaseClient();

    // 查询打卡记录
    const { data: records, error } = await supabase
      .from('attendance_records')
      .select(`
        id,
        employee_id,
        date,
        clock_in_time,
        clock_out_time,
        note,
        employees (
          name,
          employee_no,
          position
        )
      `)
      .eq('date', date)
      .order('clock_in_time', { ascending: true });

    if (error) throw error;

    // 查询员工机器操作记录
    const { data: machineRecords } = await supabase
      .from('employee_machines')
      .select(`
        employee_id,
        machine_id,
        start_time,
        end_time,
        status,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        output_quantity,
        production_time,
        machines (
          machine_no,
          name
        )
      `)
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`);

    // 构建Excel数据
    const worksheetData = [
      ['考勤统计报表'],
      ['日期', date],
      [],
      ['工号', '姓名', '职位', '上班时间', '下班时间', '操作机台', '料号', '工序', '一模出(个)', '当班产量(模)', '真实个数(个)', '生产时间(秒)', '备注'],
    ];

    for (const record of records || []) {
      const employee = record.employees as any;
      const empMachineRecords = (machineRecords || []).filter(
        m => m.employee_id === record.employee_id
      );

      const machines = empMachineRecords
        .map(m => `${(m.machines as any)?.machine_no || ''}`)
        .filter(Boolean)
        .join(', ');

      // 获取生产信息（取第一条记录）
      const firstMachineRecord = empMachineRecords[0];
      const partNumber = firstMachineRecord?.part_number || '';
      const processName = firstMachineRecord?.process_name || '';
      const cavityCount = firstMachineRecord?.cavity_count || 0; // 一模出
      const outputQuantity = firstMachineRecord?.output_quantity || 0; // 当班产量(模)
      const realQuantity = cavityCount * outputQuantity; // 真实个数 = 一模出 × 当班产量
      const productionTime = firstMachineRecord?.production_time || '';

      worksheetData.push([
        employee?.employee_no || '',
        employee?.name || '',
        employee?.position || '',
        formatBeijingTime(record.clock_in_time),
        formatBeijingTime(record.clock_out_time),
        machines,
        partNumber,
        processName,
        cavityCount,
        outputQuantity,
        realQuantity,
        productionTime,
        record.note || '',
      ]);
    }

    // 添加统计汇总
    worksheetData.push([]);
    worksheetData.push(['统计汇总']);
    worksheetData.push(['应到人数', '40']);
    worksheetData.push(['实到人数', String(records?.length || 0)]);
    worksheetData.push(['出勤率', records?.length ? `${((records.length / 40) * 100).toFixed(1)}%` : '0%']);

    return this.createExcelBuffer(worksheetData, '打卡记录');
  }

  /**
   * 导出设备使用统计Excel
   */
  async exportMachines(date: string): Promise<Buffer> {
    const supabase = getSupabaseClient();

    // 查询设备列表
    const { data: machines, error } = await supabase
      .from('cnc_machines')
      .select('id, machine_no, name, status')
      .order('machine_no', { ascending: true });

    if (error) throw error;

    // 查询设备操作记录（排除管理员 HM001-HM005）
    const { data: machineRecords } = await supabase
      .from('employee_machines')
      .select(`
        machine_id,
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
        employees!employee_machines_employee_id_employees_id_fk (
          name,
          employee_no,
          role
        ),
        updater:employees!employee_machines_updated_by_fkey (
          name,
          employee_no
        )
      `)
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`);

    // 过滤掉管理员记录（HM001-HM005）
    const filteredRecords = (machineRecords || []).filter((record: any) => {
      const employee = record.employees as any;
      const employeeNo = employee?.employee_no || '';
      return !employeeNo.startsWith('HM');
    });

    // 构建Excel数据
    const worksheetData = [
      ['设备生产统计报表'],
      ['日期', date],
      [],
      ['设备编号', '设备名称', '状态', '扫码人', '料号', '工序', '一模出(个)', '装夹时间(秒)', '当班产量(模)', '真实个数(个)', '生产时间(秒)', '提交人', '开始时间', '结束时间', '工时(小时)'],
    ];

    let totalWorkHours = 0;
    let activeMachines = 0;

    // 一次性按 machine_id 分组，避免对每台机器做全量 filter（O(N²) -> O(N)）
    const recordsByMachine = new Map<number, any[]>();
    for (const record of filteredRecords || []) {
      const list = recordsByMachine.get(record.machine_id);
      if (list) {
        list.push(record);
      } else {
        recordsByMachine.set(record.machine_id, [record]);
      }
    }

    for (const machine of machines || []) {
      const records = recordsByMachine.get(machine.id) || [];

      if (records.length > 0) {
        activeMachines++;
        for (const record of records) {
          const startTime = new Date(record.start_time);
          const endTime = record.end_time ? new Date(record.end_time) : new Date();
          // 使用 calculateWorkingHours 扣除休息时段
          const hours = calculateWorkingHours(startTime, endTime).toFixed(3);
          totalWorkHours += parseFloat(hours);

          const employee = record.employees as any;
          const updater = (record as any).updater as any;
          const cavityCount = record.cavity_count || 0; // 一模出
          const outputQuantity = record.output_quantity || 0; // 当班产量(模)
          const realQuantity = cavityCount * outputQuantity; // 真实个数 = 一模出 × 当班产量
          worksheetData.push([
            machine.machine_no,
            machine.name,
            this.getStatusText(record.status),
            employee?.name || '',
            record.part_number || '',
            record.process_name || '',
            cavityCount,
            record.setup_time || '',
            outputQuantity,
            realQuantity,
            record.production_time || '',
            updater?.name || '',
            formatBeijingTime(record.start_time),
            record.end_time ? formatBeijingTime(record.end_time) : '运行中',
            hours,
          ]);
        }
      } else {
        worksheetData.push([
          machine.machine_no,
          machine.name,
          '空闲',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '0',
        ]);
      }
    }

    // 添加统计汇总
    worksheetData.push([]);
    worksheetData.push(['统计汇总']);
    worksheetData.push(['设备总数', String(machines?.length || 0)]);
    worksheetData.push(['运行设备数', String(activeMachines)]);
    worksheetData.push(['空闲设备数', String((machines?.length || 0) - activeMachines)]);
    worksheetData.push(['总工时', `${totalWorkHours.toFixed(3)}小时`]);
    worksheetData.push(['平均利用率', machines?.length ? `${((activeMachines / machines.length) * 100).toFixed(1)}%` : '0%']);

    return this.createExcelBuffer(worksheetData, '设备统计');
  }

  /**
   * 导出订单进度统计Excel
   */
  async exportOrders(date: string): Promise<Buffer> {
    const supabase = getSupabaseClient();

    // 查询今日订单
    const { data: todayOrders, error } = await supabase
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, priority, deadline, status')
      .gte('created_at', `${date}T00:00:00`)
      .lte('created_at', `${date}T23:59:59`)
      .order('priority', { ascending: false });

    if (error) throw error;

    // 查询进行中订单
    const { data: inProgressOrders } = await supabase
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, priority, deadline, status')
      .eq('status', 'in_progress');

    // 查询排程
    const { data: schedules } = await supabase
      .from('schedules')
      .select(`
        id,
        process_name,
        start_time,
        end_time,
        status,
        progress,
        orders (
          order_no
        ),
        machines (
          machine_no,
          name
        )
      `)
      .gte('start_time', `${date}T00:00:00`)
      .lte('start_time', `${date}T23:59:59`);

    // 构建Excel数据 - 今日订单
    const worksheetData = [
      ['订单进度统计报表'],
      ['日期', date],
      [],
      ['=== 今日新增订单 ==='],
      ['订单号', '客户', '产品', '数量', '优先级', '交付日期', '状态'],
    ];

    for (const order of todayOrders || []) {
      worksheetData.push([
        order.order_no,
        order.customer_name,
        order.product_name,
        order.quantity,
        this.getPriorityText(order.priority),
        formatBeijingDate(order.deadline),
        this.getOrderStatusText(order.status),
      ]);
    }

    // 进行中订单
    worksheetData.push([]);
    worksheetData.push(['=== 进行中订单 ===']);
    worksheetData.push(['订单号', '客户', '产品', '数量', '优先级', '交付日期', '状态']);

    for (const order of inProgressOrders || []) {
      worksheetData.push([
        order.order_no,
        order.customer_name,
        order.product_name,
        order.quantity,
        this.getPriorityText(order.priority),
        formatBeijingDate(order.deadline),
        this.getOrderStatusText(order.status),
      ]);
    }

    // 今日排程
    worksheetData.push([]);
    worksheetData.push(['=== 今日排程 ===']);
    worksheetData.push(['订单号', '工序', '设备', '开始时间', '结束时间', '状态', '进度']);

    for (const schedule of schedules || []) {
      const order = schedule.orders as any;
      const machine = schedule.machines as any;
      worksheetData.push([
        order?.order_no || '',
        schedule.process_name,
        machine ? `${machine.machine_no} ${machine.name}` : '',
        schedule.start_time ? formatBeijingDateTime(schedule.start_time) : '',
        schedule.end_time ? formatBeijingDateTime(schedule.end_time) : '',
        this.getScheduleStatusText(schedule.status),
        `${schedule.progress}%`,
      ]);
    }

    // 统计汇总
    worksheetData.push([]);
    worksheetData.push(['统计汇总']);
    worksheetData.push(['今日新订单', String(todayOrders?.length || 0)]);
    worksheetData.push(['进行中订单', String(inProgressOrders?.length || 0)]);
    worksheetData.push(['今日排程数', String(schedules?.length || 0)]);

    return this.createExcelBuffer(worksheetData, '订单统计');
  }

  /**
   * 导出综合日报Excel（多Sheet）
   */
  async exportDailyReport(date: string): Promise<Buffer> {
    const workbook = XLSX.utils.book_new();

    // Sheet 1: 打卡记录
    const attendanceBuffer = await this.exportAttendance(date);
    const attendanceWorkbook = XLSX.read(attendanceBuffer);
    const attendanceSheet = attendanceWorkbook.Sheets[attendanceWorkbook.SheetNames[0]];
    XLSX.utils.book_append_sheet(workbook, attendanceSheet, '打卡记录');

    // Sheet 2: 设备统计
    const machinesBuffer = await this.exportMachines(date);
    const machinesWorkbook = XLSX.read(machinesBuffer);
    const machinesSheet = machinesWorkbook.Sheets[machinesWorkbook.SheetNames[0]];
    XLSX.utils.book_append_sheet(workbook, machinesSheet, '设备统计');

    // Sheet 3: 订单统计
    const ordersBuffer = await this.exportOrders(date);
    const ordersWorkbook = XLSX.read(ordersBuffer);
    const ordersSheet = ordersWorkbook.Sheets[ordersWorkbook.SheetNames[0]];
    XLSX.utils.book_append_sheet(workbook, ordersSheet, '订单统计');

    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  /**
   * 创建Excel Buffer
   */
  private createExcelBuffer(data: any[][], sheetName: string): Buffer {
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    
    // 设置列宽
    const colWidths: { wch: number }[] = [];
    for (let i = 0; i < (data[0]?.length || 10); i++) {
      colWidths.push({ wch: 15 });
    }
    worksheet['!cols'] = colWidths;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  /**
   * 获取状态文本
   */
  private getStatusText(status: string): string {
    const statusMap: Record<string, string> = {
      active: '运行中',
      ended: '修机',
    };
    return statusMap[status] || status;
  }

  /**
   * 获取优先级文本
   */
  private getPriorityText(priority: number): string {
    const priorityMap: Record<number, string> = {
      1: '低',
      2: '中',
      3: '高',
      4: '紧急',
    };
    return priorityMap[priority] || '未知';
  }

  /**
   * 获取订单状态文本
   */
  private getOrderStatusText(status: string): string {
    const statusMap: Record<string, string> = {
      pending: '待处理',
      in_progress: '进行中',
      completed: '已完成',
      cancelled: '已取消',
    };
    return statusMap[status] || status;
  }

  /**
   * 获取排程状态文本
   */
  private getScheduleStatusText(status: string): string {
    const statusMap: Record<string, string> = {
      pending: '待处理',
      in_progress: '进行中',
      completed: '已完成',
    };
    return statusMap[status] || status;
  }
}
