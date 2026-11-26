import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class InvoiceService {
  private supabase = getSupabaseClient();

  async findAll(filters?: any) {
    let query = this.supabase
      .from('invoices')
      .select('*, orders(id, order_no)')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }
    if (filters?.order_id) {
      query = query.eq('order_id', filters.order_id);
    }

    const { data, error } = await query;
    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async findOne(id: number) {
    const { data, error } = await this.supabase
      .from('invoices')
      .select('*, orders(id, order_no)')
      .eq('id', id)
      .single();

    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async create(body: any) {
    const { data, error } = await this.supabase
      .from('invoices')
      .insert(body)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '创建成功', data };
  }

  async update(id: number, body: any) {
    const { data, error } = await this.supabase
      .from('invoices')
      .update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '更新成功', data };
  }

  async remove(id: number) {
    const { error } = await this.supabase
      .from('invoices')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { code: 200, msg: '删除成功' };
  }

  async updateStatus(id: number, status: string) {
    const updateData: any = { status, updated_at: new Date().toISOString() };
    
    if (status === 'paid') {
      updateData.paid_date = new Date().toISOString();
    }

    const { data, error } = await this.supabase
      .from('invoices')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '状态更新成功', data };
  }
}
