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

    // 先取零件号，检查是否已被外发 / 成本记录引用
    const { data: part } = await supabase
      .from('parts')
      .select('part_id')
      .eq('id', id)
      .maybeSingle();

    if (part?.part_id) {
      const [{ count: costCount }, { count: outsourceCount }, { count: routeCount }, { count: itemCount }] =
        await Promise.all([
          supabase.from('part_costs').select('id', { count: 'exact', head: true }).eq('part_id', part.part_id),
          supabase.from('outsource_orders').select('id', { count: 'exact', head: true }).eq('part_id', part.part_id),
          supabase.from('process_routes').select('id', { count: 'exact', head: true }).eq('part_id', part.part_id),
          supabase
            .from('order_items')
            .select('id', { count: 'exact', head: true })
            .eq('part_id_internal', part.part_id),
        ]);
      const refs = (costCount || 0) + (outsourceCount || 0) + (routeCount || 0) + (itemCount || 0);
      if (refs > 0) {
        const { HttpException, HttpStatus } = require('@nestjs/common');
        const details = [
          `${itemCount || 0} 条订单明细`,
          `${routeCount || 0} 条工艺路线`,
          `${outsourceCount || 0} 条外发记录`,
          `${costCount || 0} 条成本记录`,
        ].join('、');
        throw new HttpException(
          `零件 ${part.part_id} 已被 ${details} 引用，请先清理相关记录再删除`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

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

  // 批量导入零件（按 part_id 去重：已存在则补充/更新字段）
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
    const result = {
      total: Array.isArray(parts) ? parts.length : 0,
      created: 0,
      updated: 0,
      skipped: 0,
      errors: [] as string[],
    };
    if (!Array.isArray(parts) || parts.length === 0) return result;

    const FIELDS = [
      'part_no',
      'drawing_no',
      'part_name',
      'material',
      'material_color',
      'raw_size',
      'finished_size',
      'weight_g',
      'remark',
    ] as const;

    for (let index = 0; index < parts.length; index += 1) {
      const row: any = parts[index] || {};
      const partId = String(row.part_id ?? '').trim();
      if (!partId) {
        result.skipped += 1;
        result.errors.push(`第 ${index + 1} 行缺少零件ID`);
        continue;
      }

      const payload: Record<string, any> = { part_id: partId };
      for (const field of FIELDS) {
        const raw = row[field];
        if (raw === undefined || raw === null || String(raw).trim() === '') continue;
        if (field === 'weight_g') {
          const weight = Number(raw);
          payload[field] = Number.isFinite(weight) ? weight : null;
          continue;
        }
        payload[field] = String(raw).trim();
      }

      try {
        const { data: existing } = await supabase
          .from('parts')
          .select('id')
          .eq('part_id', partId)
          .maybeSingle();

        if (existing?.id) {
          const { error } = await supabase.from('parts').update(payload).eq('id', existing.id);
          if (error) throw error;
          result.updated += 1;
        } else {
          const { error } = await supabase.from('parts').insert(payload);
          if (error) throw error;
          result.created += 1;
        }
      } catch (error: any) {
        result.skipped += 1;
        result.errors.push(`零件 ${partId}：${error?.message || '写入失败'}`);
      }
    }

    return result;
  }

  // 批量删除零件（逐条复用 delete 的引用校验，汇总成功/失败）
  async batchDelete(ids: number[]) {
    const result = {
      total: Array.isArray(ids) ? ids.length : 0,
      deleted: 0,
      failed: 0,
      errors: [] as string[],
    };
    if (!Array.isArray(ids) || ids.length === 0) return result;

    for (const id of ids) {
      const numericId = Number(id);
      if (!Number.isFinite(numericId) || numericId <= 0) {
        result.failed += 1;
        result.errors.push(`ID ${id} 无效`);
        continue;
      }
      try {
        await this.delete(numericId);
        result.deleted += 1;
      } catch (error: any) {
        result.failed += 1;
        const message = String(error?.message || '删除失败').replace(/^零件 /, '');
        result.errors.push(message);
      }
    }

    return result;
  }
}
