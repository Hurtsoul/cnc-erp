import { Injectable, Logger } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'
import { OperationLogService } from '../operation-log/operation-log.service'
import { TraceService } from '../trace/trace.service'
import { resolveDeliveryDates, buildBatchOrderNo } from './commit.service'

export interface OrderHeaderInput {
  order_no: string
  customer_name: string
  product_name?: string | null
  part_number?: string | null
  quantity?: number | null
  priority?: number | null
  order_date?: string | null
  delivery_date?: string | null
  deadline?: string | null
  description?: string | null
  po_no?: string | null
}

export interface OrderItemInput {
  id?: number | null
  item_no: string
  drawing_no?: string | null
  material?: string | null
  material_color?: string | null
  surface_treatment?: string | null
  roughness?: string | null
  engraving_requirement?: string | null
  remark_requirement?: string | null
  quantity: number | null
  unit_price?: number | null
  total_price?: number | null
  order_date?: string | null
  delivery_date?: string | null
  supplier?: string | null
}

export interface DraftIssue {
  target: 'header' | 'item'
  index?: number
  field: string
  message: string
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * 订单"头 + 明细"统一编辑服务
 *
 * 目的：网页端新建/编辑订单只走这一条路——同一套校验、同一次提交、同一套交期口径。
 * 不再出现"编辑框改 6 个字段 + 详情里逐行 patch 明细"这种拆散的操作。
 */
@Injectable()
export class OrderDraftService {
  private readonly logger = new Logger(OrderDraftService.name)

  constructor(
    private readonly operationLog: OperationLogService,
    private readonly traceService: TraceService,
  ) {}

  private get client() {
    return getSupabaseClient()
  }

  /** 统一校验：返回给人看的错误文案 */
  validateDraft(header: OrderHeaderInput, items: OrderItemInput[], options?: { poNo?: string | null }): DraftIssue[] {
    const issues: DraftIssue[] = []
    const poNo = String(options?.poNo || header?.po_no || '').trim()

    // 工厂常见场景：客户只给 PO 号，订单号由系统按「PO-料号」生成
    if (!String(header?.order_no || '').trim() && !poNo) {
      issues.push({ target: 'header', field: 'order_no', message: '订单号 / PO号必须填写' })
    }
    if (!String(header?.customer_name || '').trim()) {
      issues.push({ target: 'header', field: 'customer_name', message: '客户名称必须填写' })
    }

    const dates = resolveDeliveryDates({ delivery_date: header?.delivery_date, deadline: header?.deadline })
    if (header?.delivery_date && !dates.deliveryDate) {
      issues.push({ target: 'header', field: 'delivery_date', message: '交期格式不正确（示例：2026-12-19）' })
    }
    if (dates.deliveryDate && header?.order_date && dates.deliveryDate < String(header.order_date).slice(0, 10)) {
      issues.push({ target: 'header', field: 'delivery_date', message: '交期不能早于下单日期' })
    }

    const list = Array.isArray(items) ? items : []
    if (list.length === 0) {
      issues.push({ target: 'item', field: 'items', message: '至少需要一行零件明细' })
    }

    const seen = new Set<string>()
    list.forEach((item, index) => {
      const itemNo = String(item?.item_no || '').trim()
      if (!itemNo) {
        issues.push({ target: 'item', index, field: 'item_no', message: `第 ${index + 1} 行：料号 / 零件号必须填写` })
      } else if (seen.has(itemNo)) {
        issues.push({ target: 'item', index, field: 'item_no', message: `第 ${index + 1} 行：料号「${itemNo}」重复` })
      } else {
        seen.add(itemNo)
      }

      const qty = Number(item?.quantity)
      if (!Number.isFinite(qty) || qty <= 0) {
        issues.push({ target: 'item', index, field: 'quantity', message: `第 ${index + 1} 行：数量必须大于 0` })
      }

      if (item?.delivery_date && !resolveDeliveryDates({ delivery_date: item.delivery_date }).deliveryDate) {
        issues.push({ target: 'item', index, field: 'delivery_date', message: `第 ${index + 1} 行：交期格式不正确` })
      }
    })

    return issues
  }

