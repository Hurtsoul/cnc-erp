import { Injectable, BadRequestException } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'

// 订单全流程状态定义（历史老口径，仅用于兼容老数据/日志展示）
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

// 当前系统实际在用的订单状态词表
export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待接取',
  review: '待评审',
  scheduled: '已排程',
  producing: '生产中',
  in_progress: '生产中',
  outsourced: '外协中',
  partial_stock: '部分入库',
  to_pack: '待包装',
  shipped: '已发货',
  completed: '已完结',
  cancelled: '已取消',
}

// 全流程预览阶段（与最新管理节奏对齐：接取 → 到料对账 → 首件 → 加工 → 入库 → 发货 → 完结）
export const PIPELINE_STAGES = [
  { key: 'pending_claim', label: '待接取', step: 0, hint: '还没有人接这个单' },
  { key: 'material', label: '待料/待对账', step: 1, hint: '等来料或等对账确认' },
  { key: 'first_article', label: '待首件', step: 2, hint: '等首件检验通过' },
  { key: 'producing', label: '加工中', step: 3, hint: '工序已在加工' },
  { key: 'stocking', label: '待入库', step: 4, hint: '加工完成等入库' },
  { key: 'shipping', label: '待发货', step: 5, hint: '入库完成等发货' },
  { key: 'done', label: '已完结', step: 6, hint: '这单已经结束' },
]

const STAGE_BASE_PERCENT: Record<string, number> = {
  pending_claim: 0,
  material: 15,
  first_article: 32,
  producing: 32,
  stocking: 80,
  shipping: 92,
  done: 100,
}

