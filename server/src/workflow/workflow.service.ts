import { Injectable, BadRequestException } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'

// 订单全流程状态定义
export const ORDER_LIFECYCLE = {
  pending: { label: '待接单', step: 0, next: ['confirmed', 'cancelled'] },
  confirmed: { label: '已确认', step: 1, next: ['in_production', 'cancelled'] },
  in_production: { label: '生产中', step: 2, next: ['quality_check'] },
  quality_check: { label: '质检中', step: 3, next: ['ready_ship', 'in_production'] },
  ready_ship: { label: '待出货', step: 4, next: ['shipped'] },
  shipped: { label: '已出货', step: 5, next: ['completed'] },
  completed: { label: '已完成', step: 6, next: [] },
  cancelled: { label: '已取消', step: -1, next: [] },
}

export type OrderLifecycleStatus = keyof typeof ORDER_LIFECYCLE

@Injectable()
export class WorkflowService {
  /**
   * 推进订单状态
   */
  async advanceStatus(orderId: number, targetStatus: string, operatorId?: number, note?: string) {
    const supabase = getSupabaseClient()

    // 获取当前订单
    const { data: order, error } = await supabase
      .from('orders')
      .select('id, order_no, status')
      .eq('id', orderId)
      .single()

    if (error || !order) throw new BadRequestException('订单不存在')

    const currentStatus = order.status as OrderLifecycleStatus
    const currentDef = ORDER_LIFECYCLE[currentStatus] || ORDER_LIFECYCLE.pending
    const targetDef = ORDER_LIFECYCLE[targetStatus as OrderLifecycleStatus]

    if (!targetDef) throw new BadRequestException(`无效的目标状态: ${targetStatus}`)

    // 检查状态流转是否合法
    if (!(currentDef.next as string[]).includes(targetStatus)) {
      throw new BadRequestException(
        `无法从「${currentDef.label}」转为「${targetDef.label}」，允许的操作: ${currentDef.next.map(s => ORDER_LIFECYCLE[s as OrderLifecycleStatus]?.label || s).join('、') || '无'}`
      )
    }

    // 更新订单状态
    const { data, error: updateError } = await supabase
      .from('orders')
      .update({
        status: targetStatus,
        updated_at: new Date().toISOString(),
        updated_by: operatorId || null,
      })
      .eq('id', orderId)
      .select()
      .single()

    if (updateError) throw new BadRequestException(`更新失败: ${updateError.message}`)

    // 记录状态变更日志
    await supabase.from('order_status_logs').insert({
      order_id: orderId,
      from_status: currentStatus,
      to_status: targetStatus,
      operator_id: operatorId || null,
      note: note || null,
      created_at: new Date().toISOString(),
    })

    return {
      order: data,
      from: currentDef.label,
      to: targetDef.label,
    }
  }

  /**
   * 获取订单状态变更历史
   */
  async getStatusLogs(orderId: number) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('order_status_logs')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true })

    if (error) return []
    return (data || []).map((log: any) => ({
      ...log,
      from_label: ORDER_LIFECYCLE[log.from_status as OrderLifecycleStatus]?.label || log.from_status,
      to_label: ORDER_LIFECYCLE[log.to_status as OrderLifecycleStatus]?.label || log.to_status,
    }))
  }

  /**
   * 获取全流程看板数据（按状态分组统计）
   */
  async getPipelineOverview() {
    const supabase = getSupabaseClient()
    const { data: orders, error } = await supabase
      .from('orders')
      .select('id, order_no, customer_name, product_name, quantity, priority, status, deadline, tracking_no, material_status')
      .neq('status', 'cancelled')
      .order('priority', { ascending: true })

    if (error) throw new BadRequestException(error.message)

    // 按状态分组
    const pipeline: Record<string, any[]> = {}
    for (const [status, def] of Object.entries(ORDER_LIFECYCLE)) {
      if (status === 'cancelled') continue
      pipeline[status] = []
    }
    for (const order of orders || []) {
      const status = order.status || 'pending'
      if (pipeline[status]) {
        pipeline[status].push(order)
      }
    }

    // 统计
    const stats = Object.entries(pipeline).map(([status, items]) => ({
      status,
      label: ORDER_LIFECYCLE[status as OrderLifecycleStatus]?.label || status,
      step: ORDER_LIFECYCLE[status as OrderLifecycleStatus]?.step || 0,
      count: items.length,
    }))

    return { pipeline, stats, total: (orders || []).length }
  }

  /**
   * 物料跟踪查询
   */
  async trackMaterial(trackingNo: string) {
    const supabase = getSupabaseClient()
    const keyword = (trackingNo || '').trim()
    if (!keyword) throw new BadRequestException('请输入跟踪码或订单号')

    // 先按跟踪码查，未命中再按订单号查（现场常用订单号查询）
    let order: Record<string, any> | null = null
    const byTracking = await supabase.from('orders').select('*').eq('tracking_no', keyword).maybeSingle()
    order = (byTracking.data as Record<string, any> | null) ?? null
    if (!order) {
      const byOrderNo = await supabase.from('orders').select('*').eq('order_no', keyword).maybeSingle()
      order = (byOrderNo.data as Record<string, any> | null) ?? null
    }

    if (!order) throw new BadRequestException('未找到该单号，请检查跟踪码或订单号')

    // 获取工序
    const { data: processes } = await supabase
      .from('order_processes')
      .select('*')
      .eq('order_id', order.id)
      .order('sequence', { ascending: true })

    // 获取状态日志
    const logs = await this.getStatusLogs(order.id)

    return {
      order,
      processes: processes || [],
      statusLogs: logs,
      currentStatus: ORDER_LIFECYCLE[order.status as OrderLifecycleStatus]?.label || order.status,
      currentStep: ORDER_LIFECYCLE[order.status as OrderLifecycleStatus]?.step || 0,
    }
  }
}
