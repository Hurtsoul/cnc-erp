import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class InboundService {
  // 生成入库单号：RK + YYYYMMDD + 3位序号
  async generateOrderNo(): Promise<{ order_no: string }> {
    const supabase = getSupabaseClient();
    const today = new Date().toISOString().split('T')[0].replace(/-/g, '');
    const prefix = `RK${today}`;
    
    // 查询今天已有的入库单号
    const { data, error } = await supabase
      .from('inbound_orders')
      .select('order_no')
      .like('order_no', `${prefix}%`)
      .order('order_no', { ascending: false })
      .limit(1);
    
    if (error) {
      console.error('查询入库单号失败:', error);
      return { order_no: `${prefix}001` };
    }
    
    let seq = 1;
    if (data && data.length > 0) {
      const lastNo = data[0].order_no;
      const lastSeq = parseInt(lastNo.slice(-3), 10);
      seq = lastSeq + 1;
    }
    
    return { order_no: `${prefix}${seq.toString().padStart(3, '0')}` };
  }

  // 获取供应商列表
  async getSuppliers(): Promise<any[]> {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('suppliers')
      .select('id, name, contact, phone')
      .eq('status', 'active')
      .order('name');
    
    if (error) {
      console.error('获取供应商失败:', error);
      return [];
    }
    
    return data || [];
  }

  // 获取物料列表
  async getMaterials(keyword?: string): Promise<any[]> {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('materials')
      .select('id, material_code, material_name, specification, unit, current_stock')
      .order('material_code');
    
    if (keyword) {
      query = query.or(`material_code.ilike.%${keyword}%,material_name.ilike.%${keyword}%`);
    }
    
    const { data, error } = await query.limit(50);
    
    if (error) {
      console.error('获取物料失败:', error);
      return [];
    }
    
    return data || [];
  }

  // 获取物料详情（包含库存）
  async getMaterialDetail(id: number): Promise<any> {
    const supabase = getSupabaseClient();
    
    // 获取物料基本信息
    const { data: material, error } = await supabase
      .from('materials')
      .select('*')
      .eq('id', id)
      .single();
    
    if (error) {
      console.error('获取物料详情失败:', error);
      return null;
    }
    
    // 获取当前库存
    const { data: inventory } = await supabase
      .from('inventory')
      .select('quantity, warehouse_code, batch_no')
      .eq('material_id', id);
    
    return {
      ...material,
      inventory: inventory || []
    };
  }

  // 保存草稿
  async saveDraft(data: any): Promise<any> {
    const supabase = getSupabaseClient();
    
    // 生成入库单号
    const { order_no } = await this.generateOrderNo();
    
    // 计算总数量和总金额
    const total_quantity = (data.items || []).reduce((sum: number, item: any) => sum + (Number(item.quantity) || 0), 0);
    const total_amount = (data.items || []).reduce((sum: number, item: any) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice || item.unit_price) || 0;
      return sum + (qty * price);
    }, 0);
    
    // 插入入库单主表
    const { data: order, error: orderError } = await supabase
      .from('inbound_orders')
      .insert({
        order_no,
        order_date: data.orderDate || data.order_date,
        order_type: data.orderType || data.order_type || 'purchase',
        supplier_id: data.supplierId || data.supplier_id,
        warehouse_code: data.warehouseCode || data.warehouse_code || 'main',
        delivery_no: data.deliveryNo || data.delivery_no,
        remark: data.remark,
        status: 'draft',
        total_quantity,
        total_amount,
        created_by: data.createdBy || data.created_by,
        images: data.images
      })
      .select()
      .single();
    
    if (orderError) {
      console.error('保存入库单失败:', orderError);
      throw new Error('保存入库单失败');
    }
    
    // 插入明细
    if (data.items && data.items.length > 0) {
      const items = data.items.map((item: any) => ({
        order_id: order.id,
        material_id: item.materialId || item.material_id,
        material_code: item.materialCode || item.material_code,
        material_name: item.materialName || item.material_name,
        specification: item.specification,
        unit: item.unit,
        batch_no: item.batchNo || item.batch_no,
        quantity: item.quantity,
        unit_price: item.unitPrice || item.unit_price,
        amount: (Number(item.quantity) || 0) * (Number(item.unitPrice || item.unit_price) || 0),
        production_date: item.productionDate || item.production_date,
        expiry_date: item.expiryDate || item.expiry_date,
        remark: item.remark
      }));
      
      const { error: itemsError } = await supabase
        .from('inbound_order_items')
        .insert(items);
      
      if (itemsError) {
        console.error('保存明细失败:', itemsError);
      }
    }
    
    return order;
  }

  // 更新草稿
  async updateDraft(id: number, data: any): Promise<any> {
    const supabase = getSupabaseClient();
    
    // 检查状态
    const { data: existing } = await supabase
      .from('inbound_orders')
      .select('status')
      .eq('id', id)
      .single();
    
    if (!existing || existing.status !== 'draft') {
      throw new Error('只能修改草稿状态的入库单');
    }
    
    // 计算总数量和总金额
    const total_quantity = (data.items || []).reduce((sum: number, item: any) => sum + (Number(item.quantity) || 0), 0);
    const total_amount = (data.items || []).reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0);
    
    // 更新主表
    const { data: order, error: orderError } = await supabase
      .from('inbound_orders')
      .update({
        order_date: data.order_date,
        supplier_id: data.supplier_id,
        warehouse_code: data.warehouse_code,
        delivery_no: data.delivery_no,
        remark: data.remark,
        total_quantity,
        total_amount,
        images: data.images,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();
    
    if (orderError) {
      console.error('更新入库单失败:', orderError);
      throw new Error('更新入库单失败');
    }
    
    // 删除旧明细
    await supabase.from('inbound_order_items').delete().eq('order_id', id);
    
    // 插入新明细
    if (data.items && data.items.length > 0) {
      const items = data.items.map((item: any) => ({
        order_id: id,
        material_id: item.material_id,
        material_code: item.material_code,
        material_name: item.material_name,
        specification: item.specification,
        unit: item.unit,
        batch_no: item.batch_no,
        quantity: item.quantity,
        unit_price: item.unit_price,
        amount: item.amount,
        production_date: item.production_date,
        expiry_date: item.expiry_date,
        remark: item.remark
      }));
      
      await supabase.from('inbound_order_items').insert(items);
    }
    
    return order;
  }

  // 提交入库
  async submitInbound(id: number, operatorId?: number): Promise<any> {
    const supabase = getSupabaseClient();
    
    // 获取入库单信息
    const { data: order, error: orderError } = await supabase
      .from('inbound_orders')
      .select('*, items:inbound_order_items(*)')
      .eq('id', id)
      .single();
    
    if (orderError || !order) {
      throw new Error('入库单不存在');
    }
    
    if (order.status !== 'draft') {
      throw new Error('只能提交草稿状态的入库单');
    }
    
    // 更新库存
    for (const item of order.items || []) {
      // 查询现有库存
      const { data: existing } = await supabase
        .from('inventory')
        .select('*')
        .eq('material_id', item.material_id)
        .eq('warehouse_code', order.warehouse_code)
        .eq('batch_no', item.batch_no)
        .single();
      
      if (existing) {
        // 更新库存
        const newQuantity = Number(existing.quantity) + Number(item.quantity);
        await supabase
          .from('inventory')
          .update({ 
            quantity: newQuantity,
            updated_at: new Date().toISOString()
          })
          .eq('id', existing.id);
        
        // 记录日志
        await this.logInventoryChange({
          log_type: 'inbound',
          related_order_id: id,
          material_id: item.material_id,
          warehouse_code: order.warehouse_code,
          batch_no: item.batch_no,
          quantity_before: existing.quantity,
          quantity_change: item.quantity,
          quantity_after: newQuantity,
          operator_id: operatorId
        });
      } else {
        // 新增库存
        await supabase
          .from('inventory')
          .insert({
            material_id: item.material_id,
            warehouse_code: order.warehouse_code,
            batch_no: item.batch_no,
            quantity: item.quantity,
            unit: item.unit
          });
        
        // 记录日志
        await this.logInventoryChange({
          log_type: 'inbound',
          related_order_id: id,
          material_id: item.material_id,
          warehouse_code: order.warehouse_code,
          batch_no: item.batch_no,
          quantity_before: 0,
          quantity_change: item.quantity,
          quantity_after: item.quantity,
          operator_id: operatorId
        });
      }
      
      // 更新物料档案的当前库存和最近入库时间
      const { data: materialData } = await supabase
        .from('inventory')
        .select('quantity')
        .eq('material_id', item.material_id);
      
      const totalStock = (materialData || []).reduce((sum, inv) => sum + Number(inv.quantity), 0);
      
      await supabase
        .from('materials')
        .update({
          current_stock: totalStock,
          last_inbound_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', item.material_id);
    }
    
    // 更新入库单状态
    const { data: result, error: updateError } = await supabase
      .from('inbound_orders')
      .update({
        status: 'submitted',
        submitted_by: operatorId,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();
    
    if (updateError) {
      console.error('更新状态失败:', updateError);
      throw new Error('更新状态失败');
    }
    
    return result;
  }

  // 记录库存变动日志
  private async logInventoryChange(log: any): Promise<void> {
    const supabase = getSupabaseClient();
    await supabase.from('inventory_logs').insert({
      log_type: log.log_type,
      related_order_id: log.related_order_id,
      material_id: log.material_id,
      warehouse_code: log.warehouse_code,
      batch_no: log.batch_no,
      quantity_before: log.quantity_before,
      quantity_change: log.quantity_change,
      quantity_after: log.quantity_after,
      operator_id: log.operator_id,
      operated_at: new Date().toISOString()
    });
  }

  // 获取入库单详情
  async getDetail(id: number): Promise<any> {
    const supabase = getSupabaseClient();
    
    const { data, error } = await supabase
      .from('inbound_orders')
      .select(`
        *,
        items:inbound_order_items(*),
        supplier:suppliers(id, name, contact, phone)
      `)
      .eq('id', id)
      .single();
    
    if (error) {
      console.error('获取详情失败:', error);
      return null;
    }
    
    return data;
  }

  // 获取入库单列表
  async getList(query: any): Promise<any> {
    const supabase = getSupabaseClient();
    const page = Number(query.page) || 1;
    const pageSize = Number(query.pageSize) || 20;
    const offset = (page - 1) * pageSize;
    
    let queryBuilder = supabase
      .from('inbound_orders')
      .select(`
        *,
        supplier:suppliers(id, name)
      `, { count: 'exact' });
    
    // 筛选条件
    if (query.status) {
      queryBuilder = queryBuilder.eq('status', query.status);
    }
    if (query.order_no) {
      queryBuilder = queryBuilder.ilike('order_no', `%${query.order_no}%`);
    }
    if (query.start_date && query.end_date) {
      queryBuilder = queryBuilder.gte('order_date', query.start_date).lte('order_date', query.end_date);
    }
    
    // 排序和分页
    const { data, error, count } = await queryBuilder
      .order('created_at', { ascending: false })
      .range(offset, offset + pageSize - 1);
    
    if (error) {
      console.error('获取列表失败:', error);
      return { list: [], total: 0 };
    }
    
    return {
      list: data,
      total: count,
      page,
      pageSize
    };
  }

  // 作废入库单
  async voidInbound(id: number, reason?: string, operatorId?: number): Promise<any> {
    const supabase = getSupabaseClient();
    
    // 获取入库单信息
    const { data: order, error: orderError } = await supabase
      .from('inbound_orders')
      .select('*, items:inbound_order_items(*)')
      .eq('id', id)
      .single();
    
    if (orderError || !order) {
      throw new Error('入库单不存在');
    }
    
    if (order.status !== 'submitted') {
      throw new Error('只能作废已提交的入库单');
    }
    
    // 检查库存是否充足
    for (const item of order.items || []) {
      const { data: inventory } = await supabase
        .from('inventory')
        .select('quantity')
        .eq('material_id', item.material_id)
        .eq('warehouse_code', order.warehouse_code)
        .eq('batch_no', item.batch_no)
        .single();
      
      if (!inventory || Number(inventory.quantity) < Number(item.quantity)) {
        throw new Error(`物料 ${item.material_name} 库存不足，无法作废`);
      }
    }
    
    // 回滚库存
    for (const item of order.items || []) {
      const { data: existing } = await supabase
        .from('inventory')
        .select('*')
        .eq('material_id', item.material_id)
        .eq('warehouse_code', order.warehouse_code)
        .eq('batch_no', item.batch_no)
        .single();
      
      if (existing) {
        const newQuantity = Number(existing.quantity) - Number(item.quantity);
        
        if (newQuantity <= 0) {
          // 删除库存记录
          await supabase.from('inventory').delete().eq('id', existing.id);
        } else {
          // 更新库存
          await supabase
            .from('inventory')
            .update({ 
              quantity: newQuantity,
              updated_at: new Date().toISOString()
            })
            .eq('id', existing.id);
        }
        
        // 记录日志
        await this.logInventoryChange({
          log_type: 'void',
          related_order_id: id,
          material_id: item.material_id,
          warehouse_code: order.warehouse_code,
          batch_no: item.batch_no,
          quantity_before: existing.quantity,
          quantity_change: -Number(item.quantity),
          quantity_after: Math.max(0, newQuantity),
          operator_id: operatorId
        });
      }
      
      // 更新物料档案的当前库存
      const { data: materialData } = await supabase
        .from('inventory')
        .select('quantity')
        .eq('material_id', item.material_id);
      
      const totalStock = (materialData || []).reduce((sum, inv) => sum + Number(inv.quantity), 0);
      
      await supabase
        .from('materials')
        .update({
          current_stock: totalStock,
          updated_at: new Date().toISOString()
        })
        .eq('id', item.material_id);
    }
    
    // 更新入库单状态
    const { data: result, error: updateError } = await supabase
      .from('inbound_orders')
      .update({
        status: 'voided',
        voided_by: operatorId,
        voided_at: new Date().toISOString(),
        void_reason: reason,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();
    
    if (updateError) {
      console.error('作废失败:', updateError);
      throw new Error('作废失败');
    }
    
    return result;
  }

  // 删除草稿
  async deleteDraft(id: number): Promise<any> {
    const supabase = getSupabaseClient();
    
    // 检查状态
    const { data: existing } = await supabase
      .from('inbound_orders')
      .select('status')
      .eq('id', id)
      .single();
    
    if (!existing || existing.status !== 'draft') {
      throw new Error('只能删除草稿状态的入库单');
    }
    
    // 删除明细
    await supabase.from('inbound_order_items').delete().eq('order_id', id);
    
    // 删除主表
    const { error } = await supabase
      .from('inbound_orders')
      .delete()
      .eq('id', id);
    
    if (error) {
      console.error('删除失败:', error);
      throw new Error('删除失败');
    }
    
    return { success: true };
  }
}
