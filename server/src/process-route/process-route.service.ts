import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

@Injectable()
export class ProcessRouteService {
  private supabase = getSupabaseClient();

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
    const { data, error } = await this.supabase
      .from('process_routes')
      .insert(body)
      .select()
      .single();

    if (error) throw error;
    return { code: 200, msg: '创建成功', data };
  }

  async update(id: number, body: any) {
    const { data, error } = await this.supabase
      .from('process_routes')
      .update({ ...body, updated_at: new Date().toISOString() })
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
}
