import { WebLayout } from '@/web/layout'
import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { TraceCard } from '@/web/trace-card'
import { MaterialReconcileDialog, type MaterialReconcilePayload } from '@/components/orders/material-reconcile-dialog'
import type { Order } from '@/components/orders/types'
import { getSessionUser } from '@/utils/session'
import {
  RefreshCw,
  QrCode,
  ClipboardCheck,
  CalendarClock,
  UserRound,
  Package,
  Workflow,
  TriangleAlert,
} from 'lucide-react-taro'

/** 全流程阶段顺序（与后端 PIPELINE_STAGES 对齐） */
const STAGE_ORDER = ['pending_claim', 'material', 'first_article', 'producing', 'stocking', 'shipping', 'done']

const STAGE_META: Record<string, { label: string; hint: string; text: string; bg: string; border: string }> = {
  pending_claim: { label: '待接取', hint: '还没人接单', text: '#B45309', bg: '#FEF3C7', border: '#FCD34D' },
  material: { label: '待料/待对账', hint: '等来料或等对账', text: '#0F766E', bg: '#CCFBF1', border: '#5EEAD4' },
  first_article: { label: '待首件', hint: '等首件检验', text: '#6D28D9', bg: '#EDE9FE', border: '#C4B5FD' },
  producing: { label: '加工中', hint: '工序已在加工', text: '#2F6BFF', bg: '#E8F0FF', border: '#93C5FD' },
  stocking: { label: '待入库', hint: '加工完等入库', text: '#C2410C', bg: '#FFEDD5', border: '#FDBA74' },
  shipping: { label: '待发货', hint: '入库完成等发货', text: '#0369A1', bg: '#E0F2FE', border: '#7DD3FC' },
  done: { label: '已完结', hint: '这单已结束', text: '#16A37B', bg: '#E6F7F1', border: '#6EE7B7' },
}

interface PipelineClaimer {
  id: number | null
  name: string
  claimed_at: string | null
}

interface PipelineOrder {
  id: number
  order_no: string
  customer_name: string
  product_name?: string | null
  part_number?: string | null
  quantity: number
  completed_quantity: number
  priority: number
  status: string
  status_label: string
  deadline?: string | null
  delivery_date?: string | null
  tracking_no?: string | null
  trace_code?: string | null
  trace_status?: string | null
  claimed_by_name?: string | null
  claimers: PipelineClaimer[]
  claimer_count: number
  material_status?: string | null
  material_arrived: boolean
  material_reconciled: boolean
  material_reconciled_at?: string | null
  material_reconciled_by?: string | null
  material_expected_quantity?: number | null
  material_received_quantity?: number | null
  material_diff_quantity?: number | null
  material_reconcile_note?: string | null
  first_article_status?: string | null
  first_article_passed: boolean
  process_total: number
  process_done: number
  process_started: number
  current_process?: string | null
  current_process_status?: string | null
  qualified_quantity: number
  stocked_quantity: number
  outsourced: boolean
  days_to_delivery: number | null
  delivery_alert: 'overdue' | 'urgent' | 'soon' | 'normal' | 'none'
  stage: string
  stage_label: string
  progress_percent: number
  ship_date?: string | null
}

interface PipelineData {
  pipeline: Record<string, PipelineOrder[]>
  stats: { status: string; label: string; count: number; hint?: string }[]
  total: number
  summary?: {
    total: number
    pendingClaim: number
    needMaterial: number
    producing: number
    overdue: number
    unClaimed: number
    unReconciled: number
  }
}

