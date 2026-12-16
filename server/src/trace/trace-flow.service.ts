import { Injectable, Logger } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'
import { OperationLogService, OperatorContext } from '../operation-log/operation-log.service'
import { TraceService } from './trace.service'

/**
 * 追踪卡全链路流转服务（第 4 步）
 *
 * 设计要点：
 * 1. 所有扫码动作统一走这里，避免「报工一套规则、入库另一套规则」；
 * 2. 每个动作负责写：业务表（order_processes / process_reports / outsource_orders / material_tracking_codes）
 *    + trace_codes 快照 + trace_flow_events 流转事件 + operation_logs 留痕；
 * 3. 订单状态由 syncOrderStatus 统一推导，规则：
 *    任一工序开工/首件放行 → producing；0 < 入库数 < 需求数 → partial_stock；入库数 >= 需求数 → completed；
 * 4. 状态只升不降（外协中/已包装等不会被回退成生产中）。
 */

const PROCESS_DONE = ['completed', 'done', 'finished']
const PROCESS_STARTED = ['producing', 'in_progress', 'completed', 'done', 'finished', 'exception', 'paused']

/** 订单状态等级：只允许往上走，避免外协中/已发货被回退成生产中 */
const STATUS_RANK: Record<string, number> = {
  pending: 0,
  review: 0,
  scheduled: 0,
  producing: 1,
  in_progress: 1,
  partial_stock: 2,
  to_outsource: 2,
  outsourced: 3,
  qc: 3,
  to_pack: 3,
  shipped: 4,
  completed: 5,
  paid: 6,
}

/** 不允许被扫码动作覆盖的终态 */
const LOCKED_STATUS = ['cancelled', 'paid', 'invoiced']

const ACTION_LABELS: Record<string, string> = {
  arrival: '确认到料',
  first_article: '首件确认',
  report: '工序报工',
  outsource_out: '外协发出',
  outsource_in: '外协回厂验收',
  inbound: '完工入库',
}

function num(value: any): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * 需要用户二次确认才能继续（软提示，不是死锁）
 * 例：工序未全部完成 / 首件未确认 / 外协未闭环 / 结单时入库数少于订单数量
 */
export class ConfirmRequiredError extends Error {
  readonly blockers: string[]

  constructor(blockers: string[]) {
    super(blockers[0] || '当前还有未完成项，确认后可继续')
    this.name = 'ConfirmRequiredError'
    this.blockers = blockers
  }
}

export interface TraceContext {
  trace: any
  order: any
  item: any | null
  processes: any[]
  demand: number
  currentProcess: any | null
}

@Injectable()
export class TraceFlowService {
  private readonly logger = new Logger(TraceFlowService.name)
  private readonly client = getSupabaseClient()

  constructor(
    private readonly operationLog: OperationLogService,
    private readonly traceService: TraceService,
  ) {}

  // ---------------------------------------------------------------- 公共工具

  /** 北京时间当天（YYYY-MM-DD） */
  private today(): string {
    return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
  }

  private nowIso(): string {
    return new Date().toISOString()
  }

  /** 按追踪码把订单 / 明细 / 工序一次load出来 */
  async loadContext(code: string): Promise<TraceContext> {
    const key = String(code || '').trim()
    if (!key) throw new Error('请提供追踪码')
    const { data: trace } = await this.client.from('trace_codes').select('*').ilike('code', key).maybeSingle()
    if (!trace) throw new Error(`追踪码 ${key} 不存在，请确认标签或重新补生成`)
    const { data: order } = await this.client.from('orders').select('*').eq('id', trace.order_id).maybeSingle()
    if (!order) throw new Error('追踪码对应的订单已被删除')
    const { data: item } = trace.item_id
      ? await this.client.from('order_items').select('*').eq('id', trace.item_id).maybeSingle()
      : await this.client.from('order_items').select('*').eq('order_id', order.id).limit(1).maybeSingle()
    const { data: processes } = await this.client
      .from('order_processes')
      .select('*')
      .eq('order_id', order.id)
      .order('sequence')
    const processList = (processes || []) as any[]
    const demand = num(item?.quantity ?? order.quantity ?? trace.quantity) || num(trace.quantity)
    const currentProcess = processList.find((p) => !PROCESS_DONE.includes(String(p.status))) || null
    return { trace, order, item: item ?? null, processes: processList, demand, currentProcess }
  }