  private buildHeaderPayload(header: OrderHeaderInput, existing?: any) {
    const dates = resolveDeliveryDates({ delivery_date: header.delivery_date, deadline: header.deadline })
    const orderDate = header.order_date ? String(header.order_date).slice(0, 10) : existing?.order_date || today()
    return {
      order_no: String(header.order_no || '').trim(),
      customer_name: String(header.customer_name || '').trim(),
      product_name: header.product_name || existing?.product_name || null,
      part_number: header.part_number || existing?.part_number || null,
      quantity: Number(header.quantity) || Number(existing?.quantity) || 0,
      priority: Number(header.priority) || existing?.priority || 2,
      order_date: orderDate,
      delivery_date: dates.deliveryDate,
      deadline: dates.deadline,
      description: header.description ?? existing?.description ?? null,
      updated_by: null as number | null,
      updated_at: new Date().toISOString(),
    }
  }

  private buildItemPayload(orderId: number, item: OrderItemInput, orderDate: string | null) {
    const dates = resolveDeliveryDates({ delivery_date: item.delivery_date })
    const qty = Number(item.quantity) || 0
    const unitPrice = item.unit_price === null || item.unit_price === undefined || item.unit_price === ('' as any)
      ? null
      : Number(item.unit_price)
    const totalPrice =
      item.total_price === null || item.total_price === undefined || item.total_price === ('' as any)
        ? unitPrice !== null
          ? Math.round(unitPrice * qty * 100) / 100
          : null
        : Number(item.total_price)

    return {
      order_id: orderId,
      item_no: String(item.item_no || '').trim(),
      drawing_no: item.drawing_no || null,
      material: item.material || null,
      material_color: item.material_color || null,
      surface_treatment: item.surface_treatment || null,
      roughness: item.roughness || null,
      engraving_requirement: item.engraving_requirement || null,
      remark_requirement: item.remark_requirement || null,
      quantity: qty,
      unit_price: unitPrice,
      total_price: totalPrice,
      order_date: item.order_date ? String(item.order_date).slice(0, 10) : orderDate,
      delivery_date: dates.deliveryDate,
      supplier: item.supplier || null,
      updated_at: new Date().toISOString(),
    }
  }

  private async ensureDefaultProcesses(orderId: number): Promise<number> {
    const { count } = await this.client
      .from('order_processes')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', orderId)
    if ((count || 0) > 0) return 0
    const { data: templates } = await this.client
      .from('process_templates')
      .select('process_name, sequence')
      .eq('is_default', true)
      .order('sequence', { ascending: true })
    const rows = (templates || []).map((t: any) => ({
      order_id: orderId,
      process_name: t.process_name,
      sequence: t.sequence,
      status: 'pending',
    }))
    if (rows.length === 0) return 0
    const { error } = await this.client.from('order_processes').insert(rows as any)
    return error ? 0 : rows.length
  }

  async listProcessTemplates() {
    const { data, error } = await this.client
      .from('process_templates')
      .select('*')
      .order('sequence', { ascending: true })
    if (error) return { code: 500, msg: error.message, data: [] }

    const defaults = (data || []).filter((t: any) => t.is_default)
    return {
      code: 200,
      msg: 'success',
      data: {
        all: data || [],
        defaults: defaults.length > 0 ? defaults : data || [],
      },
    }
  }

  /** 新建：订单头 + 明细 一次落库 */
  async createFull(params: {
    header: OrderHeaderInput
    items: OrderItemInput[]
    operatorId?: number | null
    request?: any
    poNo?: string | null
  }) {
    const { header, items } = params
    const issues = this.validateDraft(header, items, { poNo: params.poNo })
    if (issues.length > 0) {
      return { code: 400, msg: issues[0].message, data: { issues } }
    }

    const poNo = String(params.poNo || header.po_no || '').trim()
    // 拆单模型：一个料号一张生产批次单 → order_no 缺省按「PO-料号」生成
    const effectiveOrderNo =
      String(header.order_no || '').trim() ||
      (poNo ? (items.length === 1 ? poNo : `${poNo}-${String(items[0]?.item_no || '').trim()}`) : '')

    const { data: duplicated } = await this.client
      .from('orders')
      .select('id, order_no')
      .eq('order_no', effectiveOrderNo)
      .limit(1)
      .maybeSingle()
    if (duplicated) {
      return {
        code: 409,
        msg: `订单号 / PO号「${effectiveOrderNo}」已存在，请改用编辑或换一个单号`,
        data: { issues: [{ target: 'header', field: 'order_no', message: '订单号重复' }] },
      }
    }

    const payload: any = this.buildHeaderPayload({ ...header, order_no: effectiveOrderNo, quantity: items[0]?.quantity ?? header.quantity })
    payload.status = 'pending'
    payload.material_status = 'pending_arrival'
    payload.created_at = new Date().toISOString()
    payload.updated_by = params.operatorId ?? null

    const { data: created, error } = await this.client
      .from('orders')
      .insert(payload)
      .select('*')
      .maybeSingle()
    if (error) return { code: 500, msg: error.message }

    const orderId = (created as any).id as number
    const effectivePoNo = poNo || effectiveOrderNo

    for (const item of items) {
      const itemPayload: any = {
        ...this.buildItemPayload(orderId, item, payload.order_date),
        po_no: effectivePoNo,
        status: 'pending',
        progress: 0,
        created_at: new Date().toISOString(),
      }
      const { error: itemError } = await this.client.from('order_items').insert(itemPayload)
      if (itemError) {
        this.logger.warn(`明细写入失败 ${item.item_no}: ${itemError.message}`)
      }
    }

    await this.ensureDefaultProcesses(orderId)

    await this.operationLog.logFromRequest(params.request || {}, {
      entity_type: 'order',
      entity_id: orderId,
      entity_no: payload.order_no,
      action: 'create_full',
      summary: `新建订单 ${payload.order_no}（${payload.customer_name}），明细 ${items.length} 行`,
    })

    // 接单即生成追踪码
    const traces = await this.traceService.ensureForOrder(orderId)

    return {
      code: 200,
      msg: '创建成功',
      data: { ...(created as any), items: items.length, traceCodes: traces.map((t) => t.code) },
    }
  }

