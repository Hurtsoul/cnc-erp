import { Injectable, Logger } from '@nestjs/common'
import * as QRCode from 'qrcode'
import { getSupabaseClient } from '../storage/database/supabase-client'

/**
 * 追踪码（trace_code）服务
 *
 * 设计要点：
 * 1. 建单/导入落库成功即刻生成，不再依赖"物料到料"懒生成；
 * 2. 一条零件明细一个码（拆单模型下一张订单通常只有一条明细），无明细的订单用订单头兜底；
 * 3. 码格式：TRC-{PO号或订单号}-{料号}-{批次序号}，可读、可手输、可扫码枪录入；
 * 4. 幂等：同一订单重复调用 ensureForOrder 不会重复生成。
 */

const CODE_PREFIX = 'TRC'
const MAX_BASE_LEN = 40

export interface TraceRow {
  id: number
  code: string
  order_id: number
  order_no: string | null
  po_no: string | null
  item_id: number | null
  item_no: string | null
  item_name: string | null
  quantity: number | null
  delivery_date: string | null
  seq: number
  status: string
  stage: string | null
  printed_count: number
  produced_at?: string
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** 只保留安全字符，避免码里出现空格/斜杠导致扫码枪或标签排版问题 */
function sanitize(raw: unknown): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  return text
    .replace(/\s+/g, '')
    .replace(/[^\w\u4e00-\u9fa5.\-]/g, '')
    .replace(/-{2,}/g, '-')
}