  /** 写流转事件（追踪卡上的「流转记录」就是它） */
  private async recordEvent(params: {
    trace: any
    orderId: number
    action: string
    quantityOk?: number
    quantityNg?: number
    reasonCode?: string | null
    reasonNote?: string | null
    operator: OperatorContext
    payload?: Record<string, any>
  }): Promise<void> {
    try {
      await this.client.from('trace_flow_events').insert({
        trace_code: params.trace?.code || '',
        order_id: params.orderId,
        action: params.action,
        action_label: ACTION_LABELS[params.action] || params.action,
        quantity_ok: num(params.quantityOk),
        quantity_ng: num(params.quantityNg),
        reason_code: params.reasonCode || null,
        reason_note: params.reasonNote || null,
        operator_id: params.operator?.id ?? null,
        operator_name: params.operator?.name || '系统',
        payload: params.payload || null,
      })
    } catch (err) {
      this.logger.warn(`流转事件写入失败：${(err as Error).message}`)
    }
  }

  /** 统一写操作留痕（entity_no 用追踪码，追踪卡里可按码看到） */
  private async logAction(params: {
    trace: any
    order: any
    action: string
    summary: string
    operator: OperatorContext
    fieldChanges?: Record<string, { before: unknown; after: unknown }>
  }): Promise<void> {
    await this.operationLog.log(
      {
        entity_type: 'trace',
        entity_id: params.trace?.id ?? null,
        entity_no: params.trace?.code || params.order?.order_no || null,
        action: params.action,
        summary: params.summary,
        field_changes: params.fieldChanges || null,
      },
      params.operator,
    )
  }

  /** 刷新追踪码上的工序快照 + 工序进度写回明细 */
  private async refreshTraceProgress(ctx: TraceContext, patch: Record<string, any>): Promise<void> {
    const now = this.nowIso()
    const current = ctx.processes.find((p) => !PROCESS_DONE.includes(String(p.status))) || null
    const outputs = ctx.processes.map((p) => num(p.output_quantity))
    const bottleneck = outputs.length > 0 ? Math.min(...outputs) : 0
    const percent = ctx.demand > 0 ? Math.min(100, Math.round((bottleneck / ctx.demand) * 100)) : 0

    await this.client
      .from('trace_codes')
      .update({
        current_process_id: current?.id ?? null,
        current_process: current?.process_name ?? (ctx.processes.length > 0 ? '全部工序已完成' : null),
        updated_at: now,
        last_action_at: now,
        ...patch,
      })
      .eq('id', ctx.trace.id)

    if (ctx.item?.id) {
      const itemPatch: Record<string, any> = { progress: percent, updated_at: now }
      if (percent >= 100) itemPatch.status = 'completed'
      await this.client.from('order_items').update(itemPatch).eq('id', ctx.item.id)
    }
  }

  /** 写订单状态（带 status_logs 留痕） */
  private async setOrderStatus(order: any, next: string, operator: OperatorContext, note: string): Promise<void> {
    if (String(order.status || '') === next) return
    await this.client.from('orders').update({ status: next, updated_at: this.nowIso() }).eq('id', order.id)
    try {
      await this.client.from('status_logs').insert({
        order_id: order.id,
        from_status: order.status,
        to_status: next,
        operator: operator?.name || '系统',
        note,
      })
    } catch (err) {
      this.logger.warn(`状态日志写入失败：${(err as Error).message}`)
    }
  }

  /**
   * 全链路状态自动联动：入库数 / 工序开工情况 → orders.status
   * 返回最新订单状态
   */
  async syncOrderStatus(orderId: number, operator: OperatorContext, note: string): Promise<string | null> {
    const { data: order } = await this.client.from('orders').select('*').eq('id', orderId).maybeSingle()
    if (!order) return null
    const currentStatus = String(order.status || '')
    if (LOCKED_STATUS.includes(currentStatus)) return currentStatus

    const { data: traces } = await this.client.from('trace_codes').select('*').eq('order_id', orderId)
    const traceRows = (traces || []) as any[]
    const { data: processes } = await this.client.from('order_processes').select('status').eq('order_id', orderId)
    const processRows = (processes || []) as any[]

    const demand = num(order.quantity) || traceRows.reduce((sum, r) => sum + num(r.quantity), 0)
    const stocked = traceRows.reduce((sum, r) => sum + num(r.stocked_quantity), 0)
    const anyStarted = processRows.some((p) => PROCESS_STARTED.includes(String(p.status)))
    const firstPassed = traceRows.some((r) => String(r.first_article_status) === 'passed')

    let next: string | null = null
    if (demand > 0 && stocked >= demand) next = 'completed'
    else if (stocked > 0) next = 'partial_stock'
    else if (anyStarted || firstPassed) next = 'producing'

    if (!next) return currentStatus

    const currentRank = STATUS_RANK[currentStatus]
    const nextRank = STATUS_RANK[next]
    if (next !== 'completed' && currentRank !== undefined && nextRank !== undefined && nextRank < currentRank) {
      // 不回退（外协中 / 已包装 / 已发货不因报工被拉回生产中）
      return currentStatus
    }

    if (next === currentStatus) {
      // 状态没变，但已完工时补一次入库数收敛
      if (next === 'completed' && num(order.completed_quantity) !== stocked) {
        await this.client.from('orders').update({ completed_quantity: stocked, updated_at: this.nowIso() }).eq('id', orderId)
      }
      return currentStatus
    }

    const patch: Record<string, any> = { status: next, updated_at: this.nowIso() }
    if (next === 'completed') {
      patch.completed_quantity = stocked
      if (!order.ship_date) patch.ship_date = this.today()
    }
    await this.client.from('orders').update(patch).eq('id', orderId)
    try {
      await this.client.from('status_logs').insert({
        order_id: orderId,
        from_status: currentStatus,
        to_status: next,
        operator: operator?.name || '系统',
        note,
      })
    } catch (err) {
      this.logger.warn(`状态日志写入失败：${(err as Error).message}`)
    }

    if (next === 'completed') {
      // 完工后收敛交期/物料预警（清掉去重标记，避免后续重复报警）
      try {
        await this.client.from('order_alert_records').delete().eq('order_id', orderId)
      } catch (err) {
        this.logger.warn(`清理预警记录失败：${(err as Error).message}`)
      }
    }
    return next
  }

