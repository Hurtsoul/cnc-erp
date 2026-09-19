import { useState, useEffect, useRef } from 'react'
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro, { usePullDownRefresh, useShareAppMessage } from '@tarojs/taro'
import { Network } from '@/network'
import { trackAction, trackPerformance } from '@/utils/analytics'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { User, Pencil, Save, Play, Square, Wrench, Settings, Search, X, ChevronDown, Check, ListChecks, Package } from 'lucide-react-taro'
import { formatTime } from '@/utils/time'

interface Order {
  id: number
  order_no: string
  customer_name: string
  product_name: string
  part_number: string
  quantity: number
  completed_quantity: number
  status: string
  deadline: string
}

interface MachineOperator {
  employeeId: number
  employeeName: string
  employeeNo: string
  startTime: string
  recordId: number
  partNumber?: string
  processName?: string
  cavityCount?: number
  setupTime?: number
  outputQuantity?: number
  productionTime?: number
  orderId?: number
  orderNo?: string
  processId?: number
}

interface Machine {
  id: number
  name: string
  machine_no: string
  status: string
  machine_status?: string // 机器状态：开机、调机、修机
  currentOperator?: MachineOperator | null
  productionInfo?: ProductionInfo | null // 机器的生产信息（独立于操作员）
  isRunning: boolean
  totalProduced?: number
}

interface ProductionInfo {
  id: number
  machine_id: number
  partNumber?: string
  processName?: string
  cavityCount?: number
  setupTime?: number
  outputQuantity?: number
  productionTime?: number
  orderId?: number
  orderNo?: string
  processId?: number
  setupPerson?: string
}

interface EditingInfo {
  partNumber: string
  processName: string
  cavityCount: string
  setupTime: string
  outputQuantity: string
  productionTime: string
  setupPerson: string
  orderId?: number
  orderNo?: string
  processId?: number
  selectedProcessName?: string
  selectedProcessIds?: number[] // 多选工序ID列表
  selectedProcessNames?: string[] // 多选工序名称列表
}

