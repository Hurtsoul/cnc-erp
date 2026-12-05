import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

const STATUS_ALIASES: Record<string, string> = {
  pending: 'pending',
  待发送: 'pending',
  待外发: 'pending',
  sent: 'sent',
  已发送: 'sent',
  returned: 'returned',
  已返回: 'returned',
  qualified: 'qualified',
  已质检: 'qualified',
};

@Injectable()
export class OutsourceService {
  private readonly logger = new Logger(OutsourceService.name);
  private supabase = getSupabaseClient();

  /** 数值兜底：NaN / Infinity / 空值统一转 0，避免写入 numeric 字段时报错 */
  private num(value: any): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private normalizeStatus(value: any): string {
    const key = String(value ?? '').trim();
    return STATUS_ALIASES[key] ?? STATUS_ALIASES[key.toLowerCase()] ?? 'pending';
  }

  /** 订单号 → 订单 id；已有 id 时直接复用 */
  private async resolveOrderId(orderNo?: any, orderId?: any): Promise<number | null> {
    const direct = Number(orderId);
    if (Number.isInteger(direct) && direct > 0) return direct;
    const key = String(orderNo ?? '').trim();
    if (!key) return null;
    const { data } = await this.supabase
      .from('orders')
      .select('id')
      .eq('order_no', key)
      .maybeSingle();
    return data?.id ?? null;
  }

  /** 零件号（或零件ID）→ parts.part_id；不存在时自动建档 */
  private async resolvePartId(partNo?: any, orderId?: number | null): Promise<string | null> {
    const key = String(partNo ?? '').trim();
    if (!key) return null;

    const { data: byNo } = await this.supabase
      .from('parts')
      .select('part_id')
      .eq('part_no', key)
      .limit(1)
      .maybeSingle();
    if (byNo?.part_id) return byNo.part_id;

    const { data: byId } = await this.supabase
      .from('parts')
      .select('part_id')
      .eq('part_id', key)
      .limit(1)
      .maybeSingle();
    if (byId?.part_id) return byId.part_id;

    await this.ensurePart(key, orderId ?? undefined);
    return key;
  }

  /** 供应商名称 → 供应商 id（支持模糊匹配与别名） */
  private async resolveSupplierId(name?: any, supplierId?: any): Promise<number | null> {
    const direct = Number(supplierId);
    if (Number.isInteger(direct) && direct > 0) {
      const { data: byId } = await this.supabase
        .from('suppliers')
        .select('id')
        .eq('id', direct)
        .maybeSingle();
      return byId?.id ?? null;
    }
    const key = String(name ?? '').trim();
    if (!key) return null;

    const { data: exact } = await this.supabase
      .from('suppliers')
      .select('id')
      .eq('name', key)
      .limit(1)
      .maybeSingle();
    if (exact?.id) return exact.id;

    const { data: fuzzy } = await this.supabase
      .from('suppliers')
      .select('id, name, alias')
      .ilike('name', `%${key}%`)
      .limit(20);
    if (fuzzy?.length) {
      const hit = fuzzy.find((item: any) => Array.isArray(item.alias) && item.alias.includes(key));
      return (hit ?? fuzzy[0]).id;
    }

    const { data: all } = await this.supabase.from('suppliers').select('id, name, alias');
    const byAlias = (all || []).find(
      (item: any) => Array.isArray(item.alias) && item.alias.some((alias: string) => String(alias).includes(key)),
    );
    return byAlias?.id ?? null;
  }