  /** 各动作统一返回：最新追踪卡，前端拿到直接刷新 */
  private async finish(code: string, msg: string, extra?: Record<string, any>) {
    const card = await this.traceService.getCard(code)
    return { msg, data: { card, ...(extra || {}) } }
  }

  // ---------------------------------------------------------------- 1. 确认到料

  async confirmArrival(code: string, operator: OperatorContext) {
    const ctx = await this.loadContext(code)
    const { trace, order } = ctx
    if (String(order.material_status || '') === 'arrived') {
      return this.finish(trace.code, '物料早已确认到料，无需重复操作', { alreadyDone: true })
    }

    const now = this.nowIso()
    const trackingNo = String(order.tracking_no || '').trim() || this.genMaterialTrackingNo()

    await this.client
      .from('orders')
      .update({
        material_status: 'arrived',
        arrival_date: this.today(),
        tracking_no: trackingNo,
        updated_at: now,
      })
      .eq('id', order.id)

    const { data: existing } = await this.client
      .from('material_tracking_codes')
      .select('id')
      .eq('order_id', order.id)
      .limit(1)
    if ((existing || []).length > 0) {
      await this.client
        .from('material_tracking_codes')
        .update({ status: 'ARRIVED', arrived_at: now, updated_at: now })
        .eq('id', (existing as any[])[0].id)
    } else {
      await this.client.from('material_tracking_codes').insert({
        tracking_no: trackingNo,
        order_id: order.id,
        entity_type: 'ORDER',
        status: 'ARRIVED',
        arrived_at: now,
      })
    }

    await this.client
      .from('trace_codes')
      .update({ status: 'arrived', stage: '待开工', last_action_at: now, updated_at: now })
      .eq('id', trace.id)

    await this.recordEvent({ trace, orderId: order.id, action: 'arrival', operator })
    await this.logAction({
      trace,
      order,
      action: 'arrival',
      summary: `确认到料｜订单 ${order.order_no}｜物料状态 待料 → 已到`,
      operator,
      fieldChanges: { material_status: { before: 'pending_arrival', after: 'arrived' } },
    })

    return this.finish(trace.code, '物料到料已确认，可开始首件')
  }

  private genMaterialTrackingNo(): string {
    const day = this.today().replace(/-/g, '')
    const random = Math.floor(Math.random() * 10000)
      .toString()
      .padStart(4, '0')
    return `MT-${day}-${random}`
  }

  // ---------------------------------------------------------------- 2. 首件确认

