import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { ensurePrivacyAuthorized } from '@/utils/privacy'
import { View, Text, ScrollView, Picker } from '@tarojs/components'
import Taro, { useShareAppMessage, usePullDownRefresh } from '@tarojs/taro'
import { Network } from '@/network'
import { formatBeijingDate, normalizeBeijingDate, todayBeijingDate } from '@/utils/date'
import { Plus, Search, FileDown, X, ScanLine, List, Clock, LayoutGrid, Bell, ChevronDown, ChevronUp, SquareCheck, PencilLine, Ellipsis, Upload, History, Users, Wrench, Boxes, CalendarClock } from 'lucide-react-taro'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import {
  OrderStatsBar,
  OrderCard,
  OrderActionDrawer,
  OrderFormDialog,
  TextImportDialog,
  ProcessActionDialog,
  OrderTimeline,
  OrderKanban,
  BatchEditDialog,
} from '@/components/orders'
import { PageErrorBoundary } from '@/components/common/page-error-boundary'
import type { Order, Process, ProcessActionData, TimelineEvent } from '@/components/orders/types'
import { normalizeThumbMap } from '@/utils/thumb-cache'

// 状态筛选映射
const STATUS_TAB_MAP: Record<string, string | null> = {
  all: null,
  pending: 'pending',
  in_progress: 'in_progress',
  completed: 'completed',
  overdue: 'overdue',
}

// 交期筛选（默认筛选项之一）
type DeadlineKey = 'all' | 'overdue' | 'today' | '3d' | '7d' | 'month'
const DEADLINE_OPTIONS: { key: DeadlineKey; label: string }[] = [
  { key: 'all', label: '全部交期' },
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天交期' },
  { key: '3d', label: '3 天内' },
  { key: '7d', label: '7 天内' },
  { key: 'month', label: '本月' },
]

const ALL = '全部'

/** 两个北京时间日期相差的天数（今天为 0） */
const diffDaysFromToday = (date?: string) => {
  if (!date) return Number.NaN
  const d = formatBeijingDate(date)
  const t = todayBeijingDate()
  if (!d || !t) return Number.NaN
  const ms = new Date(`${d}T00:00:00+08:00`).getTime() - new Date(`${t}T00:00:00+08:00`).getTime()
  return Math.round(ms / 86400000)
}

