import { Injectable } from '@nestjs/common'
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

  async delete(id: number) {
    const supabase = getSupabaseClient()
    const { error } = await supabase.from('customers').delete().eq('id', id)
    if (error) throw new Error(error.message)
    return { success: true }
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
