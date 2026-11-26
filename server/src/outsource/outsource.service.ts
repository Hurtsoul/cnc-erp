import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class OutsourceService {
  private supabase = getSupabaseClient();

  async findAll(filters?: any) {
    let query = this.supabase
      .from('outsource_orders')
      .select(`
        *,
        orders(id, order_no),
        parts(part_id, part_name),
        process_routes(id, process_name),
        suppliers(id, name)
      `)
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }
    if (filters?.supplier_id) {
      query = query.eq('supplier_id', filters.supplier_id);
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
      .from('outsource_orders')
      .select(`
        *,
        orders(id, order_no),
        parts(part_id, part_name),
        process_routes(id, process_name),
        suppliers(id, name)
      `)
      .eq('id', id)
      .single();

    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  /**
   * 零件号不存在时自动建档，避免外发单因外键约束创建失败
   */
  private async ensurePart(partId: string, orderId?: number) {
    const { data: exist } = await this.supabase
      .from('parts')
      .select('part_id')
      .eq('part_id', partId)
      .maybeSingle();
    if (exist) return;

    let partName = partId;
    if (orderId) {
      const { data: order } = await this.supabase
        .from('orders')
        .select('product_name')
        .eq('id', orderId)
        .maybeSingle();
      if (order?.product_name) partName = order.product_name;
    }
    await this.supabase
      .from('parts')
      .insert({ part_id: partId, part_no: partId, part_name: partName });
  }

  async create(body: any) {
    if (body?.part_id) {
      await this.ensurePart(body.part_id, body.order_id);
    }
    const { data, error } = await this.supabase
      .from('outsource_orders')
      .insert(body)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '创建成功', data };
  }

  async update(id: number, body: any) {
    const { data, error } = await this.supabase
      .from('outsource_orders')
      .update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '更新成功', data };
  }

  async remove(id: number) {
    const { error } = await this.supabase
      .from('outsource_orders')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { code: 200, msg: '删除成功' };
  }

  async updateStatus(id: number, status: string, body: any = {}) {
    const updateData: any = { status, updated_at: new Date().toISOString() };
    
    if (status === 'sent') {
      updateData.sent_date = new Date().toISOString();
    } else if (status === 'returned') {
      updateData.returned_date = new Date().toISOString();
    } else if (status === 'qualified') {
      updateData.qualified_by = body.qualified_by;
      updateData.qualified_at = new Date().toISOString();
      if (body.qualified_photo) {
        updateData.qualified_photo = body.qualified_photo;
      }
    }

    const { data, error } = await this.supabase
      .from('outsource_orders')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '状态更新成功', data };
  }
}
