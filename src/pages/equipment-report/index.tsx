import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Cpu, CalendarDays, ChevronDown, Download, Clock, TriangleAlert, CircleCheck } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface EquipmentSummary {
  total: number
  running: number
  stopped: number
  runningRate: number
}

interface EquipmentItem {
  id: number
  machineNo: string
  name: string
  status: string
  runningHours: number
  downtimeHours: number
  currentOperator: string
  operatorNo: string
}

export default function EquipmentReportPage() {
  const router = useRouter()
  const { date } = router.params
  const [selectedDate, setSelectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedMachine, setSelectedMachine] = useState('')
  const [summary, setSummary] = useState<EquipmentSummary | null>(null)
  const [equipment, setEquipment] = useState<EquipmentItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchEquipmentData()
  }, [selectedDate, selectedMachine])

  const fetchEquipmentData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/equipment',
        method: 'POST',
        data: { date: selectedDate, machine: selectedMachine }
      })
      console.log('设备报表响应:', res.data)
      if (res.data) {
        const data = res.data as any
        setSummary(data.summary || { total: 40, running: 0, stopped: 40, runningRate: 0 })
        setEquipment(data.equipment || [])
      }
    } catch (error) {
      console.error('获取设备报表失败:', error)
      setSummary({ total: 40, running: 0, stopped: 40, runningRate: 0 })
      setEquipment([])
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

  // 生成机器选择列表
  const getMachineOptions = () => {
    const options = ['全部设备']
    for (let i = 1; i <= 40; i++) {
      options.push(`CNC-${i.toString().padStart(2, '0')}`)
    }
    return options
  }

  const dateList = getDateList()
  const machineOptions = getMachineOptions()

  const handleDateChange = (e) => {
    setSelectedDate(dateList[e.detail.value])
  }

  const handleMachineChange = (e) => {
    const idx = e.detail.value
    if (idx === 0) {
      setSelectedMachine('')
    } else {
      setSelectedMachine(idx.toString()) // 机器ID
    }
  }

  const handleExport = async () => {
    Taro.showLoading({ title: '导出中...' })
    try {
      await Network.request({
        url: '/api/reports/export',
        method: 'POST',
        data: { date: selectedDate, machine: selectedMachine, type: 'equipment' }
      })
      Taro.hideLoading()
      Taro.showToast({ title: '导出成功', icon: 'success' })
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'error' })
    }
  }

  // 按状态分组
  const runningEquipment = equipment.filter(e => e.status === 'running')
  const stoppedEquipment = equipment.filter(e => e.status !== 'running')

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">设备运行报表</Text>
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
          
          {/* 设备选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择设备</Text>
            <Picker mode="selector" range={machineOptions} onChange={handleMachineChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{selectedMachine ? `CNC-${selectedMachine.padStart(2, '0')}` : '全部设备'}</Text>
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
                  <Text className="block text-xl font-bold text-foreground">{summary.total}</Text>
                  <Text className="block text-xs text-muted-foreground">总设备</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-success bg-opacity-10 flex items-center justify-center mb-2">
                    <CircleCheck size={20} color="#16A37B" />
                  </View>
                  <Text className="block text-xl font-bold text-success">{summary.running}</Text>
                  <Text className="block text-xs text-muted-foreground">运行中</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-destructive bg-opacity-10 flex items-center justify-center mb-2">
                    <TriangleAlert size={20} color="#DC2626" />
                  </View>
                  <Text className="block text-xl font-bold text-destructive">{summary.stopped}</Text>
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

        {/* 运行中的设备 */}
        {!loading && runningEquipment.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-3">
                <Text className="block text-base font-semibold text-foreground">运行中的设备</Text>
                <Badge className="bg-success bg-opacity-15 text-success">{runningEquipment.length} 台</Badge>
              </View>
              {runningEquipment.map((item, idx) => (
                <View key={idx} className="flex items-center justify-between py-2 border-b border-border last:border-b-0">
                  <View className="flex items-center gap-2">
                    <Badge className="bg-success bg-opacity-15 text-success text-xs">{item.machineNo}</Badge>
                    <Text className="block text-sm text-foreground">{item.currentOperator || '-'}</Text>
                  </View>
                  <View className="flex items-center gap-3">
                    <View className="flex items-center gap-1">
                      <Clock size={12} color="#637089" />
                      <Text className="block text-xs text-muted-foreground">{(item.runningHours || 0).toFixed(1)}h</Text>
                    </View>
                    <View className="w-16 h-2 bg-muted rounded-full overflow-hidden">
                      <View className="h-full bg-success rounded-full" style={{ width: `${Math.min(item.runningHours / 8 * 100, 100)}%` }} />
                    </View>
                  </View>
                </View>
              ))}
            </CardContent>
          </Card>
        )}

        {/* 已停机的设备 */}
        {!loading && stoppedEquipment.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-3">
                <Text className="block text-base font-semibold text-foreground">已停机的设备</Text>
                <Badge className="bg-muted text-muted-foreground">{stoppedEquipment.length} 台</Badge>
              </View>
              {stoppedEquipment.slice(0, 20).map((item, idx) => (
                <View key={idx} className="flex items-center justify-between py-2 border-b border-border last:border-b-0">
                  <View className="flex items-center gap-2">
                    <Badge className="bg-muted text-muted-foreground text-xs">{item.machineNo}</Badge>
                    <Text className="block text-sm text-muted-foreground">{item.name || '-'}</Text>
                  </View>
                  <View className="flex items-center gap-3">
                    <View className="flex items-center gap-1">
                      <TriangleAlert size={12} color="#DC2626" />
                      <Text className="block text-xs text-destructive">{(item.downtimeHours || 0).toFixed(1)}h</Text>
                    </View>
                  </View>
                </View>
              ))}
            </CardContent>
          </Card>
        )}

        {/* 无数据提示 */}
        {!loading && equipment.length === 0 && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">暂无设备数据</Text>
          </View>
        )}
      </View>
    </View>
  )
}