  async confirmFirstArticle(
    code: string,
    body: { result?: string; quantity?: number; note?: string },
    operator: OperatorContext,
  ) {
    const ctx = await this.loadContext(code)
    const { trace, order, currentProcess } = ctx
    const result = String(body?.result || 'pass') === 'fail' ? 'fail' : 'pass'

    if (String(order.material_status || '') !== 'arrived') {
      throw new Error('物料还没确认到料，请先点「确认到料」')
    }
    if (!currentProcess) {
      throw new Error('该订单还没有待加工工序（可能已全部完成），无需再做首件确认')
    }

    const now = this.nowIso()
    const processName = String(currentProcess.process_name || '')
    const quantity = num(body?.quantity) > 0 ? num(body?.quantity) : 1
    const note = String(body?.note || '').trim()

    if (result === 'pass') {
      const patch: Record<string, any> = {
        status: 'producing',
        start_time: currentProcess.start_time || now,
        updated_at: now,
      }
      if (operator?.id) patch.employee_id = operator.id
      if (operator?.name) patch.operator_name = operator.name
      await this.client.from('order_processes').update(patch).eq('id', currentProcess.id)

      await this.refreshTraceProgress(ctx, {
        first_article_status: 'passed',
        first_article_at: now,
        first_article_by: operator?.name || '系统',
        first_article_note: note || null,
        hold_note: null,
        status: 'producing',
        stage: `首件合格 · ${processName}`,
      })
    } else {
      await this.client
        .from('order_processes')
        .update({
          status: 'exception',
          exception_note: `首件异常挂起：${note || '未填原因'}`,
          updated_at: now,
        })
        .eq('id', currentProcess.id)

      await this.refreshTraceProgress(ctx, {
        first_article_status: 'failed',
        first_article_at: now,
        first_article_by: operator?.name || '系统',
        first_article_note: note || null,
        hold_note: note || '首件异常',
        status: 'held',
        stage: `首件异常挂起 · ${processName}`,
      })
    }

    await this.client.from('process_reports').insert({
      process_id: currentProcess.id,
      report_type: 'FIRST_ARTICLE',
      operator_name: operator?.name || '系统',
      operator_id: operator?.id ?? null,
      quantity,
      defective_quantity: result === 'fail' ? quantity : 0,
      notes: `${result === 'pass' ? '首件合格放行' : '首件异常挂起'}${note ? `：${note}` : ''}`,
    })

    await this.recordEvent({
      trace,
      orderId: order.id,
      action: 'first_article',
      quantityOk: result === 'pass' ? quantity : 0,
      quantityNg: result === 'fail' ? quantity : 0,
      reasonNote: note || (result === 'pass' ? '首件合格' : '首件异常'),
      operator,
      payload: { processId: currentProcess.id, processName, result },
    })
    await this.logAction({
      trace,
      order,
      action: 'first_article',
      summary: `首件确认｜工序「${processName}」｜${result === 'pass' ? '合格放行' : '异常挂起'}${note ? `｜${note}` : ''}`,
      operator,
    })

    const nextStatus = await this.syncOrderStatus(order.id, operator, result === 'pass' ? '首件放行，自动推进为生产中' : '首件异常挂起')
    return this.finish(
      trace.code,
      result === 'pass' ? `首件合格已放行，工序「${processName}」开始流转` : `首件异常已挂起：${note || '请补充原因'}，须处理后才能继续`,
      { orderStatus: nextStatus },
    )
  }

  // ---------------------------------------------------------------- 3. 工序报工

