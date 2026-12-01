import { Injectable, NotFoundException } from '@nestjs/common';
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
        suppliers (name, contact, phone),
        purchase_lines (id, part_no, quantity, amount, receipt_status, unit)
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  }

  // 单个采购单详情
  async findOne(id: number) {
    // 非数字 id 说明是未知子路径（如历史 po-list / costing），直接 404 而非抛 500
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new NotFoundException('采购单不存在');
    }
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('purchase_orders')
      .select(`
        *,
        suppliers (name, contact, phone),
        purchase_lines (*)
      `)
      .eq('id', orderId)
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


  /**
   * 采购明细台账导入：一张表可包含多张采购单，按「采购单号」分组
   * groups: [{ po_no, supplier_name, order_date, remark, lines: [...] }]
   */
  async importLedger(groups: Array<{
    po_no: string;
    supplier_name?: string;
    order_date?: string;
    remark?: string;
    lines?: Array<{
      part_no?: string;
      material?: string;
      material_size?: string;
      color?: string;
      unit?: string;
      quantity?: number;
      unit_price?: number;
      amount?: number;
      tax_rate?: string;
      delivery_date?: string;
      remark?: string;
    }>;
  }>) {
    const supabase = getSupabaseClient();
    const result = {
      orders_created: 0,
      orders_updated: 0,
      lines_created: 0,
      lines_skipped: 0,
      failed: [] as Array<{ po_no: string; reason: string }>,
    };

    for (const group of groups || []) {
      const poNo = String(group.po_no || '').trim();
      if (!poNo) {
        result.failed.push({ po_no: '', reason: '缺少采购单号' });
        continue;
      }
      try {
        // 供应商按名称匹配，不存在则建档
        let supplierId: number | null = null;
        const supplierName = String(group.supplier_name || '').trim();
        if (supplierName) {
          const { data: supplier } = await supabase
            .from('suppliers')
            .select('id')
            .eq('name', supplierName)
            .maybeSingle();
          if (supplier?.id) {
            supplierId = supplier.id;
          } else {
            const { data: created } = await supabase
              .from('suppliers')
              .insert({ name: supplierName, remark: '采购台账导入自动建档' })
              .select('id')
              .single();
            supplierId = created?.id ?? null;
          }
        }

        const { data: existing } = await supabase
          .from('purchase_orders')
          .select('id')
          .eq('po_no', poNo)
          .maybeSingle();

        let poId: number;
        if (existing?.id) {
          poId = existing.id;
          await supabase
            .from('purchase_orders')
            .update({
              supplier_id: supplierId ?? undefined,
              order_date: group.order_date || undefined,
              remark: group.remark || undefined,
            })
            .eq('id', poId);
          result.orders_updated += 1;
        } else {
          const { data: order, error: orderError } = await supabase
            .from('purchase_orders')
            .insert({
              po_no: poNo,
              supplier_id: supplierId,
              order_date: group.order_date || null,
              status: 'ordered',
              remark: group.remark || null,
            })
            .select('id')
            .single();
          if (orderError || !order) throw new Error(orderError?.message || '创建采购单失败');
          poId = order.id;
          result.orders_created += 1;
        }

        const { data: existLines } = await supabase
          .from('purchase_lines')
          .select('part_no, material_size')
          .eq('po_id', poId);
        const seen = new Set(
          (existLines || []).map((line: any) => `${line.part_no || ''}|${line.material_size || ''}`),
        );

        const rows: any[] = [];
        for (const line of group.lines || []) {
          const key = `${line.part_no || ''}|${line.material_size || ''}`;
          if (seen.has(key)) {
            result.lines_skipped += 1;
            continue;
          }
          seen.add(key);
          rows.push({
            po_id: poId,
            part_no: line.part_no || null,
            material: line.material || null,
            material_size: line.material_size || null,
            color: line.color || null,
            unit: line.unit || '件',
            quantity: Number(line.quantity ?? 0),
            unit_price: Number(line.unit_price ?? 0),
            amount: Number(line.amount ?? 0),
            tax_rate: line.tax_rate || null,
            delivery_date: line.delivery_date || null,
            remark: line.remark || null,
            receipt_status: false,
          });
        }
        if (rows.length > 0) {
          const { error: lineError } = await supabase.from('purchase_lines').insert(rows);
          if (lineError) throw new Error(lineError.message);
          result.lines_created += rows.length;
        }
      } catch (error: any) {
        result.failed.push({ po_no: poNo, reason: error?.message || '导入失败' });
      }
    }

    return result;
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


  /** 更新采购明细行 */
  async updateLine(id: number, body: any) {
    const supabase = getSupabaseClient();
    const payload: any = {
      part_no: body.part_no ?? undefined,
      material: body.material ?? undefined,
      material_size: body.material_size ?? undefined,
      color: body.color ?? undefined,
      unit: body.unit ?? undefined,
      quantity: body.quantity !== undefined ? Number(body.quantity) : undefined,
      unit_price: body.unit_price !== undefined ? Number(body.unit_price) : undefined,
      amount: body.amount !== undefined ? Number(body.amount) : undefined,
      tax_rate: body.tax_rate ?? undefined,
      delivery_date: body.delivery_date || null,
      remark: body.remark ?? undefined,
    };
    if (payload.quantity !== undefined && payload.unit_price !== undefined && body.amount === undefined) {
      payload.amount = payload.quantity * payload.unit_price;
    }
    Object.keys(payload).forEach((key) => payload[key] === undefined && delete payload[key]);

    const { data, error } = await supabase
      .from('purchase_lines')
      .update(payload)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  /** 新增采购明细行 */
  async createLine(body: any) {
    const supabase = getSupabaseClient();
    const quantity = Number(body.quantity ?? 0);
    const unitPrice = Number(body.unit_price ?? 0);
    const { data, error } = await supabase
      .from('purchase_lines')
      .insert({
        po_id: Number(body.po_id),
        part_no: body.part_no || null,
        material: body.material || null,
        material_size: body.material_size || null,
        color: body.color || null,
        unit: body.unit || '件',
        quantity,
        unit_price: unitPrice,
        amount: body.amount !== undefined ? Number(body.amount) : quantity * unitPrice,
        tax_rate: body.tax_rate || null,
        delivery_date: body.delivery_date || null,
        remark: body.remark || null,
        receipt_status: false,
      })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  /** 删除采购明细行 */
  async removeLine(id: number) {
    const supabase = getSupabaseClient();
    const { error } = await supabase.from('purchase_lines').delete().eq('id', id);
    if (error) throw error;
    return { id };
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