  /** 零件 + 工序名 → 工艺路线 id（用于把外发单挂到具体工序上） */
  private async resolveProcessRouteId(partId?: string | null, processName?: any): Promise<number | null> {
    const key = String(processName ?? '').trim();
    if (!partId || !key) return null;
    const { data } = await this.supabase
      .from('process_routes')
      .select('id, process_name')
      .eq('part_id', partId);
    const hit = (data || []).find((item: any) => String(item.process_name).trim() === key)
      ?? (data || []).find((item: any) => String(item.process_name).includes(key) || key.includes(String(item.process_name)));
    return hit?.id ?? null;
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

  /** 把前端/导入的「订单号 / 零件号 / 供应商名 / 工序名」解析成外键 id */
  private async normalizePayload(body: any) {
    const orderId = await this.resolveOrderId(body?.order_no, body?.order_id);
    if (String(body?.order_no ?? '').trim() && !orderId) {
      throw new BadRequestException(`订单号不存在：${String(body.order_no).trim()}`);
    }
    const partId = await this.resolvePartId(body?.part_no || body?.part_id, orderId);
    const supplierId = await this.resolveSupplierId(body?.supplier_name || body?.supplier, body?.supplier_id);
    let processRouteId: number | null = Number(body?.process_route_id) || null;
    if (!processRouteId && body?.process_name) {
      processRouteId = await this.resolveProcessRouteId(partId, body.process_name);
    }

    const quantity = this.num(body?.quantity);
    const unitPrice = this.num(body?.unit_price);
    const totalPrice = this.num(body?.total_price) || quantity * unitPrice;

    return {
      order_id: orderId,
      part_id: partId,
      supplier_id: supplierId,
      process_route_id: processRouteId,
      status: this.normalizeStatus(body?.status),
      quantity,
      unit_price: unitPrice,
      total_price: totalPrice,
      assigned_to: body?.assigned_to ?? null,
      remark: body?.remark ?? null,
    };
  }

  async findAll(filters?: any) {
    let query = this.supabase
      .from('outsource_orders')
      .select(`
        *,
        orders(id, order_no, customer_name),
        parts(part_id, part_no, part_name),
        process_routes(id, process_name, process_type),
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

    // 附带订单明细里的「表处要求」，前端据此判断是否属于真实的外发需求
    const rows = (data || []) as any[];
    const orderIds = Array.from(new Set(rows.map((row) => row.order_id).filter(Boolean)));
    if (orderIds.length) {
      const { data: items } = await this.supabase
        .from('order_items')
        .select('order_id, part_id_internal, surface_treatment')
        .in('order_id', orderIds);
      const treatmentMap = new Map<string, string>();
      (items || []).forEach((item: any) => {
        const treatment = String(item.surface_treatment ?? '').trim();
        if (!treatment) return;
        treatmentMap.set(`${item.order_id}::${String(item.part_id_internal ?? '').trim()}`, treatment);
        if (!treatmentMap.has(`${item.order_id}::`)) {
          treatmentMap.set(`${item.order_id}::`, treatment);
        }
      });
      rows.forEach((row) => {
        row.surface_treatment = treatmentMap.get(`${row.order_id}::${String(row.part_id ?? '').trim()}`)
          ?? treatmentMap.get(`${row.order_id}::`)
          ?? null;
      });
    }

    return { code: 200, msg: 'success', data: rows };
  }

  /**
   * 待外发任务：来自订单明细中填写了「表处要求」（阳极氧化/电镀/热处理等）且还没建外发单的条目。
   * 没有表处需求的订单不会出现在外发管理里。
   */
  async findPending() {
    const { data: items, error } = await this.supabase
      .from('order_items')
      .select(`
        id, order_id, item_no, part_id_internal, surface_treatment, quantity, delivery_date,
        orders(id, order_no, customer_name, status)
      `)
      .not('surface_treatment', 'is', null)
      .neq('surface_treatment', '')
      .order('order_id', { ascending: false });

    if (error) throw error;

    const { data: existing } = await this.supabase
      .from('outsource_orders')
      .select('order_id, part_id');

    const existKeys = new Set(
      (existing || []).map((row: any) => `${row.order_id}::${String(row.part_id ?? '').trim()}`),
    );

    const seen = new Set<string>();
    const tasks = (items || [])
      .map((item: any) => {
        const partNo = String(item.part_id_internal ?? item.item_no ?? '').trim();
        return {
          task_id: `item-${item.id}`,
          order_id: item.order_id,
          order_no: item.orders?.order_no ?? '',
          customer_name: item.orders?.customer_name ?? '',
          order_status: item.orders?.status ?? '',
          part_no: partNo,
          surface_treatment: String(item.surface_treatment ?? '').trim(),
          quantity: this.num(item.quantity),
          delivery_date: item.delivery_date ?? null,
        };
      })
      .filter((task: any) => {
        const key = `${task.order_id}::${task.part_no}`;
        if (!task.part_no) return false;
        if (existKeys.has(key)) return false;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    return { code: 200, msg: 'success', data: tasks };
  }

  async findOne(id: number) {
    const { data, error } = await this.supabase
      .from('outsource_orders')
      .select(`
        *,
        orders(id, order_no),
        parts(part_id, part_no, part_name),
        process_routes(id, process_name, process_type),
        suppliers(id, name)
      `)
      .eq('id', id)
      .single();

    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async create(body: any) {
    const payload = await this.normalizePayload(body);
    if (!payload.part_id) {
      return { code: 400, msg: '缺少零件号', data: null };
    }
    const { data, error } = await this.supabase
      .from('outsource_orders')
      .insert(payload)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '创建成功', data };
  }

  async update(id: number, body: any) {
    const payload = await this.normalizePayload(body);
    const { part_id, order_id, ...rest } = payload;
    const { data, error } = await this.supabase
      .from('outsource_orders')
      .update({
        ...rest,
        ...(part_id ? { part_id } : {}),
        ...(order_id ? { order_id } : {}),
        updated_at: new Date().toISOString(),
      })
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

  /**
   * 批量导入外发单：订单号 / 零件号 / 工序名 / 供应商名 自动解析成 id，
   * 相同 订单 + 零件 + 工序 的组合按新数据覆盖，避免重复建单。
   */
  async batchCreate(rows: any[]) {
    const result = { created: 0, updated: 0, skipped: 0, errors: [] as string[] };
    const list = Array.isArray(rows) ? rows : [];

    for (let index = 0; index < list.length; index += 1) {
      const row = list[index] || {};
      try {
        const payload = await this.normalizePayload(row);
        if (!payload.part_id) {
          result.skipped += 1;
          result.errors.push(`第 ${index + 1} 行缺少零件号`);
          continue;
        }

        let existQuery = this.supabase
          .from('outsource_orders')
          .select('id')
          .eq('part_id', payload.part_id);
        existQuery = payload.order_id
          ? existQuery.eq('order_id', payload.order_id)
          : existQuery.is('order_id', null);
        existQuery = payload.process_route_id
          ? existQuery.eq('process_route_id', payload.process_route_id)
          : existQuery.is('process_route_id', null);

        const { data: exist } = await existQuery.limit(1);

        if (exist?.length) {
          const { error } = await this.supabase
            .from('outsource_orders')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', exist[0].id);
          if (error) throw error;
          result.updated += 1;
        } else {
          const { error } = await this.supabase.from('outsource_orders').insert(payload);
          if (error) throw error;
          result.created += 1;
        }
      } catch (error: any) {
        result.skipped += 1;
        result.errors.push(`第 ${index + 1} 行导入失败：${error?.message || error}`);
        this.logger.warn(`外发单批量导入第 ${index + 1} 行失败：${error?.message || error}`);
      }
    }

    return {
      code: 200,
      msg: `导入完成：新增 ${result.created} 条，更新 ${result.updated} 条`,
      data: result,
    };
  }
}
