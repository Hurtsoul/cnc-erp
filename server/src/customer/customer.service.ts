import { Injectable, HttpException, HttpStatus } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'

@Injectable()
export class CustomerService {
  async getAll(activeOnly = false) {
    const supabase = getSupabaseClient()
    let query = supabase.from('customers').select('*').order('created_at', { ascending: false })
    if (activeOnly) {
      query = query.eq('is_active', true)
    }
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return data || []
  }

  async getById(id: number) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase.from('customers').select('*').eq('id', id).single()
    if (error) throw new Error(error.message)
    return data
  }

  async create(body: { name: string; contact_person?: string; phone?: string; email?: string; address?: string; remark?: string }) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('customers')
      .insert({
        name: body.name,
        contact_person: body.contact_person || null,
        phone: body.phone || null,
        email: body.email || null,
        address: body.address || null,
        remark: body.remark || null,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  }

  async update(id: number, body: Partial<{ name: string; contact_person: string; phone: string; email: string; address: string; remark: string; is_active: boolean }>) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('customers')
      .update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  }

  async batchUpdate(ids: number[], dto: Record<string, unknown>) {
    if (!ids || !ids.length) {
      throw new HttpException('请选择要修改的客户', HttpStatus.BAD_REQUEST)
    }

    const payload: Record<string, unknown> = {}
    Object.keys(dto || {}).forEach((key) => {
      if (dto[key] !== undefined) payload[key] = dto[key]
    })
    if (!Object.keys(payload).length) {
      throw new HttpException('没有需要修改的字段', HttpStatus.BAD_REQUEST)
    }

    const client = getSupabaseClient()
    const { data, error } = await client.from('customers').update(payload).in('id', ids).select()
    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }
    return { count: (data || []).length, items: data || [] }
  }

  async delete(id: number) {
    const supabase = getSupabaseClient()
    const { error } = await supabase.from('customers').delete().eq('id', id)
    if (error) throw new Error(error.message)
    return { success: true }
  }

  /** 批量新增客户：逐条创建，返回成功数与失败明细 */
  async bulkCreate(rows: Array<{ name?: string; contact_person?: string; phone?: string; email?: string; address?: string; remark?: string }>) {
    const created: any[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || {}
      const name = (row.name || '').trim()
      if (!name) {
        failed.push({ index: index + 1, reason: '客户名称不能为空' })
        continue
      }
      try {
        const item = await this.create({
          name,
          contact_person: row.contact_person,
          phone: row.phone,
          email: row.email,
          address: row.address,
          remark: row.remark,
        })
        created.push(item)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '创建失败' })
      }
    }
    return { created: created.length, failed, items: created }
  }

  /** 批量删除客户 */
  async bulkDelete(ids: number[]) {
    const supabase = getSupabaseClient()
    const list = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    if (!list.length) return { deleted: 0 }
    const { error } = await supabase.from('customers').delete().in('id', list)
    if (error) throw new Error(error.message)
    return { deleted: list.length }
  }

  async getOrderStats(customerName: string) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('orders')
      .select('id, status, quantity')
      .eq('customer_name', customerName)
    if (error) return { totalOrders: 0, inProgressOrders: 0, totalQuantity: 0 }
    const orders = data || []
    return {
      totalOrders: orders.length,
      inProgressOrders: orders.filter((o: any) => o.status === 'in_progress').length,
      totalQuantity: orders.reduce((sum: number, o: any) => sum + (o.quantity || 0), 0),
    }
  }
}
