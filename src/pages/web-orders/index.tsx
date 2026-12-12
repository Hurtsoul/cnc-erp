import { WebLayout } from '@/web/layout'
import { useState, useEffect, useMemo, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatBeijingDate, todayBeijingDate } from '@/utils/date'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { Plus, Search, FileDown, FileUp, Eye, Pencil, ArrowRight, CircleCheck, CalendarDays, Table2, ListChecks, RefreshCw, Hand, Undo2 } from 'lucide-react-taro'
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
import { apiUrl, postFormFile, extractApiMessage } from '@/utils/api-base'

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
  to_outsource: { label: '待外发', color: '#8B5CF6' },
  outsourced: { label: '外发中', color: '#A855F7' },
  to_pack: { label: '待包装', color: '#F97316' },
  invoiced: { label: '已开票', color: '#0EA5E9' },
  paid: { label: '已回款', color: '#16A37B' },
  paused: { label: '已暂停', color: '#637089' },
}

const LIFECYCLE_STAGES = [
  { key: 'pending', label: '待接单' },
  { key: 'review', label: '评审' },
  { key: 'scheduled', label: '排产' },
  { key: 'in_progress', label: '生产' },
  { key: 'qc', label: '质检' },
  { key: 'shipped', label: '出货' },
  { key: 'completed', label: '完成' },
]