@Injectable()
export class WorkflowService {
  /**
   * 推进订单状态（兼容历史生命周期 + 当前实际状态词表）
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

    const currentStatus = (order.status || 'pending') as string
    const currentDef = ORDER_LIFECYCLE[currentStatus as OrderLifecycleStatus]
    const targetDef = ORDER_LIFECYCLE[targetStatus as OrderLifecycleStatus]

    if (!ORDER_STATUS_LABELS[targetStatus]) {
      throw new BadRequestException(`无效的目标状态: ${targetStatus}`)
    }

    // 老生命周期内的正常流转才做严格校验；已是新状态词表的订单允许直接推进
    const strictFlow = Boolean(currentDef && targetDef && currentDef.step >= 0)
    if (strictFlow && !(currentDef.next as string[]).includes(targetStatus)) {
      throw new BadRequestException(
        `无法从「${currentDef.label}」转为「${targetDef.label}」，允许的操作: ${currentDef.next
          .map(s => ORDER_LIFECYCLE[s as OrderLifecycleStatus]?.label || s)
          .join('、') || '无'}`
      )
    }

    const patch: Record<string, any> = {
      status: targetStatus,
      updated_at: new Date().toISOString(),
      updated_by: operatorId || null,
    }
    if (targetStatus === 'shipped') patch.ship_date = new Date().toISOString()

    const { data, error: updateError } = await supabase
      .from('orders')
      .update(patch)
      .eq('id', orderId)
      .select()
      .single()

    if (updateError) throw new BadRequestException(`更新失败: ${updateError.message}`)

    const nowIso = new Date().toISOString()
    // 记录状态变更日志（新表）
    await supabase.from('status_logs').insert({
      order_id: orderId,
      from_status: currentStatus,
      to_status: targetStatus,
      note: note || '全流程预览手动推进',
      operator: '全流程预览',
      created_at: nowIso,
    })
    // 兼容老日志表
    await supabase.from('order_status_logs').insert({
      order_id: orderId,
      from_status: currentStatus,
      to_status: targetStatus,
      operator_id: operatorId || null,
      note: note || null,
      created_at: nowIso,
    })

    return {
      order: data,
      from: ORDER_STATUS_LABELS[currentStatus] || currentDef?.label || currentStatus,
      to: ORDER_STATUS_LABELS[targetStatus] || targetDef?.label || targetStatus,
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
      from_label: ORDER_STATUS_LABELS[log.from_status] || ORDER_LIFECYCLE[log.from_status as OrderLifecycleStatus]?.label || log.from_status,
      to_label: ORDER_STATUS_LABELS[log.to_status] || ORDER_LIFECYCLE[log.to_status as OrderLifecycleStatus]?.label || log.to_status,
    }))
  }

  /**
   * 全流程预览看板：按最新管理节奏（接取 / 来料对账 / 首件 / 工序产出 / 入库 / 发货）划分阶段
   */
  async getPipelineOverview() {
    const supabase = getSupabaseClient()

    const { data: orders, error } = await supabase
      .from('orders')
      .select(
        'id, order_no, customer_name, product_name, part_number, quantity, completed_quantity, priority, status, deadline, delivery_date, tracking_no, material_status, material_expected_quantity, material_received_quantity, material_diff_quantity, material_reconciled_at, material_reconciled_by, material_reconcile_note, claimed_by_id, claimed_by_name, claimed_at, ship_date, created_at'
      )
      .neq('status', 'cancelled')
      .order('priority', { ascending: true })
      .order('id', { ascending: false })

    if (error) throw new BadRequestException(error.message)

    const orderList = orders || []
    const orderIds = orderList.map(o => o.id)

    const claimersByOrder: Record<number, { id: number | null; name: string; claimed_at: string | null }[]> = {}
    const traceByOrder: Record<number, any> = {}
    const procByOrder: Record<number, any[]> = {}

    if (orderIds.length > 0) {
      const [claimersRes, tracesRes, procsRes] = await Promise.all([
        supabase
          .from('order_claimers')
          .select('order_id, employee_id, employee_name, claimed_at')
          .in('order_id', orderIds),
        supabase
          .from('trace_codes')
          .select('order_id, code, seq, status, stage, first_article_status, qualified_quantity, defective_quantity, stocked_quantity, current_process')
          .in('order_id', orderIds)
          .order('seq', { ascending: true }),
        supabase
          .from('order_processes')
          .select('order_id, process_name, sequence, status, output_quantity, start_time')
          .in('order_id', orderIds)
          .order('sequence', { ascending: true }),
      ])

      for (const c of claimersRes.data || []) {
        const oid = Number((c as any).order_id)
        if (!claimersByOrder[oid]) claimersByOrder[oid] = []
        claimersByOrder[oid].push({
          id: (c as any).employee_id ?? null,
          name: (c as any).employee_name || `员工#${(c as any).employee_id ?? ''}`,
          claimed_at: (c as any).claimed_at || null,
        })
      }
      for (const t of tracesRes.data || []) {
        const oid = Number((t as any).order_id)
        // 取序号最小的那一张作为主追踪码
        if (!traceByOrder[oid]) traceByOrder[oid] = t
      }
      for (const p of procsRes.data || []) {
        const oid = Number((p as any).order_id)
        if (!procByOrder[oid]) procByOrder[oid] = []
        procByOrder[oid].push(p)
      }
    }

    const pipeline: Record<string, any[]> = {}
    for (const stage of PIPELINE_STAGES) pipeline[stage.key] = []

    const now = Date.now()
    for (const order of orderList) {
      const oid = Number(order.id)
      const procs = procByOrder[oid] || []
      const trace = traceByOrder[oid] || null
      const claimers = claimersByOrder[oid] || []

      const demand = Number(order.quantity) || 0
      const stocked = Number(order.completed_quantity) || 0
      const processTotal = procs.length
      const processDoneCount = procs.filter(p => p.status === 'completed').length
      const startedProcessCount = procs.filter(
        p => p.status === 'completed' || p.status === 'producing' || p.status === 'paused' || p.status === 'exception' || Boolean(p.start_time)
      ).length
      const qualifiedQty = Number(trace?.qualified_quantity) || procs.reduce((m, p) => Math.max(m, Number(p.output_quantity) || 0), 0)
      const firstArticleStatus = trace?.first_article_status || null
      const firstArticlePassed = firstArticleStatus === 'passed' || firstArticleStatus === 'qualified'
      const materialReconciled = Boolean(order.material_reconciled_at)
      const materialArrived = order.material_status === 'arrived' || materialReconciled

      // 当前工序：第一道未完工的工序；全部完工则取最后一道
      const pendingProc = procs.find(p => p.status !== 'completed')
      const currentProcess = trace?.current_process || pendingProc?.process_name || procs[procs.length - 1]?.process_name || null
      const currentProcessStatus = pendingProc?.status || (processTotal > 0 ? 'completed' : null)

      const stage = this.resolveStage({
        status: order.status || 'pending',
        demand,
        stocked,
        processTotal,
        processDoneCount,
        startedProcessCount,
        claimerCount: claimers.length || (order.claimed_by_name ? 1 : 0),
        materialArrived,
        firstArticlePassed,
      })

      const deliveryDate = order.delivery_date || order.deadline || null
      let daysToDelivery: number | null = null
      let deliveryAlert: 'overdue' | 'urgent' | 'soon' | 'normal' | 'none' = 'none'
      if (deliveryDate) {
        const target = new Date(deliveryDate).getTime()
        if (!Number.isNaN(target)) {
          const today = new Date()
          today.setHours(0, 0, 0, 0)
          const t = new Date(target)
          t.setHours(0, 0, 0, 0)
          daysToDelivery = Math.round((t.getTime() - today.getTime()) / 86400000)
          if (stage === 'done') deliveryAlert = 'none'
          else if (daysToDelivery < 0) deliveryAlert = 'overdue'
          else if (daysToDelivery <= 2) deliveryAlert = 'urgent'
          else if (daysToDelivery <= 7) deliveryAlert = 'soon'
          else deliveryAlert = 'normal'
        }
      }

      // 进度：阶段基础值 + 阶段内细节
      const base = STAGE_BASE_PERCENT[stage] ?? 0
      let progressPercent = base
      if (stage === 'producing') {
        // 加工中进度按「工序完成比例」推进，合格数量只做展示（单道产出不代表整单完成）
        const doneRatio = processTotal > 0 ? processDoneCount / processTotal : 0
        progressPercent = Math.round(32 + 48 * doneRatio)
      } else if (stage === 'stocking') {
        progressPercent = demand > 0 ? Math.round(80 + 12 * Math.min(1, stocked / demand)) : 80
      } else if (stage === 'material' || stage === 'first_article') {
        progressPercent = base
      }
      progressPercent = Math.max(0, Math.min(100, progressPercent))

      const item = {
        id: oid,
        order_no: order.order_no,
        customer_name: order.customer_name,
        product_name: order.product_name,
        part_number: order.part_number,
        quantity: demand,
        completed_quantity: stocked,
        priority: order.priority ?? 3,
        status: order.status || 'pending',
        status_label: ORDER_STATUS_LABELS[order.status || 'pending'] || order.status,
        deadline: order.deadline || null,
        delivery_date: deliveryDate,
        tracking_no: order.tracking_no || null,
        // 追踪码
        trace_code: trace?.code || null,
        trace_status: trace?.status || null,
        trace_stage: trace?.stage || null,
        // 接取
        claimed_by_name: order.claimed_by_name || null,
        claimed_at: order.claimed_at || null,
        claimers,
        claimer_count: claimers.length || (order.claimed_by_name ? 1 : 0),
        // 来料 / 对账
        material_status: order.material_status || null,
        material_arrived: materialArrived,
        material_reconciled: materialReconciled,
        material_reconciled_at: order.material_reconciled_at || null,
        material_reconciled_by: order.material_reconciled_by || null,
        material_expected_quantity: order.material_expected_quantity ?? null,
        material_received_quantity: order.material_received_quantity ?? null,
        material_diff_quantity: order.material_diff_quantity ?? null,
        material_reconcile_note: order.material_reconcile_note || null,
        // 首件
        first_article_status: firstArticleStatus,
        first_article_passed: firstArticlePassed,
        // 工序 / 产出 / 入库
        process_total: processTotal,
        process_done: processDoneCount,
        process_started: startedProcessCount,
        current_process: currentProcess,
        current_process_status: currentProcessStatus,
        qualified_quantity: qualifiedQty,
        stocked_quantity: stocked,
        outsourced: order.status === 'outsourced',
        // 交期
        days_to_delivery: daysToDelivery,
        delivery_alert: deliveryAlert,
        // 阶段与进度
        stage,
        stage_label: PIPELINE_STAGES.find(s => s.key === stage)?.label || stage,
        progress_percent: progressPercent,
        ship_date: order.ship_date || null,
        created_at: order.created_at,
      }

      pipeline[stage].push(item)
    }

    // 排序：阶段内按交期最近优先、其次优先级
    for (const stage of PIPELINE_STAGES) {
      pipeline[stage.key].sort((a, b) => {
        const da = a.days_to_delivery
        const db = b.days_to_delivery
        if (da !== null && db !== null && da !== db) return da - db
        if (da === null && db !== null) return 1
        if (da !== null && db === null) return -1
        if ((a.priority || 3) !== (b.priority || 3)) return (a.priority || 3) - (b.priority || 3)
        return b.id - a.id
      })
    }

    const stats = PIPELINE_STAGES.map(stage => ({
      status: stage.key,
      key: stage.key,
      label: stage.label,
      step: stage.step,
      hint: stage.hint,
      count: pipeline[stage.key].length,
    }))

    const all = PIPELINE_STAGES.flatMap(s => pipeline[s.key])
    const summary = {
      total: all.length,
      pendingClaim: pipeline.pending_claim.length,
      needMaterial: pipeline.material.length,
      producing: pipeline.producing.length,
      overdue: all.filter(o => o.delivery_alert === 'overdue').length,
      unClaimed: all.filter(o => o.claimer_count === 0).length,
      unReconciled: all.filter(o => !o.material_reconciled).length,
    }

    console.log('[全流程预览] 订单数', all.length, '阶段分布', stats.map(s => `${s.label}:${s.count}`).join(' | '))

    return { pipeline, stats, stages: PIPELINE_STAGES, total: all.length, summary, updatedAt: now }
  }