function fmtDay(value?: string | null): string {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const PRIORITY_LABEL: Record<number, string> = { 1: '紧急', 2: '高', 3: '中', 4: '低' }
const PRIORITY_COLOR: Record<number, string> = { 1: '#EF4444', 2: '#F59E0B', 3: '#2F6BFF', 4: '#637089' }

export function WebPipelineContent() {
  const me = getSessionUser()
  const [data, setData] = useState<PipelineData | null>(null)
  const [loading, setLoading] = useState(true)

  const silentRef = useRef(false)

  // 详情弹窗 + 追踪卡 + 来料对账
  const [detail, setDetail] = useState<PipelineOrder | null>(null)
  const [panel, setPanel] = useState<'info' | 'trace'>('info')
  const [reconcileTarget, setReconcileTarget] = useState<PipelineOrder | null>(null)
  const [advancing, setAdvancing] = useState(false)

  useLiveSync(['orders', 'order_processes', 'trace_codes', 'order_claimers'], () => fetchPipeline(), { silentRef })

  useDidShow(() => { fetchPipeline() })

  const fetchPipeline = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/workflow/pipeline', method: 'GET' })
      const payload = res.data?.data || res.data
      console.log('[全流程预览] 响应', payload)
      setData(payload)
      // 详情弹窗打开时同步刷新选中单的数据
      setDetail(prev => {
        if (!prev) return prev
        const all: PipelineOrder[] = STAGE_ORDER.flatMap(k => payload?.pipeline?.[k] || [])
        return all.find(o => o.id === prev.id) || prev
      })
    } catch (err) {
      console.error('[全流程预览] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const openDetail = (order: PipelineOrder) => {
    setDetail(order)
    setPanel('info')
  }

  const closeDetail = () => {
    setDetail(null)
    setPanel('info')
  }

  const goSchedule = () => {
    closeDetail()
    Taro.navigateTo({ url: '/pages/web-schedule/index' })
  }

  const handleReconcile = async (payload: MaterialReconcilePayload): Promise<boolean> => {
    if (!reconcileTarget) return false
    try {
      const res = await Network.request({
        url: `/api/orders/${reconcileTarget.id}/material-reconcile`,
        method: 'POST',
        data: { ...payload, operator_id: me.id },
      })
      console.log('[全流程预览-来料对账] 响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data?.msg || '来料对账完成', icon: 'success' })
        setReconcileTarget(null)
        fetchPipeline()
        return true
      }
      Taro.showToast({ title: res.data?.msg || '对账失败', icon: 'none' })
      return false
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '对账失败', icon: 'none' })
      return false
    }
  }

  const handleAdvance = async (targetStatus: string, label: string) => {
    if (!detail) return
    setAdvancing(true)
    try {
      const res = await Network.request({
        url: `/api/workflow/${detail.id}/advance`,
        method: 'POST',
        data: { target_status: targetStatus, operator_id: me.id, note: `全流程预览：${label}` },
      })
      console.log('[全流程预览-推进状态] 响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: `已${label}`, icon: 'success' })
        fetchPipeline()
      } else {
        Taro.showToast({ title: res.data?.msg || '推进失败', icon: 'none' })
      }
    } catch (error: any) {
      Taro.showToast({ title: error?.data?.msg || error?.message || '推进失败', icon: 'none' })
    } finally {
      setAdvancing(false)
    }
  }

  const materialChip = (order: PipelineOrder) => {
    if (order.material_reconciled) return { text: '已对账到货', color: '#16A37B', bg: '#E6F7F1' }
    if (order.material_arrived) return { text: '已到料·待对账', color: '#B45309', bg: '#FEF3C7' }
    if (order.material_status === 'partial') return { text: '部分到料', color: '#C2410C', bg: '#FFEDD5' }
    return { text: '未到料', color: '#637089', bg: '#F0F3F7' }
  }

  const deliveryChip = (order: PipelineOrder) => {
    if (order.delivery_alert === 'overdue') {
      return { text: `逾期 ${Math.abs(order.days_to_delivery || 0)} 天`, color: '#B91C1C', bg: '#FEE2E2' }
    }
    if (order.delivery_alert === 'urgent') {
      return { text: `剩 ${order.days_to_delivery} 天`, color: '#B45309', bg: '#FEF3C7' }
    }
    if (order.delivery_alert === 'soon') {
      return { text: `剩 ${order.days_to_delivery} 天`, color: '#0369A1', bg: '#E0F2FE' }
    }
    return null
  }

  const renderCard = (order: PipelineOrder) => {
    const colors = STAGE_META[order.stage] || STAGE_META.producing
    const dChip = deliveryChip(order)
    const mChip = materialChip(order)
    const claimerText = order.claimer_count > 0
      ? order.claimers.map(c => c.name).join('、') || order.claimed_by_name || '已接取'
      : '待接取'
    return (
      <View
        key={order.id}
        onClick={() => openDetail(order)}
        style={{
          padding: '10px 12px',
          backgroundColor: '#FFFFFF',
          borderRadius: '8px',
          border: `1px solid ${dChip && order.delivery_alert === 'overdue' ? '#FCA5A5' : '#E6EAF2'}`,
          cursor: 'pointer',
          boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '5px',
        }}
      >
        {/* 订单号 + 优先级 + 交期预警 */}
        <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <Text style={{ fontSize: '12px', fontWeight: 700, color: '#2F6BFF' }}>{order.order_no}</Text>
          <View style={{ display: 'flex', flexDirection: 'row', gap: '4px', alignItems: 'center' }}>
            {dChip ? (
              <View style={{ backgroundColor: dChip.bg, borderRadius: '4px', padding: '0 4px' }}>
                <Text style={{ fontSize: '9px', color: dChip.color, fontWeight: 600 }}>{dChip.text}</Text>
              </View>
            ) : null}
            <View style={{ backgroundColor: '#F0F3F7', borderRadius: '4px', padding: '0 4px' }}>
              <Text style={{ fontSize: '9px', color: PRIORITY_COLOR[order.priority] || '#2F6BFF', fontWeight: 600 }}>
                {PRIORITY_LABEL[order.priority] || '中'}
              </Text>
            </View>
          </View>
        </View>

        {/* 追踪码 + 订单状态 */}
        <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <Text style={{ fontSize: '10px', color: order.trace_code ? '#152033' : '#B45309', fontFamily: 'monospace' }}>
            {order.trace_code || '未生成追踪码'}
          </Text>
          <Text style={{ fontSize: '9px', color: colors.text }}>{order.status_label}{order.outsourced ? '·外协' : ''}</Text>
        </View>

        {/* 客户 / 料号 */}
        <Text style={{ fontSize: '11px', color: '#152033', display: 'block' }}>
          {order.customer_name || '-'}{order.part_number ? ` · ${order.part_number}` : ''}
        </Text>

        {/* 接取名单 + 来料状态 */}
        <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px', flex: 1 }}>
            <UserRound size={10} color={order.claimer_count > 0 ? '#637089' : '#B45309'} />
            <Text style={{ fontSize: '10px', color: order.claimer_count > 0 ? '#637089' : '#B45309' }} numberOfLines={1}>
              {claimerText}
            </Text>
          </View>
          <View style={{ backgroundColor: mChip.bg, borderRadius: '4px', padding: '0 4px' }}>
            <Text style={{ fontSize: '9px', color: mChip.color }}>{mChip.text}</Text>
          </View>
        </View>

        {/* 当前工序 */}
        {order.process_total > 0 ? (
          <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: '10px', color: '#637089' }} numberOfLines={1}>
              当前：{order.current_process || '-'}
            </Text>
            <Text style={{ fontSize: '10px', color: '#637089' }}>
              工序 {order.process_done}/{order.process_total}
            </Text>
          </View>
        ) : (
          <Text style={{ fontSize: '10px', color: '#B45309' }}>还没有工序（去排程）</Text>
        )}

        {/* 进度条 + 数量 */}
        <View style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <Progress value={order.progress_percent} className="h-1" />
          <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: '9px', color: '#637089' }}>合格 {order.qualified_quantity}/{order.quantity}</Text>
            <Text style={{ fontSize: '9px', color: order.stocked_quantity >= order.quantity && order.quantity > 0 ? '#16A37B' : '#637089' }}>
              入库 {order.stocked_quantity}
            </Text>
          </View>
        </View>

        {/* 快捷动作 */}
        <View
          onClick={(e) => { e.stopPropagation() }}
          style={{ display: 'flex', flexDirection: 'row', gap: '4px', marginTop: '2px' }}
        >
          <View
            onClick={() => { setPanel('trace'); openDetail(order) }}
            style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '2px', backgroundColor: '#F6F8FB', borderRadius: '5px', padding: '3px 0', border: '1px solid #E6EAF2' }}
          >
            <QrCode size={9} color="#2F6BFF" />
            <Text style={{ fontSize: '9px', color: '#2F6BFF' }}>追踪卡</Text>
          </View>
          <View
            onClick={() => setReconcileTarget(order)}
            style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '2px', backgroundColor: '#F6F8FB', borderRadius: '5px', padding: '3px 0', border: '1px solid #E6EAF2' }}
          >
            <ClipboardCheck size={9} color="#0F766E" />
            <Text style={{ fontSize: '9px', color: '#0F766E' }}>对账</Text>
          </View>
          <View
            onClick={() => goSchedule()}
            style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '2px', backgroundColor: '#F6F8FB', borderRadius: '5px', padding: '3px 0', border: '1px solid #E6EAF2' }}
          >
            <CalendarClock size={9} color="#C2410C" />
            <Text style={{ fontSize: '9px', color: '#C2410C' }}>排程</Text>
          </View>
        </View>
      </View>
    )
  }

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* 顶部统计 + 刷新 */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <Workflow size={14} color="#2F6BFF" />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>在流程中</Text>
                  <Text style={{ fontSize: '15px', fontWeight: 700, color: '#152033' }}>{data?.total ?? 0}</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <UserRound size={13} color="#B45309" />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>待接取</Text>
                  <Text style={{ fontSize: '14px', fontWeight: 700, color: '#B45309' }}>{data?.summary?.unClaimed ?? 0}</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <Package size={13} color="#0F766E" />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>未对账</Text>
                  <Text style={{ fontSize: '14px', fontWeight: 700, color: '#0F766E' }}>{data?.summary?.unReconciled ?? 0}</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <TriangleAlert size={13} color="#B91C1C" />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>交期逾期</Text>
                  <Text style={{ fontSize: '14px', fontWeight: 700, color: '#B91C1C' }}>{data?.summary?.overdue ?? 0}</Text>
                </View>
              </View>
              <Button variant="outline" onClick={fetchPipeline} style={{ height: '32px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <RefreshCw size={12} color="#637089" />
                  <Text style={{ fontSize: '12px' }}>刷新</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* 阶段看板 */}
        {loading && !data ? (
          <View style={{ padding: '40px', textAlign: 'center' }}>
            <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
          </View>
        ) : (
          <ScrollView scrollX style={{ whiteSpace: 'nowrap' }}>
            <View style={{ display: 'flex', flexDirection: 'row', gap: '12px', paddingBottom: '8px', minWidth: '1900px' }}>
              {STAGE_ORDER.map((stage) => {
                const orders = data?.pipeline?.[stage] || []
                const meta = STAGE_META[stage]
                return (
                  <View key={stage} style={{ width: '260px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <View
                      style={{
                        display: 'flex', flexDirection: 'column', gap: '2px',
                        padding: '8px 12px', backgroundColor: meta.bg, borderRadius: '8px',
                        borderLeft: `3px solid ${meta.text}`,
                      }}
                    >
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={{ fontSize: '13px', fontWeight: 600, color: meta.text }}>{meta.label}</Text>
                        <Text style={{ fontSize: '12px', fontWeight: 700, color: meta.text }}>{orders.length}</Text>
                      </View>
                      <Text style={{ fontSize: '10px', color: meta.text, opacity: 0.8 }}>{meta.hint}</Text>
                    </View>

                    {orders.length === 0 ? (
                      <View style={{ padding: '16px', textAlign: 'center', backgroundColor: '#FAFBFC', borderRadius: '8px', border: '1px dashed #E6EAF2' }}>
                        <Text style={{ fontSize: '12px', color: '#637089' }}>暂无订单</Text>
                      </View>
                    ) : (
                      orders.map(order => renderCard(order))
                    )}
                  </View>
                )
              })}
            </View>
          </ScrollView>
        )}
      </View>

      {/* 订单全链路详情 */}
      <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) closeDetail() }}>
        <DialogContent style={{ maxWidth: '720px' }}>
          <DialogHeader>
            <DialogTitle>
              {panel === 'trace' ? '追踪卡' : '订单全链路'}
            </DialogTitle>
          </DialogHeader>

          {detail ? (
            panel === 'trace' ? (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: '13px', color: '#152033', fontWeight: 600 }}>{detail.order_no}</Text>
                  <View onClick={() => setPanel('info')} style={{ cursor: 'pointer' }}>
                    <Text style={{ fontSize: '12px', color: '#2F6BFF' }}>返回订单信息</Text>
                  </View>
                </View>
                <View style={{ maxHeight: '520px', overflowY: 'auto' }}>
                  <TraceCard
                    keyword={detail.trace_code || detail.order_no}
                    autoSearch
                    onActionDone={fetchPipeline}
                  />
                </View>
              </View>
            ) : (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '560px', overflowY: 'auto' }}>
                {/* 头部概要 */}
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: '15px', fontWeight: 700, color: '#2F6BFF' }}>{detail.order_no}</Text>
                  <Badge style={{ backgroundColor: (STAGE_META[detail.stage] || STAGE_META.producing).bg, borderColor: (STAGE_META[detail.stage] || STAGE_META.producing).border }}>
                    <Text style={{ fontSize: '11px', color: (STAGE_META[detail.stage] || STAGE_META.producing).text }}>{detail.stage_label}</Text>
                  </Badge>
                  <Badge variant="outline">
                    <Text style={{ fontSize: '11px', color: '#637089' }}>{detail.status_label}</Text>
                  </Badge>
                  {detail.trace_code ? (
                    <Text style={{ fontSize: '11px', color: '#152033', fontFamily: 'monospace' }}>{detail.trace_code}</Text>
                  ) : null}
                </View>

                {/* 关键信息网格 */}
                <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '8px' }}>
                  {[
                    { label: '客户', value: detail.customer_name || '-' },
                    { label: '料号', value: detail.part_number || '-' },
                    { label: '需求数量', value: String(detail.quantity) },
                    { label: '合格数量', value: String(detail.qualified_quantity) },
                    { label: '已入库', value: String(detail.stocked_quantity) },
                    { label: '交期', value: fmtDay(detail.delivery_date) },
                    { label: '当前工序', value: detail.current_process || '未排程' },
                    { label: '工序进度', value: detail.process_total > 0 ? `${detail.process_done}/${detail.process_total}` : '无工序' },
                  ].map(cell => (
                    <View key={cell.label} style={{ width: '160px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '8px 10px' }}>
                      <Text style={{ fontSize: '10px', color: '#637089', display: 'block' }}>{cell.label}</Text>
                      <Text style={{ fontSize: '13px', color: '#152033', fontWeight: 600, display: 'block' }}>{cell.value}</Text>
                    </View>
                  ))}
                </View>

                {/* 接取 & 来料 */}
                <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', flexWrap: 'wrap' }}>
                  <View style={{ flex: 1, minWidth: '280px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '10px 12px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089', display: 'block', marginBottom: '4px' }}>接取名单</Text>
                    {detail.claimer_count > 0 ? (
                      <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '6px' }}>
                        {detail.claimers.length > 0 ? detail.claimers.map((c, idx) => (
                          <View key={`${c.id}-${idx}`} style={{ backgroundColor: '#FFFFFF', border: '1px solid #E6EAF2', borderRadius: '12px', padding: '2px 8px' }}>
                            <Text style={{ fontSize: '11px', color: '#152033' }}>{c.name}</Text>
                          </View>
                        )) : (
                          <Text style={{ fontSize: '11px', color: '#152033' }}>{detail.claimed_by_name}</Text>
                        )}
                      </View>
                    ) : (
                      <Text style={{ fontSize: '11px', color: '#B45309' }}>还没人接取</Text>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: '280px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '10px 12px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089', display: 'block', marginBottom: '4px' }}>
                      来料 / 对账（应到 {detail.material_expected_quantity ?? detail.quantity} · 实到 {detail.material_received_quantity ?? '-'} · 差异 {detail.material_diff_quantity ?? '-'}）
                    </Text>
                    <Text style={{ fontSize: '11px', color: detail.material_reconciled ? '#16A37B' : '#B45309' }}>
                      {detail.material_reconciled
                        ? `已对账（${fmtDay(detail.material_reconciled_at)}${detail.material_reconciled_by ? ` · ${detail.material_reconciled_by}` : ''}）`
                        : detail.material_arrived ? '已到料，还没对账' : '还没到料'}
                    </Text>
                    {detail.material_reconcile_note ? (
                      <Text style={{ fontSize: '10px', color: '#637089', display: 'block', marginTop: '2px' }}>备注：{detail.material_reconcile_note}</Text>
                    ) : null}
                  </View>
                </View>

                {/* 进度 */}
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>全链路进度</Text>
                    <Text style={{ fontSize: '11px', fontWeight: 600, color: '#152033' }}>{detail.progress_percent}%</Text>
                  </View>
                  <Progress value={detail.progress_percent} />
                </View>

                {/* 快捷动作 */}
                <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', flexWrap: 'wrap' }}>
                  <Button variant="outline" onClick={() => setPanel('trace')}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                      <QrCode size={13} color="#2F6BFF" />
                      <Text style={{ fontSize: '12px' }}>打开追踪卡</Text>
                    </View>
                  </Button>
                  <Button variant="outline" onClick={() => setReconcileTarget(detail)}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                      <ClipboardCheck size={13} color="#0F766E" />
                      <Text style={{ fontSize: '12px' }}>来料对账</Text>
                    </View>
                  </Button>
                  <Button variant="outline" onClick={goSchedule}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                      <CalendarClock size={13} color="#C2410C" />
                      <Text style={{ fontSize: '12px' }}>去排程</Text>
                    </View>
                  </Button>
                </View>
              </View>
            )
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={closeDetail}><Text>关闭</Text></Button>
            {detail && detail.stage !== 'done' ? (
              <>
                {detail.stage === 'shipping' ? (
                  <Button disabled={advancing} onClick={() => handleAdvance('completed', '标记完结')}>
                    <Text style={{ color: '#FFFFFF' }}>标记完结</Text>
                  </Button>
                ) : (
                  <Button disabled={advancing} onClick={() => handleAdvance('shipped', '标记发货')}>
                    <Text style={{ color: '#FFFFFF' }}>标记发货</Text>
                  </Button>
                )}
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 来料对账 */}
      <MaterialReconcileDialog
        open={Boolean(reconcileTarget)}
        onOpenChange={(open) => { if (!open) setReconcileTarget(null) }}
        order={reconcileTarget as unknown as Order}
        onSubmit={handleReconcile}
      />
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebPipelinePage() {
  return (
    <WebLayout>
      <WebPipelineContent />
    </WebLayout>
  )
}
