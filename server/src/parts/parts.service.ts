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

  /** 用客户在库料号一键建立零件档案（已存在则跳过） */
  async fromCustomerStock(partNumbers?: string[]) {
    const supabase = getSupabaseClient();
    let stockQuery = supabase
      .from('customer_stock_orders')
      .select('part_number, part_spec, vendor_name');
    if (partNumbers && partNumbers.length) {
      stockQuery = stockQuery.in('part_number', partNumbers);
    }
    const { data: stockRows, error: stockError } = await stockQuery;
    if (stockError) throw stockError;

    const unique = new Map<string, { part_number: string; part_spec?: string; vendor_name?: string }>();
    for (const row of (stockRows || []) as Array<Record<string, any>>) {
      const key = String(row.part_number || '').trim();
      if (!key || unique.has(key)) continue;
      unique.set(key, row as any);
    }
    if (!unique.size) return { created: 0, skipped: 0, parts: [] };

    const { data: existRows, error: existError } = await supabase
      .from('parts')
      .select('part_id')
      .in('part_id', Array.from(unique.keys()));
    if (existError) throw existError;
    const existSet = new Set(((existRows || []) as Array<{ part_id: string }>).map((r) => r.part_id));

    const inserts: Array<Record<string, any>> = [];
    for (const [partNumber, row] of unique) {
      if (existSet.has(partNumber)) continue;
      inserts.push({
        part_id: partNumber,
        part_no: partNumber,
        part_name: row.part_spec || partNumber,
        remark: [row.vendor_name ? `厂商：${row.vendor_name}` : '', '来源：客户 ERP 在库']
          .filter(Boolean)
          .join('｜'),
        data_source: 'customer-erp',
      });
    }
    if (!inserts.length) return { created: 0, skipped: unique.size, parts: [] };

    const { data, error } = await supabase.from('parts').insert(inserts).select();
    if (error) throw error;
    return { created: (data || []).length, skipped: unique.size - inserts.length, parts: data || [] };
  }

  /** 标记历史测试数据（占位名称/明显测试料号），便于列表默认过滤 */
  async markTestData() {
    const supabase = getSupabaseClient();
    const ids = new Set<number>();

    const { data: placeholder, error: e1 } = await supabase
      .from('parts')
      .update({ data_source: 'test' })
      .ilike('part_name', '零件%')
      .select('id');
    if (e1) throw e1;
    (placeholder || []).forEach((r: { id: number }) => ids.add(r.id));

    const { data: suspicious, error: e2 } = await supabase
      .from('parts')
      .update({ data_source: 'test' })
      .in('part_id', ['1111', 'T001', 'test', 'TEST001'])
      .select('id');
    if (e2) throw e2;
    (suspicious || []).forEach((r: { id: number }) => ids.add(r.id));

    return { marked: ids.size };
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
