import { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatBeijingDate } from '@/utils/date'
import { buildFlowSteps, STATUS_LABELS } from './order-flow-helpers'
import type { Order, TraceSummary } from './types'

type ActionKey = 'arrival' | 'first_article' | 'report' | 'outsource_out' | 'outsource_in' | 'inbound'

interface TraceAction {
  key: ActionKey
  label: string
  enabled: boolean
  hint: string
}

interface TraceCardData {
  trace: {
    code: string
    status?: string | null
    stage?: string | null
    poNo?: string | null
    itemNo?: string | null
    itemName?: string | null
    quantity?: number
    deliveryDate?: string | null
    firstArticleStatus?: string | null
    qualifiedQuantity?: number
    defectiveQuantity?: number
    stockedQuantity?: number
    currentProcess?: string | null
    holdNote?: string | null
  }
  order: {
    id: number
    orderNo: string
    customerName?: string
    partNumber?: string | null
    productName?: string | null
    status: string
    materialStatus?: string | null
    completedQuantity?: number
    quantity?: number
    deliveryDate?: string | null
    priority?: number
  }
  metrics: {
    totalQuantity: number
    qualifiedQty: number
    defectiveQty: number
    stockedQty: number
    inboundCap: number
    progressPercent: number
    currentProcess: string
  }
  processes: Array<{
    id: number
    name: string
    sequence?: number
    status: string
    outputQuantity?: number
    plannedStartTime?: string | null
    plannedEndTime?: string | null
    scheduledBy?: string | null
  }>
  outsources: Array<{ id: number; status: string; quantity: number; sentDate?: string | null; qualifiedBy?: string | null }>
  actions: TraceAction[]
  flowEvents: Array<{ action: string; actionLabel?: string; quantityOk?: number; quantityNg?: number; reasonNote?: string; operatorName?: string; createdAt?: string }>
}

interface TraceActionSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 追踪码（优先） */
  code?: string | null
  /** 追踪码缺失时，用订单号定位 */
  keyword?: string | null
  onDone?: () => void
}

const ENDPOINTS: Record<ActionKey, string> = {
  arrival: 'arrival',
  first_article: 'first-article',
  report: 'report',
  outsource_out: 'outsource-out',
  outsource_in: 'outsource-in',
  inbound: 'inbound',
}

const DEFECT_REASONS = ['尺寸超差', '外观划伤', '材料缺陷', '刀具磨损', '装夹偏移', '其他']

const PROCESS_STATUS_LABELS: Record<string, string> = {
  pending: '待开工',
  producing: '进行中',
  paused: '已暂停',
  completed: '已完成',
  exception: '异常',
}