  async reportProcess(
    code: string,
    body: {
      processId?: number
      qualified?: number
      defective?: number
      defectReason?: string
      setupNote?: string
      machineName?: string
    },
    operator: OperatorContext,
  ) {
    const ctx = await this.loadContext(code)
    const { trace, order, processes, demand } = ctx

    if (String(order.material_status || '') !== 'arrived') {
      throw new Error('物料还没确认到料，请先点「确认到料」')
    }
    if (String(trace.first_article_status || '') !== 'passed') {
      throw new Error('首件还没确认合格，请先做「首件确认（合格放行）」再报工')
    }
    const current = ctx.currentProcess
    if (!current) {
      throw new Error('所有工序都已完成，请直接做「完工入库」')
    }

    const targetId = num(body?.processId)
    if (targetId && Number(current.id) !== targetId) {
      const target = processes.find((p) => Number(p.id) === targetId)
      if (!target) throw new Error('工序不存在')
      if (PROCESS_DONE.includes(String(target.status))) throw new Error('该工序已完成，不能重复报工')
      throw new Error(`请按工序顺序报工：当前应报工工序是「${current.process_name}」`)
    }

    const qualified = num(body?.qualified)
    const defective = num(body?.defective)
    if (qualified <= 0 && defective <= 0) {
      throw new Error('合格数与不良数不能同时为 0')
    }
    if (qualified < 0 || defective < 0) {
      throw new Error('数量不能为负数')
    }

    const now = this.nowIso()
    const processName = String(current.process_name || '')
    const newOutput = num(current.output_quantity) + qualified
    const newException = num(current.exception_quantity) + defective
    const completed = demand > 0 && newOutput >= demand

    const patch: Record<string, any> = {
      output_quantity: newOutput,
      exception_quantity: newException,
      start_time: current.start_time || now,
      status: completed ? 'completed' : 'producing',
      updated_at: now,
    }
    if (completed) patch.end_time = now
    if (operator?.id) patch.employee_id = operator.id
    if (operator?.name) patch.operator_name = operator.name
    if (defective > 0) {
      const reasonText = String(body?.defectReason || '未填原因').trim()
      patch.exception_note = `${current.exception_note ? `${current.exception_note}；` : ''}不良 ${defective}（${reasonText}）`
    }
    const machineName = String(body?.machineName || '').trim()
    if (machineName) {
      const { data: machine } = await this.client.from('cnc_machines').select('id').eq('name', machineName).limit(1).maybeSingle()
      if (machine?.id) patch.machine_id = machine.id
    }
    await this.client.from('order_processes').update(patch).eq('id', current.id)

    const notes = [
      String(body?.setupNote || '').trim() ? `装夹/加工：${String(body?.setupNote).trim()}` : '',
      defective > 0 ? `不良原因：${String(body?.defectReason || '未填原因').trim()}` : '',
    ]
      .filter(Boolean)
      .join('；')

    await this.client.from('process_reports').insert({
      process_id: current.id,
      report_type: 'OUTPUT',
      operator_name: operator?.name || '系统',
      operator_id: operator?.id ?? null,
      machine_name: machineName || null,
      machine_id: patch.machine_id ?? null,
      quantity: qualified,
      defective_quantity: defective,
      notes: notes || null,
    })

    // 同一批料会依次流经每道工序，累计合格数取"推进最远那道工序的产出口数"，避免多工序重复累加
    const progressed = ctx.processes
      .map((p) => (Number(p.id) === Number(current.id) ? { ...p, output_quantity: newOutput } : p))
      .filter((p) => num(p.output_quantity) > 0)
      .sort((a, b) => num(b.sequence) - num(a.sequence))
    const batchQualified = progressed.length > 0 ? num(progressed[0].output_quantity) : 0
    const prevDefective = num(trace.defective_quantity)
    await this.refreshTraceProgress(ctx, {
      qualified_quantity: batchQualified,
      defective_quantity: prevDefective + defective,
      status: 'producing',
      stage: completed ? `已完成 ${processName}（产出 ${newOutput}/${demand || '-'}）` : `工序：${processName}（产出 ${newOutput}${demand ? `/${demand}` : ''}）`,
    })

    await this.recordEvent({
      trace,
      orderId: order.id,
      action: 'report',
      quantityOk: qualified,
      quantityNg: defective,
      reasonCode: defective > 0 ? String(body?.defectReason || '') : null,
      reasonNote: notes || null,
      operator,
      payload: {
        processId: current.id,
        processName,
        outputQuantity: newOutput,
        completed,
        machineName: machineName || null,
      },
    })
    await this.logAction({
      trace,
      order,
      action: 'report',
      summary: `工序报工｜${processName}｜合格 ${qualified}｜不良 ${defective}${defective > 0 ? `（${String(body?.defectReason || '未填原因')}）` : ''}`,
      operator,
      fieldChanges: {
        output_quantity: { before: num(current.output_quantity), after: newOutput },
        exception_quantity: { before: num(current.exception_quantity), after: newException },
      },
    })

    const nextStatus = await this.syncOrderStatus(order.id, operator, `工序「${processName}」报工`)
    return this.finish(
      trace.code,
      completed
        ? `工序「${processName}」已完工（累计产出 ${newOutput}）${defective > 0 ? `，不良 ${defective}` : ''}`
        : `已报工：合格 ${qualified}，不良 ${defective}`,
      { orderStatus: nextStatus, processCompleted: completed },
    )
  }

  // ---------------------------------------------------------------- 4. 外协收发

  async sendOutsource(
    code: string,
    body: { supplierId?: number; supplierName?: string; quantity?: number; expectedReturnDate?: string; processName?: string; note?: string },
    operator: OperatorContext,
  ) {
    const ctx = await this.loadContext(code)
    const { trace, order } = ctx

    if (String(order.material_status || '') !== 'arrived') {
      throw new Error('物料还没确认到料，确认到料后才能外发')
    }

    const quantity = num(body?.quantity) > 0 ? num(body?.quantity) : ctx.demand
    if (quantity <= 0) throw new Error('外发数量必须大于 0')

    const supplier = await this.resolveSupplier(body?.supplierId, body?.supplierName)
    if (!supplier) throw new Error(`外协厂「${String(body?.supplierName || '') || '未指定'}」不存在，请先在供应商里建档`)

    const partId = await this.resolvePartId(trace.item_no, trace.item_id)
    const expected = String(body?.expectedReturnDate || '').trim()
    const processName = String(body?.processName || '').trim()
    const remarkParts = [`追踪码 ${trace.code}`, `订单 ${order.order_no}`]
    if (expected) remarkParts.push(`预计回厂 ${expected}`)
    if (processName) remarkParts.push(`外协工序 ${processName}`)
    if (body?.note) remarkParts.push(String(body.note).trim())

    const { data: inserted, error: insertError } = await this.client
      .from('outsource_orders')
      .insert({
        order_id: order.id,
        part_id: partId,
        supplier_id: supplier.id,
        status: 'sent',
        quantity,
        sent_date: this.today(),
        assigned_to: operator?.name || null,
        remark: remarkParts.join('｜'),
      })
      .select()
      .single()
    if (insertError) throw new Error(`外协单创建失败：${insertError.message}`)

    await this.refreshTraceProgress(ctx, {
      status: 'outsourced',
      stage: `外协发出 · ${supplier.name}${expected ? `（预计 ${expected} 回厂）` : ''}`,
    })

    // 外协工序标记为进行中（有指定工序时）
    if (processName && ctx.currentProcess) {
      await this.client
        .from('order_processes')
        .update({ status: 'producing', start_time: ctx.currentProcess.start_time || this.nowIso(), updated_at: this.nowIso() })
        .eq('id', ctx.currentProcess.id)
    }

    await this.recordEvent({
      trace,
      orderId: order.id,
      action: 'outsource_out',
      quantityOk: quantity,
      operator,
      payload: { supplierId: supplier.id, supplierName: supplier.name, expectedReturnDate: expected, processName },
    })
    await this.logAction({
      trace,
      order,
      action: 'outsource_out',
      summary: `外协发出｜${supplier.name}｜数量 ${quantity}${expected ? `｜预计 ${expected} 回厂` : ''}`,
      operator,
    })

    await this.setOrderStatus(order, 'outsourced', operator, `外协发出至 ${supplier.name}`)

    return this.finish(trace.code, `已外发 ${quantity} 件到「${supplier.name}」，回厂后记得做回厂验收`, {
      outsourceOrderId: inserted?.id ?? null,
    })
  }

