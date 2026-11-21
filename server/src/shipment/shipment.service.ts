import { Injectable, HttpException, HttpStatus } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'
import { OrderService } from '../order/order.service'

@Injectable()
export class ShipmentService {
  constructor(private readonly orderService: OrderService) {}

  async findAll(query?: { status?: string; keyword?: string }) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    let q = client.from('shipments').select('*').order('created_at', { ascending: false })

    if (query?.status && query.status !== 'all') {
      q = q.eq('status', query.status)
    }

    const { data, error } = await q
    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const kw = query?.keyword?.toLowerCase()
    const filtered = kw
      ? data.filter((s) => {
          return (
            s.shipment_no?.toLowerCase().includes(kw) ||
            s.tracking_number?.toLowerCase().includes(kw) ||
            s.recipient?.toLowerCase().includes(kw)
          )
        })
      : data

    const orderIds = [...new Set(filtered.map((s) => s.order_id))]
    let orderMap = new Map<number, unknown>()
    if (orderIds.length > 0) {
      const { data: orders } = await client
        .from('orders')
        .select('id, order_no, product_name, customer_name')
        .in('id', orderIds)
      orderMap = new Map(orders?.map((o) => [o.id, o]) || [])
    }

    return filtered.map((s) => ({
      ...s,
      order: orderMap.get(s.order_id) || null,
    }))
  }

  async findOne(id: number) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const { data, error } = await client.from('shipments').select('*').eq('id', id).single()
    if (error) {
      throw new HttpException(error.message, HttpStatus.NOT_FOUND)
    }

    const { data: order } = await client
      .from('orders')
      .select('id, order_no, product_name, customer_name, quantity, unit')
      .eq('id', data.order_id)
      .single()

    return { ...data, order }
  }

  /** 批量新增出货：按订单号匹配订单，逐条创建，返回成功数与失败明细 */
  async bulkCreate(rows: Array<{ order_no?: string; shipment_date?: string; quantity?: string | number; logistics_company?: string; tracking_number?: string; recipient?: string; recipient_phone?: string; shipping_address?: string; remark?: string }>) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }
    const orderNos = Array.from(new Set(rows.map((row) => (row.order_no || '').trim()).filter(Boolean)))
    const orderMap = new Map<string, number>()
    if (orderNos.length) {
      const { data: orders } = await client.from('orders').select('id, order_no').in('order_no', orderNos)
      ;(orders || []).forEach((order: any) => orderMap.set(String(order.order_no), Number(order.id)))
    }
    const today = new Date().toISOString().slice(0, 10)
    const created: any[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || {}
      const orderNo = (row.order_no || '').trim()
      if (!orderNo) {
        failed.push({ index: index + 1, reason: '订单号不能为空' })
        continue
      }
      const orderId = orderMap.get(orderNo)
      if (!orderId) {
        failed.push({ index: index + 1, reason: `订单 ${orderNo} 不存在` })
        continue
      }
      try {
        const item = await this.create({
          order_id: orderId,
          shipment_date: (row.shipment_date || '').trim() || today,
          quantity: row.quantity === undefined || row.quantity === '' ? undefined : Number(row.quantity),
          logistics_company: row.logistics_company,
          tracking_number: row.tracking_number,
          recipient: row.recipient,
          recipient_phone: row.recipient_phone,
          shipping_address: row.shipping_address,
          remark: row.remark,
        })
        created.push(item)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '创建失败' })
      }
    }
    return { created: created.length, failed, items: created }
  }

  /** 批量删除出货单 */
  async bulkDelete(ids: number[]) {
    const client = getSupabaseClient()
    const list = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    if (!list.length) return { deleted: 0 }
    const { error } = await client.from('shipments').delete().in('id', list)
    if (error) throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    return { deleted: list.length }
  }

  async create(dto: {
    order_id: number
    shipment_date: string
    quantity?: number
    logistics_company?: string
    tracking_number?: string
    recipient?: string
    recipient_phone?: string
    shipping_address?: string
    remark?: string
  }) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const { data: order } = await client
      .from('orders')
      .select('id, order_no, customer_name, quantity')
      .eq('id', dto.order_id)
      .single()
    if (!order) {
      throw new HttpException('Order not found', HttpStatus.NOT_FOUND)
    }

    const dateStr = new Date(dto.shipment_date).toISOString().slice(0, 10).replace(/-/g, '')
    const { count } = await client
      .from('shipments')
      .select('*', { count: 'exact', head: true })
      .like('shipment_no', `SHP${dateStr}%`)

    const shipment_no = `SHP${dateStr}${String((count || 0) + 1).padStart(3, '0')}`

    const { data, error } = await client
      .from('shipments')
      .insert({
        order_id: dto.order_id,
        shipment_no,
        shipment_date: dto.shipment_date,
        quantity: dto.quantity || 0,
        logistics_company: dto.logistics_company,
        tracking_number: dto.tracking_number,
        recipient: dto.recipient || order.customer_name,
        recipient_phone: dto.recipient_phone,
        shipping_address: dto.shipping_address,
        remark: dto.remark,
        status: 'pending',
      })
      .select()
      .single()

    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }

    return data
  }

  async update(id: number, dto: Record<string, unknown>) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const { data, error } = await client
      .from('shipments')
      .update({ ...dto, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()

    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }
    return data
  }

  async batchUpdate(ids: number[], dto: Record<string, unknown>) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }
    if (!ids || !ids.length) {
      throw new HttpException('请选择要修改的出货单', HttpStatus.BAD_REQUEST)
    }

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    Object.keys(dto || {}).forEach((key) => {
      if (dto[key] !== undefined) payload[key] = dto[key]
    })

    const { data, error } = await client
      .from('shipments')
      .update(payload)
      .in('id', ids)
      .select()

    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }
    return { count: (data || []).length, items: data || [] }
  }

  async remove(id: number) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const { error } = await client.from('shipments').delete().eq('id', id)
    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }
    return { success: true }
  }

  async confirmShipped(id: number, operatorName?: string) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const shipment = await this.findOne(id)
    if (shipment.status === 'shipped' || shipment.status === 'delivered' || shipment.status === 'signed') {
      throw new HttpException('Shipment already shipped', HttpStatus.BAD_REQUEST)
    }

    const { data, error } = await client
      .from('shipments')
      .update({ status: 'shipped', updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()

    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }

    try {
      await this.orderService.updateOrderStatus(shipment.order_id, 'shipped')
    } catch {
      // Order status update may fail if not in correct stage - that's ok
    }

    return data
  }

  async confirmSigned(id: number) {
    const client = getSupabaseClient()
    if (!client) {
      throw new HttpException('Database not available', HttpStatus.INTERNAL_SERVER_ERROR)
    }

    const { data, error } = await client
      .from('shipments')
      .update({ status: 'signed', updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()

    if (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR)
    }

    try {
      await this.orderService.updateOrderStatus(data.order_id, 'completed')
    } catch {
      // Order status update may fail - that's ok
    }

    return data
  }
}
