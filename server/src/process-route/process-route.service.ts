import { Injectable, Logger } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

const TYPE_ALIASES: Record<string, string> = {
  internal: 'internal',
  内部: 'internal',
  outsource: 'outsource',
  外发: 'outsource',
  外协: 'outsource',
  表处: 'outsource',
  表面处理: 'outsource',
  热处理: 'outsource',
};

@Injectable()
export class ProcessRouteService {
  private readonly logger = new Logger(ProcessRouteService.name);
  private supabase = getSupabaseClient();

  private num(value: any): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private normalizeType(value: any): string {
    const key = String(value ?? '').trim();
    return TYPE_ALIASES[key] ?? TYPE_ALIASES[key.toLowerCase()] ?? 'internal';
  }

  private normalizeBool(value: any, fallback = true): boolean {
    const key = String(value ?? '').trim().toLowerCase();
    if (!key) return fallback;
    if (['1', 'true', 'y', 'yes', '是', '必选'].includes(key)) return true;
    if (['0', 'false', 'n', 'no', '否', '可选'].includes(key)) return false;
    return fallback;
  }

  private async resolvePartId(partNo?: any, partName?: any): Promise<string | null> {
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

    await this.supabase
      .from('parts')
      .insert({ part_id: key, part_no: key, part_name: String(partName ?? '').trim() || key });
    return key;
  }

  private async resolveSupplierId(name?: any, supplierId?: any): Promise<number | null> {
    const direct = Number(supplierId);
    if (Number.isInteger(direct) && direct > 0) return direct;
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

  private async normalizePayload(body: any) {
    const partId = await this.resolvePartId(body?.part_no || body?.part_id, body?.part_name);
    const supplierId = await this.resolveSupplierId(body?.supplier_name || body?.supplier, body?.supplier_id);
    const processType = this.normalizeType(body?.process_type);

    return {
      part_id: partId,
      process_name: String(body?.process_name ?? '').trim(),
      process_type: processType,
      sequence_order: Math.trunc(this.num(body?.sequence_order)),
      is_required: this.normalizeBool(body?.is_required, true),
      estimated_hours: this.num(body?.estimated_hours),
      supplier_id: supplierId,
      remark: body?.remark ?? null,
    };
  }

  async findAll(partId?: string) {
    let query = this.supabase
      .from('process_routes')
      .select('*, parts(part_id, part_name), suppliers(id, name)')
      .order('sequence_order', { ascending: true });

    if (partId) {
      query = query.eq('part_id', partId);
    }

    const { data, error } = await query;
    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async findOne(id: number) {
    const { data, error } = await this.supabase
      .from('process_routes')
      .select('*, parts(part_id, part_name), suppliers(id, name)')
      .eq('id', id)
      .single();

    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async create(body: any) {
    const payload = await this.normalizePayload(body);
    if (!payload.part_id || !payload.process_name) {
      return { code: 400, msg: '缺少零件号或工序名称', data: null };
    }
    const { data, error } = await this.supabase
      .from('process_routes')
      .insert(payload)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '创建成功', data };
  }

  async update(id: number, body: any) {
    const payload = await this.normalizePayload(body);
    const { part_id, ...rest } = payload;
    const { data, error } = await this.supabase
      .from('process_routes')
      .update({
        ...rest,
        ...(part_id ? { part_id } : {}),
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
      .from('process_routes')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { code: 200, msg: '删除成功' };
  }

  /** 批量导入工艺路线：同一「零件 + 工序名称」按新数据覆盖 */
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
        if (!payload.process_name) {
          result.skipped += 1;
          result.errors.push(`第 ${index + 1} 行缺少工序名称`);
          continue;
        }

        const { data: exist } = await this.supabase
          .from('process_routes')
          .select('id')
          .eq('part_id', payload.part_id)
          .eq('process_name', payload.process_name)
          .limit(1);

        if (exist?.length) {
          const { error } = await this.supabase
            .from('process_routes')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', exist[0].id);
          if (error) throw error;
          result.updated += 1;
        } else {
          const { error } = await this.supabase.from('process_routes').insert(payload);
          if (error) throw error;
          result.created += 1;
        }
      } catch (error: any) {
        result.skipped += 1;
        result.errors.push(`第 ${index + 1} 行导入失败：${error?.message || error}`);
        this.logger.warn(`工艺路线批量导入第 ${index + 1} 行失败：${error?.message || error}`);
      }
    }

    return {
      code: 200,
      msg: `导入完成：新增 ${result.created} 条，更新 ${result.updated} 条`,
      data: result,
    };
  }
}
