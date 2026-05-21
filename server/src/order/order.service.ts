import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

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
      throw new Error(`创建订单失败: ${error.message}`);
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
}
