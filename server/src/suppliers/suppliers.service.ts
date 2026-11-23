import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class SuppliersService {
  async findAll() {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  }

  async findOne(id: number) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  }

  async create(supplier: {
    name: string;
    alias?: string[];
    contact?: string;
    phone?: string;
    remark?: string;
  }) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('suppliers')
      .insert(supplier)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async update(id: number, supplier: Partial<{
    name: string;
    alias: string[];
    contact: string;
    phone: string;
    remark: string;
  }>) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('suppliers')
      .update(supplier)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async delete(id: number) {
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from('suppliers')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { success: true };
  }

  // 从现有订单数据提取供应商（归一化）
  async extractFromOrders() {
    const supabase = getSupabaseClient();
    // 获取所有订单中的供应商
    const { data: orders, error: ordersError } = await supabase
      .from('orders')
      .select('supplier')
      .not('supplier', 'is', null);

    if (ordersError) throw ordersError;

    // 去重归一化（合并"迁凯=仟凯"等）
    const supplierMap = new Map<string, string>();
    const aliasMap: Record<string, string[]> = {
      '迁凯': ['仟凯', '东莞市仟凯金属科技有限公司', '东莞市侯门卡诺机器配件制造有限公司'],
      '仟凯': ['迁凯', '东莞市仟凯金属科技有限公司'],
    };

    for (const order of orders || []) {
      const name = order.supplier;
      if (name && !supplierMap.has(name)) {
        // 检查是否是别名
        let canonicalName = name;
        for (const [canonical, aliases] of Object.entries(aliasMap)) {
          if (aliases.includes(name) || name.includes(canonical)) {
            canonicalName = canonical;
            break;
          }
        }
        supplierMap.set(name, canonicalName);
      }
    }

    // 获取已有供应商
    const { data: existingSuppliers } = await supabase
      .from('suppliers')
      .select('name');

    const existingNames = new Set((existingSuppliers || []).map(s => s.name));

    // 过滤出新供应商
    const newSuppliers = Array.from(new Set(supplierMap.values()))
      .filter(name => !existingNames.has(name))
      .map(name => ({ name, alias: aliasMap[name] || [] }));

    return {
      total: supplierMap.size,
      existing: existingNames.size,
      new: newSuppliers.length,
      suppliers: newSuppliers,
    };
  }
}
