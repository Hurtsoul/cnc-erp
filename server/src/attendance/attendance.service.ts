import { Injectable } from '@nestjs/common';
import { NotificationService } from '../notification/notification.service';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class AttendanceService {
  constructor(private readonly notificationService: NotificationService) {}

  // 获取员工当前正在操作的机器列表
  async getEmployeeMachines(employeeId: number, date: string) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('employee_machines')
      .select(`
        id,
        employee_id,
        machine_id,
        date,
        start_time,
        end_time,
        status,
        note,
        machines:cnc_machines!machine_id (id, name, machine_no, status)
      `)
      .eq('employee_id', employeeId)
      .eq('date', date)
      .eq('status', 'active')
      .filter('end_time', 'is', null)
      .order('start_time', { ascending: false });

    if (error) {
      throw new Error(`查询员工机器列表失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data: data || []
    };
  }

  // 添加机器到员工操作列表（扫码打卡）
  async addMachine(employeeId: number, machineId: number, date: string, note?: string) {
    const client = getSupabaseClient();
    
    // 验证机器是否存在
    const { data: machine, error: machineError } = await client
      .from('cnc_machines')
      .select('id, name, machine_no, status, machine_status')
      .eq('id', machineId)
      .single();
    
    if (machineError || !machine) {
      throw new Error(`机台不存在: ${machineId}`);
    }

    // 自动上班：检查员工今天是否有未下班的考勤记录
    const { data: activeAttendance, error: attendanceError } = await client
      .from('attendance_records')
      .select('id, clock_out_time')
      .eq('employee_id', employeeId)
      .eq('date', date)
      .filter('clock_out_time', 'is', null)
      .maybeSingle();

    if (attendanceError) {
      console.error('检查考勤记录失败:', attendanceError);
    }

    // 如果今天没有未下班的考勤记录，自动上班打卡
    let autoClockIn = false;
    if (!activeAttendance) {
      const { error: insertError } = await client
        .from('attendance_records')
        .insert({
          employee_id: employeeId,
          date,
          clock_in_time: new Date().toISOString()
        });
      
      if (insertError) {
        console.error('自动上班打卡失败:', insertError);
      } else {
        autoClockIn = true;
      }
    }

    // 检查员工是否已经在操作这台机器
    // 使用直接SQL查询，绕过Supabase SDK的bug
    
    // 使用Supabase REST API风格的查询
    const { data: allRecords, error: checkError } = await client
      .from('employee_machines')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('machine_id', machineId)
      .eq('status', 'active')
      .is('end_time', null);


    // 如果SDK查询失败，使用备用方案：直接从数据库查询
    let existing: { id: number; employee_id: number; machine_id: number; date: string; status: string; end_time: string | null } | null = null;
    if (!allRecords || allRecords.length === 0) {
      // 检查数据库中是否有记录（通过直接查询验证）
      const dbCheckResult = await client
        .from('employee_machines')
        .select('id, employee_id, machine_id, date, status, end_time')
        .eq('employee_id', employeeId)
        .eq('machine_id', machineId)
        .eq('status', 'active')
        .limit(5);
      
      
      // 手动过滤end_time为null且date匹配的记录
      existing = dbCheckResult.data?.find(r => {
        const recordDate = r.date ? new Date(r.date).toISOString().split('T')[0] : '';
        const matchesDate = recordDate === date;
        const hasNullEndTime = r.end_time === null || r.end_time === undefined;
        return matchesDate && hasNullEndTime;
      }) || null;
    } else {
      existing = allRecords.find(r => {
        const recordDate = r.date ? new Date(r.date).toISOString().split('T')[0] : '';
        return recordDate === date;
      }) || null;
    }


    if (checkError) {
      console.warn(`[addMachine] 查询有错误但继续: ${checkError.message}`);
    }

    if (existing) {
      // 已经在操作这台机器，执行下机操作
      const { data: updateData, error: updateError } = await client
        .from('employee_machines')
        .update({
          end_time: new Date().toISOString(),
          status: 'ended'
        })
        .eq('id', existing.id)
        .select(`
          id,
          employee_id,
          machine_id,
          date,
          start_time,
          end_time,
          status,
          machines:cnc_machines!machine_id (id, name, machine_no, status)
        `)
        .single();

      if (updateError) {
        throw new Error(`下机失败: ${updateError.message}`);
      }

      // 更新机台状态为空闲
      await client
        .from('cnc_machines')
        .update({ status: 'idle' })
        .eq('id', machineId);

      return {
        code: 200,
        msg: `已下机 ${machine.machine_no} ${machine.name}`,
        data: updateData,
        action: 'clock_out' // 标识这是下机操作
      };
    }

    // 检查这台机器是否已经有其他人在操作（包括孤立的 active 记录）
    const { data: activeRecords, error: checkOtherError } = await client
      .from('employee_machines')
      .select(`
        id,
        employee_id,
        start_time,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        output_quantity,
        production_time,
        order_id,
        order_no,
        process_id,
        process_ids,
        employees!employee_machines_employee_id_employees_id_fk (id, name, employee_no)
      `)
      .eq('machine_id', machineId)
      .eq('status', 'active')
      .filter('end_time', 'is', null);

    if (checkOtherError) {
      throw new Error(`检查机器占用状态失败: ${checkOtherError.message}`);
    }

    // 过滤掉当前员工自己的记录，且只检查有员工ID的记录
    // 没有employee_id的记录只是生产信息，不阻止上机
    const otherUserRecords = (activeRecords || []).filter(r => 
      r.employee_id && r.employee_id !== employeeId
    );

    if (otherUserRecords.length > 0) {
      // 机器已被其他人占用
      const otherRecord = otherUserRecords[0];
      const otherUser = otherRecord.employees as any;
      return {
        code: 400,
        msg: `机器仍在运行中，当前操作员: ${otherUser?.name || '未知'}`,
        data: {
          machine_no: machine.machine_no,
          machine_name: machine.name,
          current_operator: otherUser?.name || '未知',
          start_time: otherRecord.start_time
        }
      };
    }

    // 从machine_production_info表获取该机器的生产信息（用于继承到员工上机记录）
    // 使用 maybeSingle() 避免多条记录时报错
    const { data: productionInfo } = await client
      .from('machine_production_info')
      .select('*')
      .eq('machine_id', machineId)
      .maybeSingle();
    
    // 如果有多条记录，获取最新的一条（按更新时间排序）
    let latestProductionInfo = productionInfo;
    if (!productionInfo) {
      const { data: latestInfo } = await client
        .from('machine_production_info')
        .select('*')
        .eq('machine_id', machineId)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      latestProductionInfo = latestInfo;
    }
    
    let inheritedProductionInfo: Record<string, unknown> = {};
    if (productionInfo) {
      // 继承生产信息到员工上机记录，用于统计报表展示每个时间段的生产内容
      // 过滤掉 null/None 值，避免数据库插入失败
      // 只继承文本类生产信息，不继承外键约束字段(order_id, process_id)
      // 这些外键字段如果对应的记录被删除，会导致插入失败
      const fieldsToInherit = {
        part_number: productionInfo.part_number,
        process_name: productionInfo.process_name,
        cavity_count: productionInfo.cavity_count,
        setup_time: productionInfo.setup_time,
        // 注意：output_quantity（当班产量）不继承，只有排程填写生产信息时才记录
        production_time: productionInfo.production_time,
        order_no: productionInfo.order_no
        // 注意：order_id 和 process_id 是外键字段，不直接继承
        // 这些字段需要单独验证存在性后才能设置
      };
      // 只保留有效值（非 null、非 undefined）
      inheritedProductionInfo = Object.fromEntries(
        Object.entries(fieldsToInherit).filter(([_, v]) => v !== null && v !== undefined && v !== 'None')
      );
    }
    
    // 不再处理孤立记录，因为生产信息已经独立存储在machine_production_info表中

    // 添加员工-机器关联（继承生产信息）
    const { data, error } = await client
      .from('employee_machines')
      .insert({
        employee_id: employeeId,
        machine_id: machineId,
        date,
        status: 'active',
        note,
        machine_status: machine.machine_status || '开机', // 保存上机时的机器状态
        ...inheritedProductionInfo // 继承之前的生产信息
      })
      .select(`
        id,
        employee_id,
        machine_id,
        date,
        start_time,
        status,
        machines:cnc_machines!machine_id (id, name, machine_no, status)
      `)
      .single();

    if (error) {
      throw new Error(`添加机器失败: ${error.message}`);
    }

    // 更新机台状态为运行中，机器状态为开机
    await client
      .from('cnc_machines')
      .update({ status: 'running', machine_status: '开机' })
      .eq('id', machineId);

    return {
      code: 200,
      msg: `${autoClockIn ? '已自动上班打卡，' : ''}已上机 ${machine.machine_no} ${machine.name}`,
      data,
      auto_clock_in: autoClockIn // 是否自动上班打卡
    };
  }

  // 结束操作某台机器
  async removeMachine(recordId: number) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('employee_machines')
      .update({
        end_time: new Date().toISOString(),
        status: 'ended'
      })
      .eq('id', recordId)
      .select(`
        id,
        employee_id,
        machine_id,
        date,
        start_time,
        end_time,
        status,
        machines:cnc_machines!machine_id (id, name, machine_no)
      `)
      .single();

    if (error) {
      throw new Error(`结束操作失败: ${error.message}`);
    }

    // 更新机台状态为空闲，并重置机器状态（只有开机状态才重置）
    if (data && data.machine_id) {
      // 先查询当前机器状态
      const { data: machineData } = await client
        .from('cnc_machines')
        .select('machine_status')
        .eq('id', data.machine_id)
        .single();
      
      // 只有开机状态才重置为null，调机和修机状态保留
      const updateData: any = { status: 'idle' };
      if (machineData?.machine_status === '开机') {
        updateData.machine_status = null;
      }
      
      await client
        .from('cnc_machines')
        .update(updateData)
        .eq('id', data.machine_id);
    }

    return {
      code: 200,
      msg: `已结束操作`,
      data
    };
  }

  // 更新员工机器的生产信息
  async updateMachineInfo(
    recordId: number,
    body: {
      employee_id?: number;
      part_number?: string;
      process_name?: string;
      cavity_count?: number;
      setup_time?: number;
      production_time?: number;
      output_quantity?: number;
    }
  ) {
    const client = getSupabaseClient();

    // 构建更新数据，如果有 employee_id 则设置 updated_by
    const updateData: Record<string, unknown> = {};
    if (body.part_number !== undefined) updateData.part_number = body.part_number;
    if (body.process_name !== undefined) updateData.process_name = body.process_name;
    if (body.cavity_count !== undefined) updateData.cavity_count = body.cavity_count;
    if (body.setup_time !== undefined) updateData.setup_time = body.setup_time;
    if (body.production_time !== undefined) updateData.production_time = body.production_time;
    if (body.output_quantity !== undefined) updateData.output_quantity = body.output_quantity;
    if (body.employee_id !== undefined) updateData.updated_by = body.employee_id;

    // 更新前查询旧记录（用于计算产量修改量，判断是否需要企业微信群通知）
    const { data: prevData } = await client
      .from('employee_machines')
      .select('employee_id, machine_id, part_number, process_name, setup_time, production_time, output_quantity')
      .eq('id', recordId)
      .single();

    const prevOutput = prevData?.output_quantity ?? null;

    const { data, error } = await client
      .from('employee_machines')
      .update(updateData)
      .eq('id', recordId)
      .select(`
        id,
        employee_id,
        machine_id,
        date,
        start_time,
        end_time,
        status,
        part_number,
        process_name,
        cavity_count,
        setup_time,
        production_time,
        output_quantity,
        updated_by,
        machines:cnc_machines!machine_id (id, name, machine_no, status)
      `)
      .single();

    if (error) {
      throw new Error(`更新生产信息失败: ${error.message}`);
    }

    // 当产量被提交/修改时，发送企业微信群通知（内容与生产信息提交通知一致，并高亮修改数量）
    await this.notifyOutputChanged(recordId, body, data, prevData, prevOutput);

    return {
      code: 200,
      msg: '更新成功',
      data
    };
  }

  // 产量提交/修改 → 企业微信群通知（修改数量红字高亮）
  private async notifyOutputChanged(
    recordId: number,
    body: { employee_id?: number; part_number?: string; process_name?: string; setup_time?: number; production_time?: number; output_quantity?: number },
    data: any,
    prevData: any,
    prevOutput: number | null
  ) {
    try {
      // 非产量修改场景无需通知
      if (body.output_quantity === undefined) return;

      const client = getSupabaseClient();
      const { data: notificationConfig } = await client
        .from('notification_settings')
        .select('webhook_url')
        .eq('id', 1)
        .single();

      if (!notificationConfig?.webhook_url) return;

      const newOutput = Number(data?.output_quantity ?? body.output_quantity);
      // 一模出几个（无配置按 1 处理）
      const cavityCount = Number(data?.cavity_count ?? prevData?.cavity_count) || 1;
      // 总数口径：总数 = 当班产量 × 一模出几个
      const oldTotal = prevOutput === null ? null : (prevOutput || 0) * cavityCount;
      const newTotal = newOutput * cavityCount;
      const deltaTotal = prevOutput === null ? null : newTotal - (oldTotal ?? 0);
      // 首次填写产量也会通知；后续仅在实际变化时通知
      if (deltaTotal !== null && deltaTotal === 0) return;

      // 设备信息
      const machineNo = data?.machines?.[0]?.machine_no || data?.machine_id || '未知';

      const { data: machineInfo } = await client
        .from('cnc_machines')
        .select('name, machine_status')
        .eq('id', data?.machine_id)
        .single();

      // 操作员信息（优先取更新传入的 employee_id，否则取记录原操作员）
      const operatorId = body.employee_id ?? prevData?.employee_id;
      let operatorName = '未知';
      let operatorNo = '';
      if (operatorId) {
        const { data: operatorData } = await client
          .from('employees')
          .select('name, employee_no')
          .eq('id', operatorId)
          .single();
        if (operatorData) {
          operatorName = operatorData.name || '未知';
          operatorNo = operatorData.employee_no || '';
        }
      }

      const partNumber = data?.part_number || prevData?.part_number || '';
      const processName = data?.process_name || prevData?.process_name || '';
      // 装夹时间（秒）
      const setupTimeSeconds = Number(body.setup_time ?? prevData?.setup_time) || 0;
      // 装夹时间合计（小时）= 装夹时间 × 当班产量 / 3600
      const totalSetupHours = newOutput > 0 ? ((setupTimeSeconds * newOutput) / 3600).toFixed(2) : '0';
      // 生产时间（秒）
      const productionTimeSeconds = Number(body.production_time ?? prevData?.production_time) || 0;
      const totalProductionHours = newOutput > 0 ? ((productionTimeSeconds * newOutput) / 3600).toFixed(2) : '0';

      const beijingTime = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });

      // 修改数量（红字/高亮，按总数口径）
      const deltaText =
        deltaTotal === null
          ? `<font color="warning">首次填写</font>`
          : `<font color="warning">${deltaTotal > 0 ? '+' : ''}${deltaTotal} 个</font>`;

      const messageContent =
        `## 📝 设备操作记录产量修改通知\n\n` +
        `**机台号**: ${machineNo}\n\n` +
        `**设备名称**: ${machineInfo?.name || '未知'}\n\n` +
        `**操作员**: ${operatorName} (${operatorNo})\n\n` +
        `**料号**: ${partNumber || '无'}\n\n` +
        `**工序**: ${processName || '无'}\n\n` +
        `**一模出几个**: ${cavityCount} 个\n\n` +
        `**原总产量**: ${oldTotal ?? '—'} 个\n\n` +
        `**新总产量**: ${newTotal} 个\n\n` +
        `**修改数量**: ${deltaText}\n\n` +
        `**装夹时间合计**: ${totalSetupHours} 小时\n\n` +
        `**生产时间合计**: ${totalProductionHours} 小时\n\n` +
        `**修改时间**: ${beijingTime}\n\n` +
        `---\n\n` +
        `> 请及时关注产量变化`;

      await this.notificationService.sendWechatNotification(notificationConfig.webhook_url, messageContent);
      console.log(`产量修改通知已发送（记录ID: ${recordId}, 变化: ${deltaTotal === null ? '首次' : deltaTotal} 个）`);
    } catch (notifyError) {
      console.error('发送产量修改通知失败:', notifyError);
    }
  }

  // 上班打卡（支持重复打卡）
  async clockIn(employeeId: number, date: string, note?: string) {
    const client = getSupabaseClient();
    
    // 检查是否有未下班的记录（同一时间只能有一条进行中的记录）
    const { data: activeRecords, error: checkError } = await client
      .from('attendance_records')
      .select('id, clock_in_time')
      .eq('employee_id', employeeId)
      .eq('date', date)
      .filter('clock_out_time', 'is', null)
      .limit(1);

    if (checkError) {
      throw new Error(`检查打卡状态失败: ${checkError.message}`);
    }

    if (activeRecords && activeRecords.length > 0) {
      return {
        code: 400,
        msg: '您有未下班的打卡记录，请先下班打卡后再上班',
        data: activeRecords[0]
      };
    }
    
    // 创建新的打卡记录
    const { data, error } = await client
      .from('attendance_records')
      .insert({
        employee_id: employeeId,
        date,
        clock_in_time: new Date().toISOString(),
        note
      })
      .select(`
        id,
        employee_id,
        date,
        clock_in_time,
        clock_out_time,
        note,
        employees (id, name, employee_no, position)
      `)
      .single();

    if (error) {
      throw new Error(`打卡失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '上班打卡成功',
      data
    };
  }

  // 下班打卡（更新最近一条未下班的记录，自动结束所有机器操作）
  async clockOut(employeeId: number, date: string) {
    const client = getSupabaseClient();
    
    // 先查询该员工正在操作的机器ID列表（不限制日期，解决跨日期问题）
    // 使用 .filter 而不是 .is 来处理 NULL 值
    const { data: activeMachines, error: queryError } = await client
      .from('employee_machines')
      .select('id, machine_id')
      .eq('employee_id', employeeId)
      .eq('status', 'active')
      .filter('end_time', 'is', null);

    if (queryError) {
      console.error('查询活跃机器失败:', queryError);
    }

    // 结束该员工所有正在操作的机器（不管日期，解决跨日期问题）
    const { error: machinesError } = await client
      .from('employee_machines')
      .update({
        end_time: new Date().toISOString(),
        status: 'ended'
      })
      .eq('employee_id', employeeId)
      .eq('status', 'active')
      .filter('end_time', 'is', null);

    if (machinesError) {
      console.error('结束机器操作失败:', machinesError);
    }

    // 将这些机器的状态更新为空闲
    if (activeMachines && activeMachines.length > 0) {
      const machineIds = activeMachines.map(m => m.machine_id).filter(Boolean);
      if (machineIds.length > 0) {
        const { error: statusError } = await client
          .from('cnc_machines')
          .update({ status: 'idle' })
          .in('id', machineIds);
        if (statusError) {
          console.error('批量更新机器状态为空闲失败:', statusError);
        }
      }
    }

    // 查找该员工所有未下班的记录（不限制日期，解决跨日期问题）
    const { data: records, error: recordError } = await client
      .from('attendance_records')
      .select('*')
      .eq('employee_id', employeeId)
      .filter('clock_out_time', 'is', null)
      .order('clock_in_time', { ascending: false })
      .limit(1);

    if (recordError) {
      throw new Error(`查询打卡记录失败: ${recordError.message}`);
    }

    if (!records || records.length === 0) {
      return {
        code: 400,
        msg: '没有待下班的记录，请先上班打卡',
        data: null
      };
    }

    const record = records[0];

    const { data, error } = await client
      .from('attendance_records')
      .update({
        clock_out_time: new Date().toISOString()
      })
      .eq('id', record.id)
      .select(`
        id,
        employee_id,
        date,
        clock_in_time,
        clock_out_time,
        note,
        employees (id, name, employee_no, position)
      `)
      .single();

    if (error) {
      throw new Error(`下班打卡失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '下班打卡成功（已结束所有机器操作）',
      data
    };
  }

  // 获取今日打卡记录（支持多次打卡，返回所有记录）
  async getTodayRecord(employeeId: number, date: string) {
    const client = getSupabaseClient();
    
    // 获取所有打卡记录
    const { data: records, error: recordError } = await client
      .from('attendance_records')
      .select(`
        id,
        employee_id,
        date,
        clock_in_time,
        clock_out_time,
        note,
        employees (id, name, employee_no, position)
      `)
      .eq('employee_id', employeeId)
      .eq('date', date)
      .order('clock_in_time', { ascending: false });

    if (recordError) {
      throw new Error(`查询打卡记录失败: ${recordError.message}`);
    }

    // 获取当前正在操作的机器（使用start_time日期范围过滤，避免date字段不一致问题）
    const startOfDay = `${date}T00:00:00`;
    const endOfDay = `${date}T23:59:59`;
    const { data: machines, error: machinesError } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        start_time,
        status,
        machines:cnc_machines!machine_id (id, name, machine_no, status)
      `)
      .eq('employee_id', employeeId)
      .eq('status', 'active')
      .filter('end_time', 'is', null)
      .gte('start_time', startOfDay)
      .lte('start_time', endOfDay)
      .order('start_time', { ascending: true });

    if (machinesError) {
      throw new Error(`查询机器列表失败: ${machinesError.message}`);
    }

    // 判断当前状态：是否有未下班的记录
    const hasActiveRecord = records?.some(r => !r.clock_out_time);

    return {
      code: 200,
      msg: 'success',
      data: {
        records: records || [],
        machines: machines || [],
        hasActiveRecord // 是否有待下班的记录
      }
    };
  }

  // 获取员工今日所有机器操作记录（包括已结束的）
  async getEmployeeMachineHistory(employeeId: number, date: string) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        date,
        start_time,
        end_time,
        status,
        note,
        machines:cnc_machines!machine_id (id, name, machine_no, status)
      `)
      .eq('employee_id', employeeId)
      .eq('date', date)
      .order('start_time', { ascending: true });

    if (error) {
      throw new Error(`查询机器操作记录失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data: data || []
    };
  }

  // 获取员工历史操作过的机台（去重）
  async getHistoryMachines(employeeId: number) {
    const client = getSupabaseClient();
    
    // 查询该员工操作过的所有机台（最近操作的排前面）
    const { data, error } = await client
      .from('employee_machines')
      .select(`
        machine_id,
        start_time,
        end_time,
        cnc_machines (id, machine_no, name, status)
      `)
      .eq('employee_id', employeeId)
      .order('start_time', { ascending: false });

    if (error) {
      throw new Error(`查询历史机台失败: ${error.message}`);
    }

    // 去重，只保留每个机台的最近一次操作记录
    const machineMap = new Map();
    for (const record of (data || [])) {
      if (!machineMap.has(record.machine_id)) {
        machineMap.set(record.machine_id, {
          machine_id: record.machine_id,
          last_operate_time: record.start_time,
          ...record.cnc_machines
        });
      }
    }

    return {
      code: 200,
      msg: 'success',
      data: Array.from(machineMap.values())
    };
  }

  // 获取员工打卡记录历史
  async getAttendanceHistory(employeeId: number, limit: number = 30) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('attendance_records')
      .select(`
        id,
        date,
        clock_in_time,
        clock_out_time,
        note,
        employees (id, name, employee_no)
      `)
      .eq('employee_id', employeeId)
      .order('date', { ascending: false })
      .order('clock_in_time', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`查询打卡记录历史失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data: data || []
    };
  }

  // 清理孤立的 active 记录（employee_id 为 NULL 的记录）
  async cleanOrphanActiveRecords() {
    const client = getSupabaseClient();
    
    // 查找所有孤立的 active 记录
    const { data: orphanRecords, error: findError } = await client
      .from('employee_machines')
      .select('id, machine_id, start_time')
      .eq('status', 'active')
      .filter('employee_id', 'is', null);

    if (findError) {
      throw new Error(`查询孤立记录失败: ${findError.message}`);
    }

    if (!orphanRecords || orphanRecords.length === 0) {
      return {
        code: 200,
        msg: '没有孤立记录',
        data: { cleaned: 0 }
      };
    }

    // 结束这些孤立记录
    const { error: updateError } = await client
      .from('employee_machines')
      .update({
        status: 'completed',
        end_time: new Date().toISOString(),
        auto_end_reason: '系统清理孤立记录'
      })
      .filter('employee_id', 'is', null)
      .eq('status', 'active');

    if (updateError) {
      throw new Error(`清理孤立记录失败: ${updateError.message}`);
    }

    // 更新相关机台状态为 idle
    const machineIds = [...new Set(orphanRecords.map(r => r.machine_id))];
    if (machineIds.length > 0) {
      await client
        .from('cnc_machines')
        .update({ status: 'idle' })
        .in('id', machineIds);
    }

    return {
      code: 200,
      msg: `已清理 ${orphanRecords.length} 条孤立记录`,
      data: { cleaned: orphanRecords.length, machineIds }
    };
  }

  // 获取个人工作统计（上个月汇总）
  async getPersonalWorkStats(employeeId: number) {
    const client = getSupabaseClient();
    
    // 获取北京时间上个月的日期范围
    const now = new Date();
    const beijingTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const lastMonth = new Date(beijingTime);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    
    const year = lastMonth.getUTCFullYear();
    const month = lastMonth.getUTCMonth() + 1;
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    
    // 计算上个月最后一天
    const lastDay = new Date(year, month, 0).getDate();
    const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    
    const monthLabel = `${year}年${month}月`;
    
    // 查询上个月所有工作记录
    const { data: allRecords, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        start_time,
        end_time,
        output_quantity,
        cavity_count,
        setup_time,
        machines:cnc_machines!machine_id (id, machine_no, name)
      `)
      .eq('employee_id', employeeId)
      .order('start_time', { ascending: false })
      .limit(1000);
    
    if (error) {
      throw new Error(`查询个人工作统计失败: ${error.message}`);
    }
    
    // 在代码中过滤日期范围（使用北京时间）
    const records = (allRecords || []).filter(r => {
      const timeStr = r.start_time;
      // 将时间转换为北京时间
      const utcDate = new Date(timeStr);
      const beijingDate = new Date(utcDate.getTime() + 8 * 60 * 60 * 1000);
      const recordDate = `${beijingDate.getUTCFullYear()}-${String(beijingDate.getUTCMonth() + 1).padStart(2, '0')}-${String(beijingDate.getUTCDate()).padStart(2, '0')}`;
      return recordDate >= startDate && recordDate <= endDate;
    });
    
    
    // 计算汇总统计
    let totalWorkMinutes = 0;
    let totalOutput = 0;
    let totalSetupMinutes = 0;
    const machineSet = new Set<number>();
    
    records.forEach(r => {
      machineSet.add(r.machine_id);
      
      // 工作时长
      if (r.start_time && r.end_time) {
        const startTime = new Date(r.start_time).getTime();
        const endTime = new Date(r.end_time).getTime();
        const duration = Math.max(0, (endTime - startTime) / 1000 / 60);
        totalWorkMinutes += duration;
      }
      
      // 产量
      if (r.output_quantity && r.cavity_count) {
        totalOutput += r.output_quantity * r.cavity_count;
      }
      
      // 装夹时间
      if (r.setup_time) {
        totalSetupMinutes += parseFloat(r.setup_time) || 0;
      }
    });
    
    // 计算7天趋势（使用北京时间）
    const now2 = new Date();
    const beijingTime2 = new Date(now2.getTime() + 8 * 60 * 60 * 1000);
    const weekRecords = (allRecords || []).filter(r => {
      const timeStr = r.start_time;
      // 将时间转换为北京时间
      const utcDate = new Date(timeStr);
      const beijingDate = new Date(utcDate.getTime() + 8 * 60 * 60 * 1000);
      const recordDate = `${beijingDate.getUTCFullYear()}-${String(beijingDate.getUTCMonth() + 1).padStart(2, '0')}-${String(beijingDate.getUTCDate()).padStart(2, '0')}`;
      // 计算7天前的日期
      const weekAgo = new Date(beijingTime2);
      weekAgo.setDate(weekAgo.getDate() - 6);
      const weekAgoStr = `${weekAgo.getUTCFullYear()}-${String(weekAgo.getUTCMonth() + 1).padStart(2, '0')}-${String(weekAgo.getUTCDate()).padStart(2, '0')}`;
      const todayStr = `${beijingTime2.getUTCFullYear()}-${String(beijingTime2.getUTCMonth() + 1).padStart(2, '0')}-${String(beijingTime2.getUTCDate()).padStart(2, '0')}`;
      return recordDate >= weekAgoStr && recordDate <= todayStr;
    });
    
    const trend: any[] = [];
    for (let i = 0; i <= 6; i++) {
      const d = new Date(beijingTime2);
      d.setDate(d.getDate() - i);
      const year = d.getUTCFullYear();
      const month = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;
      
      const dayRecords = weekRecords.filter(r => {
        const timeStr = r.start_time;
        // 将时间转换为北京时间
        const utcDate = new Date(timeStr);
        const beijingDate = new Date(utcDate.getTime() + 8 * 60 * 60 * 1000);
        const recordDate = `${beijingDate.getUTCFullYear()}-${String(beijingDate.getUTCMonth() + 1).padStart(2, '0')}-${String(beijingDate.getUTCDate()).padStart(2, '0')}`;
        return recordDate === dateStr;
      });
      
      let workMinutes = 0;
      let output = 0;
      let setupMinutes = 0;
      const dayMachines = new Set<number>();
      
      dayRecords.forEach(r => {
        dayMachines.add(r.machine_id);
        if (r.start_time && r.end_time) {
          const startTime = new Date(r.start_time).getTime();
          const endTime = new Date(r.end_time).getTime();
          const duration = Math.max(0, (endTime - startTime) / 1000 / 60);
          workMinutes += duration;
        }
        if (r.output_quantity && r.cavity_count) {
          output += r.output_quantity * r.cavity_count;
        }
        if (r.setup_time) {
          setupMinutes += parseFloat(r.setup_time) || 0;
        }
      });
      
      trend.push({
        date: dateStr,
        workHours: Math.round(workMinutes / 60 * 10) / 10,
        output,
        setupHours: Math.round(setupMinutes / 60 * 10) / 10,
        machineCount: dayMachines.size,
        machines: Array.from(dayMachines)
      });
    }
    
    return {
      code: 200,
      msg: 'success',
      data: {
        lastMonth: {
          monthLabel,
          summary: {
            totalWorkHours: Math.round(totalWorkMinutes / 60 * 10) / 10,
            totalOutput,
            totalSetupHours: Math.round(totalSetupMinutes / 60 * 10) / 10,
            totalMachineCount: machineSet.size
          }
        },
        week: {
          trend
        }
      }
    };
  }

  // 获取今日工作统计
  async getTodayWorkStats(employeeId: number, date: string) {
    const client = getSupabaseClient();
    
    // 使用北京时间（UTC+8）进行查询
    // 将北京时间转换为 UTC 时间进行查询
    const beijingStart = new Date(`${date}T00:00:00+08:00`)
    const beijingEnd = new Date(`${date}T23:59:59+08:00`)
    
    // 查询今天所有工作记录（使用 start_time 过滤，因为 date 字段可能是上机日期，而生产信息可能在第二天提交）
    const { data: records, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        start_time,
        end_time,
        output_quantity,
        cavity_count,
        setup_time,
        machines:cnc_machines!machine_id (id, machine_no, name)
      `)
      .eq('employee_id', employeeId)
      .gte('start_time', beijingStart.toISOString())
      .lte('start_time', beijingEnd.toISOString())
      .order('start_time', { ascending: false });
    
    if (error) {
      throw new Error(`查询今日工作统计失败: ${error.message}`);
    }
    
    // 计算汇总统计
    let totalWorkMinutes = 0;
    let totalOutput = 0;
    let totalSetupMinutes = 0;
    const machineSet = new Set<number>();
    const machineNos: string[] = [];
    
    (records || []).forEach((r: any) => {
      machineSet.add(r.machine_id);
      const machineNo = Array.isArray(r.machines) ? r.machines[0]?.machine_no : r.machines?.machine_no;
      if (machineNo && !machineNos.includes(machineNo)) {
        machineNos.push(machineNo);
      }
      
      // 工作时长
      if (r.start_time && r.end_time) {
        const startTime = new Date(r.start_time).getTime();
        const endTime = new Date(r.end_time).getTime();
        const duration = Math.max(0, (endTime - startTime) / 1000 / 60);
        totalWorkMinutes += duration;
      } else if (r.start_time && !r.end_time) {
        // 如果还在进行中，计算到当前时间
        const startTime = new Date(r.start_time).getTime();
        const now = new Date().getTime();
        const duration = Math.max(0, (now - startTime) / 1000 / 60);
        totalWorkMinutes += duration;
      }
      
      // 产量
      if (r.output_quantity && r.cavity_count) {
        totalOutput += r.output_quantity * r.cavity_count;
      }
      
      // 装夹时间
      if (r.setup_time) {
        totalSetupMinutes += parseFloat(r.setup_time) || 0;
      }
    });
    
    return {
      code: 200,
      msg: 'success',
      data: {
        totalWorkHours: Math.round(totalWorkMinutes / 60 * 10) / 10,
        totalOutput,
        totalSetupHours: Math.round(totalSetupMinutes / 60 * 10) / 10,
        machineCount: machineSet.size,
        machines: machineNos
      }
    };
  }

  // 获取当前所有上机中的员工ID列表
  async getActiveEmployees() {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('employee_machines')
      .select('employee_id')
      .eq('status', 'active');

    if (error) {
      return { code: 200, msg: 'success', data: [] };
    }

    // 去重
    const uniqueIds = [...new Set(data.map(d => d.employee_id))];
    return { code: 200, msg: 'success', data: uniqueIds };
  }
}
