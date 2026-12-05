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
      .select(
        '*, orders(id, order_no, customer_name, product_name, part_number, quantity, completed_quantity, total_amount, order_date, delivery_date, arrival_date, ship_date, invoice_date, status)',
      )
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
      .select(
        '*, orders(id, order_no, customer_name, product_name, part_number, quantity, completed_quantity, total_amount, order_date, delivery_date, arrival_date, ship_date, invoice_date, status)',
      )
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
    // 有开票日期 = 已确认回款，订单自动推进为已开票
    await this.ensureOrderInvoiced(data.order_id, data.invoice_date);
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
    await this.ensureOrderInvoiced(data.order_id, data.invoice_date);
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

  async updateStatus(id: number, status: string, paidDate?: string) {
    const updateData: any = { status, updated_at: new Date().toISOString() };

    if (status === 'paid') {
      updateData.paid_date = paidDate || new Date().toISOString();
    } else {
      updateData.paid_date = null;
    }

    const { data, error } = await this.supabase
      .from('invoices')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // 回款状态联动订单：已回款 → 订单推进到 paid；撤销回款 → 回到 invoiced
    const targetStatus = status === 'paid' ? 'paid' : 'invoiced';
    const { data: order } = await this.supabase
      .from('orders')
      .select('id, status')
      .eq('id', data.order_id)
      .maybeSingle();
    if (order) {
      const currentRank = STATUS_RANK[String(order.status)] ?? 0;
      const targetRank = STATUS_RANK[targetStatus] ?? 0;
      const shouldUpdate =
        status === 'paid' ? currentRank < targetRank : currentRank > targetRank;
      if (shouldUpdate && String(order.status) !== targetStatus) {
        await this.supabase
          .from('orders')
          .update({ status: targetStatus, updated_at: new Date().toISOString() })
          .eq('id', order.id);
        await this.supabase.from('status_logs').insert({
          order_id: order.id,
          from_status: order.status || null,
          to_status: targetStatus,
          operator: '系统',
          note: status === 'paid' ? '开票记录标记回款' : '开票记录撤销回款',
        });
      }
    }

    return { code: 200, msg: '状态更新成功', data };
  }
  /** 订单存在开票日期即视为「已确认回款」：状态推进到已开票 + 补全开票记录 */
  private async ensureOrderInvoiced(orderId: number, invoiceDate?: string | null) {
    if (!orderId) return { status_updated: false, invoice_created: false };
    const result = { status_updated: false, invoice_created: false };
    const supabase = getSupabaseClient();

    const { data: order } = await supabase
      .from('orders')
      .select('id, order_no, status, total_amount, invoice_date')
      .eq('id', orderId)
      .maybeSingle();
    if (!order) return result;

    const date = (invoiceDate || order.invoice_date || '').toString().slice(0, 10);
    const currentRank = STATUS_RANK[String(order.status)] ?? 0;
    if (date && currentRank < STATUS_RANK.invoiced) {
      await supabase
        .from('orders')
        .update({
          status: 'invoiced',
          // 开票日期回填订单，保证「有开票日期 = 已确认回款」一致
          invoice_date: order.invoice_date || date,
          updated_at: new Date().toISOString(),
        })
        .eq('id', orderId);
      await supabase.from('status_logs').insert({
        order_id: orderId,
        from_status: order.status || null,
        to_status: 'invoiced',
        operator: '系统',
        note: '订单已填写开票日期，自动标记为已开票（已确认回款）',
      });
      result.status_updated = true;
    }

    if (date) {
      const { data: invoice } = await supabase
        .from('invoices')
        .select('id, invoice_date')
        .eq('order_id', orderId)
        .maybeSingle();
      if (!invoice) {
        await supabase.from('invoices').insert({
          order_id: orderId,
          invoice_no: `INV-${order.order_no}`,
          invoice_amount: Number(order.total_amount || 0),
          invoice_date: date,
          status: 'unpaid',
          remark: '根据订单开票日期自动生成',
        });
        result.invoice_created = true;
      }
    }

    return result;
  }

  /**
   * 全量对齐：扫描所有带开票日期的订单
   * - 状态早于「已开票」的，推进为 invoiced（已确认会回款）
   * - 缺少开票记录的自动补一条
   */
  async syncInvoicedOrders() {
    const supabase = getSupabaseClient();
    const { data: orders, error } = await supabase
      .from('orders')
      .select('id, order_no, status, total_amount, invoice_date')
      .not('invoice_date', 'is', null);
    if (error) throw new HttpException(`查询开票订单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const result = { scanned: 0, status_updated: 0, invoices_created: 0 };
    for (const order of orders || []) {
      const date = String(order.invoice_date || '').slice(0, 10);
      if (!date) continue;
      result.scanned += 1;
      try {
        const synced = await this.ensureOrderInvoiced(order.id, date);
        if (synced.status_updated) result.status_updated += 1;
        if (synced.invoice_created) result.invoices_created += 1;
      } catch (err) {
        console.error('[开票同步] 订单同步失败:', order.order_no, err);
      }
    }

    return {
      code: 200,
      msg: `同步完成：扫描 ${result.scanned} 张已开票订单，状态推进 ${result.status_updated}，补建开票记录 ${result.invoices_created}`,
      data: result,
    };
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