const OrdersPage = () => {
  const [orders, setOrders] = useState<Order[]>([])
  const [allOrders, setAllOrders] = useState<Order[]>([]) // 保存全部订单用于筛选
  const [loading, setLoading] = useState(true)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [canManage, setCanManage] = useState(false)

  // 视图模式：list（列表）或 timeline（时间线）
  const [viewMode, setViewMode] = useState<'list' | 'timeline' | 'kanban'>('list')
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([])
  const [timelineLoading, setTimelineLoading] = useState(false)

  // 统计和筛选状态
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    producing: 0,
    completed: 0,
    overdue: 0,
  })
  const [activeTab, setActiveTab] = useState('all')
  const [searchKeyword, setSearchKeyword] = useState('')
  // 默认筛选：客户 / 调机员 / 材料 / 交期
  const [filterCustomerName, setFilterCustomerName] = useState('')
  const [filterSetter, setFilterSetter] = useState('')
  const [filterMaterial, setFilterMaterial] = useState('')
  const [filterDeadline, setFilterDeadline] = useState<DeadlineKey>('all')
  // 供 filterOrders 读取最新筛选值（避免所有调用点都要传参）
  const filtersRef = useRef({ customer: '', setter: '', material: '', deadline: 'all' as DeadlineKey })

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

  // 工序操作弹窗状态
  const [showProcessActionDialog, setShowProcessActionDialog] = useState(false)
  const [currentProcess, setCurrentProcess] = useState<Process | null>(null)
  const [processAction, setProcessAction] = useState<'start' | 'output' | 'complete' | 'exception' | null>(null)

  // 扫码高亮订单ID
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(null)

  // 交期预警状态
  const [deliveryAlert, setDeliveryAlert] = useState<{ material: any[]; order: any[] }>({ material: [], order: [] })
  const [showDeliverAlert, setShowDeliverAlert] = useState(false)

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
      fetchOrders()
      loadDeliveryAlert()
    }

    initAuth()
  }, [])

  // 下拉刷新
  usePullDownRefresh(() => {
    fetchOrders()
    loadDeliveryAlert()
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
        updateStats(allOrdersData)
        filterOrders(allOrdersData, activeTab, searchKeyword)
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
        }
      }
    } catch (error) {
      console.error('获取订单失败:', error)
      Taro.showToast({ title: '加载失败，请检查网络', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 加载交期预警数据（物料5天未到位 / 订单3天未完成）
  const loadDeliveryAlert = async () => {
    try {
      const res = await Network.request({
        url: '/api/notification/delivery-alert',
        method: 'GET',
      })
      const data = res.data?.data
      if (data && (Array.isArray(data.material) || Array.isArray(data.order))) {
        setDeliveryAlert({
          material: data.material || [],
          order: data.order || [],
        })
      }
    } catch (error) {
      console.error('获取交期预警失败:', error)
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

  // 更新统计
  const updateStats = (ordersData: Order[]) => {
    const statsData = {
      total: ordersData.length,
      pending: ordersData.filter(o => o.status === 'pending').length,
      producing: ordersData.filter(o => o.status === 'in_progress' || o.status === 'producing').length,
      completed: ordersData.filter(o => o.status === 'completed').length,
      overdue: ordersData.filter(o => {
        if (o.status === 'completed' || !o.deadline) return false
        // 以北京时间日期判断：交期早于今天则为逾期
        return formatBeijingDate(o.deadline) < todayBeijingDate()
      }).length,
    }
    setStats(statsData)
  }

  // 筛选订单（状态 + 关键词 + 客户/调机员/材料/交期）
  const filterOrders = (ordersData: Order[], tab: string, keyword: string) => {
    const { customer, setter, material, deadline } = filtersRef.current
    let filtered = [...ordersData]

    // 状态筛选
    const statusFilter = STATUS_TAB_MAP[tab]
    if (statusFilter) {
      if (tab === 'overdue') {
        filtered = filtered.filter(o => {
          if (o.status === 'completed' || !o.deadline) return false
          return formatBeijingDate(o.deadline) < todayBeijingDate()
        })
      } else {
        filtered = filtered.filter(o => o.status === statusFilter || (statusFilter === 'in_progress' && o.status === 'producing'))
      }
    }

    // 关键词搜索
    if (keyword) {
      const kw = keyword.toLowerCase()
      filtered = filtered.filter(o =>
        o.order_no.toLowerCase().includes(kw) ||
        o.part_number?.toLowerCase().includes(kw) ||
        o.customer_name.toLowerCase().includes(kw)
      )
    }

    // 客户筛选
    if (customer) {
      filtered = filtered.filter(o => (o.customer_name || '') === customer)
    }

    // 调机员筛选
    if (setter) {
      filtered = filtered.filter(o => {
        const names = o.setter_names?.length ? o.setter_names : [o.setter_name].filter(Boolean)
        return (names as string[]).includes(setter)
      })
    }

    // 材料筛选
    if (material) {
      filtered = filtered.filter(o => (o.material || '') === material)
    }

    // 交期筛选
    if (deadline !== 'all') {
      filtered = filtered.filter(o => {
        const diff = diffDaysFromToday(o.deadline)
        if (Number.isNaN(diff)) return false
        if (deadline === 'overdue') return diff < 0 && o.status !== 'completed'
        if (deadline === 'today') return diff === 0
        if (deadline === '3d') return diff >= 0 && diff <= 3
        if (deadline === '7d') return diff >= 0 && diff <= 7
        return diff >= 0 && diff <= 31 // month
      })
    }

    setOrders(filtered)
  }

  // Tab 切换
  const handleTabChange = (tab: string) => {
    setActiveTab(tab)
    filterOrders(allOrders, tab, searchKeyword)
  }

  // 搜索（防抖过滤，避免打字每键全量重建列表）
  const handleSearch = useCallback((keyword: string) => {
    setSearchKeyword(keyword)
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      filterOrders(allOrders, activeTab, keyword)
    }, 250)
  }, [allOrders, activeTab])

  // 应用某个默认筛选项（客户/调机员/材料/交期）
  const applyFilter = (
    key: 'customer' | 'setter' | 'material' | 'deadline',
    value: string,
  ) => {
    filtersRef.current = { ...filtersRef.current, [key]: value }
    if (key === 'customer') setFilterCustomerName(value)
    if (key === 'setter') setFilterSetter(value)
    if (key === 'material') setFilterMaterial(value)
    if (key === 'deadline') setFilterDeadline(value as DeadlineKey)
    filterOrders(allOrders, activeTab, searchKeyword)
  }

  // 清除筛选
  const handleClearFilters = () => {
    filtersRef.current = { customer: '', setter: '', material: '', deadline: 'all' }
    setFilterCustomerName('')
    setFilterSetter('')
    setFilterMaterial('')
    setFilterDeadline('all')
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    filterOrders(allOrders, activeTab, searchKeyword)
  }

  // 默认筛选项数据源
  const filterOptions = useMemo(() => {
    const uniq = (arr: (string | undefined)[]) =>
      Array.from(new Set(arr.filter((v): v is string => !!v && v.trim() !== ''))).sort((a, b) =>
        a.localeCompare(b, 'zh-Hans-CN'),
      )
    const setterValues = allOrders.flatMap(o =>
      o.setter_names?.length ? o.setter_names : o.setter_name ? [o.setter_name] : [],
    )
    return {
      customers: [ALL, ...uniq(allOrders.map(o => o.customer_name))],
      setters: [ALL, ...uniq(setterValues)],
      materials: [ALL, ...uniq(allOrders.map(o => o.material))],
      deadlines: DEADLINE_OPTIONS.map(d => d.label),
    }
  }, [allOrders])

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
    } else if (activeTab !== 'all') {
      // 按当前筛选状态导出
      const statusMap: Record<string, string> = {
        'pending': 'pending',
        'in_progress': 'in_progress',
        'completed': 'completed',
        'closed': 'closed',
      }
      const status = statusMap[activeTab]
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

  // 计算进度
  const getProgress = (order: Order) => {
    if (!order.processes || order.processes.length === 0) return 0
    const completed = order.processes.filter(p => p.status === 'completed').length
    return Math.round((completed / order.processes.length) * 100)
  }

  const hasActiveFilters = !!(filterCustomerName || filterSetter || filterMaterial || filterDeadline !== 'all')

  // 到料确认
  const handleArriveConfirm = async (orderId: number) => {
    const result = await Taro.showModal({
      title: '确认到料',
      content: '确认物料已到达？将生成物料跟踪码。',
    })
    if (result.confirm) {
      try {
        const res = await Network.request({
          url: `/api/orders/${orderId}/arrive`,
          method: 'POST',
        })
        if (res.data?.code === 200) {
          Taro.showToast({ title: '到料确认成功', icon: 'success' })
          fetchOrders()
        } else {
          Taro.showToast({ title: res.data?.msg || '操作失败', icon: 'none' })
        }
      } catch (error: any) {
        Taro.showToast({ title: error?.message || '操作失败', icon: 'none' })
      }
    }
  }

  // 工序操作
  const handleProcessAction = (process: Process, action: string) => {
    setCurrentProcess(process)
    setProcessAction(action as 'start' | 'output' | 'complete' | 'exception')
    setShowProcessActionDialog(true)
  }

  // 提交工序操作
  const handleSubmitProcessAction = async (processId: number, data: ProcessActionData) => {
    try {
      const res = await Network.request({
        url: `/api/processes/${processId}/report`,
        method: 'POST',
        data,
      })
      if (res.data?.code === 200 || res.data?.id) {
        Taro.showToast({ title: '操作成功', icon: 'success' })
        fetchOrders()
      } else {
        Taro.showToast({ title: '操作失败', icon: 'none' })
      }
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '操作失败', icon: 'none' })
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
              // 切换到全部标签以显示该订单
              setActiveTab('all')
              setOrders(allOrders)
              // 设置搜索关键词高亮显示
              setSearchKeyword(trackingNo)
              // 高亮该订单
              setHighlightedOrderId(targetOrder.id)
              // 3秒后取消高亮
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

        {/* 统计条 */}
        <OrderStatsBar stats={stats} activeFilter={activeTab} onFilterChange={handleTabChange} />
      </View>

      {/* 搜索栏（固定高度区） */}
      <View className="flex-shrink-0 px-4 pt-3 pb-3 bg-background">
        <View className="flex items-center gap-2">
          <View className="flex-1 flex items-center gap-2 px-3 py-2 bg-surface-container rounded-lg">
            <Search size={16} color="#9CA3AF" />
            <Input
              className="flex-1 text-sm bg-transparent"
              placeholder="搜索订单号/料号/客户"
              value={searchKeyword}
              onInput={(e) => handleSearch(e.detail.value)}
            />
            {searchKeyword && (
              <View onClick={() => handleSearch('')}>
                <X size={14} color="#9CA3AF" />
              </View>
            )}
          </View>
          {hasActiveFilters && (
            <Button size="sm" variant="outline" onClick={handleClearFilters}>
              <Text className="text-sm">重置</Text>
            </Button>
          )}
        </View>

        {/* 默认筛选：客户 / 调机员 / 材料 / 交期 */}
        <ScrollView scrollX className="mt-2 whitespace-nowrap">
          <View className="flex items-center" style={{ gap: '8px' }}>
            <FilterChip
              icon={<Users size={13} color={filterCustomerName ? '#FFFFFF' : '#4B5563'} />}
              label={filterCustomerName || '全部客户'}
              active={!!filterCustomerName}
              options={filterOptions.customers}
              value={filterCustomerName || ALL}
              onChange={(v) => applyFilter('customer', v === ALL ? '' : v)}
            />
            <FilterChip
              icon={<Wrench size={13} color={filterSetter ? '#FFFFFF' : '#4B5563'} />}
              label={filterSetter || '全部调机员'}
              active={!!filterSetter}
              options={filterOptions.setters}
              value={filterSetter || ALL}
              onChange={(v) => applyFilter('setter', v === ALL ? '' : v)}
            />
            <FilterChip
              icon={<Boxes size={13} color={filterMaterial ? '#FFFFFF' : '#4B5563'} />}
              label={filterMaterial || '全部材料'}
              active={!!filterMaterial}
              options={filterOptions.materials}
              value={filterMaterial || ALL}
              onChange={(v) => applyFilter('material', v === ALL ? '' : v)}
            />
            <FilterChip
              icon={<CalendarClock size={13} color={filterDeadline !== 'all' ? '#FFFFFF' : '#4B5563'} />}
              label={DEADLINE_OPTIONS.find(d => d.key === filterDeadline)?.label || '全部交期'}
              active={filterDeadline !== 'all'}
              options={filterOptions.deadlines}
              value={DEADLINE_OPTIONS.find(d => d.key === filterDeadline)?.label || '全部交期'}
              onChange={(v) => {
                const hit = DEADLINE_OPTIONS.find(d => d.label === v)
                applyFilter('deadline', hit?.key || 'all')
              }}
            />
          </View>
        </ScrollView>

      </View>

      {/* 交期预警横幅（物料5天未到位 / 订单3天未完成，固定高度区） */}
      {(deliveryAlert.material.length > 0 || deliveryAlert.order.length > 0) && (
        <View className="flex-shrink-0 px-4 pb-3 bg-background">
          <View
            className="rounded-xl px-3 py-2 flex items-center justify-between"
            style={{ backgroundColor: '#FFF7E6' }}
            onClick={() => setShowDeliverAlert(!showDeliverAlert)}
          >
            <View className="flex items-center gap-2">
              <Bell size={16} color="#D97706" />
              <Text className="block text-sm font-medium" style={{ color: '#B45309' }}>
                交期预警
              </Text>
              <Text className="block text-xs" style={{ color: '#B45309' }}>
                物料 {deliveryAlert.material.length} 单 · 交期 {deliveryAlert.order.length} 单
              </Text>
            </View>
            {showDeliverAlert
              ? <ChevronUp size={16} color="#D97706" />
              : <ChevronDown size={16} color="#D97706" />}
          </View>

          {showDeliverAlert && (
            <View className="mt-2 rounded-xl p-3 flex flex-col gap-2" style={{ backgroundColor: '#FFFDF5', border: '1px solid #FDE68A' }}>
              {deliveryAlert.material.length > 0 && (
                <>
                  <Text className="block text-xs font-semibold" style={{ color: '#B45309' }}>⚠️ 物料待到位（超5天）</Text>
                  {deliveryAlert.material.map((m: any) => (
                    <View key={`m-${m.id}`} className="flex items-center justify-between">
                      <Text className="flex-1 block text-xs" style={{ color: '#92400E' }}>
                        {m.order_no} · {m.customer_name} · {m.part_number}
                      </Text>
                      <Text className="block text-xs font-medium" style={{ color: '#D97706' }}>{m.days}</Text>
                    </View>
                  ))}
                </>
              )}
              {deliveryAlert.order.length > 0 && (
                <>
                  <Text className="block text-xs font-semibold mt-1" style={{ color: '#B45309' }}>⏰ 订单交期预警（逾期 / 3天内到期 / 超3天未完成）</Text>
                  {deliveryAlert.order.map((o: any) => (
                    <View key={`o-${o.id}`} className="flex items-center justify-between">
                      <Text className="flex-1 block text-xs" style={{ color: '#92400E' }}>
                        {o.order_no} · {o.customer_name} · {o.part_number}
                      </Text>
                      <Text
                        className="block text-xs font-medium"
                        style={{ color: o.reason === 'overdue' ? '#DC2626' : '#D97706' }}
                      >
                        {o.days}
                      </Text>
                    </View>
                  ))}
                </>
              )}
            </View>
          )}
        </View>
      )}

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
                setSearchKeyword(order.order_no)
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
              <Text className="text-base text-muted-foreground mb-4">暂无订单</Text>
              {canManage && (
                <Button onClick={handleCreate}>
                  <Plus size={16} color="#fff" />
                  <Text className="ml-1 text-white">新建订单</Text>
                </Button>
              )}
            </View>
          ) : (
            <View className="flex flex-col gap-3">
              {orders.map(order => (
                <OrderCard
                  key={order.id}
                  order={{
                    id: order.id,
                    order_no: order.order_no,
                    customer_name: order.customer_name,
                    product_name: order.product_name || '',
                    part_number: order.part_number || '',
                    quantity: order.quantity,
                    priority: order.priority,
                    status: order.status,
                    deadline: order.deadline || '',
                    progress: getProgress(order),
                    processes: order.processes || [],
                    created_at: order.created_at || '',
                    updated_at: order.updated_at || '',
                    tracking_no: order.tracking_no,
                    material_status: order.material_status,
                    arrival_date: order.arrival_date,
                    completed_quantity: order.completed_quantity,
                    thumbnail: thumbs[String(order.id)],
                  }}
                  batchMode={batchMode}
                  selected={selectedOrders.includes(order.id)}
                  highlighted={highlightedOrderId === order.id}
                  onToggleSelect={() => handleToggleSelect(order.id)}
                  onLongPress={() => canManage && setBatchMode(true)}
                  onClick={() => !batchMode && handleEdit(order)}
                  onMoreClick={() => !batchMode && handleOpenAction(order)}
                  onProcessAction={canManage ? handleProcessAction : undefined}
                  onArriveConfirm={canManage ? handleArriveConfirm : undefined}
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
          }}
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

      {/* 工序操作弹窗 */}
      <ProcessActionDialog
        open={showProcessActionDialog}
        onOpenChange={setShowProcessActionDialog}
        process={currentProcess}
        action={processAction}
        onSubmit={handleSubmitProcessAction}
      />
    </View>
  )
}


/** 默认筛选胶囊：点击弹出选项，选中后高亮 */
function FilterChip({
  icon,
  label,
  value,
  options,
  active,
  onChange,
}: {
  icon: ReactNode
  label: string
  value: string
  options: string[]
  active: boolean
  onChange: (value: string) => void
}) {
  const index = Math.max(0, options.indexOf(value))
  return (
    <Picker
      mode="selector"
      range={options}
      value={index}
      onChange={(e) => onChange(options[Number(e.detail.value)] || options[0])}
    >
      <View
        className="flex items-center flex-shrink-0"
        style={{
          gap: '4px',
          padding: '6px 10px',
          borderRadius: '999px',
          backgroundColor: active ? '#1E40AF' : '#F3F4F6',
          border: active ? '1px solid #1E40AF' : '1px solid #E5E7EB',
        }}
      >
        {icon}
        <Text
          className="text-sm"
          style={{
            color: active ? '#FFFFFF' : '#374151',
            maxWidth: '170px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </Text>
        <ChevronDown size={12} color={active ? '#FFFFFF' : '#6B7280'} />
      </View>
    </Picker>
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
