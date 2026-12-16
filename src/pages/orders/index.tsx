import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { ensurePrivacyAuthorized } from '@/utils/privacy'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useShareAppMessage, usePullDownRefresh } from '@tarojs/taro'
import { Network } from '@/network'
import { normalizeBeijingDate } from '@/utils/date'
import { Plus, Search, FileDown, X, SlidersHorizontal, ScanLine, List, Clock, LayoutGrid, SquareCheck, PencilLine, Ellipsis, Upload, History, Hand } from 'lucide-react-taro'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import {
  OrderActionDrawer,
  OrderFormDialog,
  TextImportDialog,
  OrderTimeline,
  OrderKanban,
  BatchEditDialog,
  OrderFilterBar,
  OrderFlowCard,
  MaterialReconcileDialog,
  ClaimTransferDialog,
  TraceActionSheet,
} from '@/components/orders'
import type { MaterialReconcilePayload } from '@/components/orders/material-reconcile-dialog'
import { PageErrorBoundary } from '@/components/common/page-error-boundary'
import type { Order, TimelineEvent, TraceSummary } from '@/components/orders/types'
import {
  isClaimable,
  isMaterialOverdue,
  isMyClaim,
  isNearDelivery,
  isOverdue,
  progressBucket,
  type AlertFilter,
  type OrderScope,
  type ProgressFilter,
} from '@/components/orders/order-flow-helpers'
import { normalizeThumbMap } from '@/utils/thumb-cache'