function num(raw: unknown): number {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

@Injectable()
export class TraceService {
  private readonly logger = new Logger(TraceService.name)
  private readonly client = getSupabaseClient()

  /**
   * 为一张订单补齐追踪码（幂等）。
   * 返回该订单当前的全部追踪码。
   */
  async ensureForOrder(orderId: number): Promise<TraceRow[]> {
    if (!orderId) return []

    const { data: order, error } = await this.client.from('orders').select('*').eq('id', orderId).maybeSingle()
    if (error || !order) {
      this.logger.warn(`生成追踪码失败：订单 ${orderId} 不存在`)
      return []
    }

    const { data: items } = await this.client.from('order_items').select('*').eq('order_id', orderId).order('id')
    const itemRows = Array.isArray(items) && items.length > 0 ? items : [null]

    const { data: existing } = await this.client.from('trace_codes').select('*').eq('order_id', orderId)
    const existingRows = (existing || []) as TraceRow[]

    for (const item of itemRows) {
      const itemNo = sanitize(item?.item_no || order.part_number || `ITEM${order.id}`)
      const already = existingRows.find((row) => sanitize(row.item_no) === itemNo)
      if (already) continue

      const poNo = sanitize(item?.po_no || order.order_no || '')
      const itemName =
        String(order.product_name || item?.drawing_no || item?.material || '').trim() || `零件加工（${itemNo}）`

      // 同一 PO + 料号 的第几个批次
      const sameGroup = existingRows.filter((row) => sanitize(row.po_no) === poNo && sanitize(row.item_no) === itemNo)
      const seq = sameGroup.length + 1

      let base = `${poNo || `ORD${order.id}`}-${itemNo}`
      if (base.length > MAX_BASE_LEN) base = base.slice(0, MAX_BASE_LEN)
      const code = `${CODE_PREFIX}-${base}-${pad2(seq)}`

      const { data: inserted, error: insertError } = await this.client
        .from('trace_codes')
        .insert({
          code,
          order_id: order.id,
          order_no: order.order_no,
          po_no: poNo || order.order_no,
          item_id: item?.id ?? null,
          item_no: itemNo,
          item_name: itemName,
          quantity: num(item?.quantity ?? order.quantity),
          delivery_date: item?.delivery_date || order.delivery_date || null,
          seq,
          status: String(order.material_status || 'pending_arrival') === 'arrived' ? 'arrived' : 'created',
          stage: '待开工',
        })
        .select()
        .single()

      if (insertError) {
        // 唯一码冲突（并发/重复导入）时复用已有记录
        if (String(insertError.code) === '23505') {
          const { data: dup } = await this.client.from('trace_codes').select('*').eq('code', code).maybeSingle()
          if (dup) existingRows.push(dup as TraceRow)
        } else {
          this.logger.warn(`生成追踪码失败（订单 ${order.order_no} / ${itemNo}）：${insertError.message}`)
        }
        continue
      }

      if (inserted) existingRows.push(inserted as TraceRow)
    }

    // 统一追踪码口径：订单主追踪码一律指向 TRC 码（orders.tracking_no 不再保留历史 MT 码）
    const primary = existingRows.find((row) => Number(row.order_id) === Number(order.id)) || existingRows[0]
    if (primary?.code && order.tracking_no !== primary.code) {
      await this.client.from('orders').update({ tracking_no: primary.code }).eq('id', order.id)
    }

    return existingRows
  }

  /** 明细数量/交期被编辑后，同步刷新追踪码上的快照字段 */
  async syncFromOrder(orderId: number): Promise<void> {
    const { data: order } = await this.client.from('orders').select('*').eq('id', orderId).maybeSingle()
    if (!order) return
    const { data: rows } = await this.client.from('trace_codes').select('*').eq('order_id', orderId)
    for (const row of (rows || []) as TraceRow[]) {
      const itemQuery = row.item_id
        ? await this.client.from('order_items').select('*').eq('id', row.item_id).maybeSingle()
        : await this.client.from('order_items').select('*').eq('order_id', orderId).eq('item_no', row.item_no || '').maybeSingle()
      const item = itemQuery.data
      const patch: any = {
        order_no: order.order_no,
        item_name: String(order.product_name || item?.drawing_no || '').trim() || row.item_name,
        quantity: num(item?.quantity ?? order.quantity),
        delivery_date: item?.delivery_date || order.delivery_date || null,
        updated_at: new Date().toISOString(),
      }
      if (item?.po_no) patch.po_no = sanitize(item.po_no)
      await this.client.from('trace_codes').update(patch).eq('id', row.id)
    }
  }

  /** 批量补齐（导入多单、历史数据补码都用它） */
  async ensureForOrders(orderIds: number[]): Promise<TraceRow[]> {
    const ids = Array.from(new Set((orderIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)))
    const all: TraceRow[] = []
    for (const id of ids) {
      const rows = await this.ensureForOrder(id)
      all.push(...rows)
    }
    return all
  }

  /** 按 PO 号补齐该 PO 下所有订单的追踪码 */
  async ensureForPo(poNo: string): Promise<TraceRow[]> {
    const key = String(poNo || '').trim()
    if (!key) return []
    const { data } = await this.client
      .from('orders')
      .select('id')
      .or(`order_no.eq.${key},order_no.like.${key}-%`)
      .limit(200)
    const ids = (data || []).map((row: any) => Number(row.id))
    return this.ensureForOrders(ids)
  }

  private async buildQr(code: string, width = 320): Promise<string> {
    try {
      return await QRCode.toDataURL(code, { margin: 1, width, errorCorrectionLevel: 'M' })
    } catch (err) {
      this.logger.warn(`二维码渲染失败：${code} ${String(err)}`)
      return ''
    }
  }

  /** 快捷定位：支持 trace_code / 订单号 / PO号 三种输入 */
  async locate(keyword: string): Promise<{
    matchedBy: 'trace_code' | 'order_no' | 'po_no' | 'none'
    keyword: string
    codes: TraceRow[]
  }> {
    const key = String(keyword || '').trim()
    if (!key) return { matchedBy: 'none', keyword: key, codes: [] }

    const upper = key.toUpperCase()
    if (upper.startsWith(`${CODE_PREFIX}-`)) {
      const { data } = await this.client
        .from('trace_codes')
        .select('*')
        .ilike('code', key)
        .limit(20)
      const rows = (data || []) as TraceRow[]
      if (rows.length > 0) return { matchedBy: 'trace_code', keyword: key, codes: rows }
    }

    // 旧料号码（MT-...）兼容：历史标签扫出来仍能定位到本单的 TRC 追踪码
    if (upper.startsWith('MT-')) {
      const { data: mt } = await this.client
        .from('material_tracking_codes')
        .select('order_id')
        .ilike('tracking_no', key)
        .maybeSingle()
      if (mt?.order_id) {
        const rows = await this.ensureForOrder(Number(mt.order_id))
        if (rows.length > 0) return { matchedBy: 'order_no', keyword: key, codes: rows }
      }
    }

    // 订单号精确命中
    const { data: order } = await this.client.from('orders').select('id, order_no').eq('order_no', key).maybeSingle()
    if (order) {
      const rows = await this.ensureForOrder(Number(order.id))
      if (rows.length > 0) return { matchedBy: 'order_no', keyword: key, codes: rows }
    }

    // PO 号（拆单后订单号形如 PO-料号）
    const { data: poOrders } = await this.client
      .from('orders')
      .select('id')
      .or(`order_no.eq.${key},order_no.like.${key}-%`)
      .order('id')
      .limit(100)
    const poIds = (poOrders || []).map((row: any) => Number(row.id))
    if (poIds.length > 0) {
      const rows = await this.ensureForOrders(poIds)
      if (rows.length > 0) return { matchedBy: 'po_no', keyword: key, codes: rows }
    }

    // 最后兜底：按订单号 / 料号模糊匹配追踪码
    const { data: fuzzy } = await this.client
      .from('trace_codes')
      .select('*')
      .or(`order_no.ilike.%${key}%,po_no.ilike.%${key}%,item_no.ilike.%${key}%`)
      .order('id', { ascending: false })
      .limit(20)
    const fuzzyRows = (fuzzy || []) as TraceRow[]
    if (fuzzyRows.length > 0) return { matchedBy: 'trace_code', keyword: key, codes: fuzzyRows }

    return { matchedBy: 'none', keyword: key, codes: [] }
  }

  /** 全链路追踪卡（展示型，第 3 步不触发状态联动） */
  async getCard(code: string): Promise<any> {
    const key = String(code || '').trim()
    if (!key) return null

    const { data: traceData } = await this.client.from('trace_codes').select('*').ilike('code', key).maybeSingle()
    if (!traceData) return null
    const trace = traceData as TraceRow

    const { data: order } = await this.client.from('orders').select('*').eq('id', trace.order_id).maybeSingle()
    if (!order) return null

    const { data: item } = trace.item_id
      ? await this.client.from('order_items').select('*').eq('id', trace.item_id).maybeSingle()
      : await this.client.from('order_items').select('*').eq('order_id', trace.order_id).limit(1).maybeSingle()

    const { data: processes } = await this.client
      .from('order_processes')
      .select('*')
      .eq('order_id', trace.order_id)
      .order('sequence')
    const processList = (processes || []) as any[]

    const processIds = processList.map((p) => p.id).filter(Boolean)
    const { data: reports } = processIds.length
      ? await this.client.from('process_reports').select('*').in('process_id', processIds)
      : { data: [] as any[] }
    const reportList = (reports || []) as any[]

    // 同一批料依次流经多道工序，合格数取"推进最远工序的产出"，不能跨工序累加
    const reportedOk = processList.reduce((max, p) => Math.max(max, num(p.output_quantity)), 0)
    const reportedNg = reportList.reduce((sum, r) => sum + num(r.defective_quantity), 0)
    // 第 4 步：以追踪码上的累计数为准（报工/外协回厂/入库都会写这里），报工表只做兜底
    const traceOk = num((trace as any).qualified_quantity) || reportedOk
    const traceNg = num((trace as any).defective_quantity) || reportedNg
    const stockedQty = num((trace as any).stocked_quantity)

    const [{ data: flowEvents }, { data: outsourceRows }] = await Promise.all([
      this.client
        .from('trace_flow_events')
        .select('*')
        .eq('trace_code', trace.code)
        .order('id', { ascending: false })
        .limit(30),
      this.client
        .from('outsource_orders')
        .select('*')
        .eq('order_id', trace.order_id)
        .order('id', { ascending: false })
        .limit(10),
    ])

    const { data: shipments } = await this.client.from('shipments').select('*').eq('order_id', trace.order_id)
    const shipmentList = (shipments || []) as any[]
    const shippedQty = shipmentList
      .filter((s) => String(s.status || '') !== 'cancelled')
      .reduce((sum, s) => sum + num(s.quantity), 0)

    const [orderLogsRes, traceLogsRes] = await Promise.all([
      this.client
        .from('operation_logs')
        .select('*')
        .eq('entity_no', String(order.order_no || ''))
        .order('id', { ascending: false })
        .limit(20),
      this.client
        .from('operation_logs')
        .select('*')
        .eq('entity_no', trace.code)
        .order('id', { ascending: false })
        .limit(20),
    ])
    const logs = [...((orderLogsRes.data || []) as any[]), ...((traceLogsRes.data || []) as any[])]
      .sort((a, b) => Number(b.id) - Number(a.id))
      .slice(0, 20)

    const { data: statusLogs } = await this.client
      .from('status_logs')
      .select('*')
      .eq('order_id', trace.order_id)
      .order('id', { ascending: false })
      .limit(10)

    const doneCount = processList.filter((p) => ['completed', 'done', 'finished'].includes(String(p.status))).length
    const currentProcess = processList.find((p) => !['completed', 'done', 'finished'].includes(String(p.status)))
    const totalQty = num(item?.quantity ?? order.quantity)
    const progressPercent = processList.length > 0 ? Math.round((doneCount / processList.length) * 100) : 0

    // ---- 第 4 步：按当前阶段给出可用动作 ----
    const materialArrived = String(order.material_status || '') === 'arrived'
    const firstStatus = String((trace as any).first_article_status || 'none')
    const openOutsource = ((outsourceRows || []) as any[]).find((row) =>
      ['sent', 'pending'].includes(String(row.status)),
    )
    const allProcessDone = processList.length === 0 || doneCount === processList.length
    const capByQualified = traceOk > 0 ? traceOk - stockedQty : totalQty - stockedQty
    const inboundCap = Math.max(0, Math.min(capByQualified, totalQty - stockedQty))
    const actions = [
      {
        key: 'arrival',
        label: '确认到料',
        enabled: !materialArrived,
        hint: materialArrived ? '物料已确认到料' : '核对料后点一下，解除待料预警',
      },
      {
        key: 'first_article',
        label: '首件确认',
        enabled: materialArrived && Boolean(currentProcess) && firstStatus !== 'passed',
        hint: !materialArrived
          ? '先确认到料'
          : !currentProcess
            ? '工序已全部完成，无需首件'
            : firstStatus === 'passed'
              ? `已放行（${String((trace as any).first_article_by || '系统')}）`
              : `待确认：${String(currentProcess.process_name || '首件')}`,
      },
      {
        key: 'report',
        label: '工序报工',
        enabled: materialArrived && firstStatus === 'passed' && Boolean(currentProcess),
        hint:
          firstStatus !== 'passed'
            ? '先做首件确认（合格放行）'
            : !currentProcess
              ? '工序已完成，去做完工入库'
              : `当前工序：${String(currentProcess.process_name || '-')}`,
      },
      {
        key: 'outsource_out',
        label: '外协发出',
        enabled: materialArrived,
        hint: openOutsource ? `已有在途外协单 #${openOutsource.id}` : '登记外协厂 / 数量 / 预计回厂日',
      },
      {
        key: 'outsource_in',
        label: '外协回厂验收',
        enabled: Boolean(openOutsource),
        hint: openOutsource
          ? `外协单 #${openOutsource.id}（发出 ${num(openOutsource.quantity)}）`
          : '当前没有在途外协单',
      },
      {
        key: 'inbound',
        label: '完工入库 / 结单',
        // 不再要求「全部工序完成 + 首件合格」才能点：车间存在分批来料、插单、事后补账，
        // 未完成项只作为确认提示（确认后可结单），这里只要还有可入库数量就允许进入表单
        enabled: inboundCap > 0,
        hint:
          inboundCap <= 0
            ? '暂无可入库数量（先报工或确认账面数量）'
            : !allProcessDone
              ? `还有 ${processList.length - doneCount} 道工序未完成，可确认后先行入库/结单`
              : firstStatus !== 'passed' && processList.length > 0
                ? '首件未确认，可确认后直接入库/结单'
                : `最多还可入库 ${inboundCap} 件，也可直接结单`,
      },
    ]

    return {
      trace: {
        code: trace.code,
        seq: trace.seq,
        status: trace.status,
        stage: trace.stage,
        poNo: trace.po_no,
        itemNo: trace.item_no,
        itemName: trace.item_name,
        quantity: num(trace.quantity),
        deliveryDate: trace.delivery_date,
        printedCount: num(trace.printed_count),
        createdAt: (trace as any).created_at,
        firstArticleStatus: (trace as any).first_article_status || 'none',
        firstArticleAt: (trace as any).first_article_at || null,
        firstArticleBy: (trace as any).first_article_by || null,
        firstArticleNote: (trace as any).first_article_note || null,
        qualifiedQuantity: traceOk,
        defectiveQuantity: traceNg,
        stockedQuantity: stockedQty,
        currentProcess: (trace as any).current_process || null,
        holdNote: (trace as any).hold_note || null,
        lastActionAt: (trace as any).last_action_at || null,
      },
      order: {
        id: order.id,
        orderNo: order.order_no,
        customerName: order.customer_name,
        productName: order.product_name,
        partNumber: order.part_number,
        status: order.status,
        materialStatus: order.material_status,
        completedQuantity: num(order.completed_quantity),
        trackingNo: order.tracking_no,
        materialArrivedAt: order.arrival_date,
        priority: order.priority,
        quantity: num(order.quantity),
        orderDate: order.order_date || order.arrival_date || null,
        deliveryDate: order.delivery_date || order.deadline || null,
        totalAmount: num(order.total_amount),
      },
      item: item
        ? {
            id: item.id,
            itemNo: item.item_no,
            drawingNo: item.drawing_no,
            material: item.material,
            materialColor: item.material_color,
            surfaceTreatment: item.surface_treatment,
            quantity: num(item.quantity),
            unitPrice: num(item.unit_price),
            totalPrice: num(item.total_price),
            status: item.status,
            progress: num(item.progress),
            remark: item.remark_requirement,
            thumbnail: item.thumbnail_data || null,
          }
        : null,
      processes: processList.map((p) => ({
        id: p.id,
        name: p.process_name,
        sequence: p.sequence,
        status: p.status,
        outputQuantity: num(p.output_quantity),
        exceptionQuantity: num(p.exception_quantity),
        operatorName: p.operator_name,
        machineName: p.machine_name || null,
        startTime: p.start_time,
        endTime: p.end_time,
        plannedStartTime: p.planned_start_time || null,
        plannedEndTime: p.planned_end_time || null,
        scheduledBy: p.scheduled_by || null,
      })),
      metrics: {
        totalQuantity: totalQty,
        reportedOk: traceOk,
        reportedNg: traceNg,
        shippedQty,
        stockedQty,
        qualifiedQty: traceOk,
        defectiveQty: traceNg,
        remainingToStock: Math.max(0, totalQty - stockedQty),
        inboundCap,
        doneProcessCount: doneCount,
        processCount: processList.length,
        progressPercent,
        currentProcess: currentProcess ? currentProcess.process_name : processList.length > 0 ? '全部工序已完成' : '尚未排工序',
      },
      shipments: shipmentList.map((s) => ({
        shipmentNo: s.shipment_no,
        quantity: num(s.quantity),
        date: s.shipment_date,
        status: s.status,
      })),
      logs: (logs || []).map((l: any) => ({
        action: l.action,
        summary: l.summary,
        operatorName: l.operator_name,
        createdAt: l.created_at,
        source: l.source,
      })),
      statusLogs: (statusLogs || []).map((l: any) => ({
        fromStatus: l.from_status,
        toStatus: l.to_status,
        operator: l.operator,
        note: l.note,
        createdAt: l.created_at,
      })),
      actions,
      outsources: ((outsourceRows || []) as any[]).map((row) => ({
        id: row.id,
        supplierId: row.supplier_id,
        status: row.status,
        quantity: num(row.quantity),
        sentDate: row.sent_date,
        returnedDate: row.returned_date,
        qualifiedBy: row.qualified_by,
        remark: row.remark,
      })),
      flowEvents: ((flowEvents || []) as any[]).map((row) => ({
        action: row.action,
        actionLabel: row.action_label,
        quantityOk: num(row.quantity_ok),
        quantityNg: num(row.quantity_ng),
        reasonCode: row.reason_code,
        reasonNote: row.reason_note,
        operatorName: row.operator_name,
        createdAt: row.created_at,
        payload: row.payload,
      })),
      qrDataUrl: await this.buildQr(trace.code),
    }
  }

  /** 标签数据（单张码 / 整张 PO / 指定订单） */
  /** 批量按订单取追踪码摘要（小程序列表用，避免逐单请求） */
  async getCodesByOrderIds(orderIds: number[]) {
    const ids = (orderIds || []).map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0);
    if (!ids.length) return { code: 200, msg: 'success', data: {} };

    const { data, error } = await this.client
      .from('trace_codes')
      .select('*')
      .in('order_id', ids);

    if (error) throw new Error(error.message);

    const map: Record<string, any> = {};
    for (const row of (data || []) as any[]) {
      const key = String(row.order_id);
      if (map[key]) continue;
      map[key] = {
        code: row.code,
        seq: num(row.seq),
        status: row.status,
        stage: row.stage,
        quantity: num(row.quantity),
        itemNo: row.item_no,
        itemName: row.item_name,
        deliveryDate: row.delivery_date,
        qualifiedQuantity: num(row.qualified_quantity),
        defectiveQuantity: num(row.defective_quantity),
        stockedQuantity: num(row.stocked_quantity),
        firstArticleStatus: row.first_article_status || 'none',
        currentProcess: row.current_process || null,
      };
    }

    return { code: 200, msg: 'success', data: map };
  }

  async getLabels(params: { code?: string; poNo?: string; orderIds?: number[] }): Promise<any[]> {
    let rows: TraceRow[] = []

    if (params.code) {
      const { data } = await this.client.from('trace_codes').select('*').ilike('code', String(params.code).trim())
      rows = (data || []) as TraceRow[]
    } else if (params.poNo) {
      rows = await this.ensureForPo(params.poNo)
    } else if (params.orderIds && params.orderIds.length > 0) {
      rows = await this.ensureForOrders(params.orderIds)
    }

    const labels: any[] = []
    for (const row of rows) {
      const { data: order } = await this.client
        .from('orders')
        .select('order_no, customer_name, product_name, part_number, quantity, delivery_date, deadline')
        .eq('id', row.order_id)
        .maybeSingle()
      labels.push({
        code: row.code,
        poNo: row.po_no,
        orderNo: row.order_no || order?.order_no || '',
        customerName: order?.customer_name || '',
        itemNo: row.item_no || order?.part_number || '',
        itemName: row.item_name || order?.product_name || '',
        quantity: num(row.quantity ?? order?.quantity),
        deliveryDate: row.delivery_date || order?.delivery_date || order?.deadline || null,
        qrDataUrl: await this.buildQr(row.code, 240),
      })
    }
    return labels
  }

  /** 记录打印次数（可选，用于统计标签是否已贴） */
  async markPrinted(codes: string[]): Promise<number> {
    const list = (codes || []).filter(Boolean)
    if (list.length === 0) return 0
    const { data: rows } = await this.client.from('trace_codes').select('id, printed_count').in('code', list)
    let updated = 0
    for (const row of (rows || []) as any[]) {
      const { error } = await this.client
        .from('trace_codes')
        .update({ printed_count: num(row.printed_count) + 1, printed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', row.id)
      if (!error) updated += 1
    }
    return updated
  }
}
