import { Injectable, Logger } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'
import { getFieldDefs } from './header-dictionary'
import { normalizePriority, validateRowValues, formatIssues } from './preview.service'
import { OperationLogService } from '../operation-log/operation-log.service'
import { TraceService } from '../trace/trace.service'

export type ImportCommitMode = 'create' | 'upsert'

export interface CommitRowInput {
  rowNo: number
  values: Record<string, any>
}

interface DraftGroup {
  poNo: string
  itemNo: string
  values: Record<string, any>
  rowNos: number[]
}

export interface CommitRowResult {
  rowNo: number
  orderNo: string | null
  status: 'created' | 'updated' | 'failed' | 'skipped'
  message: string
  orderId?: number | null
  /** 落库后自动生成的追踪码（每条零件明细一个） */
  traceCode?: string | null
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * 交期口径收敛（全系统统一规则）
 * - 业务上只认 delivery_date（date 类型）作为"要求交期"
 * - deadline 是老字段（timestamp），写库时与 delivery_date 保持同步，避免两套交期各写各的
 * - 只给了 deadline 时反推 delivery_date
 * - 两者冲突时以 delivery_date 为准
 */
export function resolveDeliveryDates(input: { delivery_date?: string | null; deadline?: string | null }): {
  deliveryDate: string | null
  deadline: string | null
  conflict: boolean
} {
  const fromDelivery = input.delivery_date ? String(input.delivery_date).slice(0, 10) : null
  const fromDeadline = input.deadline ? String(input.deadline).slice(0, 10) : null
  const conflict = Boolean(fromDelivery && fromDeadline && fromDelivery !== fromDeadline)
  const deliveryDate = fromDelivery || fromDeadline
  return {
    deliveryDate,
    deadline: deliveryDate ? `${deliveryDate}T00:00:00` : null,
    conflict,
  }
}

/** 生产批次单单号：PO号-料号（保持既有"一料号一单"模型，兼容下游排程/外协/报工/财务） */
export function buildBatchOrderNo(poNo: string, itemNo: string): string {
  const po = String(poNo || '').trim()
  const item = String(itemNo || '').trim()
  if (!po) return item
  if (!item) return po
  if (po.endsWith(`-${item}`)) return po
  return `${po}-${item}`
}

@Injectable()
export class ImportCommitService {
  private readonly logger = new Logger(ImportCommitService.name)

  constructor(
    private readonly operationLog: OperationLogService,
    private readonly traceService: TraceService,
  ) {}

  private get client() {
    return getSupabaseClient()
  }

  /** 查库里已存在的 "PO|料号"（预览时用于提示"将更新"） */
  async findExistingKeys(pairs: Array<{ poNo: string; itemNo: string }>): Promise<Set<string>> {
    const keys = new Set<string>()
    const poNos = Array.from(new Set(pairs.map((p) => p.poNo).filter(Boolean)))
    if (poNos.length === 0) return keys
    const { data, error } = await this.client
      .from('order_items')
      .select('po_no, item_no')
      .in('po_no', poNos.slice(0, 500))
    if (error || !data) return keys
    for (const row of data as any[]) {
      if (row.po_no && row.item_no) keys.add(`${row.po_no}|${row.item_no}`)
    }
    return keys
  }