  /** 编辑：订单头 + 明细一次提交 */
  async updateFull(params: {
    orderId: number
    header: OrderHeaderInput
    items: OrderItemInput[]
    operatorId?: number | null
    request?: any
    removeMissing?: boolean
  }) {
    const { orderId, header, items } = params
    const issues = this.validateDraft(header, items)
    if (issues.length > 0) {
      return { code: 400, msg: issues[0].message, data: { issues } }
    }

    const { data: existing } = await this.client.from('orders').select('*').eq('id', orderId).maybeSingle()
    if (!existing) return { code: 404, msg: '订单不存在' }

    // 换单号时要防重
    const newNo = String(header.order_no).trim()
    if (newNo !== (existing as any).order_no) {
      const { data: dup } = await this.client
        .from('orders')
        .select('id')
        .eq('order_no', newNo)
        .neq('id', orderId)
        .limit(1)
        .maybeSingle()
      if (dup) return { code: 409, msg: `订单号「${newNo}」已被占用` }
    }

    const payload: any = this.buildHeaderPayload(header, existing)
    payload.quantity = Number(header.quantity) || items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0) || (existing as any).quantity
    payload.updated_by = params.operatorId ?? null

    const { error: updateError } = await this.client.from('orders').update(payload).eq('id', orderId)
    if (updateError) return { code: 500, msg: updateError.message }

    const poNo = params.header.po_no || (existing as any).order_no || payload.order_no
    const keepItemNos = new Set<string>()

    for (const item of items) {
      const itemNo = String(item.item_no || '').trim()
      keepItemNos.add(itemNo)
      const itemPayload: any = this.buildItemPayload(orderId, item, payload.order_date)
      itemPayload.po_no = poNo

      const targetId = item.id
        ? item.id
        : (await this.client
            .from('order_items')
            .select('id')
            .eq('order_id', orderId)
            .eq('item_no', itemNo)
            .maybeSingle()).data?.id

      if (targetId) {
        const { error } = await this.client.from('order_items').update(itemPayload).eq('id', targetId)
        if (error) this.logger.warn(`明细更新失败 ${itemNo}: ${error.message}`)
      } else {
        const { error } = await this.client.from('order_items').insert({
          ...itemPayload,
          status: 'pending',
          progress: 0,
          created_at: new Date().toISOString(),
        } as any)
        if (error) this.logger.warn(`明细新增失败 ${itemNo}: ${error.message}`)
      }
    }

    if (params.removeMissing) {
      const { data: current } = await this.client
        .from('order_items')
        .select('id, item_no')
        .eq('order_id', orderId)
      const toRemove = (current || []).filter((row: any) => !keepItemNos.has(String(row.item_no || '')))
      if (toRemove.length > 0) {
        await this.client
          .from('order_items')
          .delete()
          .in('id', toRemove.map((r: any) => r.id))
      }
    }

    await this.operationLog.logFromRequest(params.request || {}, {
      entity_type: 'order',
      entity_id: orderId,
      entity_no: payload.order_no,
      action: 'update_full',
      summary: `编辑订单 ${payload.order_no}：明细 ${items.length} 行`,
      field_changes: {
        delivery_date: { before: (existing as any).delivery_date, after: payload.delivery_date },
        customer_name: { before: (existing as any).customer_name, after: payload.customer_name },
        quantity: { before: (existing as any).quantity, after: payload.quantity },
      },
    })