  async receiveOutsource(
    code: string,
    body: { outsourceOrderId?: number; qualified?: number; defective?: number; note?: string },
    operator: OperatorContext,
  ) {
    const ctx = await this.loadContext(code)
    const { trace, order } = ctx

    let outsourceRow: any = null
    const directId = num(body?.outsourceOrderId)
    if (directId) {
      const { data } = await this.client.from('outsource_orders').select('*').eq('id', directId).maybeSingle()
      outsourceRow = data || null
      if (!outsourceRow) throw new Error('外协单不存在')
    } else {
      const { data } = await this.client
        .from('outsource_orders')
        .select('*')
        .eq('order_id', order.id)
        .in('status', ['sent', 'pending'])
        .order('id', { ascending: false })
        .limit(1)
      outsourceRow = (data || [])[0] || null
    }
    if (!outsourceRow) throw new Error('没有找到该批次待回厂的外协单，请先做「外协发出」')

    const qualified = num(body?.qualified)
    const defective = num(body?.defective)
    if (qualified <= 0 && defective <= 0) throw new Error('回厂合格数与不良数不能同时为 0')

    const now = this.nowIso()
    const remark = [outsourceRow.remark, `回厂验收 合格 ${qualified} 不良 ${defective}`, String(body?.note || '').trim()]
      .filter(Boolean)
      .join('；')

    await this.client
      .from('outsource_orders')
      .update({
        status: qualified > 0 ? 'qualified' : 'returned',
        returned_date: this.today(),
        qualified_by: operator?.name || null,
        qualified_at: now,
        remark,
        updated_at: now,
      })
      .eq('id', outsourceRow.id)

    // 回厂验收通过后放行后续流转：把外协对应的工序置为完成
    const outsourceProcess =
      ctx.processes.find(
        (p) => !PROCESS_DONE.includes(String(p.status)) && /外协|外发|表面处理|热处理|氧化|电镀/.test(String(p.process_name || '')),
      ) || ctx.currentProcess
    const processName = String(outsourceProcess?.process_name || '')
    if (outsourceProcess?.id && qualified > 0) {
      const newOutput = num(outsourceProcess.output_quantity) + qualified
      const done = ctx.demand > 0 && newOutput >= ctx.demand
      await this.client
        .from('order_processes')
        .update({
          output_quantity: newOutput,
          exception_quantity: num(outsourceProcess.exception_quantity) + defective,
          status: done ? 'completed' : 'producing',
          end_time: done ? now : outsourceProcess.end_time || null,
          updated_at: now,
        })
        .eq('id', outsourceProcess.id)
    }

    await this.refreshTraceProgress(ctx, {
      qualified_quantity: num(trace.qualified_quantity) + qualified,
      defective_quantity: num(trace.defective_quantity) + defective,
      status: 'producing',
      stage: `外协回厂验收 · 合格 ${qualified}${defective > 0 ? ` / 不良 ${defective}` : ''}`,
    })

    await this.recordEvent({
      trace,
      orderId: order.id,
      action: 'outsource_in',
      quantityOk: qualified,
      quantityNg: defective,
      reasonNote: String(body?.note || '') || null,
      operator,
      payload: { outsourceOrderId: outsourceRow.id, supplierId: outsourceRow.supplier_id, processName },
    })
    await this.logAction({
      trace,
      order,
      action: 'outsource_in',
      summary: `外协回厂验收｜外协单 #${outsourceRow.id}｜合格 ${qualified}｜不良 ${defective}${body?.note ? `｜${String(body.note)}` : ''}`,
      operator,
    })

    // 所有外协单都回厂验收后，订单从「外协中」恢复生产流转
    const { data: openOutsources } = await this.client
      .from('outsource_orders')
      .select('id')
      .eq('order_id', order.id)
      .in('status', ['sent', 'pending'])
    if (!(openOutsources || []).length && String(order.status || '') === 'outsourced') {
      await this.setOrderStatus(order, 'producing', operator, '外协全部回厂验收，恢复生产流转')
      order.status = 'producing'
    }

    const nextStatus = await this.syncOrderStatus(order.id, operator, '外协回厂验收通过')
    return this.finish(trace.code, `回厂验收完成：合格 ${qualified}${defective > 0 ? `，不良 ${defective}` : ''}，后续工序已放行`, {
      orderStatus: nextStatus,
    })
  }

