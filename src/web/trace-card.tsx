import { useEffect, useState, useCallback } from 'react'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { getSessionUser } from '@/utils/session'
import { TraceLabelsDialog } from '@/web/trace-labels-dialog'
import {
  Search,
  Printer,
  Package,
  PackageCheck,
  ShieldCheck,
  ClipboardCheck,
  Truck,
  Boxes,
  CircleAlert,
  CircleCheck,
} from 'lucide-react-taro'

interface TraceCardProps {
  /** 预填关键词（追踪码 / 订单号 / PO号） */
  keyword?: string
  /** 是否进入页面就自动查一次 */
  autoSearch?: boolean
  compact?: boolean
  /** 动作提交成功后通知外层刷新（例如刷新订单列表状态） */
  onActionDone?: () => void
}

const TRACE_STATUS_TEXT: Record<string, string> = {
  none: '待生成',
  pending: '待生产',
  arrived: '已到料',
  producing: '生产中',
  held: '首件异常挂起',
  outsourced: '外协中',
  partial_stock: '部分入库',
  stocked: '已入库',
  shipped: '已发货',
  done: '已完工',
}

const DEFECT_REASONS = ['尺寸超差', '外观划伤', '材料缺陷', '刀具磨损', '装夹偏移', '其他']

const PROCESS_STATUS_TEXT: Record<string, string> = {
  pending: '待开工',
  producing: '进行中',
  in_progress: '进行中',
  completed: '已完成',
  exception: '异常',
  done: '已完成',
}