  private async findOrderByPoItem(poNo: string, itemNo: string): Promise<any | null> {
    const orderNo = buildBatchOrderNo(poNo, itemNo)
    const { data: byNo } = await this.client
      .from('orders')
      .select('*')
      .or(`order_no.eq.${orderNo},order_no.eq.${poNo}`)
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (byNo) return byNo

    // 兜底：通过明细反查（历史数据可能单号不规范）
    const { data: item } = await this.client
      .from('order_items')
      .select('order_id')
      .eq('po_no', poNo)
      .eq('item_no', itemNo)
      .limit(1)
      .maybeSingle()
    if (item?.order_id) {
      const { data: order } = await this.client
        .from('orders')
        .select('*')
        .eq('id', item.order_id)
        .maybeSingle()
      if (order) return order
    }
    return null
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

  private async upsertPart(itemNo: string, partName: string, material: string | null) {
    try {
      const { data: existing } = await this.client
        .from('parts')
        .select('id')
        .eq('part_id', itemNo)
        .maybeSingle()
      const row: any = {
        part_id: itemNo,
        part_name: partName,
        material: material || undefined,
        updated_at: new Date().toISOString(),
      }
      if (existing?.id) {
        await this.client.from('parts').update(row).eq('id', existing.id)
      } else {
        await this.client.from('parts').insert({ ...row, created_at: new Date().toISOString() })
      }
    } catch (err) {
      this.logger.warn(`零件主数据同步失败 ${itemNo}: ${(err as Error)?.message}`)
    }
  }

  private async upsertItem(orderId: number, poNo: string, itemNo: string, values: Record<string, any>, deliveryDate: string | null, orderDate: string | null) {
    const payload: any = {
      order_id: orderId,
      po_no: poNo,
      item_no: itemNo,
      drawing_no: values.drawing_no || null,
      material: values.material || null,
      material_color: values.material_color || null,
      surface_treatment: values.surface_treatment || null,
      roughness: values.roughness || null,
      engraving_requirement: values.engraving_requirement || null,
      remark_requirement: values.remark_requirement || null,
      quantity: Number(values.quantity) || 0,
      unit_price: values.unit_price ?? null,
      total_price: values.total_price ?? null,
      order_date: orderDate,
      delivery_date: deliveryDate,
      supplier: values.supplier || null,
      updated_at: new Date().toISOString(),
    }

    const { data: existing } = await this.client
      .from('order_items')
      .select('id')
      .eq('order_id', orderId)
      .eq('item_no', itemNo)
      .maybeSingle()

    if (existing?.id) {
      const { error } = await this.client.from('order_items').update(payload).eq('id', existing.id)
      if (error) throw new Error(error.message)
      return existing.id as number
    }

    const { data, error } = await this.client
      .from('order_items')
      .insert({ ...payload, status: 'pending', progress: 0, created_at: new Date().toISOString() } as any)
      .select('id')
      .maybeSingle()
    if (error) throw new Error(error.message)
    return (data as any)?.id as number
  }

  /**
   * 确认导入：只落库已通过校验的数据
   * - mode='create'：只允许新建，库里已有同 PO+料号则跳过该行（不覆盖）
   * - mode='upsert'：有则更新、无则新建（"同 PO 追加或更新明细"）
   */
  async commit(params: {
    scope?: string
    rows: CommitRowInput[]
    mode: ImportCommitMode
    operatorId?: number | null
    operatorName?: string | null
    request?: any
    sourceLabel?: string
    defaultPoNo?: string | null
  }) {
    const scope = params.scope || 'orders'
    const fields = getFieldDefs(scope)
    const results: CommitRowResult[] = []
    const batchId = `import-${Date.now()}`

    // 1) 服务端二次校验（前端可以绕过，这里是最后一道闸）
    const validRows: Array<{ rowNo: number; values: Record<string, any> }> = []
    for (const row of params.rows || []) {
      const values = { ...(row.values || {}) }
      if (!values.po_no && params.defaultPoNo) values.po_no = params.defaultPoNo
      if (values.priority !== undefined && values.priority !== null && values.priority !== '') {
        values.priority = normalizePriority(String(values.priority)) ?? 2
      }
      const { errors } = validateRowValues(values, fields)
      if (errors.length > 0) {
        results.push({
          rowNo: row.rowNo,
          orderNo: null,
          status: 'failed',
          message: formatIssues(errors, scope),
        })
        continue
      }
      validRows.push({ rowNo: row.rowNo, values })
    }

    // 2) 同 PO + 料号 合并为一条明细（数量取最后一行，避免重复建单）
    const groups = new Map<string, DraftGroup>()
    for (const row of validRows) {
      const poNo = String(row.values.po_no || '').trim()
      const itemNo = String(row.values.item_no || '').trim()
      const key = `${poNo}|${itemNo}`
      const existing = groups.get(key)
      if (existing) {
        existing.values = row.values
        existing.rowNos.push(row.rowNo)
      } else {
        groups.set(key, { poNo, itemNo, values: row.values, rowNos: [row.rowNo] })
      }
    }

    const mergedRows = new Set<number>()
    groups.forEach((group) => {
      if (group.rowNos.length > 1) {
        group.rowNos.slice(0, -1).forEach((rowNo) => mergedRows.add(rowNo))
      }
    })

    let created = 0
    let updated = 0
    let failed = 0

    for (const group of groups.values()) {
      const orderNo = buildBatchOrderNo(group.poNo, group.itemNo)
      try {
        const existing = await this.findOrderByPoItem(group.poNo, group.itemNo)
        if (existing && params.mode === 'create') {
          results.push({
            rowNo: group.rowNos[0],
            orderNo,
            status: 'skipped',
            message: `系统里已存在同 PO + 料号（订单 ${existing.order_no}），新建模式下不覆盖。如需更新请选“追加/更新”`,
            orderId: existing.id,
          })
          continue
        }

        const dates = resolveDeliveryDates({
          delivery_date: group.values.delivery_date || null,
          deadline: group.values.deadline || null,
        })
        const orderDate = group.values.order_date || existing?.order_date || today()
        const productName =
          group.values.part_name ||
          group.values.drawing_no ||
          existing?.product_name ||
          `零件加工（${group.values.material || group.itemNo}）`
        const customerName = group.values.customer_name || existing?.customer_name || '未知客户'
        const priority = Number(group.values.priority) || existing?.priority || 2

        const headerPayload: any = {
          order_no: existing?.order_no || orderNo,
          customer_name: customerName,
          product_name: productName,
          part_number: group.itemNo,
          quantity: Number(group.values.quantity) || 0,
          priority,
          status: existing?.status || 'pending',
          order_date: orderDate,
          delivery_date: dates.deliveryDate,
          deadline: dates.deadline,
          material_status: existing?.material_status || 'pending_arrival',
          updated_by: params.operatorId ?? null,
          updated_at: new Date().toISOString(),
        }

        let orderId: number
        if (existing?.id) {
          const { error } = await this.client.from('orders').update(headerPayload).eq('id', existing.id)
          if (error) throw new Error(error.message)
          orderId = existing.id
          updated += 1
        } else {
          const { data, error } = await this.client
            .from('orders')
            .insert({ ...headerPayload, created_at: new Date().toISOString() } as any)
            .select('id')
            .maybeSingle()
          if (error) throw new Error(error.message)
          orderId = (data as any)?.id
          created += 1
        }

        await this.upsertItem(orderId, group.poNo, group.itemNo, group.values, dates.deliveryDate, orderDate)
        await this.upsertPart(group.itemNo, productName, group.values.material || null)
        await this.ensureDefaultProcesses(orderId)

        // 接单即生成追踪码（每条零件明细一个，幂等）
        const traces = await this.traceService.ensureForOrder(orderId)

        results.push({
          rowNo: group.rowNos[0],
          orderNo: headerPayload.order_no,
          status: existing ? 'updated' : 'created',
          message: existing ? '已更新原有明细' : '已新建生产批次单',
          orderId,
          traceCode: traces[0]?.code || null,
        })

        // 统一写操作留痕（谁导的、导了哪一行、关键字段）
        await this.operationLog.logFromRequest(params.request || {}, {
          entity_type: 'order',
          entity_id: orderId,
          entity_no: headerPayload.order_no,
          action: existing ? 'import_update' : 'import_create',
          summary: `${params.sourceLabel || '订单导入'}：${existing ? '更新' : '新建'} PO ${group.poNo} / 料号 ${group.itemNo} / 数量 ${group.values.quantity}`,
          batch_id: batchId,
          field_changes: {
            po_no: { before: existing?.po_no ?? null, after: group.poNo },
            item_no: { before: null, after: group.itemNo },
            quantity: { before: existing?.quantity ?? null, after: group.values.quantity },
            delivery_date: { before: existing?.delivery_date ?? null, after: dates.deliveryDate },
          },
        })
      } catch (err) {
        failed += 1
        results.push({
          rowNo: group.rowNos[0],
          orderNo,
          status: 'failed',
          message: (err as Error)?.message || '写入失败',
        })
      }
    }

    // 被合并的行也给出明确说明，避免用户以为丢数据
    mergedRows.forEach((rowNo) => {
      results.push({
        rowNo,
        orderNo: null,
        status: 'skipped',
        message: '同一 PO + 料号重复出现，已合并为一条明细（以后一行的数据为准）',
      })
    })

    results.sort((a, b) => a.rowNo - b.rowNo)

    return {
      code: 200,
      msg: `导入完成：新建 ${created}，更新 ${updated}，失败 ${failed}`,
      data: {
        batchId,
        created,
        updated,
        failed,
        skipped: results.filter((r) => r.status === 'skipped').length,
        results,
      },
    }
  }
}