  // ---------------------------------------------------------------- 5. 完工入库

  /**
   * 完工入库 / 结单
   *
   * 业务规则（CNC 车间动态平衡）：
   * - 不再因为「工序未全部完成」「首件未确认」「外协未闭环」「物料未点确认到料」直接报错挡住，
   *   这些只作为「确认项」返回给前端，用户点确认（force）即可继续；
   * - 但只要涉及明显非法数据（负数、超量入库、没有任何入库就结单）仍然硬拦；
   * - closeOrder=true 表示本次同时结单：即使入库数量少于订单数量也允许，按实际入库数结单；
   * - 强制结单/越过未完工序时，必须填写原因备注，并写入 status_logs / trace_flow_events / operation_logs。
   */
  async stockIn(
    code: string,
    body: { quantity?: number; note?: string; force?: boolean; closeOrder?: boolean },
    operator: OperatorContext,
  ) {
    const ctx = await this.loadContext(code)
    const { trace, order, demand } = ctx

    const stocked = num(trace.stocked_quantity)
    const qualified = num(trace.qualified_quantity)

    // ---- 硬性防呆（不可绕过） ----
    const quantity = num(body?.quantity)
    if (quantity < 0) throw new Error('入库数量不能为负数')
    const capByQualified = qualified > 0 ? qualified - stocked : demand - stocked
    const cap = Math.max(0, Math.min(capByQualified, demand - stocked))
    if (quantity > 0 && quantity > cap) {
      throw new Error(
        `超出可入库数量：本批最多还能入库 ${cap} 件（累计合格 ${qualified}，已入库 ${stocked}，订单数量 ${demand}）`,
      )
    }
    if (quantity <= 0 && stocked <= 0) throw new Error('请填写本次入库数量（该单还没有任何入库记录）')

    // ---- 以下为软提示：返回给前端做「确认结单」，不直接拦死 ----
    const pending = ctx.processes.filter((p) => !PROCESS_DONE.includes(String(p.status)))
    const { data: outsourceRows } = await this.client
      .from('outsource_orders')
      .select('id, status, quantity')
      .eq('order_id', order.id)
    const openOutsources = ((outsourceRows || []) as any[]).filter((row) =>
      ['sent', 'pending'].includes(String(row.status)),
    )
    const materialArrived = String(order.material_status || '') === 'arrived'
    const firstPassed = String(trace.first_article_status || '') === 'passed'

    const newStocked = stocked + quantity
    const fully = demand > 0 && newStocked >= demand
    const closeOrder = Boolean(body?.closeOrder) || fully
    const note = String(body?.note || '').trim()
    const force = Boolean(body?.force)

    const blockers: string[] = []
    if (!materialArrived) blockers.push('物料还没点「确认到料」（账面未到料）')
    if (ctx.processes.length > 0 && !firstPassed) blockers.push('首件还没确认合格')
    if (pending.length > 0) {
      const names = pending
        .slice(0, 3)
        .map((p) => String(p.process_name || '-'))
        .join('、')
      blockers.push(`还有 ${pending.length} 道工序未完成（${names}${pending.length > 3 ? ' 等' : ''}）`)
    }
    if (openOutsources.length > 0) blockers.push(`还有 ${openOutsources.length} 笔外协未回厂闭环（外协单 #${openOutsources[0].id}）`)
    if (closeOrder && demand > 0 && newStocked < demand) {
      blockers.push(`结单时累计入库 ${newStocked} 件，少于订单数量 ${demand} 件，将按实际入库数结单`)
    }

    if (blockers.length > 0) {
      if (!force) throw new ConfirmRequiredError(blockers)
      if (!note) throw new Error('确认越过未完工序/差额结单时，请填写结单原因或备注（会写入操作日志）')
    }

    const now = this.nowIso()
    const nextStage = closeOrder
      ? `已结单（入库 ${newStocked}/${demand || '-'}）`
      : `已入库 ${newStocked}/${demand || '-'}`

    await this.refreshTraceProgress(ctx, {
      stocked_quantity: newStocked,
      status: closeOrder ? 'stocked' : 'partial_stock',
      stage: nextStage,
    })

    await this.client
      .from('orders')
      .update({
        completed_quantity: newStocked,
        updated_at: now,
        ...(closeOrder
          ? { status: 'completed', ...(order.ship_date ? {} : { ship_date: this.today() }) }
          : {}),
      })
      .eq('id', order.id)

    await this.recordEvent({
      trace,
      orderId: order.id,
      action: 'inbound',
      quantityOk: quantity,
      reasonNote: note || null,
      operator,
      payload: {
        stockedBefore: stocked,
        stockedAfter: newStocked,
        demand,
        fully,
        closed: closeOrder,
        force,
        blockers,
      },
    })
    await this.logAction({
      trace,
      order,
      action: 'inbound',
      summary: `完工入库｜本次 ${quantity} 件｜累计入库 ${newStocked}/${demand || '-'}｜${
        closeOrder ? (fully ? '入库达成订单数量，自动结单' : '确认差额结单') : '部分入库'
      }${note ? `｜原因/备注：${note}` : ''}${
        force && blockers.length ? `｜确认项：${blockers.join('；')}` : ''
      }`,
      operator,
      fieldChanges: { stocked_quantity: { before: stocked, after: newStocked } },
    })

    let nextStatus: string | null
    if (closeOrder) {
      nextStatus = 'completed'
      if (String(order.status || '') !== 'completed') {
        try {
          await this.client.from('status_logs').insert({
            order_id: order.id,
            from_status: order.status,
            to_status: 'completed',
            operator: operator?.name || '系统',
            note: `结单（累计入库 ${newStocked}/${demand || '-'}${note ? `，原因：${note}` : ''}）`,
          })
        } catch (err) {
          this.logger.warn(`状态日志写入失败：${(err as Error).message}`)
        }
      }
      // 结单后收敛交期 / 物料预警，避免后续继续误报
      try {
        await this.client.from('order_alert_records').delete().eq('order_id', order.id)
      } catch (err) {
        this.logger.warn(`清理预警记录失败：${(err as Error).message}`)
      }
    } else {
      nextStatus = await this.syncOrderStatus(order.id, operator, '部分入库')
    }

    const msg = closeOrder
      ? `已结单：累计入库 ${newStocked}/${demand || '-'} 件${
          pending.length > 0 ? `（${pending.length} 道工序未完成，已按确认结单）` : ''
        }`
      : `已入库 ${quantity} 件，累计 ${newStocked}/${demand || '-'}，订单状态更新为部分入库`

    return this.finish(trace.code, msg, {
      orderStatus: nextStatus,
      fullyStocked: fully,
      closed: closeOrder,
      blockers,
    })
  }

