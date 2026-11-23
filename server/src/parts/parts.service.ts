import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class PartsService {
  async findAll() {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('parts')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  }

  async findOne(id: number) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('parts')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  }

  async findByPartId(partId: string) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('parts')
      .select('*')
      .eq('part_id', partId)
      .single();

    if (error) throw error;
    return data;
  }

  async create(part: {
    part_id: string;
    part_no?: string;
    drawing_no?: string;
    part_name?: string;
    material?: string;
    material_color?: string;
    raw_size?: string;
    finished_size?: string;
    weight_g?: number;
    remark?: string;
  }) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('parts')
      .insert(part)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async update(id: number, part: Partial<{
    part_id: string;
    part_no: string;
    drawing_no: string;
    part_name: string;
    material: string;
    material_color: string;
    raw_size: string;
    finished_size: string;
    weight_g: number;
    remark: string;
  }>) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('parts')
      .update(part)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async delete(id: number) {
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from('parts')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { success: true };
  }

  // 从现有订单数据提取零件主数据（去重归一）
  async extractFromOrders() {
    const supabase = getSupabaseClient();
    // 获取所有订单中的料号
    const { data: orders, error: ordersError } = await supabase
      .from('orders')
      .select('part_number, product_name')
      .not('part_number', 'is', null);

    if (ordersError) throw ordersError;

    // 去重
    const partMap = new Map<string, { part_id: string; part_name?: string }>();
    for (const order of orders || []) {
      const partId = order.part_number;
      if (partId && !partMap.has(partId)) {
        partMap.set(partId, {
          part_id: partId,
          part_name: order.product_name || null,
        });
      }
    }

    // 获取已有零件
    const { data: existingParts } = await supabase
      .from('parts')
      .select('part_id');

    const existingPartIds = new Set((existingParts || []).map(p => p.part_id));

    // 过滤出新零件
    const newParts = Array.from(partMap.values())
      .filter(p => !existingPartIds.has(p.part_id));

    return {
      total: partMap.size,
      existing: existingPartIds.size,
      new: newParts.length,
      parts: newParts,
    };
  }

  // 批量导入零件
  async batchImport(parts: Array<{
    part_id: string;
    part_no?: string;
    drawing_no?: string;
    part_name?: string;
    material?: string;
    material_color?: string;
    raw_size?: string;
    finished_size?: string;
    weight_g?: number;
    remark?: string;
  }>) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('parts')
      .insert(parts)
      .select();

    if (error) throw error;
    return data;
  }
}
