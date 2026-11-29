import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';


export interface InvoiceImportItem {
  part_no?: string;
  part_name?: string;
  material?: string;
  part_type?: string;
  quantity?: number;
  unit_price?: number;
  total_price?: number;
}

export interface InvoiceImportGroup {
  order_no?: string;
  customer_name?: string;
  order_type?: string;
  status?: string;
  total_amount?: number;
  order_date?: string;
  ship_date?: string;
  invoice_date?: string;
  deadline?: string;
  invoice_no?: string;
  items?: InvoiceImportItem[];
}

const STATUS_RANK: Record<string, number> = {
  pending: 0,
  producing: 1,
  to_outsource: 2,
  outsourced: 3,
  to_pack: 4,
  shipped: 5,
  invoiced: 6,
  paid: 7,
};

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

  /** 支持前端直接传订单号，后端解析为 order_id */
  private async resolveOrderId(payload: any) {
    const next = { ...payload };
    const orderNo = String(next.order_no || '').trim();
    delete next.order_no;
    if (!next.order_id && orderNo) {
      const { data: order } = await this.supabase
        .from('orders')
        .select('id')
        .eq('order_no', orderNo)
        .maybeSingle();
      if (!order?.id) {
        throw new HttpException(`订单 ${orderNo} 不存在，请先导入订单表格`, HttpStatus.BAD_REQUEST);
      }
      next.order_id = order.id;
    }
    return next;
  }

  async create(body: any) {
    const payload = await this.resolveOrderId(body);
    const { data, error } = await this.supabase
      .from('invoices')
      .insert(payload)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '创建成功', data };
  }

  async update(id: number, body: any) {
    const payload = await this.resolveOrderId(body);
    const { data, error } = await this.supabase
      .from('invoices')
      .update({ ...payload, updated_at: new Date().toISOString() })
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
  /** 表格状态 → 系统订单状态 */
  private mapSheetStatus(status?: string): string {
    const value = String(status || '').trim().toLowerCase();
    if (['paid', 'received', 'completed'].includes(value)) return 'paid';
    if (['invoiced'].includes(value)) return 'invoiced';
    if (['shipped', 'delivered', 'sent'].includes(value)) return 'shipped';
    if (['producing', 'in_progress', 'processing'].includes(value)) return 'producing';
    return 'pending';
  }

  /**
   * 导入「订单开票明细」表格：按订单号建档/更新，零件明细自动去重替换
   * - 同一订单下重复的零件号：以最后一行为准（替换，不重复插入）
   * - 数据库中已存在的订单 + 零件号：更新覆盖
   */
  async importOrders(groups: InvoiceImportGroup[]) {
    const supabase = getSupabaseClient();
    const result = {
      orders_created: 0,
      orders_updated: 0,
      items_created: 0,
      items_replaced: 0,
      items_deduped: 0,
      invoices_created: 0,
      invoices_updated: 0,
      failed: [] as Array<{ order_no: string; reason: string }>,
    };

    for (const group of groups || []) {
      const orderNo = String(group.order_no || '').trim();
      if (!orderNo) {
        result.failed.push({ order_no: '', reason: '缺少订单号' });
        continue;
      }

      try {
        // 1. 文件内按零件号去重（重复零件号自动替换为最后一行）
        const itemMap = new Map<string, InvoiceImportItem>();
        for (const item of group.items || []) {
          const partNo = String(item.part_no || '').trim();
          if (!partNo) continue;
          if (itemMap.has(partNo)) result.items_deduped += 1;
          itemMap.set(partNo, { ...item, part_no: partNo });
        }
        const items = [...itemMap.values()];
        const itemTotal = items.reduce((sum, item) => sum + Number(item.total_price || 0), 0);
        const sheetAmount = Number(group.total_amount || 0);
        const orderAmount = sheetAmount > 0 ? sheetAmount : itemTotal;

        const sheetStatus = this.mapSheetStatus(group.status);
        const invoiceDate = group.invoice_date || null;
        const targetStatus = invoiceDate && STATUS_RANK[sheetStatus] < STATUS_RANK.invoiced
          ? 'invoiced'
          : sheetStatus;
        const quantity = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || 1;
        const firstItem = items[0];

        // 2. 订单：存在则补全信息并推进状态，不存在则建档
        const { data: existing } = await supabase
          .from('orders')
          .select('id, status, total_amount, part_number')
          .eq('order_no', orderNo)
          .maybeSingle();

        let orderId: number;
        if (existing?.id) {
          orderId = existing.id;
          const patch: Record<string, any> = {
            order_date: group.order_date || undefined,
            delivery_date: group.deadline || undefined,
            ship_date: group.ship_date || undefined,
            invoice_date: invoiceDate || undefined,
            order_type: group.order_type || undefined,
            updated_at: new Date().toISOString(),
          };
          if (orderAmount > 0) patch.total_amount = orderAmount;
          if (!existing.part_number && firstItem) {
            patch.part_number = items.length === 1 ? firstItem.part_no : '多零件';
          }
          const currentRank = STATUS_RANK[String(existing.status)] ?? 0;
          if ((STATUS_RANK[targetStatus] ?? 0) > currentRank) patch.status = targetStatus;
          const { error: updateError } = await supabase.from('orders').update(patch).eq('id', orderId);
          if (updateError) throw new Error(updateError.message);
          result.orders_updated += 1;
        } else {
          const { data: created, error: createError } = await supabase
            .from('orders')
            .insert({
              order_no: orderNo,
              customer_name: String(group.customer_name || '').trim() || '待补充客户',
              part_number: items.length === 1 ? firstItem.part_no : '多零件',
              product_name: firstItem ? String(firstItem.part_name || firstItem.part_no) : '零件加工',
              quantity,
              priority: 3,
              status: targetStatus,
              total_amount: orderAmount,
              order_date: group.order_date || null,
              delivery_date: group.deadline || null,
              ship_date: group.ship_date || null,
              invoice_date: invoiceDate,
              order_type: group.order_type || null,
              description: `开票回款导入｜零件 ${items.length} 个`,
            })
            .select('id')
            .single();
          if (createError || !created) throw new Error(createError?.message || '创建订单失败');
          orderId = created.id;
          result.orders_created += 1;
        }

        // 3. 零件明细：同订单同零件号覆盖，不产生重复行
        const { data: existItems } = await supabase
          .from('order_items')
          .select('id, item_no')
          .eq('order_id', orderId);
        const existMap = new Map<string, number>();
        (existItems || []).forEach((row: any) => {
          if (row.item_no) existMap.set(String(row.item_no), row.id);
        });

        for (const item of items) {
          const partNo = String(item.part_no || '').trim();
          if (!partNo) continue;
          const existed = existMap.get(partNo);
          const { error: itemError } = await supabase.from('order_items').upsert(
            [
              {
                order_id: orderId,
                po_no: orderNo,
                item_no: partNo,
                part_id_internal: partNo,
                drawing_no: item.part_name || null,
                material: item.material || null,
                quantity: Number(item.quantity ?? 0),
                unit_price: Number(item.unit_price ?? 0),
                total_price: Number(item.total_price ?? 0),
                order_date: group.order_date || null,
                delivery_date: group.deadline || null,
                updated_at: new Date().toISOString(),
              },
            ],
            { onConflict: 'order_id,item_no' },
          );
          if (itemError) throw new Error(`写入零件明细 ${partNo} 失败: ${itemError.message}`);
          if (existed) result.items_replaced += 1;
          else result.items_created += 1;

          // 零件档案同步（后续外发/成本按零件号关联）
          const { error: partError } = await supabase.from('parts').upsert(
            [
              {
                part_id: partNo,
                part_no: partNo,
                part_name: item.part_name || partNo,
                material: item.material || null,
              },
            ],
            { onConflict: 'part_id' },
          );
          if (partError) {
            // 零件档案失败不阻断主流程
            result.failed.push({ order_no: orderNo, reason: `零件档案 ${partNo} 同步失败` });
          }
        }

        // 4. 开票记录：按订单覆盖金额与开票日期
        const { data: existInvoice } = await supabase
          .from('invoices')
          .select('id, status, invoice_amount')
          .eq('order_id', orderId)
          .maybeSingle();

        const invoiceStatus = sheetStatus === 'paid' ? 'paid' : 'unpaid';
        const shouldCreateInvoice = Boolean(invoiceDate) || ['invoiced', 'paid'].includes(sheetStatus);

        if (existInvoice?.id) {
          const patch: Record<string, any> = { updated_at: new Date().toISOString() };
          if (orderAmount > 0) patch.invoice_amount = orderAmount;
          if (invoiceDate) patch.invoice_date = invoiceDate;
          if (existInvoice.status !== 'paid') {
            patch.status = invoiceStatus;
            if (invoiceStatus === 'paid') patch.paid_date = invoiceDate || new Date().toISOString();
          }
          const { error: invoiceError } = await supabase.from('invoices').update(patch).eq('id', existInvoice.id);
          if (invoiceError) throw new Error(invoiceError.message);
          result.invoices_updated += 1;
        } else if (shouldCreateInvoice) {
          const { error: invoiceError } = await supabase.from('invoices').insert({
            order_id: orderId,
            invoice_no: group.invoice_no || `INV-${orderNo}`,
            invoice_amount: orderAmount,
            invoice_date: invoiceDate || new Date().toISOString(),
            status: invoiceStatus,
            paid_date: invoiceStatus === 'paid' ? invoiceDate || new Date().toISOString() : null,
            remark: `开票回款导入｜${items.length} 个零件`,
          });
          if (invoiceError) throw new Error(invoiceError.message);
          result.invoices_created += 1;
        }
      } catch (error: any) {
        result.failed.push({ order_no: orderNo, reason: error?.message || '导入失败' });
      }
    }

    const msg = `导入完成：新建订单 ${result.orders_created}、更新 ${result.orders_updated}；明细新增 ${result.items_created}、替换 ${result.items_replaced}（文件内去重 ${result.items_deduped}）；开票新增 ${result.invoices_created}、更新 ${result.invoices_updated}${result.failed.length ? `，失败 ${result.failed.length}` : ''}`;
    return { code: 200, msg, data: result };
  }
}
