import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Cpu, CircleCheck, TriangleAlert, Clock, Wrench, User } from 'lucide-react-taro'
import { Network } from '@/network'

interface EquipmentItem {
  id: string
  name: string
  model: string
  status: 'running' | 'stopped' | 'setup'
}

interface OperationRecord {
  id: number
  machineNo: string
  machineName: string
  machineStatus: string
  status: string
  operatorName: string
  employeeNo: string
  partNumber: string | null
  processName: string | null
  cavityCount: number | null
  setupTime: number | null
  outputQuantity: number | null
  productionTime: number | null
  submitter: string | null
  startTime: string
  endTime: string | null
  workHours: number
}

interface Summary {
  totalEquipment: number
  runningEquipment: number
  stoppedEquipment: number
  setupEquipment: number
  runningRate: number
  totalRecords: number
}

// 生成过去60天的日期列表
function generateDateList(): string[] {
  const dates: string[] = []
  const today = new Date()
  for (let i = 0; i < 60; i++) {
    const date = new Date(today)
    date.setDate(today.getDate() - i)
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    dates.push(`${year}-${month}-${day}`)
  }
  return dates
}

// 生成日期显示列表
function generateDateDisplayList(): string[] {
  const displays: string[] = []
  const today = new Date()
  for (let i = 0; i < 60; i++) {
    const date = new Date(today)
    date.setDate(today.getDate() - i)
    displays.push(`${date.getMonth() + 1}月${date.getDate()}日`)
  }
  return displays
}

const dateList = generateDateList()
const dateDisplayList = generateDateDisplayList()

