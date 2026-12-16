import { WebLayout } from '@/web/layout'
import { useState, useEffect, useMemo, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatBeijingDate } from '@/utils/date'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { Plus, Search, FileDown, FileUp, Eye, Pencil, CircleCheck, ListChecks, RefreshCw, Hand, Undo2, QrCode, Printer } from 'lucide-react-taro'
import type { Order, Process } from '@/components/orders/types'
import { OrderItemsPanel } from '@/web/order-items-panel'
import { OrderFlowPanel } from '@/web/order-flow-panel'
import { Checkbox } from '@/components/ui/checkbox'
import { BatchBar } from '@/web/batch-bar'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import { runBulkCreate, runBulkDelete } from '@/web/bulk-actions'
import { OrderStatusManager } from '@/web/order-status/order-status-manager'
import { getSessionUser } from '@/utils/session'
import { AuditTimeline } from '@/components/business/audit-timeline'
import { apiUrl } from '@/utils/api-base'
import { ImportWizard } from '@/web/import-wizard'
import { OrderEditorDialog } from '@/web/order-editor-dialog'
import { TraceCard } from '@/web/trace-card'
import { OrderCloseDialog } from '@/web/order-close-dialog'
import { TraceLabelsDialog } from '@/web/trace-labels-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** 拆单模型下 order_no = PO号-料号，这里反推 PO 号用于整张 PO 打印标签 */
function poOfOrder(orderNo: string): string {
  return String(orderNo || '').replace(/-[^-]+$/, '')
}

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: '待接单', color: '#F59E0B' },
  review: { label: '评审中', color: '#8B5CF6' },
  scheduled: { label: '已排产', color: '#2F6BFF' },
  in_progress: { label: '生产中', color: '#3B82F6' },
  qc: { label: '质检中', color: '#F59E0B' },
  shipped: { label: '已出货', color: '#16A37B' },
  completed: { label: '已完成', color: '#16A37B' },
  cancelled: { label: '已取消', color: '#637089' },
  overdue: { label: '已逾期', color: '#EF4444' },
  // 闭环状态机新增状态
  producing: { label: '生产中', color: '#3B82F6' },
  partial_stock: { label: '部分入库', color: '#0EA5E9' },
  to_outsource: { label: '待外发', color: '#8B5CF6' },
  outsourced: { label: '外发中', color: '#A855F7' },
  to_pack: { label: '待包装', color: '#F97316' },
  invoiced: { label: '已开票', color: '#0EA5E9' },
  paid: { label: '已回款', color: '#16A37B' },
  paused: { label: '已暂停', color: '#637089' },
}

// 工序状态文案（订单状态词表与工序状态词表不是一套，不能混用）
const PROCESS_STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: '待开工', color: '#637089' },
  in_progress: { label: '加工中', color: '#2F6BFF' },
  completed: { label: '已完成', color: '#16A37B' },
  paused: { label: '已暂停', color: '#F59E0B' },
  qc: { label: '质检中', color: '#8B5CF6' },
  cancelled: { label: '已取消', color: '#98A2B3' },
}