// 每个阶段可以推进到的下一个状态
const NEXT_STATUS: Record<string, { key: string; label: string }[]> = {
  pending: [{ key: 'review', label: '进入评审' }],
  review: [{ key: 'scheduled', label: '确认排产' }, { key: 'pending', label: '退回待接' }],
  scheduled: [{ key: 'in_progress', label: '开始生产' }],
  in_progress: [{ key: 'qc', label: '提交质检' }],
  qc: [{ key: 'shipped', label: '确认出货' }],
  shipped: [{ key: 'completed', label: '标记完成' }],
  completed: [],
  cancelled: [],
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
  const [showFormDialog, setShowFormDialog] = useState(false)
  const [showDetailSheet, setShowDetailSheet] = useState(false)
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null)
  const [isEditMode, setIsEditMode] = useState(false)
  const [orderProcesses, setOrderProcesses] = useState<Process[]>([])

  // Lifecycle state
  const [lifecycleData, setLifecycleData] = useState<any>(null)

  // Import state
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [importMode, setImportMode] = useState<'file' | 'text' | 'parts'>('parts')
  const [importText, setImportText] = useState('')
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<any>(null)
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

  const handleClaimToggle = async (order: Order) => {
    const isMine = order.claimed_by_id === sessionUser.id
    try {
      setClaimingId(order.id)
      const res = await Network.request({
        url: `/api/orders/${order.id}/${isMine ? 'release' : 'claim'}`,
        method: 'POST',
        data: {},
      })
      console.log(`[订单${isMine ? '释放' : '领取'}] 响应:`, res.data)
      const body = res.data || {}
      if (body.code !== 200) {
        Taro.showToast({ title: body.msg || '操作失败', icon: 'none' })
        return
      }
      Taro.showToast({ title: isMine ? '已释放' : '已领取', icon: 'success' })
      fetchOrders()
    } catch (err) {
      console.error('[订单领取] 失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setClaimingId(null)
    }
  }

  // 零件明细表导入预览
  const [partsPreview, setPartsPreview] = useState<any>(null)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [partsParsing, setPartsParsing] = useState(false)

  // 批量修改
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchStatus, setBatchStatus] = useState('')
  const [batchPriority, setBatchPriority] = useState('')
  const [batchDeadline, setBatchDeadline] = useState('')
  const [showBulkCreate, setShowBulkCreate] = useState(false)

  // Form state
  const [formData, setFormData] = useState({
    order_no: '',
    customer_name: '',
    product_name: '',
    part_number: '',
    quantity: '',
    priority: '3',
    deadline: '',
    description: '',
  })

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
    setIsEditMode(false)
    setCurrentOrder(null)
    setFormData({ order_no: '', customer_name: '', product_name: '', part_number: '', quantity: '', priority: '3', deadline: '', description: '' })
    setShowFormDialog(true)
  }

  const handleEdit = (order: Order) => {
    setIsEditMode(true)
    setCurrentOrder(order)
    setFormData({
      order_no: order.order_no || '',
      customer_name: order.customer_name || '',
      product_name: order.product_name || '',
      part_number: order.part_number || '',
      quantity: String(order.quantity || ''),
      priority: String(order.priority || 3),
      deadline: order.deadline || '',
      description: order.description || '',
    })
    setShowFormDialog(true)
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

  const handleAdvance = async (target: { key: string; label: string }) => {
    if (!currentOrder) return
    const userInfo = Taro.getStorageSync('userInfo')
    try {
      const res = await Network.request({
        url: `/api/orders/${currentOrder.id}/advance`,
        method: 'POST',
        data: {
          target_status: target.key,
          operator_name: userInfo?.name,
          operator_id: userInfo?.id,
          remark: '',
        },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: `已推进到「${target.label}」`, icon: 'none' })
        fetchOrders()
        const lcRes = await Network.request({ url: `/api/orders/${currentOrder.id}/lifecycle` })
        setLifecycleData(lcRes.data?.data || null)
      } else {
        Taro.showToast({ title: res.data?.msg || '推进失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[推进状态失败]', err)
      Taro.showToast({ title: '推进失败', icon: 'none' })
    }
  }

  const handleSaveOrder = async () => {
    if (!formData.order_no || !formData.customer_name) {
      Taro.showToast({ title: '请填写订单号和客户名称', icon: 'none' })
      return
    }
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const payload = {
        ...formData,
        quantity: Number(formData.quantity) || 0,
        priority: Number(formData.priority) || 3,
        operator_id: userInfo?.id,
      }
      if (isEditMode && currentOrder) {
        await Network.request({ url: `/api/orders/${currentOrder.id}`, method: 'PUT', data: payload })
      } else {
        await Network.request({ url: '/api/orders', method: 'POST', data: payload })
      }
      setShowFormDialog(false)
      fetchOrders()
      Taro.showToast({ title: '保存成功', icon: 'success' })
    } catch (err) {
      console.error('[保存订单] 失败:', err)
      Taro.showToast({ title: '保存失败', icon: 'none' })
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

  // 下载导入模板
  const handleDownloadTemplate = () => {
    window.open(apiUrl('/api/orders/template'), '_blank')
  }

  // 文件导入
  const handleFileImport = async (file: File) => {
    setImporting(true)
    setImportResult(null)
    try {
      const { statusCode, payload } = await postFormFile('/api/orders/import', file)
      const data = (payload || {}) as any
      if (data.code === 200) {
        setImportResult(data)
        fetchOrders()
      } else {
        setImportResult({
          code: data.code || statusCode || 500,
          msg: extractApiMessage(data, `导入失败（HTTP ${statusCode}）`),
        })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入失败，请检查文件格式'
      console.error('[导入失败]', err)
      setImportResult({ code: 500, msg: message })
    } finally {
      setImporting(false)
    }
  }

  // 文本导入
  const handleTextImport = async () => {
    if (!importText.trim()) {
      Taro.showToast({ title: '请输入订单内容', icon: 'none' })
      return
    }
    setImporting(true)
    setImportResult(null)
    try {
      const res = await Network.request({
        url: '/api/orders/import-text',
        method: 'POST',
        data: { text: importText },
      })
      setImportResult(res.data)
      if (res.data?.code === 200) {
        fetchOrders()
      }
    } catch (err) {
      console.error('[文本导入失败]', err)
      setImportResult({ code: 500, msg: '导入失败' })
    } finally {
      setImporting(false)
    }
  }

  // 零件明细表：解析（预览，不落库）
  const handlePartsParse = async (file: File) => {
    setPartsParsing(true)
    setPartsPreview(null)
    setImportResult(null)
    try {
      const { statusCode, payload } = await postFormFile('/api/order-items/parse', file)
      const data = (payload || {}) as any
      if (data.code === 200 && data.data) {
        setPartsPreview(data.data)
        const count = data.data.items?.length || 0
        Taro.showToast({ title: `已识别 ${count} 条零件明细`, icon: 'none' })
      } else {
        setImportResult({
          code: data.code || statusCode || 500,
          msg: extractApiMessage(data, `解析失败（HTTP ${statusCode}）`),
        })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '解析失败，请检查文件格式'
      console.error('[零件明细] 解析失败:', err)
      setImportResult({ code: 500, msg: message })
    } finally {
      setPartsParsing(false)
    }
  }

  // 零件明细表：确认导入
  const handlePartsCommit = async () => {
    if (!partsPreview) return
    if (!partsPreview.order_no) {
      Taro.showToast({ title: '未识别到订单号（PO单号），请检查表头是否有「PO订单号」列', icon: 'none' })
      return
    }
    setImporting(true)
    setImportResult(null)
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const res = await Network.request({
        url: '/api/order-items/import',
        method: 'POST',
        data: {
          order_no: partsPreview.order_no,
          customer_name: partsPreview.customer_name,
          supplier: partsPreview.supplier,
          order_date: partsPreview.order_date,
          delivery_date: partsPreview.delivery_date,
          items: partsPreview.items,
          operator_id: userInfo?.id,
        },
      })
      const payload = res.data as any
      const statusCode = (res as any)?.statusCode
      console.log('[零件明细] 导入响应:', statusCode, payload)
      if (payload?.code === 200) {
        setImportResult(payload)
        setPartsPreview(null)
        fetchOrders()
      } else {
        const fallback = statusCode === 403 ? '当前账号没有导入权限，请联系管理员开通' : '导入失败'
        setImportResult({
          code: payload?.code || statusCode || 500,
          msg: extractApiMessage(payload, fallback),
        })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入失败'
      console.error('[零件明细] 导入失败:', err)
      setImportResult({ code: 500, msg: message })
    } finally {
      setImporting(false)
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
                      {order.claimed_by_name ? (
                        <>
                          <Text style={{ fontSize: '12px', color: '#16A37B' }} numberOfLines={1}>
                            {order.claimed_by_name}
                          </Text>
                          {(order.claimed_by_id === sessionUser.id || sessionUser.isAdmin) && (
                            <View
                              onClick={() => claimingId !== order.id && handleClaimToggle(order)}
                              style={{ padding: '4px', cursor: 'pointer', opacity: claimingId === order.id ? 0.4 : 1 }}
                            >
                              <Undo2 size={13} color="#637089" />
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

      {/* Create/Edit Dialog */}
      <Dialog open={showFormDialog} onOpenChange={setShowFormDialog}>
        <DialogContent style={{ maxWidth: '520px' }}>
          <DialogHeader>
            <DialogTitle>{isEditMode ? '编辑订单' : '新建订单'}</DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 0' }}>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>订单号 *</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="如：PO-20250115-001"
                  value={formData.order_no}
                  onInput={(e) => setFormData({ ...formData, order_no: e.detail.value })}
                />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>客户名称 *</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="客户名称"
                  value={formData.customer_name}
                  onInput={(e) => setFormData({ ...formData, customer_name: e.detail.value })}
                />
              </View>
            </View>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>产品名称</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="产品名称"
                  value={formData.product_name}
                  onInput={(e) => setFormData({ ...formData, product_name: e.detail.value })}
                />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>料号</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="零件料号"
                  value={formData.part_number}
                  onInput={(e) => setFormData({ ...formData, part_number: e.detail.value })}
                />
              </View>
            </View>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>数量</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="0"
                  type="number"
                  value={formData.quantity}
                  onInput={(e) => setFormData({ ...formData, quantity: e.detail.value })}
                />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>优先级</Text>
                <Select value={formData.priority} onValueChange={(v) => setFormData({ ...formData, priority: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">紧急</SelectItem>
                    <SelectItem value="2">高</SelectItem>
                    <SelectItem value="3">中</SelectItem>
                    <SelectItem value="4">低</SelectItem>
                  </SelectContent>
                </Select>
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>交期</Text>
                <Picker
                  mode="date"
                  start={todayBeijingDate()}
                  end="2100-12-31"
                  value={formData.deadline || todayBeijingDate()}
                  onChange={(e) => setFormData({ ...formData, deadline: e.detail.value })}
                >
                  <View style={{ width: '100%', border: '1px solid #E4E9F0', borderRadius: '8px', padding: '8px 12px', boxSizing: 'border-box', display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: '13px', color: formData.deadline ? '#152033' : '#98A2B3' }}>
                      {formData.deadline || '请选择交期'}
                    </Text>
                    <CalendarDays size={14} color="#98A2B3" />
                  </View>
                </Picker>
              </View>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowFormDialog(false)}>
              <Text>取消</Text>
            </Button>
            <Button onClick={handleSaveOrder}>
              <Text style={{ color: '#FFFFFF' }}>保存</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail Sheet */}
      <Sheet open={showDetailSheet} onOpenChange={setShowDetailSheet}>
        <SheetContent style={{ width: '820px', maxWidth: '95vw' }}>
          <SheetHeader>
            <SheetTitle>订单详情 - {currentOrder?.order_no}</SheetTitle>
          </SheetHeader>
          {currentOrder && (
            <View style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px 0' }}>
              {/* 状态管理 */}
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '12px', backgroundColor: '#F6F8FB', borderRadius: '8px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <Text style={{ fontSize: '13px', color: '#637089' }}>订单状态：</Text>
                  <OrderStatusManager
                    orderId={currentOrder.id}
                    orderNo={currentOrder.order_no}
                    currentStatus={currentOrder.status}
                    onStatusChange={async () => {
                      fetchOrders()
                      const lcRes = await Network.request({ url: `/api/orders/${currentOrder.id}/lifecycle` })
                      setLifecycleData(lcRes.data?.data || null)
                    }}
                  />
                </View>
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
                  { label: '跟踪码', value: currentOrder.tracking_no || '-' },
                ].map((item) => (
                  <View key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <Text style={{ fontSize: '11px', color: '#637089' }}>{item.label}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033', fontWeight: 500 }}>{item.value}</Text>
                  </View>
                ))}
              </View>

              {/* Lifecycle progress */}
              <View style={{ borderTop: '1px solid #E6EAF2', paddingTop: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>全流程进度</Text>
                  {lifecycleData?.currentStage && (NEXT_STATUS[lifecycleData.currentStage]?.length || 0) > 0 && (
                    <View style={{ display: 'flex', flexDirection: 'row', gap: '6px' }}>
                      {NEXT_STATUS[lifecycleData.currentStage]?.map((next) => (
                        <View
                          key={next.key}
                          onClick={() => handleAdvance(next)}
                          style={{
                            padding: '4px 10px', borderRadius: '6px', backgroundColor: '#2F6BFF',
                            cursor: 'pointer', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px',
                          }}
                        >
                          <ArrowRight size={12} color="#FFFFFF" />
                          <Text style={{ fontSize: '11px', color: '#FFFFFF', fontWeight: 500 }}>{next.label}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start' }}>
                  {LIFECYCLE_STAGES.map((stage, idx) => {
                    const stageData = lifecycleData?.stages?.[idx]
                    const isDone = stageData?.completed || false
                    const isCurrent = stageData?.current || false
                    return (
                      <View key={stage.key} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', flex: 1 }}>
                          <View style={{
                            width: '20px', height: '20px', borderRadius: '50%',
                            backgroundColor: isDone || isCurrent ? '#2F6BFF' : '#F0F3F7',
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
                        {idx < LIFECYCLE_STAGES.length - 1 ? (
                          <View style={{ flex: 0.3, height: '2px', backgroundColor: isDone ? '#2F6BFF' : '#E6EAF2', marginBottom: '18px' }} />
                        ) : null}
                      </View>
                    )
                  })}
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

              {/* Process list */}
              <View style={{ borderTop: '1px solid #E6EAF2', paddingTop: '16px' }}>
                <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '12px' }}>
                  工序列表
                </Text>
                {orderProcesses.length === 0 ? (
                  <Text style={{ fontSize: '13px', color: '#637089' }}>暂无工序数据</Text>
                ) : (
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {orderProcesses.map((proc, idx) => {
                      const pStatus = STATUS_MAP[proc.status] || STATUS_MAP.pending
                      return (
                        <View
                          key={proc.id}
                          style={{
                            padding: '12px',
                            borderRadius: '8px',
                            backgroundColor: '#F6F8FB',
                            border: '1px solid #E6EAF2',
                          }}
                        >
                          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                              <Text style={{ fontSize: '12px', color: '#637089' }}>#{idx + 1}</Text>
                              <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>{proc.process_name}</Text>
                            </View>
                            <Badge variant="outline" style={{ borderColor: pStatus.color }}>
                              <Text style={{ fontSize: '11px', color: pStatus.color }}>{pStatus.label}</Text>
                            </Badge>
                          </View>
                          <View style={{ display: 'flex', flexDirection: 'row', gap: '16px' }}>
                            <Text style={{ fontSize: '11px', color: '#637089' }}>
                              产出: {proc.output_quantity || 0}/{proc.planned_quantity || 0}
                            </Text>
                            {proc.operator_name ? (
                              <Text style={{ fontSize: '11px', color: '#637089' }}>操作人: {proc.operator_name}</Text>
                            ) : null}
                            {proc.machine_name ? (
                              <Text style={{ fontSize: '11px', color: '#637089' }}>机台: {proc.machine_name}</Text>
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
                  onChanged={fetchOrders}
                />
              </View>

              {/* 零件明细跟进 */}
              <OrderItemsPanel orderId={currentOrder.id} onChanged={fetchOrders} />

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

      {/* Import Dialog */}
      <Dialog open={showImportDialog} onOpenChange={setShowImportDialog}>
        <DialogContent style={{ maxWidth: importMode === 'parts' ? '820px' : '560px' }}>
          <DialogHeader>
            <DialogTitle>
              <Text style={{ fontSize: '16px', fontWeight: 600 }}>批量导入订单</Text>
            </DialogTitle>
          </DialogHeader>

          {/* Mode switch */}
          <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
            <Button
              variant={importMode === 'parts' ? 'default' : 'outline'}
              onClick={() => { setImportMode('parts'); setImportResult(null) }}
              style={{ flex: 1, height: '36px' }}
            >
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                <Table2 size={14} color={importMode === 'parts' ? '#FFFFFF' : '#637089'} />
                <Text style={{ fontSize: '13px', color: importMode === 'parts' ? '#FFFFFF' : '#637089' }}>零件明细表</Text>
              </View>
            </Button>
            <Button
              variant={importMode === 'file' ? 'default' : 'outline'}
              onClick={() => { setImportMode('file'); setImportResult(null) }}
              style={{ flex: 1, height: '36px' }}
            >
              <Text style={{ fontSize: '13px', color: importMode === 'file' ? '#FFFFFF' : '#637089' }}>Excel 导入</Text>
            </Button>
            <Button
              variant={importMode === 'text' ? 'default' : 'outline'}
              onClick={() => { setImportMode('text'); setImportResult(null) }}
              style={{ flex: 1, height: '36px' }}
            >
              <Text style={{ fontSize: '13px', color: importMode === 'text' ? '#FFFFFF' : '#637089' }}>文本导入</Text>
            </Button>
          </View>

          {/* 零件明细表模式 */}
          {importMode === 'parts' ? (
            <View style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handlePartsParse(file)
                }}
                style={{
                  width: '100%',
                  padding: '18px',
                  border: '2px dashed #D6DBE3',
                  borderRadius: '8px',
                  backgroundColor: '#FAFBFC',
                  fontSize: '13px',
                  color: '#637089',
                  cursor: 'pointer',
                }}
              />
              <Text style={{ fontSize: '11px', color: '#637089', display: 'block' }}>
                支持客户 PO 零件明细表（自动识别：零件号、图纸号、供应商、材料、后处理、粗糙度、雕刻要求、备注、数量、单价、总价、接单/交货日期）。导入后每一项都可单独跟进状态与进度。
              </Text>

              {partsParsing && (
                <Text style={{ fontSize: '12px', color: '#2F6BFF', display: 'block' }}>正在解析表格...</Text>
              )}

              {partsPreview && (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', padding: '10px 12px', backgroundColor: '#F6F8FB', borderRadius: '8px' }}>
                    {[
                      { label: '订单号', value: partsPreview.order_no || '未识别' },
                      { label: '客户/供应商', value: partsPreview.customer_name || '-' },
                      { label: '零件项数', value: `${partsPreview.items?.length || 0} 项` },
                      { label: '总数量 / 总金额', value: `${partsPreview.total_quantity || 0} / ¥${(partsPreview.total_amount || 0).toLocaleString('zh-CN')}` },
                    ].map((cell) => (
                      <View key={cell.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <Text style={{ fontSize: '10px', color: '#98A2B3' }}>{cell.label}</Text>
                        <Text style={{ fontSize: '12px', color: '#152033', fontWeight: 600 }} numberOfLines={1}>{cell.value}</Text>
                      </View>
                    ))}
                  </View>

                  <View style={{ padding: '8px 10px', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px' }}>
                    <Text style={{ fontSize: '11px', color: '#1D4ED8', display: 'block' }}>
                      将按料号拆成 {partsPreview.items?.length || 0} 条订单，每个料号独立排程与跟进
                      {partsPreview.image_count ? `；已从表格提取 ${partsPreview.image_count} 张料号图片作为缩略图` : ''}
                    </Text>
                  </View>

                  <View style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
                    <View style={{ display: 'grid', gridTemplateColumns: '36px 84px 96px 80px 52px 68px 76px 84px', gap: '6px', padding: '8px 10px', backgroundColor: '#F6F8FB' }}>
                      {['图片', '零件号', '图纸号', '材料', '数量', '单价', '总价', '交期'].map((h) => (
                        <Text key={h} style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>{h}</Text>
                      ))}
                    </View>
                    {(partsPreview.items || []).map((item: any, idx: number) => (
                      <View key={idx} style={{ display: 'grid', gridTemplateColumns: '36px 84px 96px 80px 52px 68px 76px 84px', gap: '6px', padding: '6px 10px', borderTop: '1px solid #F0F3F7', alignItems: 'center' }}>
                        {item.thumbnail_data_url ? (
                          <img src={item.thumbnail_data_url} style={{ width: '28px', height: '28px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #E6EAF2' }} />
                        ) : (
                          <View style={{ width: '28px', height: '28px', borderRadius: '4px', backgroundColor: '#F6F8FB', border: '1px dashed #D6DEEA' }} />
                        )}
                        <Text style={{ fontSize: '11px', color: '#152033', fontWeight: 500 }} numberOfLines={1}>{item.item_no || '-'}</Text>
                        <Text style={{ fontSize: '11px', color: '#637089' }} numberOfLines={1}>{item.drawing_no || '-'}</Text>
                        <Text style={{ fontSize: '11px', color: '#637089' }} numberOfLines={1}>{item.material || '-'}</Text>
                        <Text style={{ fontSize: '11px', color: '#152033' }}>{item.quantity || 0}</Text>
                        <Text style={{ fontSize: '11px', color: '#637089' }}>{item.unit_price ? `¥${item.unit_price}` : '-'}</Text>
                        <Text style={{ fontSize: '11px', color: '#152033' }}>{item.total_price ? `¥${item.total_price}` : '-'}</Text>
                        <Text style={{ fontSize: '11px', color: '#637089' }}>{item.delivery_date || '-'}</Text>
                      </View>
                    ))}
                  </View>

                  {partsPreview.warnings?.length > 0 && (
                    <View style={{ padding: '8px 10px', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '8px' }}>
                      {partsPreview.warnings.slice(0, 3).map((warn: string, i: number) => (
                        <Text key={i} style={{ fontSize: '11px', color: '#B45309', display: 'block' }}>{warn}</Text>
                      ))}
                    </View>
                  )}

                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                    <Button onClick={handlePartsCommit} disabled={importing} style={{ height: '36px' }}>
                      <Text style={{ fontSize: '13px', color: '#FFFFFF' }}>
                        {importing ? '导入中...' : `确认导入 ${partsPreview.items?.length || 0} 个料号`}
                      </Text>
                    </Button>
                    <Button variant="outline" onClick={() => setPartsPreview(null)} style={{ height: '36px' }}>
                      <Text style={{ fontSize: '13px' }}>重新选择</Text>
                    </Button>
                  </View>
                </View>
              )}
            </View>
          ) : null}

          {/* 模板下载（普通 Excel 模式） */}
          {importMode !== 'parts' && (
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', padding: '12px', backgroundColor: '#F6F8FB', borderRadius: '8px', marginTop: '12px' }}>
              <FileDown size={16} color="#2F6BFF" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: '13px', color: '#152033', display: 'block' }}>下载 Excel 导入模板</Text>
                <Text style={{ fontSize: '11px', color: '#637089' }}>填写订单号、客户名称、产品名称等字段</Text>
              </View>
              <Button variant="outline" onClick={handleDownloadTemplate} style={{ height: '32px' }}>
                <Text style={{ fontSize: '12px' }}>下载模板</Text>
              </Button>
            </View>
          )}

          {/* Import content */}
          {importMode === 'file' ? (
            <View style={{ marginTop: '12px' }}>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleFileImport(file)
                }}
                style={{
                  width: '100%',
                  padding: '20px',
                  border: '2px dashed #D6DBE3',
                  borderRadius: '8px',
                  backgroundColor: '#FAFBFC',
                  fontSize: '13px',
                  color: '#637089',
                  cursor: 'pointer',
                }}
              />
              <Text style={{ fontSize: '11px', color: '#637089', display: 'block', marginTop: '4px' }}>
                支持 .xlsx / .xls 格式，点击选择文件即可导入
              </Text>
            </View>
          ) : (
            <View style={{ marginTop: '12px' }}>
              <View style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D6DBE3' }}>
                <textarea
                  placeholder={'每行一条订单，字段用逗号分隔\n格式: 订单号,客户名称,产品名称,料号,数量,优先级,截止日期\n示例: ORD-001,客户A,产品B,P001,100,1,2025-09-30'}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  style={{
                    width: '100%',
                    minHeight: '120px',
                    border: 'none',
                    outline: 'none',
                    resize: 'vertical',
                    fontSize: '13px',
                    backgroundColor: 'transparent',
                  }}
                />
              </View>
              <Button onClick={handleTextImport} disabled={importing} style={{ height: '36px', marginTop: '8px', width: '100%' }}>
                <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>{importing ? '导入中...' : '开始导入'}</Text>
              </Button>
            </View>
          )}

          {/* Import result */}
          {importResult && (
            <View style={{ padding: '12px', borderRadius: '8px', marginTop: '12px', backgroundColor: importResult.code === 200 ? '#F0FDF4' : '#FEF2F2', border: `1px solid ${importResult.code === 200 ? '#BBF7D0' : '#FECACA'}` }}>
              <Text style={{ fontSize: '13px', color: importResult.code === 200 ? '#15803D' : '#DC2626', display: 'block', fontWeight: 600 }}>
                {importResult.code === 200 ? '导入成功' : '导入失败'}
              </Text>
              {importResult.msg && (
                <Text style={{ fontSize: '12px', color: importResult.code === 200 ? '#152033' : '#DC2626', display: 'block', marginTop: '2px' }}>
                  {importResult.msg}
                </Text>
              )}
              {importResult.data && (
                <View style={{ marginTop: '4px' }}>
                  {typeof importResult.data.total === 'number' ? (
                    <Text style={{ fontSize: '12px', color: '#152033', display: 'block' }}>
                      总计 {importResult.data.total} 条，新增 {importResult.data.created ?? 0} 条，更新 {importResult.data.updated ?? 0} 条，失败 {importResult.data.failed ?? 0} 条
                    </Text>
                  ) : (
                    <Text style={{ fontSize: '12px', color: '#152033', display: 'block' }}>
                      料号项 {importResult.data.item_count ?? 0} 项 · 新建订单 {importResult.data.created ?? 0} 个 · 更新订单 {importResult.data.updated ?? 0} 个
                    </Text>
                  )}
                  {importResult.data.errors?.length > 0 && (
                    <View style={{ marginTop: '4px' }}>
                      {importResult.data.errors.slice(0, 5).map((err: string, i: number) => (
                        <Text key={i} style={{ fontSize: '11px', color: '#DC2626', display: 'block' }}>{err}</Text>
                      ))}
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowImportDialog(false); setImportResult(null); setImportText('') }}>
              <Text>关闭</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