const ACTION_TITLES: Record<string, string> = {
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

function formatTime(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function actionIcon(key: string, color: string) {
  const size = 15
  if (key === 'arrival') return <PackageCheck size={size} color={color} />
  if (key === 'first_article') return <ShieldCheck size={size} color={color} />
  if (key === 'report') return <ClipboardCheck size={size} color={color} />
  if (key === 'outsource_out') return <Truck size={size} color={color} />
  if (key === 'outsource_in') return <Truck size={size} color={color} />
  return <Boxes size={size} color={color} />
}

export function TraceCard({ keyword, autoSearch, compact, onActionDone }: TraceCardProps) {
  const [input, setInput] = useState(keyword || '')
  const [loading, setLoading] = useState(false)
  const [card, setCard] = useState<any>(null)
  const [codes, setCodes] = useState<any[]>([])
  const [activeCode, setActiveCode] = useState('')
  const [error, setError] = useState('')
  const [labelsOpen, setLabelsOpen] = useState(false)

  // ---- 第 4 步：快捷流转动作 ----
  const [actionKey, setActionKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [faResult, setFaResult] = useState('pass')
  const [faQty, setFaQty] = useState('1')
  const [reportOk, setReportOk] = useState('')
  const [reportNg, setReportNg] = useState('')
  const [defectReason, setDefectReason] = useState('尺寸超差')
  const [setupNote, setSetupNote] = useState('')
  const [machineName, setMachineName] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [outQty, setOutQty] = useState('')
  const [expectedReturn, setExpectedReturn] = useState('')
  const [outsourceProcess, setOutsourceProcess] = useState('')
  const [inOk, setInOk] = useState('')
  const [inNg, setInNg] = useState('0')
  const [inboundQty, setInboundQty] = useState('')
  const [closeOnInbound, setCloseOnInbound] = useState(false)

  const loadCard = useCallback(async (code: string) => {
    if (!code) return
    setLoading(true)
    setError('')
    try {
      const res = await Network.request({ url: `/api/trace/card?code=${encodeURIComponent(code)}` })
      const body = res.data as any
      console.log('[追踪卡] 详情返回:', body)
      if (body?.code === 200 && body.data) {
        setCard(body.data)
        setActiveCode(code)
      } else {
        setCard(null)
        setError(body?.msg || '没查到这条追踪码')
      }
    } catch (err: any) {
      setCard(null)
      setError(err?.data?.msg || '查询失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  const search = useCallback(
    async (raw?: string) => {
      const target = String(raw ?? input ?? '').trim()
      if (!target) {
        Taro.showToast({ title: '请输入或扫入追踪码 / 订单号 / PO号', icon: 'none' })
        return
      }
      setLoading(true)
      setError('')
      try {
        const res = await Network.request({
          url: `/api/trace/search?keyword=${encodeURIComponent(target)}`,
        })
        const body = res.data as any
        console.log('[追踪卡] 搜索返回:', body)
        if (body?.code !== 200) {
          setCard(null)
          setCodes([])
          setError(body?.msg || '没找到对应的追踪码 / 订单号 / PO号')
          return
        }
        const list = (body.data?.codes || []) as any[]
        setCodes(list)
        if (list.length > 0) {
          await loadCard(String(list[0].code))
        } else {
          setCard(null)
          setError('没找到对应的追踪码 / 订单号 / PO号')
        }
      } catch (err: any) {
        setCard(null)
        setError(err?.data?.msg || '查询失败，请稍后重试')
      } finally {
        setLoading(false)
      }
    },
    [input, loadCard],
  )

  useEffect(() => {
    if (autoSearch && keyword) {
      setInput(keyword)
      void search(keyword)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword, autoSearch])

  const openAction = (key: string) => {
    setNote('')
    setActionKey(key)
    const demand = num(card?.metrics?.totalQuantity)
    const cap = num(card?.metrics?.inboundCap)
    const current = (card?.processes || []).find(
      (p: any) => !['completed', 'done', 'finished'].includes(String(p.status)),
    )
    if (key === 'report') {
      setReportOk('')
      setReportNg('')
      setDefectReason('尺寸超差')
      setSetupNote('')
      setMachineName('')
    }
    if (key === 'first_article') {
      setFaResult('pass')
      setFaQty('1')
    }
    if (key === 'outsource_out') {
      setOutQty(demand > 0 ? String(demand) : '')
      setExpectedReturn('')
      setOutsourceProcess(current ? String(current.name || '') : '')
      setSupplierName('')
    }
    if (key === 'outsource_in') {
      const openOut = (card?.outsources || []).find((o: any) => ['sent', 'pending'].includes(String(o.status)))
      setInOk(openOut ? String(num(openOut.quantity)) : '')
      setInNg('0')
    }
    if (key === 'inbound') {
      setInboundQty(String(cap > 0 ? cap : ''))
    }
  }

  const submit = async (path: string, payload: Record<string, any>, fallback: string) => {
    if (!card) return
    setBusy(true)
    const user = getSessionUser()
    const data = { code: card.trace.code, operator_id: user?.id, ...payload }
    console.log('[追踪卡] 提交动作:', `/api/trace/actions/${path}`, data)
    try {
      let res = await Network.request({ url: `/api/trace/actions/${path}`, method: 'POST', data })
      let body = res.data as any
      console.log('[追踪卡] 动作返回:', body)

      // 软拦截：工序未完成 / 首件未确认 / 外协未闭环 / 差额结单 → 弹确认，确认后带 force 继续
      if (body?.code === 409 && body?.data?.needConfirm) {
        const blockers: string[] = body.data.blockers || []
        if (!String(payload?.note || '').trim()) {
          Taro.showToast({ title: '请先在备注里填写结单原因', icon: 'none', duration: 3000 })
          return
        }
        const confirmed = await Taro.showModal({
          title: '按当前情况继续？',
          content: `${blockers.join('；')}。确认后继续入库/结单，并写入操作日志。`,
          confirmText: '确认继续',
          cancelText: '再核对一下',
        })
        if (!confirmed.confirm) return
        res = await Network.request({ url: `/api/trace/actions/${path}`, method: 'POST', data: { ...data, force: true } })
        body = res.data as any
        console.log('[追踪卡] 确认后返回:', body)
      }

      if (body?.code === 200) {
        if (body.data?.card) setCard(body.data.card)
        setActionKey('')
        Taro.showToast({ title: body.msg || fallback, icon: 'none', duration: 2500 })
        if (onActionDone) onActionDone()
      } else {
        Taro.showToast({ title: body?.msg || '操作失败', icon: 'none', duration: 3000 })
      }
    } catch (err: any) {
      console.log('[追踪卡] 动作失败:', err)
      Taro.showToast({ title: err?.data?.msg || '操作失败，请稍后重试', icon: 'none', duration: 3000 })
    } finally {
      setBusy(false)
    }
  }

  const onConfirmAction = async () => {
    if (actionKey === 'arrival') {
      await submit('arrival', { note }, '物料到料已确认')
      return
    }
    if (actionKey === 'first_article') {
      await submit(
        'first-article',
        { result: faResult, quantity: num(faQty) || 1, note },
        faResult === 'pass' ? '首件合格，已放行' : '首件异常，已挂起',
      )
      return
    }
    if (actionKey === 'report') {
      if (num(reportOk) + num(reportNg) <= 0) {
        Taro.showToast({ title: '合格数与不良数不能同时为 0', icon: 'none' })
        return
      }
      await submit(
        'report',
        {
          qualified: num(reportOk),
          defective: num(reportNg),
          defectReason: num(reportNg) > 0 ? defectReason : undefined,
          setupNote: [setupNote, note].filter(Boolean).join(' / ') || undefined,
          machineName: machineName || undefined,
        },
        '报工已记录',
      )
      return
    }
    if (actionKey === 'outsource_out') {
      if (!supplierName.trim()) {
        Taro.showToast({ title: '请填写外协厂名称', icon: 'none' })
        return
      }
      await submit(
        'outsource-out',
        {
          supplierName: supplierName.trim(),
          quantity: num(outQty) || undefined,
          expectedReturnDate: expectedReturn || undefined,
          processName: outsourceProcess || undefined,
          note: note || undefined,
        },
        '外协已发出',
      )
      return
    }
    if (actionKey === 'outsource_in') {
      if (num(inOk) + num(inNg) <= 0) {
        Taro.showToast({ title: '回厂合格数与不良数不能同时为 0', icon: 'none' })
        return
      }
      await submit(
        'outsource-in',
        { qualified: num(inOk), defective: num(inNg), note: note || undefined },
        '外协回厂已验收',
      )
      return
    }
    if (actionKey === 'inbound') {
      const stocked = num(metrics?.stockedQty)
      if (num(inboundQty) <= 0 && !(closeOnInbound && stocked > 0)) {
        Taro.showToast({ title: '入库数量必须大于 0', icon: 'none' })
        return
      }
      if (closeOnInbound && !String(note || '').trim()) {
        Taro.showToast({ title: '结单请填写原因/备注', icon: 'none' })
        return
      }
      await submit(
        'inbound',
        { quantity: num(inboundQty), note: note || undefined, closeOrder: closeOnInbound },
        closeOnInbound ? '已结单' : '入库成功',
      )
    }
  }

  const trace = card?.trace
  const order = card?.order
  const item = card?.item
  const metrics = card?.metrics
  const processes = (card?.processes || []) as any[]
  const actions = (card?.actions || []) as any[]
  const flowEvents = (card?.flowEvents || []) as any[]
  const outsources = (card?.outsources || []) as any[]
  const shipments = (card?.shipments || []) as any[]
  const logs = (card?.logs || []) as any[]
  const statusText = TRACE_STATUS_TEXT[String(trace?.status || '')] || String(trace?.status || '-')
  const firstStatus = String(trace?.firstArticleStatus || 'none')
  const firstText =
    firstStatus === 'passed' ? '首件合格已放行' : firstStatus === 'failed' ? '首件异常挂起' : '首件待确认'
  const cardPad = compact ? '12px' : '16px'

  return (
    <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* 搜索区：支持扫码枪扫入 / 手输 */}
      <Card>
        <CardContent style={{ padding: cardPad }}>
          <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', alignItems: 'center' }}>
            <View
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#F5F7FA',
                borderRadius: '10px',
                padding: '0 10px',
              }}
            >
              <Search size={15} color="#637089" />
              <Input
                style={{ width: '100%', fontSize: '13px', padding: '8px 0' }}
                value={input}
                placeholder="扫追踪码，或输入 TRC-... / 订单号 / PO号"
                onInput={(e: any) => setInput(e.detail.value)}
                onConfirm={() => search()}
              />
            </View>
            <Button size="sm" onClick={() => search()} disabled={loading} style={{ height: '34px' }}>
              <Text style={{ fontSize: '12px' }}>{loading ? '查询中' : '查询'}</Text>
            </Button>
          </View>

          {codes.length > 1 ? (
            <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
              {codes.map((row) => (
                <View
                  key={row.code}
                  onClick={() => void loadCard(String(row.code))}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '8px',
                    border: `1px solid ${activeCode === row.code ? '#2F6BFF' : '#E6EAF2'}`,
                    backgroundColor: activeCode === row.code ? '#EEF3FF' : '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <Text style={{ fontSize: '11px', color: activeCode === row.code ? '#2F6BFF' : '#637089' }}>
                    序号 {num(row.seq)} · {String(row.code)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {error ? (
            <View
              style={{
                marginTop: '10px',
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 10px',
                borderRadius: '8px',
                backgroundColor: '#FEF2F2',
              }}
            >
              <CircleAlert size={14} color="#DC2626" />
              <Text style={{ fontSize: '12px', color: '#DC2626' }}>{error}</Text>
            </View>
          ) : null}
        </CardContent>
      </Card>

      {trace ? (
        <>
          {/* 快捷流转动作：按当前阶段给可用入口 */}
          <Card>
            <CardContent style={{ padding: cardPad }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033' }}>快捷流转（按当前阶段）</Text>
                <View style={{ padding: '2px 8px', borderRadius: '6px', backgroundColor: '#F2F5FA' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>{String(trace.stage || '-')}</Text>
                </View>
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '8px' }}>
                {actions.map((action) => (
                  <Button
                    key={action.key}
                    variant={action.enabled ? 'default' : 'outline'}
                    disabled={!action.enabled || busy}
                    onClick={() => openAction(String(action.key))}
                    style={{ height: 'auto', padding: '6px 10px' }}
                  >
                    <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px' }}>
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                        {actionIcon(String(action.key), action.enabled ? '#FFFFFF' : '#93A0B5')}
                        <Text style={{ fontSize: '12px', color: action.enabled ? '#FFFFFF' : '#93A0B5' }}>
                          {String(action.label)}
                        </Text>
                      </View>
                      <Text style={{ fontSize: '10px', color: action.enabled ? '#E8EFFF' : '#A6B1C2' }}>
                        {String(action.hint || '')}
                      </Text>
                    </View>
                  </Button>
                ))}
              </View>
              <Text style={{ fontSize: '10px', color: '#9AA6B8', marginTop: '8px' }}>
                动作会同时写入工序、入库数与操作留痕，订单状态由系统自动推进（报工/首件放行 → 生产中，入库 → 部分入库/已完成）
              </Text>
            </CardContent>
          </Card>

          {/* 订单与零件信息 */}
          <Card>
            <CardContent style={{ padding: cardPad }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <Package size={15} color="#2F6BFF" />
                  <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033' }}>订单与零件</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', gap: '6px' }}>
                  <Badge variant="secondary">{statusText}</Badge>
                  <Badge variant={firstStatus === 'passed' ? 'default' : firstStatus === 'failed' ? 'destructive' : 'outline'}>
                    {firstText}
                  </Badge>
                </View>
              </View>
              <View style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                {[
                  ['追踪码', String(trace.code)],
                  ['PO号', String(trace.poNo || '-')],
                  ['订单号', String(order?.orderNo || '-')],
                  ['客户', String(order?.customerName || '-')],
                  ['料号', String(item?.itemNo || trace.itemNo || '-')],
                  ['品名', String(item?.drawingNo || trace.itemName || '-')],
                  ['材质规格', String(item?.material || '-')],
                  ['订单数量', `${num(trace.quantity)} 件`],
                  ['交期', String(trace.deliveryDate || '-')],
                  ['物料状态', String(order?.materialStatus) === 'arrived' ? '已到料' : '待到料'],
                  ['当前工序', String(trace.currentProcess || metrics?.currentProcess || '-')],
                  ['已打印标签', `${num(trace.printedCount)} 次`],
                ].map(([label, value]) => (
                  <View key={label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <Text style={{ fontSize: '10px', color: '#93A0B5' }}>{label}</Text>
                    <Text style={{ fontSize: '12px', color: '#152033' }}>{value}</Text>
                  </View>
                ))}
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', marginTop: '12px' }}>
                <Button variant="outline" size="sm" onClick={() => setLabelsOpen(true)} style={{ height: '30px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                    <Printer size={13} color="#637089" />
                    <Text style={{ fontSize: '12px' }}>打印这张标签</Text>
                  </View>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLabelsOpen(true)}
                  style={{ height: '30px' }}
                >
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                    <Printer size={13} color="#637089" />
                    <Text style={{ fontSize: '12px' }}>
                      打印整张 PO（{String(trace.poNo || '-')}）
                    </Text>
                  </View>
                </Button>
              </View>
            </CardContent>
          </Card>

          {/* 累计数 */}
          <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
            {[
              ['累计合格', num(metrics?.qualifiedQty), '#16A34A'],
              ['累计不良', num(metrics?.defectiveQty), '#DC2626'],
              ['已入库', num(metrics?.stockedQty), '#2F6BFF'],
              ['已发货', num(metrics?.shippedQty), '#7C3AED'],
            ].map(([label, value, color]) => (
              <Card key={String(label)}>
                <CardContent style={{ padding: '10px' }}>
                  <Text style={{ fontSize: '10px', color: '#93A0B5' }}>{String(label)}</Text>
                  <Text style={{ fontSize: '18px', fontWeight: 700, color: String(color) }}>{String(value)}</Text>
                </CardContent>
              </Card>
            ))}
          </View>

          {/* 工序进度 */}
          <Card>
            <CardContent style={{ padding: cardPad }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033' }}>工序进度</Text>
                <Text style={{ fontSize: '11px', color: '#637089' }}>
                  {num(metrics?.doneProcessCount)}/{num(metrics?.processCount)} 道 · {num(metrics?.progressPercent)}%
                </Text>
              </View>
              <Progress value={num(metrics?.progressPercent)} style={{ height: '6px' }} />
              <View style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' }}>
                {processes.length === 0 ? (
                  <Text style={{ fontSize: '11px', color: '#93A0B5' }}>这张订单还没有排工序，可先在订单编辑里套用工序模板</Text>
                ) : (
                  processes.map((process) => {
                    const status = String(process.status || 'pending')
                    const done = ['completed', 'done', 'finished'].includes(status)
                    return (
                      <View
                        key={`${process.id}-${process.process_name}`}
                        style={{
                          display: 'flex',
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 8px',
                          borderRadius: '8px',
                          backgroundColor: done ? '#F1FBF4' : status === 'exception' ? '#FEF2F2' : '#F7F9FC',
                        }}
                      >
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                          {done ? <CircleCheck size={13} color="#16A34A" /> : null}
                          <Text style={{ fontSize: '12px', color: '#152033' }}>
                            {num(process.sequence) || ''} {String(process.name || '-')}
                          </Text>
                        </View>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                          <Text style={{ fontSize: '11px', color: '#637089' }}>
                            产出 {num(process.outputQuantity)} · 不良 {num(process.exceptionQuantity)}
                          </Text>
                          {process.plannedStartTime || process.plannedEndTime ? (
                            <Text style={{ fontSize: '11px', color: '#2F6BFF' }}>
                              计划 {formatTime(process.plannedStartTime)} ~ {formatTime(process.plannedEndTime)}
                            </Text>
                          ) : (
                            <Text style={{ fontSize: '11px', color: '#C7CEDA' }}>未排程</Text>
                          )}
                          <Badge variant={done ? 'default' : status === 'exception' ? 'destructive' : 'outline'}>
                            {PROCESS_STATUS_TEXT[status] || status}
                          </Badge>
                        </View>
                      </View>
                    )
                  })
                )}
              </View>
            </CardContent>
          </Card>

          {/* 外协单 */}
          {outsources.length > 0 ? (
            <Card>
              <CardContent style={{ padding: cardPad }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', marginBottom: '8px' }}>外协记录</Text>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {outsources.map((row) => (
                    <View key={row.id} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '8px', backgroundColor: '#F7F9FC' }}>
                      <Text style={{ fontSize: '11px', color: '#152033' }}>
                        #{row.id} 数量 {num(row.quantity)} · 发出 {row.sentDate || '-'}
                      </Text>
                      <Badge variant={['sent', 'pending'].includes(String(row.status)) ? 'outline' : 'default'}>
                        {['sent', 'pending'].includes(String(row.status)) ? '在外协中' : '已回厂'}
                      </Badge>
                    </View>
                  ))}
                </View>
              </CardContent>
            </Card>
          ) : null}

          {/* 发货记录 */}
          {shipments.length > 0 ? (
            <Card>
              <CardContent style={{ padding: cardPad }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', marginBottom: '8px' }}>发货记录</Text>
                {shipments.map((row) => (
                  <View key={row.id} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', padding: '4px 0' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>{formatTime(row.createdAt)}</Text>
                    <Text style={{ fontSize: '11px', color: '#152033' }}>数量 {num(row.quantity)}</Text>
                  </View>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {/* 流转记录（第 4 步动作流水） */}
          {flowEvents.length > 0 ? (
            <Card>
              <CardContent style={{ padding: cardPad }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', marginBottom: '8px' }}>流转记录</Text>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {flowEvents.map((row, index) => (
                    <View key={`${row.action}-${index}`} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', borderRadius: '8px', backgroundColor: '#F7F9FC' }}>
                      <View style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <Text style={{ fontSize: '12px', color: '#152033' }}>
                          {String(row.actionLabel || row.action)}
                          {num(row.quantityOk) > 0 ? ` · 合格 ${num(row.quantityOk)}` : ''}
                          {num(row.quantityNg) > 0 ? ` · 不良 ${num(row.quantityNg)}` : ''}
                        </Text>
                        <Text style={{ fontSize: '10px', color: '#93A0B5' }}>
                          {formatTime(row.createdAt)} · {String(row.operatorName || '-')}
                          {row.reasonNote ? ` · ${String(row.reasonNote)}` : ''}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </CardContent>
            </Card>
          ) : null}

          {/* 操作留痕 */}
          <Card>
            <CardContent style={{ padding: cardPad }}>
              <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', marginBottom: '8px' }}>操作留痕</Text>
              {logs.length === 0 ? (
                <Text style={{ fontSize: '11px', color: '#93A0B5' }}>还没有操作记录</Text>
              ) : (
                logs.map((row, index) => (
                  <View key={`${row.id}-${index}`} style={{ display: 'flex', flexDirection: 'column', gap: '2px', padding: '5px 0', borderTop: index === 0 ? 'none' : '1px solid #F0F3F7' }}>
                    <Text style={{ fontSize: '11px', color: '#152033' }}>
                      {String(row.action || '-')} · {String(row.operatorName || '-')}
                    </Text>
                    <Text style={{ fontSize: '10px', color: '#93A0B5' }}>{formatTime(row.createdAt)}</Text>
                  </View>
                ))
              )}
            </CardContent>
          </Card>

          <TraceLabelsDialog open={labelsOpen} onOpenChange={setLabelsOpen} code={String(trace.code)} title="追踪标签打印" />
        </>
      ) : null}

      {/* 动作弹窗 */}
      <Dialog open={Boolean(actionKey)} onOpenChange={(open) => (open ? null : setActionKey(''))}>
        <DialogContent style={{ maxWidth: '520px', width: '92vw' }}>
          <DialogHeader>
            <DialogTitle>{ACTION_TITLES[actionKey] || '流转操作'}</DialogTitle>
          </DialogHeader>

          <View style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '6px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', padding: '8px 10px', borderRadius: '8px', backgroundColor: '#F5F7FA' }}>
              <Text style={{ fontSize: '11px', color: '#637089' }}>{String(trace?.code || '')}</Text>
              <Text style={{ fontSize: '11px', color: '#93A0B5' }}>
                {String(item?.itemNo || '')} · 数量 {num(trace?.quantity)}
              </Text>
            </View>

            {actionKey === 'arrival' ? (
              <Text style={{ fontSize: '12px', color: '#637089' }}>确认后物料状态置为「已到位」，同时解除待料预警。</Text>
            ) : null}

            {actionKey === 'first_article' ? (
              <>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>首件结果</Text>
                  <Select value={faResult} onValueChange={setFaResult}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pass">合格放行</SelectItem>
                      <SelectItem value="fail">异常挂起</SelectItem>
                    </SelectContent>
                  </Select>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>首件数量</Text>
                  <Input value={faQty} onInput={(e: any) => setFaQty(e.detail.value)} placeholder="1" />
                </View>
              </>
            ) : null}

            {actionKey === 'report' ? (
              <>
                <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                  <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>合格数</Text>
                    <Input value={reportOk} onInput={(e: any) => setReportOk(e.detail.value)} placeholder="例如 10" />
                  </View>
                  <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>不良 / 报废数</Text>
                    <Input value={reportNg} onInput={(e: any) => setReportNg(e.detail.value)} placeholder="0" />
                  </View>
                </View>
                {num(reportNg) > 0 ? (
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>不良原因（必选）</Text>
                    <Select value={defectReason} onValueChange={setDefectReason}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DEFECT_REASONS.map((reason) => (
                          <SelectItem key={reason} value={reason}>
                            {reason}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </View>
                ) : null}
                <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                  <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>机台</Text>
                    <Input value={machineName} onInput={(e: any) => setMachineName(e.detail.value)} placeholder="如 CNC-01" />
                  </View>
                  <View style={{ flex: 1.4, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>装夹 / 加工说明</Text>
                    <Input value={setupNote} onInput={(e: any) => setSetupNote(e.detail.value)} placeholder="如 三爪装夹、留 0.2 余量" />
                  </View>
                </View>
              </>
            ) : null}

            {actionKey === 'outsource_out' ? (
              <>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>外协厂</Text>
                  <Input value={supplierName} onInput={(e: any) => setSupplierName(e.detail.value)} placeholder="填外协厂名称，支持同名匹配" />
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                  <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>发出数量</Text>
                    <Input value={outQty} onInput={(e: any) => setOutQty(e.detail.value)} placeholder="0" />
                  </View>
                  <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>预计回厂日</Text>
                    <Input value={expectedReturn} onInput={(e: any) => setExpectedReturn(e.detail.value)} placeholder="2026-12-20" />
                  </View>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>外协工序</Text>
                  <Input value={outsourceProcess} onInput={(e: any) => setOutsourceProcess(e.detail.value)} placeholder="如 外协氧化" />
                </View>
              </>
            ) : null}

            {actionKey === 'outsource_in' ? (
              <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>合格回厂数</Text>
                  <Input value={inOk} onInput={(e: any) => setInOk(e.detail.value)} placeholder="0" />
                </View>
                <View style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>不良数</Text>
                  <Input value={inNg} onInput={(e: any) => setInNg(e.detail.value)} placeholder="0" />
                </View>
              </View>
            ) : null}

            {actionKey === 'inbound' ? (
              <>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>
                    入库数量（本批最多还可入库 {num(metrics?.inboundCap)} 件）
                  </Text>
                  <Input value={inboundQty} onInput={(e: any) => setInboundQty(e.detail.value)} placeholder="0" />
                </View>
                <Text style={{ fontSize: '10px', color: '#93A0B5' }}>
                  已入库 {num(metrics?.stockedQty)} / 需求 {num(metrics?.totalQuantity)}，超过可入库数量会被拦下（防超量入库）
                </Text>
                <View
                  style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}
                  onClick={() => setCloseOnInbound(!closeOnInbound)}
                >
                  <Checkbox checked={closeOnInbound} onCheckedChange={(v: boolean) => setCloseOnInbound(v)} />
                  <Text style={{ fontSize: '11px', color: '#152033' }}>本次同时结单（工序未全部完成也可以，需填备注原因）</Text>
                </View>
              </>
            ) : null}

            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '11px', color: '#637089' }}>备注（选填）</Text>
              <Input value={note} onInput={(e: any) => setNote(e.detail.value)} placeholder="写一句现场情况，会一起进操作留痕" />
            </View>
          </View>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setActionKey('')} disabled={busy}>
              <Text style={{ fontSize: '12px' }}>取消</Text>
            </Button>
            <Button size="sm" onClick={() => void onConfirmAction()} disabled={busy}>
              <Text style={{ fontSize: '12px' }}>{busy ? '提交中…' : '确认提交'}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  )
}