  /** 按最新管理节奏判定订单所处阶段 */
  private resolveStage(ctx: {
    status: string
    demand: number
    stocked: number
    processTotal: number
    processDoneCount: number
    startedProcessCount: number
    claimerCount: number
    materialArrived: boolean
    firstArticlePassed: boolean
  }): string {
    const {
      status, demand, stocked, processTotal, processDoneCount, startedProcessCount, claimerCount,
      materialArrived, firstArticlePassed,
    } = ctx

    if (status === 'completed') return 'done'
    // 入库够了 / 已发货 → 待发货（等结单）
    if (status === 'shipped') return 'shipping'
    if (demand > 0 && stocked >= demand) return 'shipping'
    // 有工序已开工：先看是否全部完工
    if (startedProcessCount > 0) {
      if (processTotal > 0 && processDoneCount >= processTotal) return 'stocking'
      if (status === 'to_pack' || status === 'partial_stock') return 'stocking'
      return 'producing'
    }
    // 一道工序都还没开工
    if (claimerCount === 0) return 'pending_claim'
    if (!materialArrived) return 'material'
    if (!firstArticlePassed) return 'first_article'
    if (status === 'to_pack' || status === 'partial_stock') return 'stocking'
    return 'producing'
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
      currentStatus: ORDER_STATUS_LABELS[order.status] || ORDER_LIFECYCLE[order.status as OrderLifecycleStatus]?.label || order.status,
      currentStep: ORDER_LIFECYCLE[order.status as OrderLifecycleStatus]?.step || 0,
    }
  }
}
