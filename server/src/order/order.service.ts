import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import * as xlsx from 'xlsx';

@Injectable()
export class OrderService {
  async getOrders(status?: string) {
    const client = getSupabaseClient();
    
    let query = client
      .from('orders')
      .select('*')
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false });

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`查询订单失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async searchOrders(keyword: string, status?: string) {
    const client = getSupabaseClient();
    
    let query = client
      .from('orders')
      .select('*')
      .or(`order_no.ilike.%${keyword}%,part_number.ilike.%${keyword}%,customer_name.ilike.%${keyword}%,product_name.ilike.%${keyword}%`)
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(20);

    // 支持多状态筛选
    if (status) {
      const statusList = status.split(',').map(s => s.trim()).filter(s => s);
      if (statusList.length > 0) {
        query = query.in('status', statusList);
      }
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`搜索订单失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async getOrderById(id: number) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('orders')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`查询订单失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: 'success',
      data
    };
  }

  async createOrder(body: {
    order_no: string;
    customer_name: string;
    product_name?: string;
    part_number?: string;
    quantity?: number;
    priority?: number;
    description?: string;
    deadline?: string;
    arrival_date?: string;
  }) {
    const client = getSupabaseClient();
    
    // 到货日期默认使用当前系统时间
    const arrivalDate = body.arrival_date || new Date().toISOString().split('T')[0];
    
    const { data, error } = await client
      .from('orders')
      .insert({
        order_no: body.order_no,
        customer_name: body.customer_name,
        product_name: body.product_name || '',
        part_number: body.part_number,
        quantity: body.quantity || 1,
        priority: body.priority || 1,
        description: body.description,
        deadline: body.deadline || null,
        arrival_date: arrivalDate,
        status: 'pending'
      })
      .select()
      .single();

    if (error) {
      // 检查是否是订单号重复
      if (error.message.includes('duplicate key') || error.message.includes('unique constraint')) {
        const { HttpException, HttpStatus } = require('@nestjs/common');
        throw new HttpException('订单号已存在，请使用其他订单号', HttpStatus.BAD_REQUEST);
      }
      const { HttpException, HttpStatus } = require('@nestjs/common');
      throw new HttpException(`创建订单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return {
      code: 200,
      msg: '创建成功',
      data
    };
  }

  async updateOrder(
    id: number,
    body: {
      customer_name?: string;
      product_name?: string;
      quantity?: number;
      priority?: number;
      status?: string;
      description?: string;
      deadline?: string;
    }
  ) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('orders')
      .update(body)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`更新订单失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '更新成功',
      data
    };
  }

  async updateOrderStatus(id: number, status: string) {
    const client = getSupabaseClient();
    
    const { data, error } = await client
      .from('orders')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`更新订单状态失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: status === 'completed' ? '订单已完成' : '状态更新成功',
      data
    };
  }

  async deleteOrder(id: number) {
    const client = getSupabaseClient();
    
    const { error } = await client
      .from('orders')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`删除订单失败: ${error.message}`);
    }

    return {
      code: 200,
      msg: '删除成功'
    };
  }

  /**
   * 批量导入订单（支持新增和更新）
   * Excel格式：订单号、客户名称、产品名称、料号、数量、优先级、截止日期
   */
  async importOrders(buffer: Buffer) {
    const client = getSupabaseClient();
    
    try {
      // 解析Excel
      const workbook = xlsx.read(buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows = xlsx.utils.sheet_to_json(sheet) as Record<string, any>[];

      if (rows.length === 0) {
        return { code: 400, msg: 'Excel文件为空或格式不正确' };
      }

      const results = {
        total: rows.length,
        created: 0,
        updated: 0,
        failed: 0,
        errors: [] as string[]
      };

      for (const row of rows) {
        try {
          // 获取行数据，支持中英文列名
          const orderNo = String(row['订单号'] || row['order_no'] || row['订单编号'] || '');
          const customerName = String(row['客户名称'] || row['customer_name'] || row['客户'] || '');
          const productName = String(row['产品名称'] || row['product_name'] || row['产品'] || '');
          const partNumber = String(row['料号'] || row['part_number'] || '');
          const quantity = parseInt(String(row['数量'] || row['quantity'] || row['订单数量'] || '1'));
          const priority = parseInt(String(row['优先级'] || row['priority'] || '3'));
          const deadline = String(row['截止日期'] || row['deadline'] || row['交期'] || '') || null;
          const arrivalDate = String(row['到货日期'] || row['arrival_date'] || '') || new Date().toISOString().split('T')[0];
          // 工序支持：可以是逗号分隔的多个工序，如 "车削,铣削,钻孔"
          const processesStr = String(row['工序'] || row['processes'] || row['工序名称'] || '');

          // 必填字段校验 - 只需要订单号
          if (!orderNo) {
            results.failed++;
            results.errors.push(`行数据缺少订单号: ${JSON.stringify(row)}`);
            continue;
          }

          // 检查订单是否已存在（按订单号）
          const { data: existingOrder } = await client
            .from('orders')
            .select('id')
            .eq('order_no', orderNo)
            .single();

          let orderId: number;

          if (existingOrder) {
            orderId = existingOrder.id;
            // 更新现有订单
            const { error } = await client
              .from('orders')
              .update({
                customer_name: customerName,
                product_name: productName,
                part_number: partNumber,
                quantity: quantity || 1,
                priority: priority || 3,
                deadline: deadline || null,
                arrival_date: arrivalDate
              })
              .eq('id', existingOrder.id);

            if (error) {
              results.failed++;
              results.errors.push(`更新订单 ${orderNo} 失败: ${error.message}`);
              continue;
            }
            results.updated++;
            
            // 如果有工序，先删除旧工序再添加新工序
            if (processesStr) {
              await client.from('order_processes').delete().eq('order_id', orderId);
            }
          } else {
            // 新增订单
            const { data: newOrder, error } = await client
              .from('orders')
              .insert({
                order_no: orderNo,
                customer_name: customerName,
                product_name: productName,
                part_number: partNumber,
                quantity: quantity || 1,
                priority: priority || 3,
                deadline: deadline || null,
                arrival_date: arrivalDate || new Date().toISOString().split('T')[0],
                status: 'pending'
              })
              .select('id')
              .single();

            if (error) {
              results.failed++;
              results.errors.push(`创建订单 ${orderNo} 失败: ${error.message}`);
              continue;
            }
            orderId = newOrder.id;
            results.created++;
          }

          // 处理工序导入
          if (processesStr && orderId) {
            const processNames = processesStr.split(/[,，、;；]/).map((p: string) => p.trim()).filter((p: string) => p);
            for (let i = 0; i < processNames.length; i++) {
              await client
                .from('order_processes')
                .insert({
                  order_id: orderId,
                  process_name: processNames[i],
                  sequence: i + 1,
                  status: 'pending'
                });
            }
          }
        } catch (err) {
          results.failed++;
          results.errors.push(`处理行数据失败: ${err.message}`);
        }
      }

      return {
        code: 200,
        msg: `导入完成: 新增 ${results.created} 条, 更新 ${results.updated} 条, 失败 ${results.failed} 条`,
        data: results
      };
    } catch (error) {
      console.error('导入订单失败:', error);
      return { code: 500, msg: `导入失败: ${error.message}` };
    }
  }

  /**
   * 下载订单导入模板
   */
  async downloadTemplate(): Promise<Buffer> {
    const templateData = [
      {
        '订单号': 'ORD-2026001',
        '客户名称': '示例客户A',
        '产品名称': '精密零件A',
        '料号': 'PN-001',
        '数量': 100,
        '优先级': 3,
        '截止日期': '2026-06-30',
        '到货日期': '2026-05-21',
        '工序': '车削,铣削,钻孔'
      },
      {
        '订单号': 'ORD-2026002',
        '客户名称': '示例客户B',
        '产品名称': '精密零件B',
        '料号': 'PN-001',
        '数量': 50,
        '优先级': 2,
        '截止日期': '2026-07-15',
        '到货日期': '2026-05-22',
        '工序': '车削,磨削'
      },
      {
        '订单号': 'ORD-2026003',
        '客户名称': '示例客户A',
        '产品名称': '精密零件C',
        '料号': 'PN-002',
        '数量': 200,
        '优先级': 1,
        '截止日期': '2026-05-30',
        '到货日期': '2026-05-20',
        '工序': '铣削'
      }
    ];

    const worksheet = xlsx.utils.json_to_sheet(templateData);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, '订单导入模板');
    
    return xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  async getProductionByOrderId(orderId: number) {
    const client = getSupabaseClient();
    
    // 获取订单关联的生产记录
    const { data: records, error } = await client
      .from('employee_machines')
      .select(`
        id,
        machine_id,
        employee_id,
        part_number,
        process_name,
        order_id,
        order_no,
        process_id,
        output_quantity,
        start_time,
        end_time,
        status,
        created_at
      `)
      .eq('order_id', orderId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`查询生产记录失败: ${error.message}`);
    }

    if (!records || records.length === 0) {
      return {
        code: 200,
        msg: 'success',
        data: []
      };
    }

    // 调试日志
    console.log('生产记录原始数据:', JSON.stringify(records.slice(0, 3)));
    
    // 一次性获取所有需要的员工和机器信息
    const employeeIds = [...new Set(records.map(r => r.employee_id).filter(Boolean))];
    const machineIds = [...new Set(records.map(r => r.machine_id).filter(Boolean))];
    
    console.log('员工IDs:', employeeIds);
    console.log('机器IDs:', machineIds);

    // 批量获取员工信息
    let employees: Record<number, { name: string; employee_no: string }> = {};
    if (employeeIds.length > 0) {
      const { data: employeeData } = await client
        .from('employees')
        .select('id, name, employee_no')
        .in('id', employeeIds);
      
      if (employeeData) {
        employeeData.forEach(e => {
          employees[e.id] = { name: e.name, employee_no: e.employee_no };
        });
      }
    }

    // 批量获取机器信息
    let machines: Record<number, string> = {};
    if (machineIds.length > 0) {
      const { data: machineData, error: machineError } = await client
        .from('cnc_machines')
        .select('id, machine_no')
        .in('id', machineIds);
      
      if (machineData) {
        machineData.forEach(m => {
          machines[m.id] = m.machine_no;
        });
      }
    }

    // 组装结果
    const enrichedRecords = records.map(record => {
      const emp = record.employee_id ? employees[record.employee_id] : null;
      return {
        ...record,
        employeeName: emp?.name || '未知',
        employeeNo: emp?.employee_no || '',
        machineNo: record.machine_id ? (machines[record.machine_id] || '') : '',
      };
    });

    return {
      code: 200,
      msg: 'success',
      data: enrichedRecords
    };
  }
}