    // 数量/交期改了，追踪码上的快照同步刷新
    await this.traceService.syncFromOrder(orderId)
    const traces = await this.traceService.ensureForOrder(orderId)

    return {
      code: 200,
      msg: '保存成功',
      data: { ...payload, id: orderId, items: items.length, traceCodes: traces.map((t) => t.code) },
    }
  }

  /** 一键套用工序模板（支持整单替换未开工工序，或只补缺失工序） */
  async applyProcessTemplate(params: {
    orderId: number
    mode?: 'replace' | 'append'
    templateIds?: number[]
    processNames?: string[]
    request?: any
  }) {
    const { orderId } = params
    const mode = params.mode || 'append'

    const { data: order } = await this.client.from('orders').select('id, order_no').eq('id', orderId).maybeSingle()
    if (!order) return { code: 404, msg: '订单不存在' }

    let names: string[] = Array.isArray(params.processNames) ? params.processNames.filter(Boolean) : []

    if (names.length === 0) {
      const { data: templates } = await this.client
        .from('process_templates')
        .select('id, process_name, sequence, is_default')
        .order('sequence', { ascending: true })
      const all = templates || []
      if (Array.isArray(params.templateIds) && params.templateIds.length > 0) {
        const idSet = new Set(params.templateIds.map(Number))
        names = all.filter((t: any) => idSet.has(Number(t.id))).map((t: any) => t.process_name)
      } else {
        const defaults = all.filter((t: any) => t.is_default)
        names = (defaults.length > 0 ? defaults : all).map((t: any) => t.process_name)
      }
    }

    names = Array.from(new Set(names.map((n) => String(n).trim()).filter(Boolean)))
    if (names.length === 0) return { code: 400, msg: '没有可套用的工序，请先在工艺模板里维护' }

    const { data: existing } = await this.client
      .from('order_processes')
      .select('id, process_name, status')
      .eq('order_id', orderId)
    const current = existing || []

    if (mode === 'replace') {
      const started = current.filter((p: any) => p.status && p.status !== 'pending')
      if (started.length > 0) {
        return {
          code: 400,
          msg: `已有 ${started.length} 道工序开始生产（${started.map((p: any) => p.process_name).join('、')}），不能整单替换。请选择"仅补齐缺失工序"`,
        }
      }
      if (current.length > 0) {
        await this.client
          .from('order_processes')
          .delete()
          .in('id', current.map((p: any) => p.id))
      }
      const rows = names.map((name, index) => ({
        order_id: orderId,
        process_name: name,
        sequence: index + 1,
        status: 'pending',
      }))
      const { error } = await this.client.from('order_processes').insert(rows as any)
      if (error) return { code: 500, msg: error.message }
      await this.operationLog.logFromRequest(params.request || {}, {
        entity_type: 'order',
        entity_id: orderId,
        entity_no: (order as any).order_no,
        action: 'apply_process_template',
        summary: `套用工序模板（整单替换）：${names.join(' → ')}`,
      })
      return { code: 200, msg: `已套用 ${names.length} 道工序`, data: { applied: names.length, mode } }
    }

    const existingNames = new Set(current.map((p: any) => String(p.process_name || '').trim()))
    const missing = names.filter((name) => !existingNames.has(name))
    if (missing.length === 0) {
      return { code: 200, msg: '现有工序已包含模板中的全部工序，无需补齐', data: { applied: 0, mode } }
    }
    let seq = current.reduce((max: number, p: any) => Math.max(max, Number(p.sequence) || 0), 0)
    const rows = missing.map((name) => {
      seq += 1
      return { order_id: orderId, process_name: name, sequence: seq, status: 'pending' }
    })
    const { error } = await this.client.from('order_processes').insert(rows as any)
    if (error) return { code: 500, msg: error.message }
    await this.operationLog.logFromRequest(params.request || {}, {
      entity_type: 'order',
      entity_id: orderId,
      entity_no: (order as any).order_no,
      action: 'apply_process_template',
      summary: `套用工序模板（补齐）：${missing.join('、')}`,
    })
    return { code: 200, msg: `已补齐 ${missing.length} 道工序`, data: { applied: missing.length, mode } }
  }

  /** 生成批次单号（前端预览用） */
  buildOrderNo(poNo: string, itemNo: string) {
    return buildBatchOrderNo(poNo, itemNo)
  }
}
