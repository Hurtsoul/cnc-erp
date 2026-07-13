import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Download, Package, User, Clock } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface MaterialRecord {
  id: number
  orderId: number | null
  orderNo: string
  customerName: string
  productName: string
  partNumber: string
  processName: string
  cavityCount: number
  plannedQuantity: number
  outputQuantity: number
  orderCompletedQuantity: number
  orderStatus: string
  machineNo: string
  machineName: string
  operatorName: string
  employeeNo: string
  startTime: string
  endTime: string | null
  status: string
}

interface MaterialSummary {
  totalOrders: number
  inProgressOrders: number
  completedOrders: number
  totalRecords: number
  totalOutput: number
  totalWorkHours: number
  uniqueOrders: number
  uniqueParts: number
  byPartNumber?: {
    partNumber: string
    totalOutput: number
    machines: string[]
    operators: string[]
    dates: string[]
  }[]
}

interface OrderOption {
  id: number
  orderNo: string
  customerName: string
  productName: string
}

export default function MaterialReportPage() {
  const router = useRouter()
  const { date } = router.params
  const [selectedDate, setSelectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [records, setRecords] = useState<MaterialRecord[]>([])
  const [summary, setSummary] = useState<MaterialSummary | null>(null)
  const [orders, setOrders] = useState<OrderOption[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchOrders()
  }, [])

  useEffect(() => {
    fetchMaterialData()
  }, [selectedDate, selectedOrderId])

  const fetchOrders = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/orders-list',
        method: 'GET'
      })
      if (res.data) {
        const data = res.data as any
        setOrders(data.orders || [])
      }
    } catch (error) {
      console.error('获取订单列表失败:', error)
    }
  }

  const fetchMaterialData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/material',
        method: 'POST',
        data: { 
          date: selectedDate, 
          orderId: selectedOrderId 
        }
      })
      console.log('物料报表响应:', res.data)
      if (res.data) {
        const data = res.data as any
        setRecords(data.records || [])
        setSummary(data.summary || null)
      }
    } catch (error) {
      console.error('获取物料报表失败:', error)
      setRecords([])
      setSummary(null)
    }
    setLoading(false)
  }

  const formatDateDisplay = (dateStr: string) => {
    const d = new Date(dateStr)
    return `${d.getMonth() + 1}月${d.getDate()}日`
  }

  // 生成最近30天的日期列表
  const getDateList = () => {
    const dates: string[] = []
    for (let i = 0; i < 30; i++) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      dates.push(d.toISOString().split('T')[0])
    }
    return dates
  }

  const dateList = getDateList()
  const orderOptions = ['全部订单', ...orders.map(o => `${o.orderNo} - ${o.customerName}`)]

  const handleDateChange = (e) => {
    setSelectedDate(dateList[e.detail.value])
  }

  const handleOrderChange = (e) => {
    const idx = e.detail.value
    if (idx === 0) {
      setSelectedOrderId('')
    } else {
      setSelectedOrderId(String(orders[idx - 1].id))
    }
  }

  const handleExport = async () => {
    if (!records || records.length === 0) {
      Taro.showToast({ title: '暂无数据可导出', icon: 'none' })
      return
    }
    
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      window.open(`${baseUrl}/api/reports/export/material?date=${selectedDate}&orderId=${selectedOrderId}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const params = new URLSearchParams({ date: selectedDate })
      if (selectedOrderId) params.append('orderId', selectedOrderId)
      console.log('开始下载物料台账:', `/api/reports/export/material?${params.toString()}`)
      const result = await Network.downloadFile({
        url: `/api/reports/export/material?${params.toString()}`
      })
      console.log('下载结果:', result)
      
      // Taro.downloadFile 返回的是 tempFilePath
      const filePath = result.tempFilePath || result.filePath
      
      if (result.statusCode === 200 && filePath) {
        console.log('文件路径:', filePath)
        await Taro.openDocument({
          filePath: filePath,
          fileType: 'xlsx',
          showMenu: true,
          success: () => {
            console.log('打开文档成功')
            Taro.showToast({ title: '导出成功', icon: 'success' })
          },
          fail: (err) => {
            console.error('打开文档失败:', err)
            Taro.showToast({ title: '打开文档失败', icon: 'error' })
          }
        })
      } else {
        console.error('下载失败:', result)
        throw new Error(`下载失败: statusCode=${result.statusCode}`)
      }
      Taro.hideLoading()
    } catch (error: any) {
      console.error('导出异常:', error)
      Taro.hideLoading()
      Taro.showToast({ title: error.message || '导出失败', icon: 'error' })
    }
  }

  const getStatusColor = (record: MaterialRecord) => {
    if (!record.endTime) return 'bg-green-500'
    return 'bg-gray-400'
  }

  const getStatusText = (record: MaterialRecord) => {
    if (!record.endTime) return '生产中'
    return '已完成'
  }

  const getCompletionColor = (rate: number) => {
    if (rate >= 100) return 'text-green-600'
    if (rate >= 50) return 'text-yellow-600'
    return 'text-red-600'
  }

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">物料台账</Text>
          <View className="flex items-center gap-2">
            <View className="p-2 rounded-lg bg-muted" onClick={handleExport}>
              <Download size={18} color="#637089" />
            </View>
          </View>
        </View>
      </View>

      {/* 筛选器 */}
      <View className="px-4 py-4">
        <View className="flex gap-3 mb-4">
          {/* 日期选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择日期</Text>
            <Picker mode="selector" range={dateList.map(d => formatDateDisplay(d))} onChange={handleDateChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{formatDateDisplay(selectedDate)}</Text>
                <CalendarDays size={14} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 订单选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择订单</Text>
            <Picker mode="selector" range={orderOptions} onChange={handleOrderChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground truncate" style={{maxWidth: '120px'}}>
                  {selectedOrderId ? orders.find(o => String(o.id) === selectedOrderId)?.orderNo : '全部订单'}
                </Text>
                <ChevronDown size={14} color="#637089" />
              </View>
            </Picker>
          </View>
        </View>

        {/* 汇总统计 */}
        {summary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <Package size={16} color="#2F6BFF" />
                <Text className="block text-base font-semibold text-foreground">生产汇总</Text>
              </View>
              <View className="grid grid-cols-2 gap-3">
                <View className="bg-muted rounded-lg p-3">
                  <Text className="block text-xs text-muted-foreground">关联订单</Text>
                  <Text className="block text-lg font-bold text-foreground">{summary.uniqueOrders || 0}</Text>
                </View>
                <View className="bg-muted rounded-lg p-3">
                  <Text className="block text-xs text-muted-foreground">生产记录</Text>
                  <Text className="block text-lg font-bold text-foreground">{summary.totalRecords || 0}</Text>
                </View>
                <View className="bg-muted rounded-lg p-3">
                  <Text className="block text-xs text-muted-foreground">实际产量</Text>
                  <Text className="block text-lg font-bold text-green-600">{summary.totalOutput || 0}</Text>
                </View>
                <View className="bg-muted rounded-lg p-3">
                  <Text className="block text-xs text-muted-foreground">物料种类</Text>
                  <Text className="block text-lg font-bold text-foreground">{summary.uniqueParts || 0}</Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 按料号汇总 */}
        {summary?.byPartNumber && summary.byPartNumber.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <Package size={16} color="#10B981" />
                <Text className="block text-base font-semibold text-foreground">料号汇总</Text>
              </View>
              <View className="space-y-4">
                {summary.byPartNumber.map((part) => (
                  <View key={part.partNumber}>
                    {/* 料号标题 */}
                    <View className="flex items-center justify-between mb-2">
                      <Text className="block text-sm font-semibold text-foreground">{part.partNumber}</Text>
                      <Text className="block text-sm font-bold text-green-600">总产量: {part.totalOutput}件</Text>
                    </View>
                    {/* 机器3D方块网格 */}
                    <View className="grid grid-cols-4 gap-2">
                      {part.machines.map((machineStr, idx) => {
                        // 解析机器信息：CNC-01(100个, 刘激涛, 测试产品)
                        const match = machineStr.match(/(.+?)\((\d+)个,\s*(.+?),\s*(.+?)\)/)
                        const machineNo = match ? match[1] : machineStr
                        const output = match ? match[2] : '0'
                        const operator = match ? match[3] : '-'
                        const process = match ? match[4] : '-'
                        
                        return (
                          <View key={idx} className="relative">
                            {/* 3D方块效果 */}
                            <View
                              className="relative bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg p-2 shadow-lg transform transition-all hover:scale-105"
                              style={{
                                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06), inset 0 -2px 0 rgba(0, 0, 0, 0.1)'
                              }}
                            >
                              {/* 机器号 */}
                              <Text className="block text-xs font-bold text-white text-center mb-1">
                                {machineNo.replace('CNC-', '')}
                              </Text>
                              {/* 产量 */}
                              <Text className="block text-xs text-white text-center" style={{ opacity: 0.9 }}>
                                {output}个
                              </Text>
                              {/* 操作员 */}
                              <Text className="block text-xs text-white text-center truncate" style={{ opacity: 0.8 }}>
                                {operator}
                              </Text>
                              {/* 工序 */}
                              <Text className="block text-xs text-white text-center truncate" style={{ opacity: 0.7 }}>
                                {process}
                              </Text>
                            </View>
                          </View>
                        )
                      })}
                    </View>
                  </View>
                ))}
              </View>
            </CardContent>
          </Card>
        )}

        {/* 加载状态 */}
        {loading && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">加载中...</Text>
          </View>
        )}

        {/* 生产记录列表 */}
        {!loading && records.length > 0 && (
          <View className="space-y-3">
            {records.map((record) => (
              <Card key={record.id}>
                <CardContent className="p-4">
                  {/* 订单信息 */}
                  <View className="flex items-center justify-between mb-2">
                    <View className="flex items-center gap-2">
                      <Text className="block text-sm font-semibold text-foreground">{record.orderNo || '无订单'}</Text>
                      <Badge className={`${getStatusColor(record)} text-white text-xs`}>
                        {getStatusText(record)}
                      </Badge>
                    </View>
                    <Text className="block text-xs text-muted-foreground">{record.partNumber || '-'}</Text>
                  </View>
                  
                  {/* 产品和客户 */}
                  {(record.productName || record.customerName) && (
                    <View className="mb-2">
                      <Text className="block text-xs text-muted-foreground">
                        {record.productName && `产品: ${record.productName}`}
                        {record.productName && record.customerName && ' | '}
                        {record.customerName && `客户: ${record.customerName}`}
                      </Text>
                    </View>
                  )}
                  
                  {/* 设备和操作员 */}
                  <View className="flex items-center gap-4 mb-2">
                    <View className="flex items-center gap-1">
                      <Package size={12} color="#637089" />
                      <Text className="block text-xs text-muted-foreground">{record.machineNo}</Text>
                    </View>
                    <View className="flex items-center gap-1">
                      <User size={12} color="#637089" />
                      <Text className="block text-xs text-muted-foreground">{record.operatorName}({record.employeeNo})</Text>
                    </View>
                  </View>
                  
                  {/* 产量信息 */}
                  <View className="flex items-center justify-between py-2 border-t border-border">
                    <View className="flex items-center gap-4">
                      <View>
                        <Text className="block text-xs text-muted-foreground">实际产量</Text>
                        <Text className="block text-sm font-semibold text-green-600">{record.outputQuantity || 0}</Text>
                      </View>
                      <View>
                        <Text className="block text-xs text-muted-foreground">计划数量</Text>
                        <Text className="block text-sm font-semibold text-foreground">{record.plannedQuantity || '-'}</Text>
                      </View>
                      <View>
                        <Text className="block text-xs text-muted-foreground">已完成</Text>
                        <Text className="block text-sm font-semibold text-foreground">{record.orderCompletedQuantity || 0}</Text>
                      </View>
                    </View>
                    {record.plannedQuantity > 0 && record.outputQuantity > 0 && (
                      <Text className={`text-sm font-semibold ${getCompletionColor(((record.outputQuantity || 0) / (record.plannedQuantity || 1)) * 100)}`}>
                        {(((record.outputQuantity || 0) / (record.plannedQuantity || 1)) * 100).toFixed(0)}%
                      </Text>
                    )}
                  </View>
                  
                  {/* 时间 */}
                  <View className="flex items-center gap-1 mt-2">
                    <Clock size={12} color="#637089" />
                    <Text className="block text-xs text-muted-foreground">
                      {record.startTime?.substring(11, 16)} - {record.endTime?.substring(11, 16) || '进行中'}
                    </Text>
                  </View>
                </CardContent>
              </Card>
            ))}
          </View>
        )}

        {/* 空状态 */}
        {!loading && records.length === 0 && (
          <View className="flex flex-col items-center justify-center py-12">
            <Package size={48} color="#9CA3AF" />
            <Text className="block text-muted-foreground mt-2">暂无物料数据</Text>
            <Text className="block text-xs text-muted-foreground mt-1">请先在排程中填写料号和产量</Text>
          </View>
        )}
      </View>
    </View>
  )
}