export function TraceActionSheet({ open, onOpenChange, code, keyword, onDone }: TraceActionSheetProps) {
  const [loading, setLoading] = useState(false)
  const [card, setCard] = useState<TraceCardData | null>(null)
  const [resolvedCode, setResolvedCode] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [activeKey, setActiveKey] = useState<ActionKey | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState<Record<string, string>>({})

  const setField = (key: string, value: string) => setForm((prev) => ({ ...prev, [key]: value }))

  const loadCard = useCallback(async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      let targetCode = code || null
      if (!targetCode && keyword) {
        const searchRes = await Network.request({ url: '/api/trace/search', method: 'GET', data: { keyword } })
        const rows = searchRes.data?.data?.codes
        targetCode = Array.isArray(rows) && rows.length > 0 ? String(rows[0].code) : null
      }
      if (!targetCode) {
        setCard(null)
        setErrorMsg('这个订单还没有追踪码，请先在网页端生成或点「补生成」。')
        return
      }
      const res = await Network.request({ url: '/api/trace/card', method: 'GET', data: { code: targetCode } })
      const body = res.data || {}
      if (body.code === 200 && body.data) {
        setCard(body.data as TraceCardData)
        setResolvedCode(targetCode)
        setForm({
          quantity: String(body.data.metrics?.inboundCap ?? ''),
          processId: String(body.data.processes?.find((p: any) => p.status !== 'completed')?.id ?? ''),
        })
      } else {
        setCard(null)
        setErrorMsg(body.msg || '追踪码不存在')
      }
    } catch (err: any) {
      setCard(null)
      setErrorMsg(err?.message || '加载追踪卡失败')
    } finally {
      setLoading(false)
    }
  }, [code, keyword])

  useEffect(() => {
    if (!open) {
      setActiveKey(null)
      return
    }
    loadCard()
  }, [open, loadCard])

  const pseudoOrder: Order | null = useMemo(() => {
    if (!card) return null
    return {
      id: card.order.id,
      order_no: card.order.orderNo,
      customer_name: card.order.customerName || '',
      product_name: card.order.productName || '',
      part_number: card.order.partNumber || '',
      quantity: Number(card.order.quantity ?? card.metrics.totalQuantity ?? 0),
      priority: Number(card.order.priority ?? 3),
      status: card.order.status,
      material_status: (card.order.materialStatus || 'pending_arrival') as Order['material_status'],
      completed_quantity: Number(card.order.completedQuantity ?? 0),
      created_at: '',
      updated_at: '',
    }
  }, [card])

  const pseudoTrace: TraceSummary | null = useMemo(() => {
    if (!card) return null
    return {
      code: card.trace.code,
      status: card.trace.status,
      stage: card.trace.stage,
      quantity: Number(card.trace.quantity ?? 0),
      qualifiedQuantity: Number(card.metrics.qualifiedQty ?? 0),
      defectiveQuantity: Number(card.metrics.defectiveQty ?? 0),
      stockedQuantity: Number(card.metrics.stockedQty ?? 0),
      firstArticleStatus: card.trace.firstArticleStatus,
      currentProcess: card.trace.currentProcess,
    }
  }, [card])

  const steps = pseudoOrder ? buildFlowSteps(pseudoOrder, pseudoTrace) : []

  /** 真正发请求（供 submit 与「确认结单」复用） */
  const sendAction = async (payload: Record<string, unknown>) => {
    const res = await Network.request({
      url: `/api/trace/actions/${ENDPOINTS[activeKey as ActionKey]}`,
      method: 'POST',
      data: payload,
    })
    return res.data || {}
  }

  const submit = async () => {
    if (!card || !activeKey) return
    const operator = Taro.getStorageSync('userInfo')?.id
    const base = { code: resolvedCode || card.trace.code, operator_id: operator }

    let payload: Record<string, unknown> = { ...base }
    if (activeKey === 'first_article') {
      const result = form.result || 'pass'
      if (result === 'fail' && !String(form.note || '').trim()) {
        Taro.showToast({ title: '首件异常请填写原因', icon: 'none' })
        return
      }
      payload = { ...base, result, quantity: Number(form.quantity) || 0, note: form.note || '' }
    } else if (activeKey === 'report') {
      const qualified = Number(form.qualified) || 0
      const defective = Number(form.defective) || 0
      if (qualified <= 0 && defective <= 0) {
        Taro.showToast({ title: '请填写合格数或不良数', icon: 'none' })
        return
      }
      if (defective > 0 && !form.defectReason) {
        Taro.showToast({ title: '有不良品请选择不良原因', icon: 'none' })
        return
      }
      payload = {
        ...base,
        processId: Number(form.processId) || undefined,
        qualified,
        defective,
        defectReason: form.defectReason || '',
        setupNote: form.setupNote || '',
        machineName: form.machineName || '',
      }
    } else if (activeKey === 'outsource_out') {
      if (!String(form.supplierName || '').trim()) {
        Taro.showToast({ title: '请填写外协厂名称', icon: 'none' })
        return
      }
      if ((Number(form.quantity) || 0) <= 0) {
        Taro.showToast({ title: '请填写发出数量', icon: 'none' })
        return
      }
      payload = {
        ...base,
        supplierName: form.supplierName.trim(),
        quantity: Number(form.quantity),
        expectedReturnDate: form.expectedReturnDate || undefined,
        processName: form.processName || undefined,
        note: form.note || '',
      }
    } else if (activeKey === 'outsource_in') {
      const qualified = Number(form.qualified) || 0
      const defective = Number(form.defective) || 0
      if (qualified <= 0 && defective <= 0) {
        Taro.showToast({ title: '请填写回厂合格数/不良数', icon: 'none' })
        return
      }
      const openOutsource = card.outsources.find((row) => ['sent', 'pending'].includes(String(row.status)))
      payload = {
        ...base,
        outsourceOrderId: openOutsource?.id,
        qualified,
        defective,
        note: form.note || '',
      }
    } else if (activeKey === 'inbound') {
      const quantity = Number(form.quantity) || 0
      const closeOrder = form.closeOrder === '1'
      const stockedQty = Number(card.metrics.stockedQty) || 0
      if (quantity <= 0 && !(closeOrder && stockedQty > 0)) {
        Taro.showToast({ title: '请填写入库数量', icon: 'none' })
        return
      }
      if (quantity > card.metrics.inboundCap) {
        Taro.showToast({ title: `最多可入库 ${card.metrics.inboundCap} 件`, icon: 'none' })
        return
      }
      payload = { ...base, quantity, note: form.note || '', closeOrder }
    }

    setSubmitting(true)
    try {
      let body = await sendAction(payload)

      // 软拦截：工序未完成 / 首件未确认 / 外协未闭环 / 差额结单 → 让用户确认后继续
      if (body?.code === 409 && body?.data?.needConfirm) {
        const blockers: string[] = body.data.blockers || []
        if (!String((payload as any).note || '').trim()) {
          Taro.showToast({ title: '请在备注里填写结单原因后再确认', icon: 'none' })
          return
        }
        const confirmed = await Taro.showModal({
          title: '按当前情况继续？',
          content: `${blockers.join('\n')}\n\n确认后将继续入库/结单，并写入操作日志。`,
          confirmText: '确认继续',
          cancelText: '再核对一下',
        })
        if (!confirmed.confirm) return
        body = await sendAction({ ...payload, force: true })
      }

      if (body?.code === 200) {
        Taro.showToast({ title: body.msg || '操作成功', icon: 'success' })
        setActiveKey(null)
        await loadCard()
        onDone?.()
      } else {
        Taro.showToast({ title: body?.msg || '操作失败', icon: 'none' })
      }
    } catch (err: any) {
      Taro.showToast({ title: err?.message || '操作失败', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const renderForm = () => {
    if (!activeKey) return null
    const label = card?.actions.find((a) => a.key === activeKey)?.label || '操作'

    if (activeKey === 'arrival') {
      return (
        <View className="flex flex-col gap-2">
          <Text className="block text-xs text-muted-foreground">确认物料已经到位，系统会解除待料预警并放开首件/加工。</Text>
          <Button className="h-10" disabled={submitting} onClick={() => submit()}>
            <Text className="text-sm text-white">{submitting ? '提交中...' : '确认到料'}</Text>
          </Button>
        </View>
      )
    }

    if (activeKey === 'first_article') {
      return (
        <View className="flex flex-col gap-2">
          <View className="flex items-center gap-2">
            {[
              { key: 'pass', label: '合格放行', color: '#16A37B' },
              { key: 'fail', label: '异常挂起', color: '#EF4444' },
            ].map((item) => {
              const active = (form.result || 'pass') === item.key
              return (
                <Button
                  key={item.key}
                  size="sm"
                  variant={active ? 'default' : 'outline'}
                  className="flex-1 h-9"
                  onClick={() => setField('result', item.key)}
                >
                  <Text className="text-sm" style={{ color: active ? '#fff' : item.color }}>{item.label}</Text>
                </Button>
              )
            })}
          </View>
          <Input className="w-full" type="number" value={form.quantity || ''} placeholder="首件数量（可选）" onInput={(e) => setField('quantity', e.detail.value)} />
          <Textarea className="w-full" value={form.note || ''} maxlength={200} placeholder="首件情况说明（异常时必填）" onInput={(e) => setField('note', e.detail.value)} />
          <Button className="h-10" disabled={submitting} onClick={() => submit()}>
            <Text className="text-sm text-white">{submitting ? '提交中...' : `提交${label}`}</Text>
          </Button>
        </View>
      )
    }

    if (activeKey === 'report') {
      const pendingProcesses = (card?.processes || []).filter((p) => p.status !== 'completed')
      return (
        <View className="flex flex-col gap-2">
          {pendingProcesses.length > 0 ? (
            <ScrollView scrollX>
              <View className="flex items-center gap-2">
                {pendingProcesses.map((process) => {
                  const active = String(form.processId || '') === String(process.id)
                  return (
                    <Button
                      key={process.id}
                      size="sm"
                      variant={active ? 'default' : 'outline'}
                      className="h-8 px-2"
                      onClick={() => setField('processId', String(process.id))}
                    >
                      <Text className="text-xs" style={{ color: active ? '#fff' : '#4B5563' }}>
                        {process.name}
                      </Text>
                    </Button>
                  )
                })}
              </View>
            </ScrollView>
          ) : null}
          <View className="flex items-center gap-2">
            <Input className="flex-1" type="number" value={form.qualified || ''} placeholder="合格数" onInput={(e) => setField('qualified', e.detail.value)} />
            <Input className="flex-1" type="number" value={form.defective || ''} placeholder="不良数" onInput={(e) => setField('defective', e.detail.value)} />
          </View>
          {Number(form.defective) > 0 ? (
            <ScrollView scrollX>
              <View className="flex items-center gap-2">
                {DEFECT_REASONS.map((reason) => {
                  const active = form.defectReason === reason
                  return (
                    <Button
                      key={reason}
                      size="sm"
                      variant={active ? 'default' : 'outline'}
                      className="h-8 px-2"
                      onClick={() => setField('defectReason', reason)}
                    >
                      <Text className="text-xs" style={{ color: active ? '#fff' : '#4B5563' }}>{reason}</Text>
                    </Button>
                  )
                })}
              </View>
            </ScrollView>
          ) : null}
          <Input className="w-full" value={form.machineName || ''} placeholder="机台（可选，如 CNC-03）" onInput={(e) => setField('machineName', e.detail.value)} />
          <Textarea className="w-full" value={form.setupNote || ''} maxlength={200} placeholder="装夹 / 加工说明（可选）" onInput={(e) => setField('setupNote', e.detail.value)} />
          <Button className="h-10" disabled={submitting} onClick={() => submit()}>
            <Text className="text-sm text-white">{submitting ? '提交中...' : '提交报工'}</Text>
          </Button>
        </View>
      )
    }

    if (activeKey === 'outsource_out') {
      return (
        <View className="flex flex-col gap-2">
          <Input className="w-full" value={form.supplierName || ''} placeholder="外协厂名称（必填）" onInput={(e) => setField('supplierName', e.detail.value)} />
          <View className="flex items-center gap-2">
            <Input className="flex-1" type="number" value={form.quantity || ''} placeholder="发出数量" onInput={(e) => setField('quantity', e.detail.value)} />
            <Input className="flex-1" value={form.expectedReturnDate || ''} placeholder="预计回厂日 YYYY-MM-DD" onInput={(e) => setField('expectedReturnDate', e.detail.value)} />
          </View>
          <Input className="w-full" value={form.processName || ''} placeholder="外协工序（可选，如 阳极氧化）" onInput={(e) => setField('processName', e.detail.value)} />
          <Textarea className="w-full" value={form.note || ''} maxlength={200} placeholder="备注（可选）" onInput={(e) => setField('note', e.detail.value)} />
          <Button className="h-10" disabled={submitting} onClick={() => submit()}>
            <Text className="text-sm text-white">{submitting ? '提交中...' : '确认发出'}</Text>
          </Button>
        </View>
      )
    }

    if (activeKey === 'outsource_in') {
      return (
        <View className="flex flex-col gap-2">
          <View className="flex items-center gap-2">
            <Input className="flex-1" type="number" value={form.qualified || ''} placeholder="合格回厂数" onInput={(e) => setField('qualified', e.detail.value)} />
            <Input className="flex-1" type="number" value={form.defective || ''} placeholder="不良数" onInput={(e) => setField('defective', e.detail.value)} />
          </View>
          <Textarea className="w-full" value={form.note || ''} maxlength={200} placeholder="验收说明（可选）" onInput={(e) => setField('note', e.detail.value)} />
          <Button className="h-10" disabled={submitting} onClick={() => submit()}>
            <Text className="text-sm text-white">{submitting ? '提交中...' : '确认回厂验收'}</Text>
          </Button>
        </View>
      )
    }

    const pendingCount = (card?.processes || []).filter((p) => p.status !== 'completed').length
    const closeMode = form.closeOrder === '1'

    return (
      <View className="flex flex-col gap-2">
        <Text className="block text-xs text-muted-foreground">
          最多还可入库 {card?.metrics.inboundCap ?? 0} 件；已入库 {card?.metrics.stockedQty ?? 0} 件
        </Text>
        {pendingCount > 0 ? (
          <Text className="block text-xs" style={{ color: '#B45309' }}>
            还有 {pendingCount} 道工序未完成：可以继续做工序，也可以直接「入库并结单」，系统会记录确认项。
          </Text>
        ) : null}
        <View className="flex items-center gap-2">
          {[
            { key: '0', label: '仅入库（不结单）' },
            { key: '1', label: '入库并结单' },
          ].map((item) => {
            const active = (form.closeOrder || '0') === item.key
            return (
              <Button
                key={item.key}
                size="sm"
                variant={active ? 'default' : 'outline'}
                className="flex-1 h-8"
                onClick={() => setField('closeOrder', item.key)}
              >
                <Text className="text-xs" style={{ color: active ? '#fff' : '#4B5563' }}>
                  {item.label}
                </Text>
              </Button>
            )
          })}
        </View>
        <Input className="w-full" type="number" value={form.quantity || ''} placeholder="合格入库数量（结单时填实际数量）" onInput={(e) => setField('quantity', e.detail.value)} />
        <Textarea
          className="w-full"
          value={form.note || ''}
          maxlength={200}
          placeholder={closeMode ? '结单原因/备注（结单或越过未完工序时必填）' : '入库备注（可选）'}
          onInput={(e) => setField('note', e.detail.value)}
        />
        <Button className="h-10" disabled={submitting} onClick={() => submit()}>
          <Text className="text-sm text-white">{submitting ? '提交中...' : closeMode ? '确认入库并结单' : '确认入库'}</Text>
        </Button>
      </View>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full">
        <DialogHeader>
          <DialogTitle>{card ? card.order.orderNo : '追踪卡'}</DialogTitle>
          <DialogDescription>
            {card ? `${card.trace.code} · ${card.order.partNumber || '无料号'}` : '正在加载该订单的追踪信息'}
          </DialogDescription>
        </DialogHeader>

        <ScrollView scrollY style={{ maxHeight: '60vh' }}>
          {loading ? (
            <View className="py-8 flex items-center justify-center">
              <Text className="text-sm text-muted-foreground">加载中...</Text>
            </View>
          ) : !card ? (
            <View className="py-8 flex flex-col items-center gap-2">
              <Text className="block text-sm text-muted-foreground text-center">{errorMsg || '暂无追踪信息'}</Text>
              <Button size="sm" variant="outline" onClick={loadCard}>
                <Text className="text-sm">重新加载</Text>
              </Button>
            </View>
          ) : (
            <View className="flex flex-col gap-3">
              {/* 状态 + 阶段 */}
              <View className="flex items-center gap-2 flex-wrap">
                <View className="px-2 py-1 rounded-md" style={{ backgroundColor: 'rgba(47,107,255,0.10)' }}>
                  <Text className="block text-xs" style={{ color: '#2F6BFF' }}>
                    {STATUS_LABELS[card.order.status] || card.order.status}
                  </Text>
                </View>
                <Text className="block text-xs" style={{ color: '#637089' }}>
                  {card.trace.stage || '-'}
                </Text>
                {card.trace.currentProcess ? (
                  <Text className="block text-xs" style={{ color: '#8B5CF6' }}>
                    当前工序：{card.trace.currentProcess}
                  </Text>
                ) : null}
              </View>

              {/* 进程条 */}
              <View className="flex items-center">
                {steps.map((step, index) => {
                  const color = step.state === 'done' ? '#16A37B' : step.state === 'active' ? '#2F6BFF' : '#CBD5E1'
                  return (
                    <View key={step.key} className="flex items-center" style={{ flex: index === steps.length - 1 ? '0 0 auto' : '1 1 0' }}>
                      <View className="flex flex-col items-center">
                        <View
                          style={{
                            width: '9px',
                            height: '9px',
                            borderRadius: '999px',
                            backgroundColor: step.state === 'todo' ? '#fff' : color,
                            border: `1px solid ${color}`,
                          }}
                        />
                        <Text className="block mt-1" style={{ color, fontSize: '11px', whiteSpace: 'nowrap' }}>
                          {step.label}
                        </Text>
                      </View>
                      {index < steps.length - 1 ? (
                        <View style={{ flex: 1, height: '1px', backgroundColor: step.state === 'done' ? '#16A37B' : '#E2E8F0', marginBottom: '16px', marginLeft: '2px', marginRight: '2px' }} />
                      ) : null}
                    </View>
                  )
                })}
              </View>

              {/* 数量指标 */}
              <View className="flex items-center gap-2">
                {[
                  { label: '需求', value: card.metrics.totalQuantity, color: '#152033' },
                  { label: '累计合格', value: card.metrics.qualifiedQty, color: '#16A37B' },
                  { label: '不良', value: card.metrics.defectiveQty, color: '#EF4444' },
                  { label: '已入库', value: card.metrics.stockedQty, color: '#2F6BFF' },
                ].map((item) => (
                  <View key={item.label} className="flex-1 items-center py-2 rounded-lg bg-surface-container">
                    <Text className="block text-center text-sm font-semibold" style={{ color: item.color }}>{item.value}</Text>
                    <Text className="block text-center text-xs" style={{ color: '#637089' }}>{item.label}</Text>
                  </View>
                ))}
              </View>
              <Progress value={card.metrics.progressPercent} />

              {/* 工序 */}
              {card.processes.length > 0 ? (
                <View className="flex flex-col gap-1">
                  <Text className="block text-xs font-semibold text-foreground">工序进度</Text>
                  {card.processes.map((process) => (
                    <View key={process.id} className="flex flex-col">
                      <View className="flex items-center justify-between">
                        <Text className="block text-xs" style={{ color: '#4B5563' }}>
                          {process.sequence ?? ''}{process.sequence ? '. ' : ''}{process.name}
                        </Text>
                        <Text className="block text-xs" style={{ color: process.status === 'completed' ? '#16A37B' : process.status === 'producing' ? '#8B5CF6' : '#94A3B8' }}>
                          {PROCESS_STATUS_LABELS[process.status] || process.status}
                          {process.outputQuantity ? ` · ${process.outputQuantity}` : ''}
                        </Text>
                      </View>
                      {process.plannedStartTime || process.plannedEndTime ? (
                        <Text className="block text-xs" style={{ color: '#8C97AB' }}>
                          计划 {formatBeijingDate(process.plannedStartTime)} ~ {formatBeijingDate(process.plannedEndTime)}
                        </Text>
                      ) : (
                        <Text className="block text-xs" style={{ color: '#C7CEDA' }}>
                          未排程（可在排程页指派机台与计划时间）
                        </Text>
                      )}
                    </View>
                  ))}
                </View>
              ) : null}

              {/* 外协在途 */}
              {card.outsources.some((o) => ['sent', 'pending'].includes(String(o.status))) ? (
                <View className="rounded-lg px-3 py-2" style={{ backgroundColor: 'rgba(245,158,11,0.10)' }}>
                  {card.outsources.filter((o) => ['sent', 'pending'].includes(String(o.status))).map((o) => (
                    <Text key={o.id} className="block text-xs" style={{ color: '#B45309' }}>
                      外协 #{o.id} 在途 · 发出 {o.quantity} 件{o.sentDate ? ` · ${formatBeijingDate(o.sentDate)}` : ''}
                    </Text>
                  ))}
                </View>
              ) : null}

              {/* 快捷动作 */}
              <View className="flex flex-col gap-2">
                <Text className="block text-xs font-semibold text-foreground">可做的下一步</Text>
                {card.actions.map((action) => {
                  const active = activeKey === action.key
                  return (
                    <View
                      key={action.key}
                      className="rounded-lg px-3 py-2 border"
                      style={{
                        borderColor: active ? '#2F6BFF' : 'var(--border)',
                        backgroundColor: action.enabled ? '#fff' : 'rgba(148,163,184,0.08)',
                      }}
                      onClick={() => {
                        if (!action.enabled) {
                          Taro.showToast({ title: action.hint || '当前不可操作', icon: 'none' })
                          return
                        }
                        setActiveKey(active ? null : action.key)
                        if (action.key === 'inbound' && !form.quantity) setField('quantity', String(card.metrics.inboundCap))
                      }}
                    >
                      <View className="flex items-center justify-between">
                        <Text className="block text-sm" style={{ color: action.enabled ? '#152033' : '#94A3B8', fontWeight: 500 }}>
                          {action.label}
                        </Text>
                        <Text className="block text-xs" style={{ color: active ? '#2F6BFF' : '#94A3B8' }}>
                          {action.enabled ? (active ? '收起' : '去操作') : '不可用'}
                        </Text>
                      </View>
                      <Text className="block text-xs mt-1" style={{ color: '#637089' }}>{action.hint}</Text>
                    </View>
                  )
                })}
              </View>

              {/* 动作表单 */}
              {activeKey ? (
                <View className="rounded-lg border border-border p-3 flex flex-col gap-2">
                  <Text className="block text-sm font-semibold text-foreground">
                    {card.actions.find((a) => a.key === activeKey)?.label}
                  </Text>
                  {renderForm()}
                </View>
              ) : null}

              {/* 最近流转留痕 */}
              {card.flowEvents.length > 0 ? (
                <View className="flex flex-col gap-1">
                  <Text className="block text-xs font-semibold text-foreground">最近流转</Text>
                  {card.flowEvents.slice(0, 6).map((event, index) => (
                    <View key={`${event.action}-${index}`} className="flex items-center justify-between">
                      <Text className="block text-xs" style={{ color: '#4B5563' }}>
                        {event.actionLabel || event.action}
                        {event.quantityOk ? ` · 合格 ${event.quantityOk}` : ''}
                        {event.quantityNg ? ` · 不良 ${event.quantityNg}` : ''}
                      </Text>
                      <Text className="block text-xs" style={{ color: '#94A3B8' }}>
                        {event.operatorName || '-'} {formatBeijingDate(event.createdAt).slice(5)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>
      </DialogContent>
    </Dialog>
  )
}
