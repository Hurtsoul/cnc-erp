import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class PurchaseService {
  // 采购单列表
  async findAll() {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('purchase_orders')
      .select(`
        *,
        suppliers (name, contact, phone)
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  }

  // 单个采购单详情
  async findOne(id: number) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('purchase_orders')
      .select(`
        *,
        suppliers (name, contact, phone),
        purchase_lines (*)
      `)
      .eq('id', id)
      .single();

    if (error) throw error;
    return data;
  }

  // 创建采购单
  async create(purchaseOrder: {
    po_no: string;
    supplier_id: number;
    order_date?: string;
    assigned_to?: string;
    remark?: string;
    lines?: Array<{
      material?: string;
      material_size?: string;
      color?: string;
      quantity?: number;
      unit?: string;
      amount?: number;
      weight_kg?: number;
      delivery_date?: string;
    }>;
  }) {
    const supabase = getSupabaseClient();
    const { lines, ...orderData } = purchaseOrder;

    // 创建采购单
    const { data: order, error: orderError } = await supabase
      .from('purchase_orders')
      .insert(orderData)
      .select()
      .single();

    if (orderError) throw orderError;

    // 创建采购明细
    if (lines && lines.length > 0) {
      const linesWithPoId = lines.map(line => ({ ...line, po_id: order.id }));
      const { error: linesError } = await supabase
        .from('purchase_lines')
        .insert(linesWithPoId);

      if (linesError) throw linesError;
    }

    return order;
  }

  // 更新采购单
  async update(id: number, purchaseOrder: Partial<{
    po_no: string;
    supplier_id: number;
    order_date: string;
    status: string;
    assigned_to: string;
    remark: string;
  }>) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('purchase_orders')
      .update(purchaseOrder)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // 删除采购单
  async delete(id: number) {
    const supabase = getSupabaseClient();
    // 先删除明细
    await supabase
      .from('purchase_lines')
      .delete()
      .eq('po_id', id);

    // 再删除采购单
    const { error } = await supabase
      .from('purchase_orders')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { success: true };
  }

  // 采购明细入库
  async receiptLine(lineId: number, receiptBy: string) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('purchase_lines')
      .update({
        receipt_status: true,
        receipt_time: new Date().toISOString(),
        receipt_by: receiptBy,
      })
      .eq('id', lineId)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // 采购单状态更新
  async updateStatus(id: number, status: string) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('purchase_orders')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // 库存台账（按材料汇总）
  async getInventory() {
    const supabase = getSupabaseClient();
    // 获取所有已入库的采购明细
    const { data: lines, error } = await supabase
      .from('purchase_lines')
      .select(`
        *,
        purchase_orders!inner (po_no, order_date, supplier_id)
      `)
      .eq('receipt_status', true)
      .order('receipt_time', { ascending: false });

    if (error) throw error;

    // 获取所有供应商信息
    const supplierIds = [...new Set(lines?.map(l => l.purchase_orders?.supplier_id).filter(Boolean))];
    const { data: suppliers } = await supabase
      .from('suppliers')
      .select('id, name')
      .in('id', supplierIds);

    const supplierMap = new Map(suppliers?.map(s => [s.id, s.name]) || []);

    // 按材料汇总
    const inventoryMap = new Map<string, {
      material: string;
      total_quantity: number;
      total_weight: number;
      total_amount: number;
      records: any[];
    }>();

    for (const line of lines || []) {
      const key = line.material || '未知材料';
      if (!inventoryMap.has(key)) {
        inventoryMap.set(key, {
          material: key,
          total_quantity: 0,
          total_weight: 0,
          total_amount: 0,
          records: [],
        });
      }
      const inv = inventoryMap.get(key)!;
      inv.total_quantity += line.quantity || 0;
      inv.total_weight += line.weight_kg || 0;
      inv.total_amount += line.amount || 0;
      
      // 添加供应商信息
      const supplierId = line.purchase_orders?.supplier_id;
      const record = { ...line, supplier_name: supplierId ? supplierMap.get(supplierId) : null };
      inv.records.push(record);
    }

    return Array.from(inventoryMap.values());
  }

  async batchCreate(orders: Array<{
    po_no: string;
    supplier_id: number;
    order_date?: string;
    assigned_to?: string;
    remark?: string;
  }>) {
    const supabase = getSupabaseClient();
    const results: any[] = [];
    
    for (const order of orders) {
      if (!order.po_no || !order.supplier_id) {
        continue; // 跳过无效数据
      }
      
      const { data, error } = await supabase
        .from('purchase_orders')
        .insert({
          po_no: order.po_no,
          supplier_id: order.supplier_id,
          order_date: order.order_date || new Date().toISOString().split('T')[0],
          status: 'ordered',
          assigned_to: order.assigned_to || '',
          remark: order.remark || '',
        })
        .select()
        .single();
      
      if (!error && data) {
        results.push(data);
      }
    }
    
    return results;
  }
}
