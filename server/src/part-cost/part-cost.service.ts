import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class PartCostService {
  private supabase = getSupabaseClient();

  async findAll() {
    const { data, error } = await this.supabase
      .from('part_costs')
      .select('*, parts(part_id, part_name)')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async findOne(partId: string) {
    const { data, error } = await this.supabase
      .from('part_costs')
      .select('*, parts(part_id, part_name)')
      .eq('part_id', partId)
      .single();

    if (error) throw error;
    return { code: 200, msg: 'success', data };
  }

  async upsert(body: any) {
    // 计算总成本
    const totalCost = 
      (body.material_cost || 0) +
      (body.post_cost || 0) +
      (body.outsource_cost || 0) -
      (body.scrap_recover || 0) +
      (body.labor_cost || 0) +
      (body.operation_cost || 0) +
      (body.transport_cost || 0);

    const upsertData = {
      ...body,
      total_cost: totalCost,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await this.supabase
      .from('part_costs')
      .upsert(upsertData, { onConflict: 'part_id' })
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '保存成功', data };
  }

  async remove(partId: string) {
    const { error } = await this.supabase
      .from('part_costs')
      .delete()
      .eq('part_id', partId);

    if (error) throw error;
    return { code: 200, msg: '删除成功' };
  }
}