  // ---------------------------------------------------------------- 辅助：供应商 / 零件

  private async resolveSupplier(supplierId?: number, supplierName?: string): Promise<{ id: number; name: string } | null> {
    const direct = num(supplierId)
    if (direct > 0) {
      const { data } = await this.client.from('suppliers').select('id, name').eq('id', direct).maybeSingle()
      if (data?.id) return { id: Number(data.id), name: String(data.name || '') }
    }
    const key = String(supplierName || '').trim()
    if (!key) return null
    const { data: exact } = await this.client.from('suppliers').select('id, name').eq('name', key).limit(1).maybeSingle()
    if (exact?.id) return { id: Number(exact.id), name: String(exact.name || '') }
    const { data: fuzzy } = await this.client.from('suppliers').select('id, name').ilike('name', `%${key}%`).limit(5)
    const hit = (fuzzy || [])[0]
    return hit?.id ? { id: Number(hit.id), name: String(hit.name || '') } : null
  }

  private async resolvePartId(itemNo?: string, itemId?: number | null): Promise<string | null> {
    const key = String(itemNo || '').trim()
    if (!key) return null
    const { data: byNo } = await this.client.from('parts').select('part_id').eq('part_no', key).limit(1).maybeSingle()
    if (byNo?.part_id) return String(byNo.part_id)
    const { data: byId } = await this.client.from('parts').select('part_id').eq('part_id', key).limit(1).maybeSingle()
    if (byId?.part_id) return String(byId.part_id)
    // parts 表没有该料号时不硬写 part_id（外键会拦），料号已写进 remark，不影响外协跟踪
    this.logger.warn(`料号 ${key} 不在 parts 表，外协单的 part_id 留空`)
    return null
  }
}