export default function SchedulePage() {
  const [machines, setMachines] = useState<Machine[]>([])
  const [selectedDate] = useState(new Date().toISOString().split('T')[0])
  const [isLoading, setIsLoading] = useState(false)
  const [editingMachine, setEditingMachine] = useState<number | null>(null)
  const [canManage, setCanManage] = useState(false) // 管理员或已授权用户
  const [scrollToId, setScrollToId] = useState<string>('') // 滚动位置记录

  useShareAppMessage(() => ({
    title: 'CNC 排程管理',
    path: '/pages/schedule/index',
  }))

  // 防抖定时器引用
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 输入值的临时存储，解决快速输入时文字回退问题
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editingInfoRef = useRef<any>({
    partNumber: '',
    processName: '',
    cavityCount: '1',
    setupTime: '0',
    outputQuantity: '0',
    productionTime: '0',
    setupPerson: '',
    orderId: undefined,
    orderNo: undefined,
    selectedProcessIds: [],
    selectedProcessNames: [],
    processId: undefined,
    selectedProcessName: undefined
  })
  
  // 防抖更新输入值的函数 - 快速输入时不会频繁触发状态更新
  const updateEditingInfoDebounced = (key: string, value: string | number | undefined | number[] | string[]) => {
    // 立即更新 ref，确保输入流畅
    editingInfoRef.current[key] = value
    // 清除之前的定时器
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }
    // 防抖更新 state（延迟 100ms）
    debounceTimerRef.current = setTimeout(() => {
      setEditingInfo({ ...editingInfoRef.current })
    }, 100)
  }
  
  // 同步更新 state 和 ref 的函数（用于一次性操作，如选择订单、选择工序）
  const updateEditingInfoSync = (newInfo: Partial<EditingInfo>) => {
    // 同时更新 ref 和 state
    editingInfoRef.current = { ...editingInfoRef.current, ...newInfo }
    setEditingInfo({ ...editingInfoRef.current })
  }
  
  // 统一的滚动位置保持函数 - 小程序端需要先清空再设置才能触发滚动
  const preserveScrollPosition = () => {
    if (editingMachine) {
      const targetId = `machine-${editingMachine}`
      // 先清空，强制 ScrollView 重新识别目标
      setScrollToId('')
      // 立即设置目标值
      setTimeout(() => {
        setScrollToId(targetId)
      }, 10)
      // 多次延迟设置，确保在各种情况下都能滚动
      setTimeout(() => {
        setScrollToId('')
        setTimeout(() => setScrollToId(targetId), 5)
      }, 100)
      setTimeout(() => {
        setScrollToId('')
        setTimeout(() => setScrollToId(targetId), 5)
      }, 200)
      setTimeout(() => {
        setScrollToId('')
        setTimeout(() => setScrollToId(targetId), 5)
      }, 350)
    }
  }
  
  const [editingInfo, setEditingInfo] = useState<EditingInfo>({
    partNumber: '',
    processName: '',
    cavityCount: '1',
    setupTime: '0',
    outputQuantity: '0',
    productionTime: '0',
    setupPerson: '',
    orderId: undefined,
    orderNo: undefined,
    selectedProcessIds: [],
    selectedProcessNames: []
  })
  // 订单选择相关
  const [showOrderDialog, setShowOrderDialog] = useState(false)
  const [orders, setOrders] = useState<Order[]>([])
  const [orderSearch, setOrderSearch] = useState('')
  const [loadingOrders, setLoadingOrders] = useState(false)
  // 工序选择相关
  const [processes, setProcesses] = useState<Process[]>([])
  const [showProcessDialog, setShowProcessDialog] = useState(false)

  interface Process {
    id: number
    process_name: string
    sequence: number
    status: string
  }

  useEffect(() => {
    const initAuth = async () => {
      let userInfo = Taro.getStorageSync('userInfo')
      
      if (!userInfo?.id) {
        Taro.redirectTo({ url: '/pages/login/index' })
        return
      }
      
      try {
        const res = await Network.request({
          url: `/api/auth/check-manage-permission?employee_id=${userInfo.id}`
        })
        if (res.data?.data) {
          const { canManage: canManageRes, role, can_manage } = res.data.data
          userInfo = { 
            ...userInfo, 
            role: role || 'employee',
            can_manage: can_manage || canManageRes || false
          }
          Taro.setStorageSync('userInfo', userInfo)
        }
      } catch (error) {
        console.error('[排程页面] 获取权限失败:', error)
      }
      
      // 管理员或有管理权限的用户都可以操作
      const hasManagePermission = userInfo?.role === 'admin' || userInfo?.can_manage === true
      setCanManage(hasManagePermission)
    }
    
    initAuth()
  }, [])

  useEffect(() => {
    loadData()
  }, [selectedDate])

  // 下拉刷新
  usePullDownRefresh(() => {
    loadData()
    Taro.stopPullDownRefresh()
  })

  const loadData = async () => {
    setIsLoading(true)
    const startAt = Date.now()
    try {
      const machinesRes = await Network.request({
        url: '/api/machines/status/operators',
        method: 'GET'
      })


      if (machinesRes.data?.data) {
        setMachines(machinesRes.data.data as Machine[])
      }
      trackPerformance('load_machines', Date.now() - startAt)
    } catch (error) {
      console.error('加载数据失败:', error)
    } finally {
      setIsLoading(false)
    }
  }

  // 搜索订单
  const searchOrders = async (keyword: string) => {
    if (!keyword.trim()) {
      setOrders([])
      return
    }
    setLoadingOrders(true)
    try {
      const res = await Network.request({
        url: `/api/orders/search?keyword=${encodeURIComponent(keyword)}&status=pending,producing`,
        method: 'GET'
      })
      if (res.data?.data) {
        setOrders(res.data.data)
      }
    } catch (error) {
      console.error('搜索订单失败:', error)
      setOrders([])
    } finally {
      setLoadingOrders(false)
    }
  }

  // 选择订单
  const selectOrder = async (order: Order) => {
    updateEditingInfoSync({
      partNumber: order.part_number || '',
      processName: order.product_name || '',
      orderId: order.id,
      orderNo: order.order_no,
      processId: undefined,
      selectedProcessName: undefined,
      selectedProcessIds: [],
      selectedProcessNames: []
    })
    setShowOrderDialog(false)
    setOrderSearch('')
    setOrders([])
    
    // 获取该订单的工序列表
    try {
      const res = await Network.request({
        url: `/api/processes/order/${order.id}`,
        method: 'GET'
      })
      // 兼容两种返回格式
      const processList = res.data?.data || res.data
      if (processList && Array.isArray(processList)) {
        setProcesses(processList)
        // 如果有工序，自动弹出工序选择
        if (processList.length > 0) {
          setShowProcessDialog(true)
        } else {
          // 没有工序，延迟保持滚动位置
          setTimeout(() => preserveScrollPosition(), 50)
          setTimeout(() => preserveScrollPosition(), 150)
        }
      } else {
        // 没有工序数据，延迟保持滚动位置
        setTimeout(() => preserveScrollPosition(), 50)
        setTimeout(() => preserveScrollPosition(), 150)
      }
    } catch (error) {
      console.error('获取工序失败:', error)
      // 错误时也要保持滚动位置
      setTimeout(() => preserveScrollPosition(), 50)
      setTimeout(() => preserveScrollPosition(), 150)
    }
  }

  // 获取订单工序
  const fetchProcesses = async (orderId: number) => {
    try {
      const res = await Network.request({
        url: `/api/processes/order/${orderId}`,
        method: 'GET'
      })
      const processList = res.data?.data || res.data
      if (processList && Array.isArray(processList)) {
        setProcesses(processList)
      } else {
        setProcesses([])
      }
    } catch (error) {
      console.error('获取工序失败:', error)
      setProcesses([])
    }
  }

  // 选择工序（多选模式）
  const toggleProcess = (process: Process) => {
    const currentIds = editingInfo.selectedProcessIds || []
    const currentNames = editingInfo.selectedProcessNames || []
    
    if (currentIds.includes(process.id)) {
      // 取消选中
      updateEditingInfoSync({
        selectedProcessIds: currentIds.filter(id => id !== process.id),
        selectedProcessNames: currentNames.filter((_, i) => currentIds[i] !== process.id)
      })
    } else {
      // 添加选中
      updateEditingInfoSync({
        selectedProcessIds: [...currentIds, process.id],
        selectedProcessNames: [...currentNames, process.process_name]
      })
    }
  }

  // 确认选择工序
  const confirmProcessSelection = () => {
    const ids = editingInfoRef.current.selectedProcessIds || []
    const names = editingInfoRef.current.selectedProcessNames || []
    
    if (ids.length > 0) {
      updateEditingInfoSync({
        processId: ids[0], // 兼容旧字段
        selectedProcessName: names.join(', '),
        processName: names.join(', ')
      })
    }
    setShowProcessDialog(false)
    
    // 延迟保持滚动位置，确保对话框先关闭
    setTimeout(() => preserveScrollPosition(), 50)
    setTimeout(() => preserveScrollPosition(), 150)
  }

  // 清除选择的订单
  const clearSelectedOrder = () => {
    updateEditingInfoSync({
      orderId: undefined,
      orderNo: undefined,
      processId: undefined,
      selectedProcessName: undefined,
      selectedProcessIds: [],
      selectedProcessNames: [],
      partNumber: '',
      processName: ''
    })
    setProcesses([])
  }

  const handleEditInfo = (machine: Machine) => {
    // 从productionInfo读取生产信息（独立于操作员）
    const pInfo: ProductionInfo = machine.productionInfo || { id: 0, machine_id: machine.id }
    
    const initInfo: EditingInfo = {
      partNumber: pInfo.partNumber || '',
      processName: pInfo.processName || '',
      cavityCount: String(pInfo.cavityCount || 1),
      setupTime: String(pInfo.setupTime || 0),
      outputQuantity: String(pInfo.outputQuantity || 0),
      productionTime: String(pInfo.productionTime || 0),
      setupPerson: pInfo.setupPerson || '',
      orderId: pInfo.orderId,
      orderNo: pInfo.orderNo,
      selectedProcessIds: [],
      selectedProcessNames: []
    }
    
    // 如果没有productionInfo，尝试从本地存储读取上次输入
    if (!pInfo.partNumber && !pInfo.processName) {
      try {
        const lastData = Taro.getStorageSync('schedule_last_input')
        if (lastData) {
          initInfo.partNumber = lastData.partNumber || ''
          initInfo.processName = lastData.processName || ''
          initInfo.cavityCount = String(lastData.cavityCount || 1)
          initInfo.setupTime = String(lastData.setupTime || 0)
          initInfo.outputQuantity = String(lastData.outputQuantity || 0)
          initInfo.productionTime = String(lastData.productionTime || 0)
          initInfo.setupPerson = lastData.setupPerson || ''
          initInfo.orderId = undefined
          initInfo.orderNo = undefined
        }
      } catch {
        // 使用默认值
      }
    }
    
    // 同时更新 ref 和 state
    editingInfoRef.current = initInfo
    setEditingInfo(initInfo)
    setEditingMachine(machine.id)
  }

  const handleSaveInfo = async (machine: Machine) => {
    const userInfo = Taro.getStorageSync('userInfo')
    const userId = userInfo?.id

    // 必填校验：所有生产信息字段必须填写完整，否则不允许录入（保证报表数据完整）
    const trim = (v: string) => (v === undefined || v === null ? '' : String(v).trim())
    // 使用 ref 获取最新输入值，避免防抖期间 state 未更新导致提交旧数据/丢失输入
    const info = editingInfoRef.current || editingInfo
    // 文本字段：只作非空校验；数字字段：非空且需要是有效数字
    const textKeys = ['partNumber', 'processName', 'setupPerson']
    const requiredChecks: Array<{ key: string; label: string; value: string }> = [
      { key: 'partNumber', label: '产品型号', value: trim(info.partNumber) },
      { key: 'processName', label: '工序名称', value: trim(info.processName) },
      { key: 'cavityCount', label: '模具腔数', value: trim(info.cavityCount) },
      { key: 'setupTime', label: '调机时间', value: trim(info.setupTime) },
      { key: 'outputQuantity', label: '班产数量', value: trim(info.outputQuantity) },
      { key: 'productionTime', label: '生产时间', value: trim(info.productionTime) },
      { key: 'setupPerson', label: '调机员', value: trim(info.setupPerson) }
    ]
    const missing = requiredChecks
      .filter(item => {
        if (item.value === '') return true // 空值必缺
        if (textKeys.includes(item.key)) return false // 文本字段非空即通过
        return Number.isNaN(Number(item.value)) // 数字字段需为有效数字
      })
      .map(item => item.label)

    // 数字字段需为非负数（允许填 0）
    const numericKeys = ['cavityCount', 'setupTime', 'outputQuantity', 'productionTime']
    const negativeField = requiredChecks
      .filter(item => numericKeys.includes(item.key) && item.value !== '' && Number(item.value) < 0)
      .map(item => item.label)

    if (missing.length > 0) {
      Taro.showModal({
        title: '生产信息未填全',
        content: `以下信息未填写或格式不正确，无法录入：\n${missing.join('、')}\n\n请填写完整后再提交。`,
        showCancel: false,
        confirmText: '去填写'
      })
      return
    }
    if (negativeField.length > 0) {
      Taro.showToast({ title: `${negativeField[0]}不能为负数`, icon: 'none' })
      return
    }

    // 先保存当前编辑的机器ID，用于滚动定位
    const currentEditingMachine = editingMachine

    try {
      await Network.request({
        url: `/api/machines/${machine.id}/production-info`,
        method: 'POST',
        data: {
          part_number: info.partNumber || undefined,
          process_name: info.processName || undefined,
          cavity_count: info.cavityCount ? parseInt(info.cavityCount) : undefined,
          setup_time: info.setupTime ? parseInt(info.setupTime) : undefined,
          output_quantity: info.outputQuantity ? parseInt(info.outputQuantity) : undefined,
          production_time: info.productionTime ? parseInt(info.productionTime) : undefined,
          setup_person: info.setupPerson || undefined,
          order_id: info.orderId || undefined,
          order_no: info.orderNo || undefined,
          process_id: info.processId || undefined,
          process_ids: info.selectedProcessIds || undefined, // 多选工序ID列表
          updated_by: userId
        }
      })

      Taro.setStorageSync('schedule_last_input', {
        partNumber: info.partNumber,
        processName: info.processName,
        cavityCount: info.cavityCount,
        setupTime: info.setupTime,
        outputQuantity: info.outputQuantity,
        productionTime: info.productionTime,
        setupPerson: info.setupPerson
      })

      trackAction('save_production_info', { hasOrder: Boolean(info.orderId) })

      // 根据是否关联订单显示不同的提示
      if (info.orderId && info.outputQuantity) {
        Taro.showToast({ 
          title: `已记录${info.outputQuantity}件到订单`, 
          icon: 'success' 
        })
      } else {
        Taro.showToast({ title: '保存成功', icon: 'success' })
      }
      
      // 保存成功后，只更新当前机器的数据，不刷新整个列表
      setEditingMachine(null)
      
      // 保持滚动位置 - 使用保存的机器ID，多次设置确保生效
      const targetId = `machine-${currentEditingMachine}`
      setScrollToId('')
      setTimeout(() => setScrollToId(targetId), 10)
      setTimeout(() => {
        setScrollToId('')
        setTimeout(() => setScrollToId(targetId), 5)
      }, 100)
      setTimeout(() => {
        setScrollToId('')
        setTimeout(() => setScrollToId(targetId), 5)
      }, 200)
      setTimeout(() => {
        setScrollToId('')
        setTimeout(() => setScrollToId(targetId), 5)
      }, 350)
      
      // 刷新数据，使用静默刷新（不显示加载状态）
      try {
        const machinesRes = await Network.request({
          url: '/api/machines/status/operators',
          method: 'GET'
        })
        if (machinesRes.data?.data) {
          setMachines(machinesRes.data.data as Machine[])
        }
      } catch (e) {
        console.error('刷新数据失败:', e)
      }
      
      // 再次确保滚动位置（数据刷新后可能丢失）
      preserveScrollPosition()
    } catch (error) {
      console.error('保存失败:', error)
      Taro.showToast({ title: '保存失败', icon: 'error' })
    }
  }

  const handleUpdateMachineStatus = async (machineId: number, status: string) => {
    const userInfo = Taro.getStorageSync('userInfo')
    
    // 记录当前编辑的机器，用于保持滚动位置
    setEditingMachine(machineId)
    
    try {
      await Network.request({
        url: `/api/machines/${machineId}/machine-status`,
        method: 'PUT',
        data: { machine_status: status, employee_id: userInfo?.id }
      })
      Taro.showToast({ title: '状态已更新', icon: 'success' })
      
      // 静默刷新数据（不显示加载状态，避免页面跳动）
      try {
        const machinesRes = await Network.request({
          url: '/api/machines/status/operators',
          method: 'GET'
        })
        if (machinesRes.data?.data) {
          setMachines(machinesRes.data.data as Machine[])
        }
      } catch (e) {
        console.error('刷新数据失败:', e)
      }
      
      // 保持滚动位置，确保页面不跳到顶部
      preserveScrollPosition()
    } catch (error: any) {
      console.error('更新状态失败:', error)
      const errorMsg = error?.data?.message || error?.message || '更新失败'
      Taro.showToast({ title: errorMsg, icon: 'error', duration: 3000 })
    }
  }

  // 统计各状态的机器数量
  // 运行状态：有员工上机的机器（isRunning 为 true）
  const runningCount = machines.filter(m => m.isRunning).length
  // 空闲状态：没有员工上机且 machine_status 不是 '调机' 或 '修机'
  const idleCount = machines.filter(m => !m.isRunning && m.machine_status !== '调机' && m.machine_status !== '修机').length
  const adjustingCount = machines.filter(m => m.machine_status === '调机').length
  const repairingCount = machines.filter(m => m.machine_status === '修机').length
  
  // 按照数字顺序排序所有机器
  const sortedMachines = [...machines].sort((a, b) => {
    const numA = parseInt(a.machine_no.replace('CNC-', ''))
    const numB = parseInt(b.machine_no.replace('CNC-', ''))
    return numA - numB
  })

  return (
    <View className="min-h-screen bg-slate-100">
      {/* 顶部标题栏 */}
      <View className="bg-gradient-to-r from-slate-800 to-slate-700 px-4 py-5 shadow-lg">
        <View className="flex flex-row items-center">
          <Image 
            src="https://code.coze.cn/api/sandbox/coze_coding/file/proxy?expire_time=-1&file_path=assets%2Flogohumcolor.png&nonce=08ff2509-8bf0-419c-bab3-7e546f3da335&project_id=7640453239866982454&sign=3fee1db69844434785875b0f40ebbdb0a5323e4c1b2f899edebfa4b43a06292f"
            className="w-16 h-16 mr-3"
            mode="aspectFit"
          />
          <View className="flex-1">
            <Text className="block text-white text-xl font-bold">排程管理</Text>
            <Text className="block text-slate-300 text-sm mt-1">{selectedDate}</Text>
          </View>
        </View>
        
        {/* 状态统计条 */}
        <View className="flex flex-row mt-4 bg-slate-800 rounded-xl p-3">
          <View className="flex-1 flex flex-row items-center justify-center">
            <View className="w-3 h-3 rounded-full bg-emerald-400 mr-2" />
            <Text className="text-slate-200 text-xs">运行</Text>
            <Text className="text-emerald-400 font-bold text-base ml-1">{runningCount}</Text>
          </View>
          <View className="w-px bg-slate-600 mx-1" />
          <View className="flex-1 flex flex-row items-center justify-center">
            <View className="w-3 h-3 rounded-full bg-slate-400 mr-2" />
            <Text className="text-slate-200 text-xs">空闲</Text>
            <Text className="text-slate-300 font-bold text-base ml-1">{idleCount}</Text>
          </View>
          <View className="w-px bg-slate-600 mx-1" />
          <View className="flex-1 flex flex-row items-center justify-center">
            <View className="w-3 h-3 rounded-full bg-amber-400 mr-2" />
            <Text className="text-slate-200 text-xs">调机</Text>
            <Text className="text-amber-400 font-bold text-base ml-1">{adjustingCount}</Text>
          </View>
          <View className="w-px bg-slate-600 mx-1" />
          <View className="flex-1 flex flex-row items-center justify-center">
            <View className="w-3 h-3 rounded-full bg-red-400 mr-2" />
            <Text className="text-slate-200 text-xs">修机</Text>
            <Text className="text-red-400 font-bold text-base ml-1">{repairingCount}</Text>
          </View>
        </View>

        {/* 3D方块机台状态展示 - 4行显示，按数字顺序排序 */}
        <View className="mt-3 bg-slate-800 rounded-xl p-3">
          <View className="flex flex-row flex-wrap" style={{ gap: '6px' }}>
            {sortedMachines.map((machine) => {
              // 提取数字部分，例如 "CNC-01" -> "01"
              const machineNumber = machine.machine_no.replace('CNC-', '')
              
              // 根据机器状态确定颜色
              // 优先根据 machine_status 判断（调机、修机），然后才根据 isRunning 判断
              let bgColor, shadowColor
              if (machine.machine_status === '调机') {
                // 调机 - 黄色（管理员手动设置，不受上下机影响）
                bgColor = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'
                shadowColor = 'rgba(245, 158, 11, 0.4)'
              } else if (machine.machine_status === '修机') {
                // 修机 - 红色（管理员手动设置，不受上下机影响）
                bgColor = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'
                shadowColor = 'rgba(239, 68, 68, 0.4)'
              } else if (machine.isRunning) {
                // 有员工上机 - 绿色（运行）
                bgColor = 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                shadowColor = 'rgba(16, 185, 129, 0.4)'
              } else {
                // 空闲 - 灰色（无员工上机）
                bgColor = 'linear-gradient(135deg, #64748b 0%, #475569 100%)'
                shadowColor = 'rgba(100, 116, 139, 0.4)'
              }
              
              return (
                <View
                  key={machine.id}
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '4px',
                    background: bgColor,
                    boxShadow: `0 2px 6px ${shadowColor}, inset 0 1px 0 rgba(255,255,255,0.2)`,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                    transform: 'translateZ(0)',
                  }}
                >
                  {/* 3D高光效果 */}
                  <View style={{
                    position: 'absolute',
                    top: '2px',
                    left: '2px',
                    right: '2px',
                    height: '50%',
                    borderRadius: '2px 2px 50% 50%',
                    background: 'linear-gradient(180deg, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0) 100%)',
                    pointerEvents: 'none',
                  }}
                  />
                  {/* 机台编号（只显示数字） */}
                  <Text
                    style={{
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      textShadow: '0 1px 2px rgba(0,0,0,0.3)',
                      zIndex: 1,
                    }}
                  >
                    {machineNumber}
                  </Text>
                </View>
              )
            })}
          </View>
        </View>
      </View>

      {/* 设备列表 */}
      <ScrollView 
        scrollY 
        scrollWithAnimation
        scrollIntoView={scrollToId}
        className="p-4" 
        style={{ height: 'calc(100vh - 180px)' }}
      >
        {isLoading ? (
          <View className="flex items-center justify-center py-16">
            <Text className="text-slate-500">加载中...</Text>
          </View>
        ) : (
          <View className="space-y-3">
            {machines.map((machine) => (
              <Card 
                key={machine.id} 
                id={`machine-${machine.id}`}
                className="overflow-hidden border-0 shadow-md bg-white"
              >
                {/* 状态指示条 */}
                <View className={`h-1 ${machine.isRunning ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                
                <CardContent className="p-4">
                  {/* 机器标题行 */}
                  <View className="flex flex-row items-center justify-between mb-3">
                    <View className="flex flex-row items-center">
                      <View
                        className={`w-10 h-10 rounded-lg flex items-center justify-center mr-3 ${
                          machine.isRunning 
                            ? 'bg-emerald-100' 
                            : 'bg-slate-100'
                        }`}
                      >
                        <Text
                          className={`font-bold text-base ${
                            machine.isRunning 
                              ? 'text-emerald-600' 
                              : 'text-slate-500'
                          }`}
                        >
                          {machine.machine_no.replace('CNC-', '')}
                        </Text>
                      </View>
                      <View>
                        <Text className="font-semibold text-slate-800">{machine.machine_no}</Text>
                        <Text className="text-slate-400 text-xs">{machine.name}</Text>
                      </View>
                    </View>
                    
                    {machine.isRunning ? (
                      <View className="flex flex-row items-center bg-emerald-50 px-3 py-1 rounded-full">
                        <Play size={16} color="#10b981" className="mr-1" />
                        <Text className="text-emerald-600 text-sm font-medium">运行中</Text>
                      </View>
                    ) : (
                      <View className="flex flex-row items-center bg-slate-100 px-3 py-1 rounded-full">
                        <Square size={16} color="#94a3b8" className="mr-1" />
                        <Text className="text-slate-500 text-sm">空闲</Text>
                      </View>
                    )}
                  </View>

                  {/* 机器状态选择器 */}
                  <View className="flex flex-row items-center mb-3 bg-slate-50 rounded-lg p-2">
                    <Text className="text-slate-500 text-sm mr-2">机器状态:</Text>
                    <View className="flex flex-row flex-1">
                      {['开机', '调机', '修机'].map((status) => (
                        <View
                          key={status}
                          className={`flex-1 mx-1 py-2 rounded-lg flex flex-row items-center justify-center ${
                            (machine.machine_status || '开机') === status
                              ? status === '开机'
                                ? 'bg-emerald-500'
                                : status === '调机'
                                  ? 'bg-amber-500'
                                  : 'bg-red-500'
                              : 'bg-white border border-slate-200'
                          } ${!canManage ? 'opacity-60' : ''}`}
                          onClick={() => canManage && handleUpdateMachineStatus(machine.id, status)}
                        >
                          {status === '开机' && <Play size={14} color={(machine.machine_status || '开机') === status ? '#fff' : '#10b981'} className="mr-1" />}
                          {status === '调机' && <Settings size={14} color={(machine.machine_status || '开机') === status ? '#fff' : '#f59e0b'} className="mr-1" />}
                          {status === '修机' && <Wrench size={14} color={(machine.machine_status || '开机') === status ? '#fff' : '#ef4444'} className="mr-1" />}
                          <Text className={`text-xs font-medium ${
                            (machine.machine_status || '开机') === status ? 'text-white' : 'text-slate-600'
                          }`}
                          >
                            {status}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>

                  {/* 操作员工信息 */}
                  {machine.currentOperator && (
                    <View className="bg-slate-50 rounded-xl p-3 mb-3">
                      {/* 操作员 */}
                      <View className="flex flex-row items-center justify-between mb-3 pb-3 border-b border-slate-200">
                        <View className="flex flex-row items-center">
                          <View className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center mr-2">
                            <User size={16} color="#10b981" />
                          </View>
                          <View>
                            <Text className="text-slate-800 font-medium">
                              {machine.currentOperator.employeeName}
                            </Text>
                            <Text className="text-slate-400 text-xs">
                              {formatTime(machine.currentOperator.startTime)} 上机
                            </Text>
                          </View>
                        </View>
                      </View>

                      {/* 生产信息展示/编辑 */}
                      {editingMachine === machine.id ? (
                        <View className="space-y-3">
                          {/* 操作员提示：显示产量记录给谁 */}
                          {machine.currentOperator && (
                            <View className="bg-emerald-50 rounded-lg p-3 border border-emerald-200 flex flex-row items-center">
                              <View className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center mr-2">
                                <User size={16} color="#10b981" />
                              </View>
                              <View className="flex-1">
                                <Text className="text-emerald-700 font-medium text-sm">
                                  产量将记录给：{machine.currentOperator.employeeName}
                                </Text>
                                <Text className="text-emerald-500 text-xs">
                                  员工编号：{machine.currentOperator.employeeNo}
                                </Text>
                              </View>
                            </View>
                          )}
                          <View className="bg-white rounded-lg p-3 border border-slate-200">
                            <Text className="text-slate-500 text-xs mb-2">生产信息</Text>
                            <View className="space-y-2">
                              {/* 关联订单显示 */}
                              {editingInfo.orderNo && (
                                <View className="bg-blue-50 rounded-lg px-3 py-2 flex flex-row items-center justify-between">
                                  <View className="flex flex-row items-center">
                                    <Text className="text-blue-600 text-xs">关联订单: </Text>
                                    <Text className="text-blue-700 text-sm font-medium">{editingInfo.orderNo}</Text>
                                  </View>
                                  <View onClick={clearSelectedOrder}>
                                    <X size={16} color="#3b82f6" />
                                  </View>
                                </View>
                              )}
                              {/* 选择的工序显示 */}
                              {(editingInfo.selectedProcessIds?.length || 0) > 0 && (
                                <View className="bg-emerald-50 rounded-lg px-3 py-2 flex flex-row items-center justify-between">
                                  <View className="flex flex-row items-center flex-1">
                                    <Text className="text-emerald-600 text-xs">已选工序: </Text>
                                    <Text className="text-emerald-700 text-sm font-medium flex-1" numberOfLines={1}>{editingInfo.selectedProcessName}</Text>
                                  </View>
                                  <View className="flex flex-row items-center">
                                    <View className="bg-emerald-500 rounded-full px-2 py-1 mr-2">
                                      <Text className="text-white text-xs">{editingInfo.selectedProcessIds?.length}</Text>
                                    </View>
                                    <View onClick={() => { setShowProcessDialog(true) }}>
                                      <Text className="text-emerald-500 text-xs">修改</Text>
                                    </View>
                                  </View>
                                </View>
                              )}
                              {/* 工序选择按钮（有工序列表时显示） */}
                              {editingInfo.orderId && processes.length > 0 && !editingInfo.selectedProcessName && (
                                <View 
                                  className="bg-slate-100 rounded-lg px-3 py-2 flex flex-row items-center justify-center"
                                  onClick={() => { setShowProcessDialog(true) }}
                                >
                                  <Text className="text-slate-600 text-sm">选择工序</Text>
                                  <ChevronDown size={16} color="#64748b" />
                                </View>
                              )}
                              {/* 料号：选择订单后自动填入，不可修改 */}
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">料号:</Text>
                                <View className="flex-1 flex flex-row items-center gap-2">
                                  <View className={`flex-1 rounded-lg px-3 py-2 ${editingInfo.orderId ? 'bg-emerald-50 border border-emerald-200' : 'bg-slate-100'}`}>
                                    {editingInfo.orderId ? (
                                      <Text className="text-emerald-700 font-medium">{editingInfo.partNumber || '-'}</Text>
                                    ) : (
                                      <Input
                                        placeholder="请输入料号"
                                        placeholderClass="text-slate-400"
                                        className="text-slate-800 text-sm"
                                        value={editingInfoRef.current.partNumber}
                                        onInput={(e) => updateEditingInfoDebounced('partNumber', e.detail.value)}
                                      />
                                    )}
                                  </View>
                                  <View 
                                    className={`${editingInfo.orderId ? 'bg-slate-300' : 'bg-blue-500'} rounded-lg px-3 py-2 flex flex-row items-center`}
                                    onClick={() => { if (!editingInfo.orderId) { setShowOrderDialog(true) } }}
                                  >
                                    <Search size={14} color="#fff" />
                                  </View>
                                </View>
                              </View>
                              {/* 关联订单显示 */}
                              {editingInfo.orderId && (
                                <View className="flex flex-row items-center bg-blue-50 rounded-lg px-3 py-2 mx-2">
                                  <Package size={14} color="#3b82f6" className="mr-2" />
                                  <Text className="text-blue-600 text-sm flex-1">关联订单: {editingInfo.orderNo}</Text>
                                  <View
                                    onClick={() => {
                                      const newInfo = { ...editingInfo, orderId: undefined, orderNo: undefined, partNumber: '', processId: undefined, processName: '', selectedProcessName: undefined, selectedProcessIds: [], selectedProcessNames: [] };
                                      editingInfoRef.current = newInfo;
                                      setEditingInfo(newInfo);
                                    }}
                                  >
                                    <X size={14} color="#3b82f6" />
                                  </View>
                                </View>
                              )}
                              {/* 工序：选择订单后从工序列表选择，否则可手动输入 */}
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">工序:</Text>
                                <View className="flex-1 flex flex-row items-center gap-2">
                                  <View className={`flex-1 rounded-lg px-3 py-2 ${editingInfo.processId ? 'bg-emerald-50 border border-emerald-200' : 'bg-slate-100'}`}>
                                    {editingInfo.orderId && editingInfo.processId ? (
                                      <Text className="text-emerald-700 font-medium">{editingInfo.selectedProcessName || editingInfo.processName}</Text>
                                    ) : (
                                      <Input
                                        placeholder={editingInfo.orderId ? "请选择工序" : "请输入工序"}
                                        placeholderClass="text-slate-400"
                                        className="text-slate-800 text-sm"
                                        value={editingInfoRef.current.processName}
                                        onInput={(e) => {
                                          updateEditingInfoDebounced('processName', e.detail.value)
                                          updateEditingInfoDebounced('processId', undefined)
                                          updateEditingInfoDebounced('selectedProcessName', undefined)
                                          updateEditingInfoDebounced('selectedProcessIds', [])
                                          updateEditingInfoDebounced('selectedProcessNames', [])
                                        }}
                                        disabled={!!editingInfo.orderId}
                                      />
                                    )}
                                  </View>
                                  {editingInfo.orderId && (
                                    <View 
                                      className="bg-emerald-500 rounded-lg px-3 py-2 flex flex-row items-center"
                                      onClick={() => {
                                        preserveScrollPosition()
                                        if (editingInfo.orderId) {
                                          fetchProcesses(editingInfo.orderId)
                                        }
                                        setShowProcessDialog(true)
                                      }}
                                    >
                                      <ListChecks size={14} color="#fff" />
                                    </View>
                                  )}
                                </View>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">一模出:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="个"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.cavityCount}
                                    onInput={(e) => updateEditingInfoDebounced('cavityCount', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">个</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">装夹时间:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="秒"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.setupTime}
                                    onInput={(e) => updateEditingInfoDebounced('setupTime', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">秒</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">当班产量:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="件"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.outputQuantity}
                                    onInput={(e) => updateEditingInfoDebounced('outputQuantity', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">件</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">生产时间:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="秒"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.productionTime}
                                    onInput={(e) => updateEditingInfoDebounced('productionTime', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">秒</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">调机员:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    placeholder="请输入调机员姓名"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.setupPerson}
                                    onInput={(e) => updateEditingInfoDebounced('setupPerson', e.detail.value)}
                                  />
                                </View>
                              </View>
                            </View>
                          </View>
                          
                          <View className="flex flex-row gap-3">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 border-slate-300 text-slate-600"
                              onClick={() => setEditingMachine(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="sm"
                              className="flex-1 bg-emerald-500 hover:bg-emerald-600"
                              onClick={() => handleSaveInfo(machine)}
                            >
                              <Save size={14} color="white" className="mr-1" />
                              保存
                            </Button>
                          </View>
                        </View>
                      ) : (
                        <View>
                          {/* 已填写的信息 - 从productionInfo读取 */}
                          {(machine.productionInfo?.partNumber || machine.productionInfo?.processName || 
                            machine.productionInfo?.outputQuantity || machine.productionInfo?.orderNo) ? (
                            <View className="bg-white rounded-lg p-3 border border-slate-100">
                              <View className="flex flex-row items-center mb-2">
                                <Wrench size={14} color="#64748b" className="mr-1" />
                                <Text className="text-slate-500 text-xs">生产信息</Text>
                              </View>
                              {/* 关联订单 */}
                              {machine.productionInfo?.orderNo && (
                                <View className="bg-blue-50 rounded-lg px-2 py-1 mb-2">
                                  <Text className="text-blue-500 text-xs">关联订单</Text>
                                  <Text className="text-blue-600 text-sm font-medium">{machine.productionInfo.orderNo}</Text>
                                </View>
                              )}
                              <View className="grid grid-cols-2 gap-2">
                                {machine.productionInfo?.partNumber && (
                                  <View className="bg-slate-50 rounded-lg px-2 py-1">
                                    <Text className="text-slate-400 text-xs">料号</Text>
                                    <Text className="text-slate-700 text-sm font-medium">{machine.productionInfo.partNumber}</Text>
                                  </View>
                                )}
                                {machine.productionInfo?.processName && (
                                  <View className="bg-slate-50 rounded-lg px-2 py-1">
                                    <Text className="text-slate-400 text-xs">工序</Text>
                                    <Text className="text-slate-700 text-sm font-medium">{machine.productionInfo.processName}</Text>
                                  </View>
                                )}
                                {machine.productionInfo?.cavityCount && machine.productionInfo.cavityCount > 1 && (
                                  <View className="bg-slate-50 rounded-lg px-2 py-1">
                                    <Text className="text-slate-400 text-xs">一模出</Text>
                                    <Text className="text-slate-700 text-sm font-medium">{machine.productionInfo.cavityCount} 个</Text>
                                  </View>
                                )}
                                {machine.productionInfo?.setupTime && machine.productionInfo.setupTime > 0 && (
                                  <View className="bg-slate-50 rounded-lg px-2 py-1">
                                    <Text className="text-slate-400 text-xs">装夹</Text>
                                    <Text className="text-slate-700 text-sm font-medium">{machine.productionInfo.setupTime} 秒</Text>
                                  </View>
                                )}
                                {machine.productionInfo?.outputQuantity && machine.productionInfo.outputQuantity > 0 && (
                                  <View className="bg-amber-50 rounded-lg px-2 py-1">
                                    <Text className="text-amber-500 text-xs">产量</Text>
                                    <Text className="text-amber-600 text-sm font-bold">{machine.productionInfo.outputQuantity} 件</Text>
                                  </View>
                                )}
                                {machine.productionInfo?.productionTime && machine.productionInfo.productionTime > 0 && (
                                  <View className="bg-blue-50 rounded-lg px-2 py-1">
                                    <Text className="text-blue-400 text-xs">生产时间</Text>
                                    <Text className="text-blue-500 text-sm font-medium">{machine.productionInfo.productionTime} 秒</Text>
                                  </View>
                                )}
                              </View>
                            </View>
                          ) : (
                            <View className="bg-slate-100 rounded-lg p-3">
                              <Text className="text-slate-400 text-sm text-center">暂无生产信息</Text>
                            </View>
                          )}
                          
                          {canManage && (
                            <Button
                              size="sm"
                              className="mt-3 w-full bg-slate-800 hover:bg-slate-700"
                              onClick={() => handleEditInfo(machine)}
                            >
                              <Pencil size={14} color="white" className="mr-1" />
                              填写生产信息
                            </Button>
                          )}
                        </View>
                      )}
                    </View>
                  )}

                  {/* 空闲机器 - 没有当前操作员 */}
                  {!machine.currentOperator && (
                    <View className="bg-slate-50 rounded-xl p-4">
                      {/* 显示生产信息（如果有） */}
                      {(machine.productionInfo?.partNumber || machine.productionInfo?.processName) && (
                        <View className="bg-white rounded-lg p-2 mb-3 border border-slate-200">
                          <View className="flex flex-row items-center">
                            <Wrench size={12} color="#64748b" className="mr-1" />
                            <Text className="text-slate-500 text-xs">上次填写:</Text>
                            <Text className="text-slate-700 text-xs font-medium ml-1">
                              {machine.productionInfo?.partNumber} - {machine.productionInfo?.processName}
                            </Text>
                          </View>
                        </View>
                      )}
                      {editingMachine === machine.id ? (
                        <View className="space-y-3">
                          <View className="bg-white rounded-lg p-3 border border-slate-200">
                            <Text className="text-slate-500 text-xs mb-2">生产信息</Text>
                            <View className="space-y-2">
                              {/* 关联订单显示 */}
                              {editingInfo.orderNo && (
                                <View className="bg-blue-50 rounded-lg px-3 py-2 flex flex-row items-center justify-between">
                                  <View className="flex flex-row items-center">
                                    <Text className="text-blue-600 text-xs">关联订单: </Text>
                                    <Text className="text-blue-700 text-sm font-medium">{editingInfo.orderNo}</Text>
                                  </View>
                                  <View onClick={clearSelectedOrder}>
                                    <X size={16} color="#3b82f6" />
                                  </View>
                                </View>
                              )}
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">料号:</Text>
                                <View className="flex-1 flex flex-row items-center gap-2">
                                  <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                    <Input
                                      placeholder="请输入料号"
                                      placeholderClass="text-slate-400"
                                      className="text-slate-800 text-sm"
                                      value={editingInfoRef.current.partNumber}
                                      onInput={(e) => updateEditingInfoDebounced('partNumber', e.detail.value)}
                                    />
                                  </View>
                                  <View 
                                    className="bg-blue-500 rounded-lg px-3 py-2 flex flex-row items-center"
                                    onClick={() => { setShowOrderDialog(true) }}
                                  >
                                    <Search size={14} color="#fff" />
                                  </View>
                                </View>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">工序:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    placeholder="请输入工序"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.processName}
                                    onInput={(e) => updateEditingInfoDebounced('processName', e.detail.value)}
                                  />
                                </View>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">一模出:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="个"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.cavityCount}
                                    onInput={(e) => updateEditingInfoDebounced('cavityCount', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">个</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">装夹时间:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="秒"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.setupTime}
                                    onInput={(e) => updateEditingInfoDebounced('setupTime', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">秒</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">当班产量:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="件"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.outputQuantity}
                                    onInput={(e) => updateEditingInfoDebounced('outputQuantity', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">件</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">生产时间:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    type="number"
                                    placeholder="秒"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.productionTime}
                                    onInput={(e) => updateEditingInfoDebounced('productionTime', e.detail.value)}
                                  />
                                </View>
                                <Text className="text-slate-400 text-sm ml-2">秒</Text>
                              </View>
                              <View className="flex flex-row items-center">
                                <Text className="text-slate-600 text-sm w-20">调机员:</Text>
                                <View className="flex-1 bg-slate-100 rounded-lg px-3 py-2">
                                  <Input
                                    placeholder="请输入调机员姓名"
                                    placeholderClass="text-slate-400"
                                    className="text-slate-800 text-sm"
                                    value={editingInfoRef.current.setupPerson}
                                    onInput={(e) => updateEditingInfoDebounced('setupPerson', e.detail.value)}
                                  />
                                </View>
                              </View>
                            </View>
                          </View>
                          
                          <View className="flex flex-row gap-3">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 border-slate-300 text-slate-600"
                              onClick={() => setEditingMachine(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="sm"
                              className="flex-1 bg-emerald-500 hover:bg-emerald-600"
                              onClick={() => handleSaveInfo(machine)}
                            >
                              <Save size={14} color="white" className="mr-1" />
                              保存
                            </Button>
                          </View>
                        </View>
                      ) : (
                        <View className="flex flex-row items-center justify-between">
                          <View className="flex flex-row items-center">
                            <View className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center mr-2">
                              <Square size={16} color="#94a3b8" />
                            </View>
                            <Text className="text-slate-500">空闲中</Text>
                          </View>
                          {canManage && (
                            <Button
                              size="sm"
                              className="bg-slate-700 hover:bg-slate-600"
                              onClick={() => handleEditInfo(machine)}
                            >
                              <Pencil size={14} color="white" className="mr-1" />
                              填写生产信息
                            </Button>
                          )}
                        </View>
                      )}
                    </View>
                  )}
                </CardContent>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>

      {/* 订单选择弹窗 */}
      {showOrderDialog && (
        <View className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center">
          <View className="bg-white rounded-2xl mx-4 w-full max-w-sm max-h-96 flex flex-col">
            {/* 标题栏 */}
            <View className="flex flex-row items-center justify-between p-4 border-b border-slate-200">
              <Text className="text-lg font-bold text-slate-800">选择订单</Text>
              <View 
                onClick={() => { 
                  setShowOrderDialog(false); 
                  setOrders([]); 
                  setOrderSearch('');
                  // 延迟调用滚动保持，确保对话框先关闭
                  setTimeout(() => preserveScrollPosition(), 50);
                  setTimeout(() => preserveScrollPosition(), 150);
                }}
              >
                <X size={20} color="#64748b" />
              </View>
            </View>
            
            {/* 搜索框 */}
            <View className="p-3 border-b border-slate-100">
              <View className="bg-slate-100 rounded-lg px-3 py-2 flex flex-row items-center">
                <Search size={16} color="#94a3b8" className="mr-2" />
                <Input
                  placeholder="搜索订单号/料号/客户名"
                  placeholderClass="text-slate-400"
                  className="flex-1 text-slate-800 text-sm"
                  value={orderSearch}
                  onInput={(e) => {
                    setOrderSearch(e.detail.value)
                    searchOrders(e.detail.value)
                  }}
                />
              </View>
            </View>
            
            {/* 订单列表 */}
            <ScrollView scrollY className="flex-1">
              {loadingOrders ? (
                <View className="flex items-center justify-center py-8">
                  <Text className="text-slate-400">搜索中...</Text>
                </View>
              ) : orders.length > 0 ? (
                <View className="p-2">
                  {orders.map((order) => (
                    <View
                      key={order.id}
                      className="bg-slate-50 rounded-lg p-3 mb-2 active:bg-slate-100"
                      onClick={() => selectOrder(order)}
                    >
                      <View className="flex flex-row items-center justify-between mb-1">
                        <Text className="text-slate-800 font-medium">{order.order_no}</Text>
                        <Text className={`text-xs px-2 py-1 rounded ${
                          order.status === 'producing' ? 'bg-green-100 text-green-600' : 'bg-yellow-100 text-yellow-600'
                        }`}
                        >
                          {order.status === 'producing' ? '生产中' : '待生产'}
                        </Text>
                      </View>
                      <View className="flex flex-row items-center">
                        <Text className="text-slate-500 text-xs mr-2">料号:</Text>
                        <Text className="text-slate-700 text-sm">{order.part_number || '-'}</Text>
                      </View>
                      <View className="flex flex-row items-center mt-1">
                        <Text className="text-slate-500 text-xs mr-2">客户:</Text>
                        <Text className="text-slate-600 text-sm">{order.customer_name}</Text>
                        <Text className="text-slate-400 text-xs ml-auto">
                          {order.completed_quantity || 0}/{order.quantity}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : orderSearch ? (
                <View className="flex items-center justify-center py-8">
                  <Text className="text-slate-400">未找到相关订单</Text>
                </View>
              ) : (
                <View className="flex items-center justify-center py-8">
                  <Text className="text-slate-400">输入关键词搜索订单</Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      )}

      {/* 工序选择弹窗 */}
      {showProcessDialog && (
        <View className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center">
          <View className="bg-white rounded-2xl mx-4 w-full max-w-sm max-h-96 flex flex-col">
            {/* 标题栏 */}
            <View className="flex flex-row items-center justify-between p-4 border-b border-slate-200">
              <View className="flex flex-row items-center">
                <Text className="text-lg font-semibold text-slate-800">选择工序</Text>
                <Text className="text-xs text-slate-400 ml-2">(可多选)</Text>
              </View>
              <View 
                onClick={() => { 
                  setShowProcessDialog(false); 
                  // 延迟调用滚动保持，确保对话框先关闭
                  setTimeout(() => preserveScrollPosition(), 50);
                  setTimeout(() => preserveScrollPosition(), 150);
                }}
              >
                <X size={20} color="#64748b" />
              </View>
            </View>
            
            {/* 已选数量提示 */}
            {((editingInfo.selectedProcessIds?.length || 0) > 0) && (
              <View className="px-4 py-2 bg-emerald-50 border-b border-emerald-100">
                <Text className="text-emerald-600 text-sm">已选择 {editingInfo.selectedProcessIds?.length || 0} 道工序</Text>
              </View>
            )}
            
            {/* 工序列表 */}
            <ScrollView className="flex-1 p-4">
              {processes.length > 0 ? (
                <View className="space-y-2">
                  {processes.map((process) => {
                    const isSelected = (editingInfo.selectedProcessIds || []).includes(process.id)
                    return (
                      <View
                        key={process.id}
                        className={`p-3 rounded-lg border ${
                          isSelected 
                            ? 'bg-emerald-50 border-emerald-300' 
                            : 'bg-slate-50 border-slate-200'
                        }`}
                        onClick={() => toggleProcess(process)}
                      >
                        <View className="flex flex-row items-center justify-between">
                          <View className="flex flex-row items-center">
                            {/* 复选框样式 */}
                            <View
                              className={`w-5 h-5 rounded mr-3 flex items-center justify-center ${isSelected ? 'bg-emerald-500' : 'bg-white border border-slate-300'}`}
                            >
                              {isSelected && <Check size={14} color="#fff" />}
                            </View>
                            <View className="w-6 h-6 rounded-full bg-slate-200 flex items-center justify-center mr-2">
                              <Text className="text-xs text-slate-600">{process.sequence}</Text>
                            </View>
                            <Text className="text-slate-800 font-medium">{process.process_name}</Text>
                          </View>
                          <Text className={`text-xs px-2 py-1 rounded ${
                            process.status === 'producing' ? 'bg-green-100 text-green-600' :
                            process.status === 'completed' ? 'bg-gray-100 text-gray-600' :
                            'bg-yellow-100 text-yellow-600'
                          }`}
                          >
                            {process.status === 'producing' ? '生产中' : 
                             process.status === 'completed' ? '已完成' : '待生产'}
                          </Text>
                        </View>
                      </View>
                    )
                  })}
                </View>
              ) : (
                <View className="flex items-center justify-center py-8">
                  <Text className="text-slate-400">该订单暂无工序</Text>
                </View>
              )}
            </ScrollView>
            
            {/* 底部按钮 */}
            <View className="p-4 border-t border-slate-200 flex flex-row gap-3">
              <Button 
                className="flex-1 bg-slate-100 text-slate-600" 
                onClick={() => {
                  const newInfo = {
                    ...editingInfo,
                    selectedProcessIds: [],
                    selectedProcessNames: []
                  };
                  editingInfoRef.current = newInfo;
                  setEditingInfo(newInfo);
                }}
              >
                清空
              </Button>
              <Button 
                className="flex-1" 
                onClick={confirmProcessSelection}
              >
                确认选择
              </Button>
            </View>
          </View>
        </View>
      )}
    </View>
  )
}