const OrdersPage = () => {
  const [allOrders, setAllOrders] = useState<Order[]>([]) // 全量订单，用于范围/预警/进度筛选
  const [loading, setLoading] = useState(true)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [canManage, setCanManage] = useState(false)

  // 视图模式：list（列表）或 timeline（时间线）
  const [viewMode, setViewMode] = useState<'list' | 'timeline' | 'kanban'>('list')
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([])
  const [timelineLoading, setTimelineLoading] = useState(false)

  // 当前登录人（用于「我的接单」与领取/转交）
  const [me, setMe] = useState<{ id: number | null; name: string }>({ id: null, name: '' })

  // 范围 / 预警 / 进度 筛选状态
  const [scope, setScope] = useState<OrderScope>('mine')
  const [alertFilter, setAlertFilter] = useState<AlertFilter>(null)
  const [progressFilter, setProgressFilter] = useState<ProgressFilter>('all')
  const [searchKeyword, setSearchKeyword] = useState('') // 已生效（防抖后）的关键词
  const [searchInput, setSearchInput] = useState('') // 输入框实时值
  const [filterPartNumber, setFilterPartNumber] = useState('')
  const [filterCustomerName, setFilterCustomerName] = useState('')
  const [filterPriority, setFilterPriority] = useState<number | null>(null)
  const [showFilters, setShowFilters] = useState(false)

  // 追踪码摘要（批量拉取，列表直接展示 TRC-...）
  const [traces, setTraces] = useState<Record<string, TraceSummary>>({})

  // 来料对账 / 转交释放 / 追踪卡 弹窗
  const [reconcileTarget, setReconcileTarget] = useState<Order | null>(null)
  const [transferTarget, setTransferTarget] = useState<Order | null>(null)
  const [showTrace, setShowTrace] = useState(false)
  const [traceCode, setTraceCode] = useState<string | null>(null)
  const [traceKeyword, setTraceKeyword] = useState<string | null>(null)

  // 批量选择状态
  const [batchMode, setBatchMode] = useState(false)
  const [selectedOrders, setSelectedOrders] = useState<number[]>([])

  // 搜索/筛选防抖定时器（避免打字每键全量过滤重建列表导致卡顿）
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 对话框状态
  const [showActionDrawer, setShowActionDrawer] = useState(false)
  const [showFormDialog, setShowFormDialog] = useState(false)
  const [showTextImport, setShowTextImport] = useState(false)
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null)
  const [isEditMode, setIsEditMode] = useState(false)

  // 扫码高亮订单ID
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(null)

  // 表单状态
  const [formData, setFormData] = useState({
    order_no: '',
    customer_name: '',
    product_name: '',
    part_number: '',
    quantity: 100,
    priority: 3,
    deadline: '',
  })

  // 初始化权限
  useEffect(() => {
    const initAuth = async () => {
      let userInfo = Taro.getStorageSync('userInfo')
      if (!userInfo?.id) {
        Taro.redirectTo({ url: '/pages/login/index' })
        return
      }

      try {
        const res = await Network.request({
          url: `/api/auth/check-manage-permission?employee_id=${userInfo.id}`,
        })
        if (res.data?.data) {
          const { canManage: canManageRes, role, can_manage } = res.data.data
          userInfo = {
            ...userInfo,
            role: role || 'employee',
            can_manage: can_manage || canManageRes || false,
          }
          Taro.setStorageSync('userInfo', userInfo)
        }
      } catch (error) {
        console.error('[订单页面] 获取权限失败:', error)
      }

      const hasManagePermission = userInfo?.role === 'admin' || userInfo?.can_manage === true
      setCanManage(hasManagePermission)
      setMe({ id: Number(userInfo?.id) || null, name: userInfo?.name || '' })
      fetchOrders()
    }

    initAuth()
  }, [])

  // 下拉刷新
  usePullDownRefresh(() => {
    fetchOrders()
    Taro.stopPullDownRefresh()
  })

  // 获取订单
  // 多端近实时同步：网页端/其他同事改动后自动静默刷新（15s 探测一次版本号）
  const silentRef = useRef(false)
  useLiveSync(['orders', 'order_processes'], () => fetchOrders(), { silentRef, interval: 15000 })

  const fetchOrders = async () => {
    try {
      if (!silentRef.current) setLoading(true)
      const res = await Network.request({
        url: '/api/orders',
        method: 'GET',
      })
      const allOrdersData = res.data?.data
      if (Array.isArray(allOrdersData)) {
        setAllOrders(allOrdersData)
        console.log('[订单页面] 已加载订单数:', allOrdersData.length)
        // 批量拉取料号缩略图（每单取该料号明细的图片）
        const ids = allOrdersData
          .map((o) => o.id)
          .filter((v) => typeof v === 'number')
        if (ids.length) {
          Network.request({ url: `/api/order-items/thumbs?order_ids=${ids.join(',')}`, method: 'GET' })
            .then(async (thumbRes) => {
              const raw = (thumbRes.data?.data as Record<string, string>) || {}
              setThumbs(await normalizeThumbMap(raw))
            })
            .catch(() => undefined)
          // 批量拉取追踪码摘要（列表直接展示 TRC-...）
          Network.request({ url: `/api/trace/codes?order_ids=${ids.join(',')}`, method: 'GET' })
            .then((codeRes) => {
              const map = codeRes.data?.data
              if (map && typeof map === 'object') setTraces(map as Record<string, TraceSummary>)
            })
            .catch(() => undefined)
        }
      }
    } catch (error) {
      console.error('获取订单失败:', error)
      Taro.showToast({ title: '加载失败，请检查网络', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 获取时间线事件
  const loadTimeline = async () => {
    try {
      setTimelineLoading(true)
      const res = await Network.request({
        url: '/api/orders/timeline',
        method: 'GET',
        data: { limit: 50 },
      })
      const raw = res.data as unknown
      // 后端 timeline 接口直接返回数组；使用信封 {data:[...]} 时也兼容
      if (Array.isArray(raw)) {
        setTimelineEvents(raw as TimelineEvent[])
      } else if (Array.isArray((raw as { data?: unknown })?.data)) {
        setTimelineEvents((raw as { data: TimelineEvent[] }).data)
      }
    } catch (error) {
      console.error('获取时间线失败:', error)
    } finally {
      setTimelineLoading(false)
    }
  }

  // ===== 范围 / 预警 / 进度 三重筛选（全部在前端收敛，切换零等待）=====
  const meId = me.id

  // 三个范围各自的数量（我的接单 / 可接取 / 全部）——严格按接取名单判断
  const scopeCounts = useMemo(() => {
    const mine = meId ? allOrders.filter(o => isMyClaim(o, meId)).length : 0
    const claimable = meId ? allOrders.filter(o => isClaimable(o, meId)).length : 0
    return { mine, claimable, all: allOrders.length }
  }, [allOrders, meId])

  // 当前范围下的订单
  const scopedOrders = useMemo(() => {
    if (scope === 'mine') {
      if (!meId) return []
      return allOrders.filter(o => isMyClaim(o, meId))
    }
    if (scope === 'claimable') {
      if (!meId) return allOrders
      return allOrders.filter(o => isClaimable(o, meId))
    }
    return allOrders
  }, [allOrders, scope, meId])

  // 交期预警摘要（当前范围内统计）
  const alertCounts = useMemo(() => ({
    overdue: scopedOrders.filter(o => isOverdue(o)).length,
    near: scopedOrders.filter(o => isNearDelivery(o)).length,
    material: scopedOrders.filter(o => isMaterialOverdue(o)).length,
  }), [scopedOrders])

  // 进度快捷筛选数量（当前范围内统计）
  const progressCounts = useMemo(() => {
    const counts: Record<ProgressFilter, number> = {
      all: scopedOrders.length,
      material: 0,
      working: 0,
      partial: 0,
      completed: 0,
    }
    scopedOrders.forEach(o => {
      counts[progressBucket(o)] += 1
    })
    return counts
  }, [scopedOrders])

  // 最终展示列表：范围 → 预警 → 进度 → 关键词 / 高级筛选
  const orders = useMemo(() => {
    let list = scopedOrders
    if (alertFilter === 'overdue') list = list.filter(o => isOverdue(o))
    if (alertFilter === 'near') list = list.filter(o => isNearDelivery(o))
    if (alertFilter === 'material') list = list.filter(o => isMaterialOverdue(o))
    if (progressFilter !== 'all') list = list.filter(o => progressBucket(o) === progressFilter)

    const kw = searchKeyword.trim().toLowerCase()
    if (kw) {
      list = list.filter(o =>
        o.order_no?.toLowerCase().includes(kw) ||
        o.part_number?.toLowerCase().includes(kw) ||
        o.customer_name?.toLowerCase().includes(kw) ||
        traces[String(o.id)]?.code?.toLowerCase().includes(kw)
      )
    }
    if (filterPartNumber) {
      list = list.filter(o => o.part_number?.toLowerCase().includes(filterPartNumber.toLowerCase()))
    }
    if (filterCustomerName) {
      list = list.filter(o => o.customer_name?.toLowerCase().includes(filterCustomerName.toLowerCase()))
    }
    if (filterPriority !== null) {
      list = list.filter(o => o.priority === filterPriority)
    }
    return list
  }, [scopedOrders, alertFilter, progressFilter, searchKeyword, filterPartNumber, filterCustomerName, filterPriority, traces])

  // 搜索（防抖 250ms，避免打字每个按键都重建列表）
  const handleSearch = useCallback((keyword: string) => {
    setSearchInput(keyword)
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => setSearchKeyword(keyword), 250)
  }, [])

  // 清除高级筛选
  const handleClearFilters = () => {
    setFilterPartNumber('')
    setFilterCustomerName('')
    setFilterPriority(null)
    setShowFilters(false)
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    setSearchInput('')
    setSearchKeyword('')
  }

  // 切换范围时收起预警筛选，避免"看似没数据"
  const handleScopeChange = (next: OrderScope) => {
    setScope(next)
    setAlertFilter(null)
    setSelectedOrders([])
  }

  const handleAlertFilterChange = (next: AlertFilter) => {
    setAlertFilter(prev => (prev === next ? null : next))
  }

  // 批量选择
  const handleToggleSelect = (orderId: number) => {
    setSelectedOrders(prev =>
      prev.includes(orderId)
        ? prev.filter(id => id !== orderId)
        : [...prev, orderId]
    )
  }

  const handleSelectAll = () => {
    if (selectedOrders.length === orders.length) {
      setSelectedOrders([])
    } else {
      setSelectedOrders(orders.map(o => o.id))
    }
  }

  const handleExitBatchMode = () => {
    setBatchMode(false)
    setSelectedOrders([])
  }

  // 批量完成
  const handleBatchComplete = async () => {
    if (selectedOrders.length === 0) return
    const result = await Taro.showModal({
      title: '确认批量完成',
      content: `确定要将 ${selectedOrders.length} 个订单标记为完成吗？`,
    })
    if (result.confirm) {
      try {
        const userInfo = Taro.getStorageSync('userInfo')
        for (const orderId of selectedOrders) {
          await Network.request({
            url: `/api/orders/${orderId}/status`,
            method: 'PATCH',
            data: { status: 'completed', operator_id: userInfo?.id },
          })
        }
        Taro.showToast({ title: '批量完成成功', icon: 'success' })
        handleExitBatchMode()
        fetchOrders()
      } catch (error) {
        Taro.showToast({ title: '操作失败', icon: 'none' })
      }
    }
  }

  // 批量删除
  const handleBatchDelete = async () => {
    if (selectedOrders.length === 0) return
    const result = await Taro.showModal({
      title: '确认批量删除',
      content: `确定要删除 ${selectedOrders.length} 个订单吗？此操作不可恢复。`,
    })
    if (result.confirm) {
      try {
        const userInfo = Taro.getStorageSync('userInfo')
        for (const orderId of selectedOrders) {
          await Network.request({
            url: `/api/orders/${orderId}`,
            method: 'DELETE',
            data: { operator_id: userInfo?.id },
          })
        }
        Taro.showToast({ title: '批量删除成功', icon: 'success' })
        handleExitBatchMode()
        fetchOrders()
      } catch (error) {
        Taro.showToast({ title: '操作失败', icon: 'none' })
      }
    }
  }

  const [showBatchEdit, setShowBatchEdit] = useState(false)

  // 批量修改
  const handleBatchUpdate = async (
    fields: Partial<{ customer_name: string; product_name: string; quantity: number; priority: number; status: string; deadline: string; part_number: string }>,
    replacePartNumber?: { old_part_number: string; new_part_number: string }
  ): Promise<boolean> => {
    if (selectedOrders.length === 0) return false
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const res = await Network.request({
        url: '/api/orders/batch-update',
        method: 'POST',
        data: { ids: selectedOrders, fields, replace_part_number: replacePartNumber, operator_id: userInfo?.id },
      })
      console.log('批量修改响应', res.data)
      const body = res.data || {}
      if (body.code === 200) {
        Taro.showToast({ title: body.msg || '批量修改成功', icon: 'success' })
        handleExitBatchMode()
        fetchOrders()
        return true
      }
      Taro.showToast({ title: body.msg || '操作失败', icon: 'none' })
      return false
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '操作失败', icon: 'none' })
      return false
    }
  }

  // 打开操作抽屉
  const handleOpenAction = (order: Order) => {
    setCurrentOrder(order)
    setShowActionDrawer(true)
  }

  // 操作回调
  const handleEdit = (order: Order) => {
    setCurrentOrder(order)
    setIsEditMode(true)
    setFormData({
      order_no: order.order_no,
      customer_name: order.customer_name,
      product_name: order.product_name || '',
      part_number: order.part_number || '',
      quantity: order.quantity,
      priority: order.priority,
      deadline: order.deadline ? normalizeBeijingDate(order.deadline) : '',
    })
    setShowFormDialog(true)
  }

  const handleCreate = () => {
    setCurrentOrder(null)
    setIsEditMode(false)
    setFormData({
      order_no: '',
      customer_name: '',
      product_name: '',
      part_number: '',
      quantity: 100,
      priority: 3,
      deadline: '',
    })
    setShowFormDialog(true)
  }

  const handleSubmitForm = async (data?: Partial<Order>) => {
    // 使用对话框传入的表单数据；无参数时兼容父级 formData（历史调用方）
    const info = (data ?? formData) as any
    if (!info.order_no || !info.customer_name || !info.part_number) {
      Taro.showToast({ title: '请填写订单号、客户名称和料号', icon: 'none' })
      return
    }

    try {
      if (isEditMode && currentOrder) {
        // 编辑模式
        const userInfo = Taro.getStorageSync('userInfo')
        await Network.request({
          url: `/api/orders/${currentOrder.id}`,
          method: 'PUT',
          data: { ...info, product_name: currentOrder.product_name, operator_id: userInfo?.id },
        })
        Taro.showToast({ title: '修改成功', icon: 'success' })
      } else {
        // 创建模式
        const createUser = Taro.getStorageSync('userInfo')
        const now = new Date()
        const arrivalDate = now.toISOString().split('T')[0]
        await Network.request({
          url: '/api/orders',
          method: 'POST',
          data: { ...info, arrival_date: arrivalDate, operator_id: createUser?.id },
        })
        Taro.showToast({ title: '创建成功', icon: 'success' })
      }
      setShowFormDialog(false)
      fetchOrders()
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '操作失败', icon: 'none' })
    }
  }

  const handleDelete = async (order: Order) => {
    const result = await Taro.showModal({
      title: '确认删除',
      content: '确定要删除这个订单吗？',
    })
    if (result.confirm) {
      try {
        const userInfo = Taro.getStorageSync('userInfo')
        await Network.request({
          url: `/api/orders/${order.id}`,
          method: 'DELETE',
          data: { operator_id: userInfo?.id },
        })
        Taro.showToast({ title: '删除成功', icon: 'success' })
        setShowActionDrawer(false)
        fetchOrders()
      } catch (error) {
        Taro.showToast({ title: '删除失败', icon: 'none' })
      }
    }
  }

  // 工序管理
  const handleProcessManage = (order: Order) => {
    Taro.navigateTo({
      url: `/pages/process-management/index?orderId=${order.id}&orderNo=${order.order_no}`,
    })
  }

  // 生产记录
  const handleProductionRecord = (order: Order) => {
    Taro.navigateTo({
      url: `/pages/production-report/index?orderId=${order.id}&orderNo=${order.order_no}`,
    })
  }

  const handleComplete = async (order: Order) => {
    const result = await Taro.showModal({
      title: '确认完成',
      content: '确定要将此订单标记为完成吗？',
    })
    if (result.confirm) {
      try {
        const userInfo = Taro.getStorageSync('userInfo')
        await Network.request({
          url: `/api/orders/${order.id}/status`,
          method: 'PATCH',
          data: { status: 'completed', operator_id: userInfo?.id },
        })
        Taro.showToast({ title: '订单已完成', icon: 'success' })
        setShowActionDrawer(false)
        fetchOrders()
      } catch (error) {
        Taro.showToast({ title: '操作失败', icon: 'none' })
      }
    }
  }

  // 查看订单操作记录（含已删除订单）
  const handleViewLogs = () => {
    Taro.navigateTo({ url: '/pages/order-logs/index' })
  }

  const handleExportOrders = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    // 构建导出URL，支持批量导出选中的订单
    let exportUrl = '/api/orders/export'
    if (selectedOrders.length > 0) {
      const ids = selectedOrders.join(',')
      exportUrl += `?ids=${ids}`
    } else if (progressFilter !== 'all') {
      // 按当前进度筛选导出（全部/部分入库等状态在订单状态字段里一一对应）
      const statusMap: Record<string, string> = {
        completed: 'completed',
        partial: 'partial_stock',
        working: 'producing',
      }
      const status = statusMap[progressFilter]
      if (status) {
        exportUrl += `?status=${status}`
      }
    }
    
    if (isH5) {
      if (typeof window !== 'undefined') {
        window.open(exportUrl, '_blank')
      }
      return
    }

    try {
      Taro.showLoading({ title: '导出中...' })
      const res = await Network.downloadFile({ url: exportUrl })
      Taro.hideLoading()
      if (res.statusCode === 200 && res.tempFilePath) {
        await Taro.openDocument({
          filePath: res.tempFilePath,
          fileType: 'xlsx',
          showMenu: true,
        })
        Taro.showToast({ title: '导出成功', icon: 'success' })
      } else {
        Taro.showToast({ title: '导出失败', icon: 'none' })
      }
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'none' })
    }
  }

  // 导入成功回调（excel / 文本）
  const handleImportSuccess = (res: any) => {
    if (res?.code === 200) {
      Taro.showToast({ title: `导入成功：新增${res.data?.created ?? 0}条`, icon: 'success' })
      fetchOrders()
    }
  }

  // 分享
  useShareAppMessage(() => ({
    title: '订单管理',
    path: '/pages/orders/index',
  }))

  const hasActiveFilters = filterPartNumber || filterCustomerName || filterPriority !== null

  // ===== 接单人：领取 / 转交 / 释放 =====
  const handleClaim = async (order: Order) => {
    if (!me.id) {
      Taro.showToast({ title: '请先登录后再领取订单', icon: 'none' })
      return
    }
    const others = (order.claimer_names || []).filter(name => name && name !== me.name)
    const confirm = await Taro.showModal({
      title: '我来接取',
      content:
        others.length > 0
          ? `${order.order_no} 已由 ${others.join('、')} 接取，你可以加入协作（多人可同时跟进），确认吗？`
          : `确认由你（${me.name || '本人'}）接取 ${order.order_no}？接取后可随时转交或退出。`,
    })
    if (!confirm.confirm) return
    try {
      const res = await Network.request({
        url: `/api/orders/${order.id}/claim`,
        method: 'POST',
        data: { operator_id: me.id },
      })
      console.log('[接取订单] 响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data?.msg || '接取成功，已归入我的接单', icon: 'success' })
        setScope('mine')
        setAlertFilter(null)
        setProgressFilter('all')
        fetchOrders()
      } else {
        Taro.showToast({ title: res.data?.msg || '领取失败', icon: 'none' })
      }
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '领取失败', icon: 'none' })
    }
  }

  // 转交（后端强制留痕）
  const handleTransfer = async (employee: { id: number; name: string }): Promise<boolean> => {
    if (!transferTarget) return false
    try {
      const res = await Network.request({
        url: `/api/orders/${transferTarget.id}/transfer`,
        method: 'POST',
        data: { employee_id: employee.id, operator_id: me.id },
      })
      console.log('[转交接单人] 响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data?.msg || `已转交给 ${employee.name}`, icon: 'success' })
        fetchOrders()
        return true
      }
      Taro.showToast({ title: res.data?.msg || '转交失败', icon: 'none' })
      return false
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '转交失败', icon: 'none' })
      return false
    }
  }

  // 释放认领（后端强制留痕）
  const handleReleaseClaim = async (): Promise<boolean> => {
    if (!transferTarget) return false
    const others = (transferTarget.claimer_names || []).filter(name => name && name !== me.name)
    const confirm = await Taro.showModal({
      title: '退出接取',
      content:
        others.length > 0
          ? `退出后仍由 ${others.join('、')} 继续负责该订单（其他人不受影响），确定吗？`
          : '你是唯一接取人，退出后该订单回到「可接取」，确定吗？',
    })
    if (!confirm.confirm) return false
    try {
      const res = await Network.request({
        url: `/api/orders/${transferTarget.id}/release`,
        method: 'POST',
        data: { operator_id: me.id },
      })
      console.log('[退出接取] 响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data?.msg || '已退出接取', icon: 'success' })
        fetchOrders()
        return true
      }
      Taro.showToast({ title: res.data?.msg || '释放失败', icon: 'none' })
      return false
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '释放失败', icon: 'none' })
      return false
    }
  }

  // ===== 追踪卡 / 来料对账 =====
  const handleOpenTrace = (order: Order) => {
    const summary = traces[String(order.id)]
    setTraceCode(summary?.code || null)
    setTraceKeyword(summary?.code ? null : order.order_no)
    setShowTrace(true)
  }

  const handleSubmitReconcile = async (payload: MaterialReconcilePayload): Promise<boolean> => {
    if (!reconcileTarget) return false
    try {
      const res = await Network.request({
        url: `/api/orders/${reconcileTarget.id}/material-reconcile`,
        method: 'POST',
        data: { ...payload, operator_id: me.id },
      })
      console.log('[来料对账] 响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data?.msg || '来料对账完成', icon: 'success' })
        fetchOrders()
        return true
      }
      Taro.showToast({ title: res.data?.msg || '对账失败', icon: 'none' })
      return false
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '对账失败', icon: 'none' })
      return false
    }
  }

  // 扫码命中生产记录：打开新建订单并预填明细
  const openScanOrder = (pref: any) => {
    const now = new Date()
    const d = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
    const seq = Math.floor(Math.random() * 9000 + 1000)
    const total = Number(pref?.quantity_total || pref?.output_quantity || 0)
    const desc = [
      '扫码生成',
      pref?.machine_no ? `机台:${pref.machine_no}` : '',
      pref?.process_name ? `工序:${pref.process_name}` : '',
      pref?.operator_name ? `操作员:${pref.operator_name}${pref.operator_no ? `(${pref.operator_no})` : ''}` : '',
      pref?.date ? `生产日期:${String(pref.date).slice(0, 10)}` : '',
    ].filter(Boolean).join(' | ')
    setFormData({
      order_no: `MT-${d}-${seq}`,
      customer_name: '扫码客户',
      product_name: pref?.part_number || '',
      part_number: pref?.part_number || '',
      quantity: total || 100,
      priority: 3,
      deadline: '',
      description: desc,
    } as any)
    setShowFormDialog(true)
    Taro.showToast({ title: `已按生产记录预填明细（${total}件）`, icon: 'none' })
  }

  // 扫码命中设备标签短码 EM:{recordId} → 后端回填 → 生成订单明细
  const handleScanToCreateOrder = async (recordId: number) => {
    try {
      const res = await Network.request({ url: `/api/orders/from-record/${recordId}`, method: 'GET' })
      const body = res.data || {}
      if (body.code === 200 && body.data) {
        const pref = body.data
        if ((Number(pref.quantity_total) || 0) <= 0 || !pref.part_number) {
          Taro.showToast({ title: '该记录无料号/产量，无法直接生成订单', icon: 'none' })
          return
        }
        openScanOrder(pref)
      } else {
        Taro.showToast({ title: body.msg || '未找到该生产记录', icon: 'none' })
      }
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '生成失败，请重试', icon: 'none' })
    }
  }

  // 兼容旧版标签：中文快照 JSON（机台/料号/产量…）
  const openScanOrderFromSnapshot = (obj: any) => {
    const qtyMatch = String(obj?.产量 || '').match(/(\d+)/)
    const opStr = String(obj?.操作员 || '')
    const opParts = opStr.split('/')
    const pref = {
      machine_no: obj?.机台 || '',
      part_number: obj?.料号 || '',
      process_name: obj?.工序 || '',
      operator_name: opParts[0]?.trim() || '',
      operator_no: opParts[1]?.trim() || '',
      quantity_total: qtyMatch ? Number(qtyMatch[1]) : 0,
      date: String(obj?.上下机 || '').split('~')[0].trim(),
      setup_time: 0,
    }
    openScanOrder(pref)
  }

  // 秒 → 可读时长
  const fmtSec = (sec: number) => {
    const v = Number(sec) || 0
    if (v <= 0) return '0'
    const h = v / 3600
    const m = v / 60
    if (h >= 1) return `${Math.floor(h)}时${Math.round((h - Math.floor(h)) * 60)}分`
    if (m >= 1) return `${Math.round(m)}分`
    return `${v}秒`
  }

  // 扫码查询/生成
  const handleScanQuery = async () => {
    // 检查是否在小程序环境
    const env = Taro.getEnv()
    if (env !== Taro.ENV_TYPE.WEAPP && env !== Taro.ENV_TYPE.TT) {
      Taro.showToast({ title: '扫码功能仅在小程序中可用', icon: 'none' })
      return
    }

    const privacyOk = await ensurePrivacyAuthorized('扫码')
    if (!privacyOk) return

    try {
      const res = await Taro.scanCode({
        onlyFromCamera: false,
        scanType: ['qrCode', 'barCode'],
      })
      
      if (res.result) {
        const trimmed = String(res.result).trim()
        // ① 新紧凑JSON（设备标签）：{ty:'em', rid,m,p,o,s,pt,t,c} → 展示详情并可生成订单明细
        let parsed: any = null
        try { parsed = JSON.parse(trimmed) } catch { parsed = null }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed.ty === 'em' || typeof parsed.rid !== 'undefined')) {
          const total = Number(parsed.t) || 0
          const cavity = Number(parsed.c) || 0
          Taro.showModal({
            title: '设备生产记录',
            content: [
              `机台：${parsed.m || '-'}`,
              `料号：${parsed.p || '-'}`,
              `操作员：${parsed.o || '-'}`,
              `时长：调机${fmtSec(Number(parsed.s) || 0)} / 生产${fmtSec(Number(parsed.pt) || 0)}`,
              `产量：${total}个${cavity > 1 ? `（${Math.round(total / cavity)}模×${cavity}）` : ''}`,
            ].join('\n'),
            confirmText: '生成订单明细',
            cancelText: '仅查看',
            success: (r) => {
              if (r.confirm) {
                openScanOrder({
                  machine_no: parsed.m || '',
                  part_number: parsed.p || '',
                  process_name: '',
                  operator_name: parsed.o || '',
                  operator_no: '',
                  quantity_total: total,
                  date: '',
                })
              }
            },
          })
          return
        }
        // ② 兼容旧版标签：中文快照 JSON
        if (parsed && typeof parsed === 'object' && (parsed['机台'] || parsed['料号'])) {
          openScanOrderFromSnapshot(parsed)
          return
        }
        // ③ 设备标签短码 EM:{recordId}（或纯数字记录ID）→ 后端回填生成订单
        const emMatch = trimmed.match(/^(?:EM|em)[\s:=：]*v?(\d+)$/)
        const pureId = /^\d{4,}$/.test(trimmed) ? trimmed : null
        const matchedId = emMatch ? emMatch[1] : pureId
        if (matchedId) {
          await handleScanToCreateOrder(Number(matchedId))
          return
        }
        // ③ 尝试解析跟踪码（格式：MT-YYYYMMDD-XXXX）
        const trackingMatch = trimmed.match(/MT-\d{8}-\d{4}/)
        if (trackingMatch) {
          const trackingNo = trackingMatch[0]
          // 查询跟踪码
          const queryRes = await Network.request({
            url: `/api/orders/tracking/${trackingNo}`,
            method: 'GET',
          })
          
          if (queryRes.data?.code === 200 && queryRes.data?.data) {
            const orderData = queryRes.data.data
            // 找到对应订单并展开
            const targetOrder = allOrders.find(o => o.id === orderData.order.id)
            if (targetOrder) {
              // 切到「全部」范围并清空筛选，确保该订单一定可见
              setScope('all')
              setAlertFilter(null)
              setProgressFilter('all')
              setSearchInput(trackingNo)
              setSearchKeyword(trackingNo)
              setHighlightedOrderId(targetOrder.id)
              setTimeout(() => setHighlightedOrderId(null), 3000)
              Taro.showToast({ title: `找到订单: ${orderData.order.order_no}`, icon: 'success' })
            } else {
              Taro.showToast({ title: '订单不在当前列表中', icon: 'none' })
            }
          } else {
            Taro.showToast({ title: '未找到该跟踪码对应的订单', icon: 'none' })
          }
        } else {
          // 尝试作为订单号搜索
          setSearchKeyword(res.result)
          handleSearch(res.result)
        }
      }
    } catch (error: any) {
      // 用户取消扫码不提示错误
      if (error?.errMsg?.includes('cancel')) {
        return
      }
      Taro.showToast({ title: '扫码失败', icon: 'none' })
    }
  }

  return (
    <View className="flex flex-col h-screen overflow-hidden bg-background">
      {/* 顶部 Header（固定高度区，不参与滚动） */}
      <View className="flex-shrink-0 bg-background border-b border-border">
        <View className="flex items-center justify-between px-4 pt-3 pb-2">
          <View className="flex flex-col">
            <Text className="text-xl font-bold text-foreground">
              {batchMode ? '批量选择' : '订单管理'}
            </Text>
            {!batchMode ? (
              <Text className="block text-xs text-muted-foreground mt-1">
                {orders.length} 个订单{allOrders.length !== orders.length ? ` · 共 ${allOrders.length}` : ''}
              </Text>
            ) : null}
          </View>
          {!batchMode ? (
            <View className="flex items-center gap-1">
              {/* 扫码查询 */}
              <Button size="sm" variant="ghost" className="h-9 w-9 px-0" onClick={handleScanQuery}>
                <ScanLine size={20} color="#4B5563" />
              </Button>
              {/* 更多操作：导入 / 导出 */}
              {canManage && (
                <DropdownMenu>
                  <DropdownMenuTrigger>
                    <Button size="sm" variant="ghost" className="h-9 w-9 px-0">
                      <Ellipsis size={20} color="#4B5563" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canManage && (
                      <DropdownMenuItem onClick={() => setShowTextImport(true)}>
                        <Upload size={15} color="#4B5563" />
                        <Text className="text-sm">导入订单</Text>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={handleExportOrders}>
                      <FileDown size={15} color="#4B5563" />
                      <Text className="text-sm">导出订单</Text>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleViewLogs}>
                      <History size={15} color="#4B5563" />
                      <Text className="text-sm">操作记录</Text>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </View>
          ) : (
            <Button size="sm" variant="ghost" className="h-9 w-9 px-0" onClick={handleExitBatchMode}>
              <X size={20} color="#4B5563" />
            </Button>
          )}
        </View>

        {/* 工具栏：视图切换 + 批量管理 */}
        {!batchMode && (
          <View className="flex items-center justify-between px-4 pb-2">
            <View className="flex items-center bg-surface-container rounded-lg p-1">
              <Button
                size="sm"
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                className="h-7 px-3"
                onClick={() => setViewMode('list')}
              >
                <List size={14} color={viewMode === 'list' ? '#fff' : '#6B7280'} />
              </Button>
              <Button
                size="sm"
                variant={viewMode === 'timeline' ? 'default' : 'ghost'}
                className="h-7 px-3"
                onClick={() => {
                  setViewMode('timeline')
                  if (timelineEvents.length === 0) loadTimeline()
                }}
              >
                <Clock size={14} color={viewMode === 'timeline' ? '#fff' : '#6B7280'} />
              </Button>
              <Button
                size="sm"
                variant={viewMode === 'kanban' ? 'default' : 'ghost'}
                className="h-7 px-3"
                onClick={() => setViewMode('kanban')}
              >
                <LayoutGrid size={14} color={viewMode === 'kanban' ? '#fff' : '#6B7280'} />
              </Button>
            </View>
            {canManage && (
              <Button
                size="sm"
                onClick={() => setBatchMode(true)}
                className="h-8 px-3 gap-1"
              >
                <SquareCheck size={15} color="#fff" />
                <Text className="text-sm text-white">批量管理</Text>
              </Button>
            )}
          </View>
        )}

        {/* 范围切换 + 交期预警摘要 + 进度快捷筛选 */}
        {!batchMode && (
          <View className="px-4 pb-2">
            <OrderFilterBar
              scope={scope}
              scopeCounts={scopeCounts}
              onScopeChange={handleScopeChange}
              alertCounts={alertCounts}
              alertFilter={alertFilter}
              onAlertFilterChange={handleAlertFilterChange}
              progress={progressFilter}
              progressCounts={progressCounts}
              onProgressChange={setProgressFilter}
              meName={me.name}
            />
          </View>
        )}
      </View>

      {/* 搜索栏（固定高度区） */}
      <View className="flex-shrink-0 px-4 pt-3 pb-3 bg-background">
        <View className="flex items-center gap-2">
          <View className="flex-1 flex items-center gap-2 px-3 py-2 bg-surface-container rounded-lg">
            <Search size={16} color="#9CA3AF" />
            <Input
              className="flex-1 text-sm bg-transparent"
              placeholder="搜索订单号/料号/客户/追踪码"
              value={searchInput}
              onInput={(e) => handleSearch(e.detail.value)}
            />
            {searchInput && (
              <View onClick={() => handleSearch('')}>
                <X size={14} color="#9CA3AF" />
              </View>
            )}
          </View>
          <Button
            size="sm"
            variant={hasActiveFilters ? 'default' : 'outline'}
            onClick={() => setShowFilters(!showFilters)}
          >
            <SlidersHorizontal size={16} color={hasActiveFilters ? '#fff' : '#4B5563'} />
          </Button>
        </View>

        {/* 筛选面板 */}
        {showFilters && (
          <View className="mt-3 p-3 bg-surface-container rounded-lg">
            <View className="mb-3">
              <Text className="block text-sm text-muted-foreground mb-1">料号</Text>
              <Input
                className="w-full px-3 py-2 text-sm bg-background rounded-md"
                placeholder="输入料号筛选"
                value={filterPartNumber}
                onInput={(e) => setFilterPartNumber(e.detail.value)}
              />
            </View>
            <View className="mb-3">
              <Text className="block text-sm text-muted-foreground mb-1">客户</Text>
              <Input
                className="w-full px-3 py-2 text-sm bg-background rounded-md"
                placeholder="输入客户名称筛选"
                value={filterCustomerName}
                onInput={(e) => setFilterCustomerName(e.detail.value)}
              />
            </View>
            <View className="mb-3">
              <Text className="block text-sm text-muted-foreground mb-1">优先级</Text>
              <View className="flex gap-2">
                {[
                  { value: null, label: '全部' },
                  { value: 0, label: 'P0' },
                  { value: 1, label: 'P1' },
                  { value: 2, label: 'P2' },
                  { value: 3, label: 'P3' },
                ].map(item => (
                  <Button
                    key={item.label}
                    size="sm"
                    variant={filterPriority === item.value ? 'default' : 'outline'}
                    onClick={() => setFilterPriority(item.value)}
                  >
                    <Text className="text-sm">{item.label}</Text>
                  </Button>
                ))}
              </View>
            </View>
            <Button size="sm" variant="ghost" onClick={handleClearFilters} className="w-full">
              <Text className="text-sm text-muted-foreground">清除筛选</Text>
            </Button>
          </View>
        )}
      </View>

      {/* 订单列表 / 时间线视图 / 看板视图
          新布局：根容器 h-screen + flex-col 为确定高度；
          头部（标题/工具栏/统计/搜索/筛选/预警）全部 flex-shrink-0 占据自然高度，
          本 ScrollView 用 flex-1 + minHeight:0 自适应填满「剩余空间」，
          不再依赖任何 calc(100vh - 固定px) 的脆弱估值——
          头部无论展开筛选还是预警条，列表高度都自动正确，且内部独立滚动。
          底部预留 tabBar(50px)+浮动按钮 的安全空间。 */}
      <ScrollView
        scrollY
        className="flex-1 min-h-0 px-4 pt-1"
        style={{ paddingBottom: batchMode ? '140px' : '96px' }}
      >
        {viewMode === 'timeline' ? (
          // 时间线视图
          timelineLoading ? (
            <View className="flex items-center justify-center py-20">
              <Text className="text-sm text-muted-foreground">加载时间线...</Text>
            </View>
          ) : (
            <OrderTimeline 
              events={timelineEvents}
              onOrderClick={(order) => {
                setViewMode('list')
                handleSearch(order.order_no)
              }}
            />
          )
        ) : viewMode === 'kanban' ? (
          // 看板视图
          loading ? (
            <View className="flex items-center justify-center py-20">
              <Text className="text-sm text-muted-foreground">加载中...</Text>
            </View>
          ) : (
            <OrderKanban 
              orders={orders.map((o) => ({ ...o, thumbnail: thumbs[String(o.id)] }))}
              onOrderClick={(order) => {
                // 在看板中点击订单，切换到列表视图并高亮该订单
                setViewMode('list')
                setHighlightedOrderId(order.id)
                setTimeout(() => setHighlightedOrderId(null), 3000)
              }}
            />
          )
        ) : (
          // 列表视图
          loading ? (
            <View className="flex items-center justify-center py-20">
              <Text className="text-sm text-muted-foreground">加载中...</Text>
            </View>
          ) : orders.length === 0 ? (
            <View className="flex flex-col items-center justify-center py-20">
              <Text className="text-4xl mb-4">📋</Text>
              <Text className="text-base text-muted-foreground mb-2">
                {scope === 'mine'
                  ? (me.id ? '你还没有领取订单' : '未获取到登录信息，请重新登录')
                  : alertFilter || progressFilter !== 'all' || searchKeyword
                    ? '当前筛选条件下没有订单'
                    : '暂无订单'}
              </Text>
              <Text className="block text-xs text-muted-foreground mb-4 text-center px-6">
                {scope === 'mine' && me.id
                  ? '去「可接取」挑一单，接取后就会出现在这里（同一单可多人协作）'
                  : scope === 'claimable' && me.id
                    ? '你已经把所有未完工订单都接取了，真棒'
                    : alertFilter || progressFilter !== 'all' || searchKeyword
                      ? '试试清空筛选或切换范围'
                      : ''}
              </Text>
              {scope === 'mine' && scopeCounts.claimable > 0 ? (
                <Button onClick={() => handleScopeChange('claimable')}>
                  <Hand size={16} color="#fff" />
                  <Text className="ml-1 text-white">去可接取（{scopeCounts.claimable}）</Text>
                </Button>
              ) : canManage && !alertFilter && progressFilter === 'all' ? (
                <Button onClick={handleCreate}>
                  <Plus size={16} color="#fff" />
                  <Text className="ml-1 text-white">新建订单</Text>
                </Button>
              ) : null}
            </View>
          ) : (
            <View className="flex flex-col gap-3">
              {orders.map(order => (
                <OrderFlowCard
                  key={order.id}
                  order={order}
                  trace={traces[String(order.id)] || null}
                  meId={me.id}
                  thumbnail={thumbs[String(order.id)]}
                  batchMode={batchMode}
                  selected={selectedOrders.includes(order.id)}
                  highlighted={highlightedOrderId === order.id}
                  onToggleSelect={() => handleToggleSelect(order.id)}
                  onLongPress={() => canManage && setBatchMode(true)}
                  onMoreClick={() => !batchMode && handleOpenAction(order)}
                  onOpenTrace={() => handleOpenTrace(order)}
                  onClaim={() => handleClaim(order)}
                  onReconcile={() => setReconcileTarget(order)}
                />
              ))}
            </View>
          )
        )}
      </ScrollView>

      {/* 批量操作底部栏 */}
      {batchMode && (
        <View
          className="left-0 right-0 bg-background border-t border-border px-4 pt-2 pb-3"
          style={{
            position: 'fixed',
            bottom: 50,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            paddingBottom: 'calc(10px + env(safe-area-inset-bottom))',
            zIndex: 100,
          }}
        >
          <View className="flex items-center justify-between">
            <View className="flex items-center gap-2" onClick={handleSelectAll}>
              <Checkbox
                checked={selectedOrders.length === orders.length && orders.length > 0}
                onCheckedChange={handleSelectAll}
              />
              <Text className="text-sm">全选</Text>
            </View>
            <Text className="text-sm text-muted-foreground">
              已选 {selectedOrders.length} 个
            </Text>
          </View>
          <View className="flex" style={{ gap: '8px' }}>
            <Button size="sm" className="flex-1 h-9 gap-1" onClick={() => setShowBatchEdit(true)} disabled={selectedOrders.length === 0}>
              <PencilLine size={15} color={selectedOrders.length === 0 ? '#9CA3AF' : '#fff'} />
              <Text className="text-sm">批量修改</Text>
            </Button>
            <Button size="sm" variant="outline" className="flex-1 h-9" onClick={handleBatchComplete} disabled={selectedOrders.length === 0}>
              <Text className="text-sm">批量完成</Text>
            </Button>
            <Button size="sm" variant="destructive" className="flex-1 h-9" onClick={handleBatchDelete} disabled={selectedOrders.length === 0}>
              <Text className="text-sm">批量删除</Text>
            </Button>
          </View>
        </View>
      )}

      {/* 浮动新建按钮 */}
      {canManage && !batchMode && (
        <View
          className="fixed right-4 w-14 h-14 rounded-full bg-primary flex items-center justify-center shadow-lg"
          onClick={handleCreate}
          style={{ bottom: 'calc(80px + env(safe-area-inset-bottom))', boxShadow: 'var(--shadow-card)' }}
        >
          <Plus size={24} color="#fff" />
        </View>
      )}

      {/* 订单操作抽屉 */}
      {currentOrder && (
        <OrderActionDrawer
          open={showActionDrawer}
          onOpenChange={setShowActionDrawer}
          order={{
            id: currentOrder.id,
            order_no: currentOrder.order_no,
            customer_name: currentOrder.customer_name,
            part_number: currentOrder.part_number || '',
            quantity: currentOrder.quantity || 0,
            priority: currentOrder.priority || 3,
            status: currentOrder.status,
            deadline: currentOrder.deadline || '',
            created_at: currentOrder.created_at || '',
            updated_at: currentOrder.updated_at || '',
            claimed_by_id: currentOrder.claimed_by_id,
            claimed_by_name: currentOrder.claimed_by_name,
          }}
          onTransfer={() => setTransferTarget(currentOrder)}
          onProcessManage={() => handleProcessManage(currentOrder)}
          onProductionRecord={() => handleProductionRecord(currentOrder)}
          onEdit={() => {
            setShowActionDrawer(false)
            handleEdit(currentOrder)
          }}
          onComplete={() => handleComplete(currentOrder)}
          onDelete={() => handleDelete(currentOrder)}
        />
      )}

      {/* 新建/编辑表单 */}
      <OrderFormDialog
        open={showFormDialog}
        onOpenChange={setShowFormDialog}
        order={isEditMode ? currentOrder : null}
        onSubmit={handleSubmitForm}
      />

      {/* 文本导入 */}
      <TextImportDialog
        open={showTextImport}
        onOpenChange={setShowTextImport}
        onImport={handleImportSuccess}
      />

      {/* 批量修改 */}
      <BatchEditDialog
        open={showBatchEdit}
        onOpenChange={setShowBatchEdit}
        count={selectedOrders.length}
        onBatchUpdate={handleBatchUpdate}
      />

      {/* 来料入库对账 */}
      <MaterialReconcileDialog
        open={Boolean(reconcileTarget)}
        onOpenChange={(next) => { if (!next) setReconcileTarget(null) }}
        order={reconcileTarget}
        onSubmit={handleSubmitReconcile}
      />

      {/* 转交接单人 / 释放认领 */}
      <ClaimTransferDialog
        open={Boolean(transferTarget)}
        onOpenChange={(next) => { if (!next) setTransferTarget(null) }}
        order={transferTarget}
        onTransfer={handleTransfer}
        onRelease={handleReleaseClaim}
      />

      {/* 追踪卡 + 快捷流转 */}
      <TraceActionSheet
        open={showTrace}
        onOpenChange={setShowTrace}
        code={traceCode}
        keyword={traceKeyword}
        onDone={() => fetchOrders()}
      />
    </View>
  )
}

function OrdersPageWithBoundary() {
  return (
    <PageErrorBoundary fallbackTitle="订单页面渲染出错">
      <OrdersPage />
    </PageErrorBoundary>
  )
}

export default OrdersPageWithBoundary