export default function EquipmentReportPage() {
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date()))
  const [selectedStatus, setSelectedStatus] = useState('all')
  const [equipment, setEquipment] = useState<EquipmentItem[]>([])
  const [records, setRecords] = useState<OperationRecord[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(false)

  function formatDate(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  function formatDateDisplay(dateStr: string): string {
    const date = new Date(dateStr)
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }

  const loadData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/equipment',
        method: 'POST',
        data: { date: selectedDate, machine: '' }
      })
      console.log('设备报表数据:', res.data)
      const data = res.data || {}
      setEquipment(data.equipment || [])
      setRecords(data.records || [])
      setSummary(data.summary || null)
      
      // 如果当天没有数据，且后端返回了建议日期，自动切换
      if ((!data.records || data.records.length === 0) && data.suggestedDate) {
        console.log('当天无数据，自动切换到:', data.suggestedDate)
        setSelectedDate(data.suggestedDate)
        return // 切换日期后会自动重新加载
      }
    } catch (error) {
      console.error('加载设备报表失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'error' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [selectedDate])

  const handleDateChange = (e) => {
    const idx = parseInt(e.detail.value, 10)
    setSelectedDate(dateList[idx])
  }

  const handleStatusChange = (e) => {
    const idx = e.detail.value
    const statuses = ['all', 'running', 'setup', 'stopped']
    setSelectedStatus(statuses[idx])
  }

  const handleExport = async () => {
    if (equipment.length === 0) {
      Taro.showToast({ title: '暂无数据可导出', icon: 'none' })
      return
    }
    
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // H5端直接使用window.open下载
      window.open(`${PROJECT_DOMAIN}/api/reports/export/equipment?date=${selectedDate}&status=${selectedStatus}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const params = new URLSearchParams({ date: selectedDate, status: selectedStatus })
      const result = await Network.downloadFile({
        url: `/api/reports/export/equipment?${params.toString()}`
      })
      
      if (result.statusCode === 200) {
        await Taro.openDocument({
          filePath: result.filePath,
          fileType: 'xlsx',
          showMenu: true
        })
        Taro.showToast({ title: '导出成功', icon: 'success' })
      } else {
        throw new Error('下载失败')
      }
      Taro.hideLoading()
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'error' })
    }
  }

  // 导出排程记录
  const handleExportSchedule = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      window.open(`${PROJECT_DOMAIN}/api/reports/export/schedule?date=${selectedDate}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const result = await Network.downloadFile({
        url: `/api/reports/export/schedule?date=${selectedDate}`
      })
      
      if (result.statusCode === 200) {
        await Taro.openDocument({
          filePath: result.filePath,
          fileType: 'xlsx',
          showMenu: true
        })
        Taro.showToast({ title: '导出成功', icon: 'success' })
      } else {
        throw new Error('下载失败')
      }
      Taro.hideLoading()
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'error' })
    }
  }

  // 按状态筛选
  const filteredRecords = records.filter(r => {
    if (selectedStatus === 'all') return true
    if (selectedStatus === 'running') return r.status === 'running' || r.status === 'active'
    if (selectedStatus === 'setup') return r.status === 'setup'
    if (selectedStatus === 'stopped') return r.status === 'stopped' || r.status === 'ended' || r.status === 'maintenance'
    return true
  })

  // 按状态分组统计
  const runningEquipment = equipment.filter(e => e.status === 'running')
  const setupEquipment = equipment.filter(e => e.status === 'setup')
  const stoppedEquipment = equipment.filter(e => e.status === 'stopped')

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">设备运行报表</Text>
          <View className="flex items-center gap-2">
            <View className="px-3 py-2 rounded-lg bg-primary bg-opacity-10" onClick={handleExportSchedule}>
              <Text className="text-xs text-primary">导出排程</Text>
            </View>
            <View className="px-3 py-2 rounded-lg bg-primary bg-opacity-10" onClick={handleExport}>
              <Text className="text-xs text-primary">导出报表</Text>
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
            <Picker mode="selector" range={dateDisplayList} value={dateList.indexOf(selectedDate) >= 0 ? dateList.indexOf(selectedDate) : 0} onChange={handleDateChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{formatDateDisplay(selectedDate)}</Text>
                <CalendarDays size={14} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 状态筛选 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">设备状态</Text>
            <Picker mode="selector" range={['全部状态', '运行中', '调机中', '已停机']} value={['all', 'running', 'setup', 'stopped'].indexOf(selectedStatus)} onChange={handleStatusChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">
                  {selectedStatus === 'all' ? '全部状态' : 
                   selectedStatus === 'running' ? '运行中' :
                   selectedStatus === 'setup' ? '调机中' : '已停机'}
                </Text>
                <ChevronDown size={14} color="#637089" />
              </View>
            </Picker>
          </View>
        </View>

        {/* 加载状态 */}
        {loading && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">加载中...</Text>
          </View>
        )}

        {/* 设备统计汇总 */}
        {!loading && summary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text className="block text-base font-semibold text-foreground mb-3">设备统计汇总</Text>
              <View className="flex justify-around py-4">
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-2">
                    <Cpu size={20} color="#637089" />
                  </View>
                  <Text className="block text-xl font-bold text-foreground">{summary.totalEquipment}</Text>
                  <Text className="block text-xs text-muted-foreground">总设备</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-success bg-opacity-10 flex items-center justify-center mb-2">
                    <CircleCheck size={20} color="#16A37B" />
                  </View>
                  <Text className="block text-xl font-bold text-success">{runningEquipment.length}</Text>
                  <Text className="block text-xs text-muted-foreground">运行中</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-warning bg-opacity-10 flex items-center justify-center mb-2">
                    <Wrench size={20} color="#D97706" />
                  </View>
                  <Text className="block text-xl font-bold text-warning">{setupEquipment.length}</Text>
                  <Text className="block text-xs text-muted-foreground">调机中</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-destructive bg-opacity-10 flex items-center justify-center mb-2">
                    <TriangleAlert size={20} color="#DC2626" />
                  </View>
                  <Text className="block text-xl font-bold text-destructive">{stoppedEquipment.length}</Text>
                  <Text className="block text-xs text-muted-foreground">已停机</Text>
                </View>
              </View>
              <View className="flex items-center justify-center pt-4 border-t border-border">
                <Text className="block text-sm text-muted-foreground mr-2">运行率</Text>
                <Text className="block text-lg font-bold text-primary">{summary.runningRate}%</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 操作记录列表 */}
        {!loading && filteredRecords.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-3">
                <Text className="block text-base font-semibold text-foreground">操作记录</Text>
                <Badge className="bg-primary bg-opacity-15 text-primary">{filteredRecords.length} 条</Badge>
              </View>
              {filteredRecords.map((record, idx) => (
                <View key={idx} className="py-3 border-b border-border last:border-b-0">
                  <View className="flex items-center justify-between mb-2">
                    <View className="flex items-center gap-2">
                      <Badge className={
                        record.status === 'running' || record.status === 'active' ? 'bg-success bg-opacity-15 text-success text-xs' :
                        record.status === 'setup' ? 'bg-warning bg-opacity-15 text-warning text-xs' :
                        'bg-muted text-muted-foreground text-xs'
                      }
                      >
                        {record.machineNo}
                      </Badge>
                      <Text className="block text-sm text-foreground">{record.machineName}</Text>
                    </View>
                    <Badge className={
                      record.machineStatus === '开机' ? 'bg-success bg-opacity-15 text-success text-xs' :
                      record.machineStatus === '调机' ? 'bg-warning bg-opacity-15 text-warning text-xs' :
                      record.machineStatus === '修机' ? 'bg-destructive bg-opacity-15 text-destructive text-xs' :
                      'bg-muted text-muted-foreground text-xs'
                    }
                    >
                      {record.machineStatus || '-'}
                    </Badge>
                  </View>
                  <View className="flex items-center gap-2 mb-1">
                    <User size={12} color="#637089" />
                    <Text className="block text-xs text-muted-foreground">
                      {record.operatorName} ({record.employeeNo || '-'})
                    </Text>
                  </View>
                  {record.partNumber && (
                    <View className="flex items-center gap-4 mb-1">
                      <Text className="block text-xs text-muted-foreground">料号: {record.partNumber}</Text>
                      {record.processName && <Text className="block text-xs text-muted-foreground">工序: {record.processName}</Text>}
                    </View>
                  )}
                  {record.outputQuantity && record.outputQuantity > 0 && (
                    <View className="flex items-center gap-4 mb-1">
                      <Text className="block text-xs text-muted-foreground">产量: {record.outputQuantity}</Text>
                      {record.cavityCount && <Text className="block text-xs text-muted-foreground">一模出: {record.cavityCount}</Text>}
                    </View>
                  )}
                  <View className="flex items-center gap-4">
                    <View className="flex items-center gap-1">
                      <Clock size={12} color="#637089" />
                      <Text className="block text-xs text-muted-foreground">{record.workHours.toFixed(1)}h</Text>
                    </View>
                    <Text className="block text-xs text-muted-foreground">
                      {record.startTime} ~ {record.endTime || '进行中'}
                    </Text>
                  </View>
                </View>
              ))}
            </CardContent>
          </Card>
        )}

        {/* 无数据提示 */}
        {!loading && filteredRecords.length === 0 && records.length > 0 && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">当前筛选条件下无记录</Text>
          </View>
        )}

        {!loading && records.length === 0 && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">暂无操作记录</Text>
          </View>
        )}
      </View>
    </View>
  )
}