/** 计划/实际时间的紧凑展示（排程与工序联动用） */
const formatShortTime = (value?: string | null) => {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

const PRIORITY_MAP: Record<number, { label: string; color: string }> = {
  1: { label: '紧急', color: '#EF4444' },
  2: { label: '高', color: '#F59E0B' },
  3: { label: '中', color: '#2F6BFF' },
  4: { label: '低', color: '#637089' },
}

export function WebOrdersContent() {
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')

  // Dialog states
  const [editorOpen, setEditorOpen] = useState(false)
  // 第 3 步：追踪码 / 标签打印
  const [traceOpen, setTraceOpen] = useState(false)
  const [traceKeyword, setTraceKeyword] = useState('')
  const [traceSeq, setTraceSeq] = useState(0)
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [labelsPoNo, setLabelsPoNo] = useState<string | undefined>(undefined)
  const [labelsOrderIds, setLabelsOrderIds] = useState<number[] | undefined>(undefined)

  const openTraceCard = (target: string) => {
    setTraceKeyword(target)
    setTraceSeq((n) => n + 1)
    setTraceOpen(true)
  }
  const openOrderLabels = (orderIds: number[]) => {
    setLabelsPoNo(undefined)
    setLabelsOrderIds(orderIds)
    setLabelsOpen(true)
  }
  const openPoLabels = (poNo: string) => {
    setLabelsOrderIds(undefined)
    setLabelsPoNo(poNo)
    setLabelsOpen(true)
  }
  const [editingOrder, setEditingOrder] = useState<Order | null>(null)
  const [showDetailSheet, setShowDetailSheet] = useState(false)
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null)
  const [orderProcesses, setOrderProcesses] = useState<Process[]>([])

  // Lifecycle state
  const [lifecycleData, setLifecycleData] = useState<any>(null)

  // Import state
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [backfilling, setBackfilling] = useState(false)

  // 一次性把「没有任何工序」的历史订单按默认模板补齐（导入老订单常见问题）
  const handleBackfillProcesses = async () => {
    try {
      setBackfilling(true)
      const res = await Network.request({
        url: '/api/orders/backfill-processes',
        method: 'POST',
        data: { limit: 500 },
      })
      console.log('[补齐默认工序] 响应:', res.data)
      if (res.data?.code !== 200) {
        Taro.showToast({ title: res.data?.msg || '补齐失败', icon: 'none' })
        return
      }
      const data = res.data?.data || {}
      Taro.showModal({
        title: '补齐默认工序',
        content: `扫描 ${data.scanned || 0} 个订单\n缺工序订单 ${data.missing || 0} 个\n已补齐 ${data.filled_orders || 0} 个订单（${
          data.filled_processes || 0
        } 条工序）`,
        showCancel: false,
      })
      fetchOrders()
    } catch (err) {
      console.error('[补齐默认工序] 失败:', err)
      Taro.showToast({ title: '补齐失败', icon: 'none' })
    } finally {
      setBackfilling(false)
    }
  }

  // 当前登录员工（领取人一律由后端按登录账号记录）
  const sessionUser = useMemo(() => getSessionUser(), [])
  const [claimingId, setClaimingId] = useState<number | null>(null)
  const [closeDialogOpen, setCloseDialogOpen] = useState(false)

  const orderIsMine = (order: Order) =>
    (order.claimer_ids || (order.claimers || []).map((c) => c.employeeId)).some(
      (id) => Number(id) === Number(sessionUser.id),
    )

  const handleClaimToggle = async (order: Order) => {
    const isMine = orderIsMine(order)
    try {
      setClaimingId(order.id)
      const res = await Network.request({
        url: `/api/orders/${order.id}/${isMine ? 'release' : 'claim'}`,
        method: 'POST',
        data: { operator_id: sessionUser.id },
      })
      console.log(`[订单${isMine ? '释放' : '领取'}] 响应:`, res.data)
      const body = res.data || {}
      if (body.code !== 200) {
        Taro.showToast({ title: body.msg || '操作失败', icon: 'none' })
        return
      }
      Taro.showToast({ title: body.msg || (isMine ? '已退出接取' : '接取成功'), icon: 'success' })
      fetchOrders()
      if (currentOrder?.id === order.id) refreshDetail()
    } catch (err) {
      console.error('[订单领取] 失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setClaimingId(null)
    }
  }

  // 列表缩略图
  const [thumbs, setThumbs] = useState<Record<string, string>>({})

  // 批量修改
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchStatus, setBatchStatus] = useState('')
  const [batchPriority, setBatchPriority] = useState('')
  const [batchDeadline, setBatchDeadline] = useState('')
  const [showBulkCreate, setShowBulkCreate] = useState(false)

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  useLiveSync(['orders', 'order_processes'], () => fetchOrders(), { silentRef })


  useDidShow(() => {
    fetchOrders()
  })

  useEffect(() => {
    const timer = setTimeout(() => fetchOrders(), 300)
    return () => clearTimeout(timer)
  }, [keyword, statusFilter, priorityFilter])

  const fetchOrders = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      let url = '/api/orders'
      const params: string[] = []
      if (statusFilter !== 'all') params.push(`status=${statusFilter}`)
      if (params.length) url += `?${params.join('&')}`

      const res = await Network.request({ url, method: 'GET' })
      let data: Order[] = res.data?.data || res.data || []

      // Client-side filtering for keyword and priority
      if (keyword) {
        const kw = keyword.toLowerCase()
        data = data.filter(
          (o) =>
            o.order_no?.toLowerCase().includes(kw) ||
            o.customer_name?.toLowerCase().includes(kw) ||
            o.part_number?.toLowerCase().includes(kw) ||
            o.product_name?.toLowerCase().includes(kw)
        )
      }
      if (priorityFilter !== 'all') {
        data = data.filter((o) => o.priority === Number(priorityFilter))
      }
      setOrders(data)
      // 批量取料号缩略图（订单列表左列预览）
      if (data.length) {
        const ids = data.map((o) => o.id).join(',')
        Network.request({ url: `/api/order-items/thumbs?order_ids=${ids}`, method: 'GET' })
          .then((thumbRes) => setThumbs(thumbRes.data?.data || {}))
          .catch(() => undefined)
      } else {
        setThumbs({})
      }
    } catch (err) {
      console.error('[Web订单] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = () => {
    setEditingOrder(null)
    setEditorOpen(true)
  }

  const handleEdit = (order: Order) => {
    setEditingOrder(order)
    setEditorOpen(true)
  }

  const handleViewDetail = async (order: Order) => {
    setCurrentOrder(order)
    setShowDetailSheet(true)
    try {
      const [procRes, lcRes] = await Promise.allSettled([
        Network.request({ url: `/api/processes/order/${order.id}`, method: 'GET' }),
        Network.request({ url: `/api/orders/${order.id}/lifecycle`, method: 'GET' }),
      ])
      setOrderProcesses(procRes.status === 'fulfilled' ? (procRes.value.data?.data || procRes.value.data || []) : [])
      setLifecycleData(lcRes.status === 'fulfilled' ? (lcRes.value.data?.data || null) : null)
    } catch (err) {
      console.error('[详情] 加载失败:', err)
      setOrderProcesses([])
      setLifecycleData(null)
    }
  }

  // 详情抽屉内的动作（到料/首件/报工/外协/入库/状态调整）做完后，
  // 统一刷新「列表 + 全流程进度 + 工序列表」，避免进度条与工序停在上一步
  const refreshDetail = async () => {
    const orderId = currentOrder?.id
    await fetchOrders()
    if (!orderId) return
    try {
      const [procRes, lcRes] = await Promise.allSettled([
        Network.request({ url: `/api/processes/order/${orderId}`, method: 'GET' }),
        Network.request({ url: `/api/orders/${orderId}/lifecycle`, method: 'GET' }),
      ])
      if (procRes.status === 'fulfilled') {
        setOrderProcesses(procRes.value.data?.data || procRes.value.data || [])
      }
      if (lcRes.status === 'fulfilled') {
        setLifecycleData(lcRes.value.data?.data || null)
        const latest = lcRes.value.data?.data
        if (latest) {
          setCurrentOrder((prev) =>
            prev
              ? {
                  ...prev,
                  tracking_no: latest.trackingNo || prev.tracking_no,
                  material_status: latest.materialStatus || prev.material_status,
                }
              : prev,
          )
        }
      }
    } catch (err) {
      console.error('[详情] 刷新失败:', err)
    }
  }

  const handleExport = async () => {
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const url = apiUrl(`/api/orders/export?operator_id=${userInfo?.id || ''}`)
      if (typeof window !== 'undefined') {
        window.open(url, '_blank')
      }
    } catch (err) {
      console.error('[导出] 失败:', err)
    }
  }

  const handleBulkCreate = async (rows: Array<Record<string, string>>) => {
    const userInfo = Taro.getStorageSync('userInfo')
    const data = await runBulkCreate('/api/orders/bulk', rows, { operator_id: userInfo?.id })
    if (data) fetchOrders()
  }

  // ===== 批量修改 =====
  const selectedIdList = Object.keys(selectedIds)
    .filter((key) => selectedIds[key])
    .map((key) => Number(key))

  const handleBulkDelete = async () => {
    const userInfo = Taro.getStorageSync('userInfo')
    const ok = await runBulkDelete('/api/orders/batch-delete', selectedIdList, '订单', { operator_id: userInfo?.id })
    if (ok) {
      setSelectedIds({})
      fetchOrders()
    }
  }

  const toggleBatchMode = () => {
    setBatchMode((prev) => !prev)
    setSelectedIds({})
    setBatchStatus('')
    setBatchPriority('')
    setBatchDeadline('')
  }

  const toggleSelectOrder = (id: number) => {
    setSelectedIds((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const toggleSelectAllOrders = () => {
    if (orders.length > 0 && selectedIdList.length === orders.length) {
      setSelectedIds({})
      return
    }
    const next: Record<string, boolean> = {}
    orders.forEach((order) => {
      next[String(order.id)] = true
    })
    setSelectedIds(next)
  }

  const handleBatchApply = async (fields: Record<string, unknown>) => {
    if (!selectedIdList.length) {
      Taro.showToast({ title: '请先选择订单', icon: 'none' })
      return
    }
    if (!Object.keys(fields).length) {
      Taro.showToast({ title: '请先选择要修改的内容', icon: 'none' })
      return
    }
    setBatchBusy(true)
    try {
      const res = await Network.request({
        url: '/api/orders/batch-update',
        method: 'POST',
        data: { ids: selectedIdList, fields },
      })
      const payload = res.data?.data || {}
      const success = payload.success ?? selectedIdList.length
      const failed = payload.failed ?? 0
      Taro.showToast({
        title: failed > 0 ? `成功 ${success} 条，失败 ${failed} 条` : `已修改 ${success} 条订单`,
        icon: failed > 0 ? 'none' : 'success',
      })
      setSelectedIds({})
      setBatchStatus('')
      setBatchPriority('')
      setBatchDeadline('')
      await fetchOrders()
      if (currentOrder) void handleViewDetail(currentOrder)
    } catch (err) {
      console.error('[批量修改订单] 失败:', err)
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatchBusy(false)
    }
  }

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Filter bar */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 12px', border: '1px solid #E6EAF2', minWidth: '240px' }}>
                <Search size={16} color="#637089" />
                <Input
                  className="w-full bg-transparent border-none"
                  style={{ width: '100%', fontSize: '13px' }}
                  placeholder="搜索订单号、客户、料号..."
                  value={keyword}
                  onInput={(e) => setKeyword(e.detail.value)}
                />
              </View>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger style={{ width: '120px' }}>
                  <SelectValue placeholder="状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态</SelectItem>
                  <SelectItem value="pending">待处理</SelectItem>
                  <SelectItem value="in_progress">生产中</SelectItem>
                  <SelectItem value="completed">已完成</SelectItem>
                </SelectContent>
              </Select>

              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger style={{ width: '120px' }}>
                  <SelectValue placeholder="优先级" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部优先级</SelectItem>
                  <SelectItem value="1">紧急</SelectItem>
                  <SelectItem value="2">高</SelectItem>
                  <SelectItem value="3">中</SelectItem>
                  <SelectItem value="4">低</SelectItem>
                </SelectContent>
              </Select>

              <View style={{ flex: 1 }} />

              <Button variant="outline" onClick={() => openTraceCard('')} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <QrCode size={14} color="#2F6BFF" />
                  <Text style={{ fontSize: '13px', color: '#2F6BFF' }}>扫码定位</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => setShowBulkCreate(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Plus size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>批量新增</Text>
                </View>
              </Button>
              <Button onClick={handleCreate} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Plus size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>新建订单</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => setShowImportDialog(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <FileUp size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>导入</Text>
                </View>
              </Button>
              <Button
                variant="outline"
                onClick={handleBackfillProcesses}
                disabled={backfilling}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <RefreshCw size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>{backfilling ? '补齐中...' : '补齐工序'}</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={handleExport} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <FileDown size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>导出</Text>
                </View>
              </Button>
              <Button
                variant={batchMode ? 'default' : 'outline'}
                onClick={toggleBatchMode}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ListChecks size={14} color={batchMode ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '13px', color: batchMode ? '#FFFFFF' : undefined }}>
                    {batchMode ? '退出批量' : '批量修改'}
                  </Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* Orders table */}
        <Card>
          <CardContent style={{ padding: '0' }}>
            {/* Table header */}
            <View
              style={{
                display: 'grid',
                gridTemplateColumns: batchMode
                  ? '28px 52px 120px 100px 120px 100px 60px 60px 80px 80px 88px 80px'
                  : '52px 120px 100px 120px 100px 60px 60px 80px 80px 88px 80px',
                padding: '12px 16px',
                backgroundColor: '#F6F8FB',
                borderBottom: '1px solid #E6EAF2',
                gap: '8px',
                alignItems: 'center',
              }}
            >
              {batchMode && (
                <Checkbox
                  checked={orders.length > 0 && selectedIdList.length === orders.length}
                  onCheckedChange={toggleSelectAllOrders}
                />
              )}
              {['图片', '订单号', '客户', '产品/料号', '数量', '优先级', '状态', '进度', '交期', '领取人', '操作'].map((h) => (
                <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>
                  {h}
                </Text>
              ))}
            </View>

            {/* Table body */}
            {loading ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
              </View>
            ) : orders.length === 0 ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>暂无订单数据</Text>
              </View>
            ) : (
              orders.map((order) => {
                const statusInfo = STATUS_MAP[order.status] || STATUS_MAP.pending
                const priorityInfo = PRIORITY_MAP[order.priority] || PRIORITY_MAP[3]
                const progress = order.progress || 0
                return (
                  <View
                    key={order.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: batchMode
                        ? '28px 52px 120px 100px 120px 100px 60px 60px 80px 80px 88px 80px'
                        : '52px 120px 100px 120px 100px 60px 60px 80px 80px 88px 80px',
                      padding: '12px 16px',
                      borderBottom: '1px solid #F0F3F7',
                      gap: '8px',
                      alignItems: 'center',
                      cursor: 'pointer',
                      transition: 'background-color 0.1s',
                      backgroundColor: selectedIds[String(order.id)] ? '#F6FAFF' : 'transparent',
                    }}
                    onClick={() => (batchMode ? toggleSelectOrder(order.id) : handleViewDetail(order))}
                  >
                    {batchMode && (
                      <Checkbox
                        checked={!!selectedIds[String(order.id)]}
                        onCheckedChange={() => toggleSelectOrder(order.id)}
                      />
                    )}
                    {thumbs[String(order.id)] ? (
                      <img
                        src={thumbs[String(order.id)]}
                        style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #E6EAF2' }}
                      />
                    ) : (
                      <View style={{ width: '40px', height: '40px', borderRadius: '6px', backgroundColor: '#F6F8FB', border: '1px dashed #D6DEEA' }} />
                    )}
                    <Text style={{ fontSize: '13px', fontWeight: 500, color: '#2F6BFF' }}>{order.order_no}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033' }} numberOfLines={1}>{order.customer_name}</Text>
                    <View>
                      <Text style={{ fontSize: '13px', color: '#152033' }} numberOfLines={1}>{order.product_name || '-'}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{order.part_number || '-'}</Text>
                    </View>
                    <Text style={{ fontSize: '13px', color: '#152033' }}>{order.quantity}</Text>
                    <Badge variant="outline" style={{ borderColor: priorityInfo.color, justifyContent: 'center' }}>
                      <Text style={{ fontSize: '11px', color: priorityInfo.color }}>{priorityInfo.label}</Text>
                    </Badge>
                    <Badge variant="outline" style={{ borderColor: statusInfo.color, justifyContent: 'center' }}>
                      <Text style={{ fontSize: '11px', color: statusInfo.color }}>{statusInfo.label}</Text>
                    </Badge>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                      <View style={{ flex: 1, height: '4px', backgroundColor: '#F0F3F7', borderRadius: '2px', overflow: 'hidden' }}>
                        <View style={{ width: `${progress}%`, height: '100%', backgroundColor: '#2F6BFF', borderRadius: '2px' }} />
                      </View>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{progress}%</Text>
                    </View>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>
                      {order.deadline ? formatBeijingDate(order.deadline) : '-'}
                    </Text>
                    <View
                      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(order.claimer_names || []).length > 0 ? (
                        <>
                          <Text style={{ fontSize: '12px', color: '#16A37B' }} numberOfLines={1}>
                            {(order.claimer_names || []).includes(sessionUser.name || '')
                              ? (order.claimer_names || []).join('、')
                              : (order.claimer_names || []).join('、')}
                          </Text>
                          {orderIsMine(order) ? (
                            <View
                              onClick={() => claimingId !== order.id && handleClaimToggle(order)}
                              style={{ padding: '4px', cursor: 'pointer', opacity: claimingId === order.id ? 0.4 : 1 }}
                            >
                              <Undo2 size={13} color="#637089" />
                            </View>
                          ) : (
                            <View
                              onClick={() => claimingId !== order.id && handleClaimToggle(order)}
                              style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '2px', padding: '2px 6px', border: '1px dashed #2F6BFF', borderRadius: '6px', cursor: 'pointer', opacity: claimingId === order.id ? 0.4 : 1 }}
                            >
                              <Hand size={12} color="#2F6BFF" />
                              <Text style={{ fontSize: '11px', color: '#2F6BFF' }}>
                                {claimingId === order.id ? '处理中' : '我也接'}
                              </Text>
                            </View>
                          )}
                        </>
                      ) : (
                        <View
                          onClick={() => claimingId !== order.id && handleClaimToggle(order)}
                          style={{
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: '2px',
                            padding: '2px 6px',
                            border: '1px dashed #2F6BFF',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            opacity: claimingId === order.id ? 0.4 : 1,
                          }}
                        >
                          <Hand size={12} color="#2F6BFF" />
                          <Text style={{ fontSize: '12px', color: '#2F6BFF' }}>
                            {claimingId === order.id ? '处理中' : '领取'}
                          </Text>
                        </View>
                      )}
                    </View>
                    <View style={{ display: 'flex', flexDirection: 'row', gap: '4px' }}>
                      <View onClick={(e) => { e.stopPropagation(); openTraceCard(String(order.order_no || '')) }} style={{ padding: '4px', cursor: 'pointer' }}>
                        <QrCode size={14} color="#16A37B" />
                      </View>
                      <View onClick={(e) => { e.stopPropagation(); handleViewDetail(order) }} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Eye size={14} color="#2F6BFF" />
                      </View>
                      <View onClick={(e) => { e.stopPropagation(); handleEdit(order) }} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Pencil size={14} color="#637089" />
                      </View>
                    </View>
                  </View>
                )
              })
            )}
          </CardContent>
        </Card>
      </View>

      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title="批量新增订单"
        fields={[
          { key: 'order_no', label: '订单号', required: true },
          { key: 'customer_name', label: '客户', required: true },
          { key: 'product_name', label: '产品名称' },
          { key: 'part_number', label: '料号' },
          { key: 'quantity', label: '数量' },
          { key: 'priority', label: '优先级', options: [{ label: '紧急', value: '1' }, { label: '高', value: '2' }, { label: '中', value: '3' }, { label: '低', value: '4' }] },
          { key: 'deadline', label: '交期' },
        ]}
        sample={'PO-C123456-1000001\t上海某某机械\t精密轴套\tPART-001\t100\t中\t2026-12-31'}
        hint="订单号与客户必填；优先级可填 紧急/高/中/低（或 1-4），留空默认中；交期格式 2026-12-31。"
        onSubmit={handleBulkCreate}
      />

      {batchMode && (
        <BatchBar
          selectedCount={selectedIdList.length}
          total={orders.length}
          busy={batchBusy}
          onSelectAll={toggleSelectAllOrders}
          onExit={toggleBatchMode}
        >
          <Select value={batchStatus} onValueChange={setBatchStatus}>
            <SelectTrigger style={{ width: '118px', height: '28px' }}>
              <SelectValue placeholder="批量状态" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">待接单</SelectItem>
              <SelectItem value="review">评审中</SelectItem>
              <SelectItem value="scheduled">已排产</SelectItem>
              <SelectItem value="in_progress">生产中</SelectItem>
              <SelectItem value="qc">质检中</SelectItem>
              <SelectItem value="shipped">已出货</SelectItem>
              <SelectItem value="completed">已完成</SelectItem>
              <SelectItem value="cancelled">已取消</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={batchBusy || !batchStatus}
            onClick={() => void handleBatchApply({ status: batchStatus })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用状态</Text>
          </Button>

          <Select value={batchPriority} onValueChange={setBatchPriority}>
            <SelectTrigger style={{ width: '112px', height: '28px' }}>
              <SelectValue placeholder="批量优先级" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">紧急</SelectItem>
              <SelectItem value="2">高</SelectItem>
              <SelectItem value="3">中</SelectItem>
              <SelectItem value="4">低</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={batchBusy || !batchPriority}
            onClick={() => void handleBatchApply({ priority: Number(batchPriority) })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用优先级</Text>
          </Button>

          <View style={{ width: '140px' }}>
            <Input
              value={batchDeadline}
              placeholder="交期 2026-12-31"
              onInput={(e) => setBatchDeadline(e.detail.value)}
              style={{ height: '28px', fontSize: '12px' }}
            />
          </View>
          <Button
            size="sm"
            disabled={batchBusy || !batchDeadline}
            onClick={() => void handleBatchApply({ deadline: batchDeadline })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用交期</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy || !selectedIdList.length}
            onClick={() => void handleBulkDelete()}
            style={{ height: '28px', borderColor: '#FCA5A5' }}
          >
            <Text style={{ fontSize: '12px', color: '#DC2626' }}>删除所选</Text>
          </Button>
        </BatchBar>
      )}

      {/* 统一编辑：订单头 + 零件明细一次提交 */}
      <OrderEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        order={editingOrder}
        onSaved={fetchOrders}
      />

      {/* Detail Sheet */}
      <Sheet open={showDetailSheet} onOpenChange={setShowDetailSheet}>
        <SheetContent className="overflow-y-auto overscroll-contain" style={{ width: '820px', maxWidth: '95vw' }}>
          <SheetHeader>
            <SheetTitle>订单详情 - {currentOrder?.order_no}</SheetTitle>
          </SheetHeader>
          {currentOrder && (
            <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', flexWrap: 'wrap', paddingTop: '10px' }}>
              <Button variant="outline" size="sm" onClick={() => openTraceCard(String(currentOrder.order_no || ''))} style={{ height: '30px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <QrCode size={13} color="#2F6BFF" />
                  <Text style={{ fontSize: '12px', color: '#2F6BFF' }}>追踪码</Text>
                </View>
              </Button>
              <Button variant="outline" size="sm" onClick={() => openOrderLabels([currentOrder.id])} style={{ height: '30px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Printer size={13} color="#637089" />
                  <Text style={{ fontSize: '12px' }}>打印本单标签</Text>
                </View>
              </Button>
              <Button variant="outline" size="sm" onClick={() => openPoLabels(poOfOrder(String(currentOrder.order_no || '')))} style={{ height: '30px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Printer size={13} color="#637089" />
                  <Text style={{ fontSize: '12px' }}>打印整张 PO 标签</Text>
                </View>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCloseDialogOpen(true)} style={{ height: '30px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <CircleCheck size={13} color="#16A37B" />
                  <Text style={{ fontSize: '12px', color: '#16A37B' }}>结单</Text>
                </View>
              </Button>
              <Button
                size="sm"
                onClick={() => claimingId !== currentOrder.id && handleClaimToggle(currentOrder)}
                style={{ height: '30px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  {orderIsMine(currentOrder) ? <Undo2 size={13} color="#FFFFFF" /> : <Hand size={13} color="#FFFFFF" />}
                  <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>
                    {orderIsMine(currentOrder) ? '退出接取' : '我来接取'}
                  </Text>
                </View>
              </Button>
            </View>
          )}
          {currentOrder && (
            <View style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px 0' }}>
              {/* 状态：默认只读，手动调整收进「高级操作」并强制留痕 */}
              <View style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', backgroundColor: '#F6F8FB', borderRadius: '8px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                    <Text style={{ fontSize: '13px', color: '#637089' }}>订单状态：</Text>
                    <Badge variant="outline" style={{ borderColor: STATUS_MAP[currentOrder.status]?.color || '#637089' }}>
                      <Text style={{ fontSize: '11px', color: STATUS_MAP[currentOrder.status]?.color || '#637089' }}>
                        {STATUS_MAP[currentOrder.status]?.label || currentOrder.status}
                      </Text>
                    </Badge>
                    <Text style={{ fontSize: '10px', color: '#98A2B3' }}>状态主要由到料 / 报工 / 入库动作自动驱动</Text>
                  </View>
                  <View onClick={() => setShowAdvanced(!showAdvanced)} style={{ display: 'flex' }}>
                    <Text style={{ fontSize: '11px', color: '#2F6BFF' }}>
                      {showAdvanced ? '收起高级操作' : '高级操作：手动改状态'}
                    </Text>
                  </View>
                </View>
                {showAdvanced ? (
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '8px', borderTop: '1px solid #E6EAF2' }}>
                    <Text style={{ fontSize: '10px', color: '#B45309', display: 'block' }}>
                      手动改状态会写入操作日志（谁改的、从什么状态改到什么），非必要不要用。
                    </Text>
                    <OrderStatusManager
                      orderId={currentOrder.id}
                      orderNo={currentOrder.order_no}
                      currentStatus={currentOrder.status}
                      onStatusChange={() => void refreshDetail()}
                    />
                  </View>
                ) : null}
              </View>

              {/* Basic info */}
              <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                {[
                  { label: '客户', value: currentOrder.customer_name },
                  { label: '产品', value: currentOrder.product_name || '-' },
                  { label: '料号', value: currentOrder.part_number || '-' },
                  { label: '数量', value: String(currentOrder.quantity) },
                  { label: '优先级', value: PRIORITY_MAP[currentOrder.priority]?.label || '中' },
                  { label: '状态', value: STATUS_MAP[currentOrder.status]?.label || '未知' },
                  { label: '交期', value: currentOrder.deadline ? formatBeijingDate(currentOrder.deadline) : '-' },
                  {
                    label: '追踪码',
                    value: lifecycleData?.trackingNo || currentOrder.tracking_no || '未生成',
                  },
                ].map((item) => (
                  <View key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>{item.label}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033', fontWeight: 500 }}>{item.value}</Text>
                  </View>
                ))}
              </View>

              {lifecycleData?.legacyTrackingNo ? (
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', marginTop: '-8px' }}>
                  <Text style={{ fontSize: '10px', color: '#98A2B3' }}>
                    历史料号码 {lifecycleData.legacyTrackingNo} 已统一到 TRC 追踪码，旧码扫码仍可定位到本单。
                  </Text>
                </View>
              ) : null}

              {/* 全流程进度：节点是否完成由「领取/到料/首件/报工/入库」真实动作推导 */}
              <View style={{ borderTop: '1px solid #E6EAF2', paddingTop: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                    <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>全流程进度</Text>
                    <Text style={{ fontSize: '10px', color: '#98A2B3' }}>
                      {lifecycleData?.stages?.length
                        ? `当前：${lifecycleData.stages[lifecycleData.currentIndex]?.label || '已完成'}（节点随领取 / 到料 / 首件 / 报工 / 入库自动推进）`
                        : '加载中…'}
                    </Text>
                  </View>
                  <View
                    onClick={() => openTraceCard(String(lifecycleData?.trackingNo || currentOrder?.tracking_no || currentOrder?.order_no || ''))}
                    style={{
                      padding: '4px 10px', borderRadius: '6px', backgroundColor: '#2F6BFF',
                      cursor: 'pointer', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px',
                    }}
                  >
                    <QrCode size={12} color="#FFFFFF" />
                    <Text style={{ fontSize: '11px', color: '#FFFFFF', fontWeight: 500 }}>打开追踪卡推进</Text>
                  </View>
                </View>

                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start' }}>
                  {(lifecycleData?.stages || []).map((stage: any, idx: number) => {
                    const isDone = Boolean(stage.completed)
                    const isCurrent = Boolean(stage.current)
                    const total = lifecycleData?.stages?.length || 1
                    return (
                      <View key={stage.key} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', flex: 1 }}>
                          <View style={{
                            width: '20px', height: '20px', borderRadius: '50%',
                            backgroundColor: isDone ? '#16A37B' : isCurrent ? '#2F6BFF' : '#F0F3F7',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}
                          >
                            {isDone ? <CircleCheck size={12} color="#FFFFFF" /> : (
                              <Text style={{ fontSize: '9px', color: isCurrent ? '#FFFFFF' : '#637089', fontWeight: 600 }}>{idx + 1}</Text>
                            )}
                          </View>
                          <Text style={{ fontSize: '9px', color: isCurrent ? '#2F6BFF' : isDone ? '#16A37B' : '#637089', textAlign: 'center', fontWeight: isCurrent ? 600 : 400 }}>
                            {stage.label}
                          </Text>
                        </View>
                        {idx < total - 1 ? (
                          <View style={{ flex: 0.3, height: '2px', backgroundColor: isDone ? '#16A37B' : '#E6EAF2', marginBottom: '18px' }} />
                        ) : null}
                      </View>
                    )
                  })}
                </View>

                {/* 数量口径小结：一眼看出卡在哪、还差多少 */}
                <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
                  {[
                    {
                      label: `接取人${(lifecycleData?.claimers || []).length > 1 ? `（${(lifecycleData?.claimers || []).length} 人协作）` : ''}`,
                      value: (lifecycleData?.claimers || []).length
                        ? (lifecycleData?.claimers || []).map((c: any) => c.employeeName).join('、')
                        : lifecycleData?.stages?.[1]?.completed
                          ? '未登记（历史单据）'
                          : '暂无人接取',
                      color: (lifecycleData?.claimers || []).length ? '#152033' : lifecycleData?.stages?.[1]?.completed ? '#637089' : '#F59E0B',
                    },
                    { label: '到料', value: lifecycleData?.materialStatus === 'arrived' ? `已到货${lifecycleData?.materialArrivedAt ? `（${formatBeijingDate(lifecycleData.materialArrivedAt)}）` : ''}` : '未到料', color: lifecycleData?.materialStatus === 'arrived' ? '#16A37B' : '#F59E0B' },
                    { label: '需求 / 合格 / 入库', value: `${lifecycleData?.metrics?.quantity ?? currentOrder?.quantity ?? 0} / ${lifecycleData?.metrics?.qualifiedQty ?? 0} / ${lifecycleData?.metrics?.stockedQty ?? 0}`, color: '#152033' },
                    { label: '工序完成', value: `${lifecycleData?.metrics?.processDone ?? 0}/${lifecycleData?.metrics?.processTotal ?? orderProcesses.length}`, color: '#152033' },
                  ].map((item) => (
                    <View key={item.label} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px', padding: '4px 8px', backgroundColor: '#F6F8FB', borderRadius: '6px' }}>
                      <Text style={{ fontSize: '10px', color: '#637089' }}>{item.label}</Text>
                      <Text style={{ fontSize: '11px', color: item.color, fontWeight: 500 }}>{item.value}</Text>
                    </View>
                  ))}
                </View>

                {/* Status log */}
                {lifecycleData?.statusLogs?.length > 0 && (
                  <View style={{ marginTop: '12px', padding: '8px 12px', backgroundColor: '#F6F8FB', borderRadius: '8px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089', display: 'block', marginBottom: '4px' }}>状态变更记录</Text>
                    {lifecycleData.statusLogs.slice(-3).map((log: any, i: number) => (
                      <Text key={i} style={{ fontSize: '11px', color: '#637089', display: 'block' }}>
                        {log.operator_name || '系统'} {log.from_status ? `${STATUS_MAP[log.from_status]?.label || log.from_status} → ` : ''}{STATUS_MAP[log.to_status]?.label || log.to_status}
                        {log.remark ? ` (${log.remark})` : ''} - {new Date(log.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    ))}
                  </View>
                )}
              </View>

              {/* 工序列表：状态用工序自己的词表，计划数取下单数量，另显示合格/不良 */}
              <View style={{ borderTop: '1px solid #E6EAF2', paddingTop: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>工序列表</Text>
                  <Text style={{ fontSize: '10px', color: '#98A2B3' }}>
                    报工 / 首件在「打开追踪卡推进」里做，做完这里会同步刷新
                  </Text>
                </View>
                {orderProcesses.length === 0 ? (
                  <Text style={{ fontSize: '13px', color: '#637089' }}>暂无工序数据</Text>
                ) : (
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {orderProcesses.map((proc, idx) => {
                      const pStatus = PROCESS_STATUS_MAP[String(proc.status)] || PROCESS_STATUS_MAP.pending
                      const planned = Number((proc as any).planned_quantity) || Number(currentOrder?.quantity) || 0
                      const output = Number(proc.output_quantity) || 0
                      const defective = Number((proc as any).exception_quantity) || 0
                      return (
                        <View
                          key={proc.id}
                          style={{
                            padding: '12px',
                            borderRadius: '8px',
                            backgroundColor: pStatus.label === '加工中' ? '#F2F6FF' : '#F6F8FB',
                            border: `1px solid ${pStatus.label === '加工中' ? '#C7D8FF' : '#E6EAF2'}`,
                          }}
                        >
                          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                              {/^工序\d+$/.test(String(proc.process_name || '')) ? null : (
                                <Text style={{ fontSize: '12px', color: '#637089' }}>#{idx + 1}</Text>
                              )}
                              <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>{proc.process_name}</Text>
                            </View>
                            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                              <Badge
                                variant="outline"
                                style={{ borderColor: (proc as any).planned_start_time || proc.machine_id ? '#2F6BFF' : '#8C97AB' }}
                              >
                                <Text
                                  style={{
                                    fontSize: '11px',
                                    color: (proc as any).planned_start_time || proc.machine_id ? '#2F6BFF' : '#8C97AB',
                                  }}
                                >
                                  {(proc as any).planned_start_time || proc.machine_id ? '已排程' : '未排程'}
                                </Text>
                              </Badge>
                              <Badge variant="outline" style={{ borderColor: pStatus.color }}>
                                <Text style={{ fontSize: '11px', color: pStatus.color }}>{pStatus.label}</Text>
                              </Badge>
                            </View>
                          </View>
                          <View style={{ display: 'flex', flexDirection: 'row', gap: '16px', flexWrap: 'wrap' }}>
                            <Text style={{ fontSize: '11px', color: '#637089' }}>
                              合格 {output} / 计划 {planned}
                            </Text>
                            {defective > 0 ? (
                              <Text style={{ fontSize: '11px', color: '#EF4444' }}>不良 {defective}</Text>
                            ) : null}
                            {proc.operator_name ? (
                              <Text style={{ fontSize: '11px', color: '#637089' }}>操作人: {proc.operator_name}</Text>
                            ) : null}
                            {proc.machine_name ? (
                              <Text style={{ fontSize: '11px', color: '#637089' }}>机台: {proc.machine_name}</Text>
                            ) : null}
                            {(proc as any).planned_start_time || (proc as any).planned_end_time ? (
                              <Text style={{ fontSize: '11px', color: '#2F6BFF' }}>
                                计划: {formatShortTime((proc as any).planned_start_time)} ~ {formatShortTime((proc as any).planned_end_time)}
                              </Text>
                            ) : null}
                            {(proc as any).start_time || (proc as any).end_time ? (
                              <Text style={{ fontSize: '11px', color: '#637089' }}>
                                实际: {formatShortTime((proc as any).start_time)} ~ {formatShortTime((proc as any).end_time)}
                              </Text>
                            ) : null}
                            {(proc as any).scheduled_by ? (
                              <Text style={{ fontSize: '11px', color: '#8C97AB' }}>排程人: {(proc as any).scheduled_by}</Text>
                            ) : null}
                          </View>
                        </View>
                      )
                    })}
                  </View>
                )}
              </View>

              {/* 闭环流程：状态推进 / 外发 / 发货 / 开票 / 成本 */}
              <View style={{ marginTop: '16px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '10px' }}>
                  生产闭环管理
                </Text>
                <OrderFlowPanel
                  orderId={currentOrder.id}
                  orderNo={currentOrder.order_no}
                  currentStatus={currentOrder.status}
                  partId={currentOrder.part_number}
                  quantity={currentOrder.quantity}
                  totalAmount={currentOrder.total_amount}
                  onChanged={() => void refreshDetail()}
                />
              </View>

              {/* 零件明细跟进 */}
              <OrderItemsPanel orderId={currentOrder.id} onChanged={() => void refreshDetail()} />

              {/* 操作留痕 */}
              <View style={{ border: '1px solid #E6EAF2', borderRadius: '10px', padding: '14px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '10px' }}>
                  操作留痕（谁改的、谁领的）
                </Text>
                <AuditTimeline entityType="order" entityNo={currentOrder.order_no} pageSize={20} />
              </View>
            </View>
          )}
        </SheetContent>
      </Sheet>

      {/* 导入向导：上传/粘贴 -> 表头映射 -> 可编辑校对 -> 确认导入 */}
      <ImportWizard open={showImportDialog} onOpenChange={setShowImportDialog} onImported={fetchOrders} />

      {/* 第 3 步：扫码 / 输码定位 → 全链路追踪卡 */}
      <Dialog open={traceOpen} onOpenChange={setTraceOpen}>
        <DialogContent style={{ maxWidth: '860px', width: '94vw', maxHeight: '88vh', overflowY: 'auto' }}>
          <DialogHeader>
            <DialogTitle>扫码 / 输码定位追踪卡</DialogTitle>
          </DialogHeader>
          <TraceCard
            key={`${traceKeyword}-${traceSeq}`}
            keyword={traceKeyword}
            autoSearch={Boolean(traceKeyword)}
            compact
            onActionDone={() => void refreshDetail()}
          />
        </DialogContent>
      </Dialog>

      {/* 结单：工序未全部完成也可确认结单（车间动态平衡） */}
      <OrderCloseDialog
        open={closeDialogOpen}
        onOpenChange={setCloseDialogOpen}
        order={currentOrder}
        onDone={() => {
          fetchOrders()
          refreshDetail()
        }}
      />

      {/* 第 3 步：追踪标签打印（单张 / 整张 PO） */}
      <TraceLabelsDialog
        open={labelsOpen}
        onOpenChange={setLabelsOpen}
        poNo={labelsPoNo}
        orderIds={labelsOrderIds}
        title="追踪标签打印"
      />
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebOrdersPage() {
  return (
    <WebLayout>
      <WebOrdersContent />
    </WebLayout>
  )
}
