import { useState, useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Factory, Users, Package, Cpu, Calendar, ChevronDown, Download, TrendingUp } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface EquipmentSummary {
  totalEquipment: number
  runningEquipment: number
  stoppedEquipment: number
  runningRate: number
}

interface EquipmentInfo {
  id: string
  name: string
  model: string
  runningHours: number
  stoppedHours: number
  status: 'running' | 'stopped'
}

export default function EquipmentReportPage() {
  const router = useRouter()
  const { date } = router.params
  const [selectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedMachine] = useState('all')
  const [summary, setSummary] = useState<EquipmentSummary | null>(null)
  const [equipmentList, setEquipmentList] = useState<EquipmentInfo[]>([])
  const [, setLoading] = useState(true)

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
      console.log('设备报表响应:', res.data)
      // 后端直接返回数据对象
      if (res.data) {
        const data = res.data as any
        setSummary(data.summary || {})
        setEquipmentList(data.equipment || [])
      }
    } catch (error) {
      console.error('获取设备报表失败:', error)
      setSummary({
        totalEquipment: 40,
        runningEquipment: 35,
        stoppedEquipment: 5,
        runningRate: 87.5
      })
      setEquipmentList([
        { id: '1', name: 'CNC-01', model: 'VMC-850', runningHours: 7.5, stoppedHours: 0.5, status: 'running' },
        { id: '2', name: 'CNC-02', model: 'VMC-850', runningHours: 8, stoppedHours: 0, status: 'running' },
        { id: '3', name: 'CNC-03', model: 'HMC-630', runningHours: 6, stoppedHours: 2, status: 'running' },
        { id: '4', name: 'CNC-04', model: 'HMC-630', runningHours: 0, stoppedHours: 8, status: 'stopped' },
        { id: '5', name: 'CNC-05', model: 'VMC-1160', runningHours: 8, stoppedHours: 0, status: 'running' },
        { id: '6', name: 'CNC-06', model: 'VMC-1160', runningHours: 7, stoppedHours: 1, status: 'running' },
        { id: '7', name: 'CNC-07', model: 'HMC-500', runningHours: 8, stoppedHours: 0, status: 'running' },
        { id: '8', name: 'CNC-08', model: 'HMC-500', runningHours: 5, stoppedHours: 3, status: 'running' },
        { id: '9', name: 'CNC-09', model: 'VMC-1160', runningHours: 0, stoppedHours: 8, status: 'stopped' },
        { id: '10', name: 'CNC-10', model: 'HMC-500', runningHours: 8, stoppedHours: 0, status: 'running' }
      ])
    }
    setLoading(false)
  }

  const getStatusBadge = (status: string) => {
    if (status === 'running') {
      return (
        <View className="inline-flex items-center px-2 py-1 rounded-full bg-success bg-opacity-15">
          <View className="w-2 h-2 rounded-full bg-success mr-1" />
          <Text className="block text-xs font-medium text-success">运行中</Text>
        </View>
      )
    }
    return (
      <View className="inline-flex items-center px-2 py-1 rounded-full bg-destructive bg-opacity-15">
        <View className="w-2 h-2 rounded-full bg-destructive mr-1" />
        <Text className="block text-xs font-medium text-destructive">已停机</Text>
      </View>
    )
  }

  const navigateToOtherReport = (type: string) => {
    Taro.redirectTo({ url: `/pages/${type}-report/index` })
  }

  return (
    <View className="min-h-screen bg-background pb-20">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">设备运行状态报表</Text>
          <View className="p-2 rounded-lg">
            <Calendar size={20} color="#637089" />
          </View>
        </View>
      </View>

      {/* 主内容 */}
      <View className="px-4 py-4">
        {/* 日期选择器和机台选择器 */}
        <View className="flex gap-3 mb-4">
          <View className="flex-1">
            <View className="w-full bg-muted rounded-xl px-4 py-3 flex items-center justify-between">
              <View className="flex items-center gap-2">
                <Calendar size={16} color="#637089" />
                <Text className="block text-base text-foreground">{selectedDate}</Text>
              </View>
              <ChevronDown size={16} color="#637089" />
            </View>
          </View>
          <View className="flex-1">
            <View className="w-full bg-muted rounded-xl px-4 py-3 flex items-center justify-between">
              <View className="flex items-center gap-2">
                <Cpu size={16} color="#637089" />
                <Text className="block text-base text-foreground">{selectedMachine === 'all' ? '全部机台' : selectedMachine}</Text>
              </View>
              <ChevronDown size={16} color="#637089" />
            </View>
          </View>
        </View>

        {/* 统计汇总卡片 */}
        {summary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text className="block text-base font-semibold text-foreground mb-4">设备统计汇总</Text>
              <View className="grid grid-cols-4 gap-2">
                <View className="bg-muted rounded-lg p-3 text-center">
                  <Text className="block text-2xl font-bold text-foreground">{summary.totalEquipment}</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">总设备</Text>
                </View>
                <View className="bg-success bg-opacity-10 rounded-lg p-3 text-center">
                  <Text className="block text-2xl font-bold text-success">{summary.runningEquipment}</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">运行中</Text>
                </View>
                <View className="bg-destructive bg-opacity-10 rounded-lg p-3 text-center">
                  <Text className="block text-2xl font-bold text-destructive">{summary.stoppedEquipment}</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">已停机</Text>
                </View>
                <View className="bg-primary bg-opacity-10 rounded-lg p-3 text-center">
                  <Text className="block text-2xl font-bold text-primary">{summary.runningRate}%</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">运行率</Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 设备列表 */}
        <Card className="mb-4 overflow-hidden">
          <View className="flex items-center justify-between px-4 py-3 border-b border-border">
            <Text className="block text-base font-semibold text-foreground">设备列表</Text>
            <Text className="block text-xs text-muted-foreground">共{equipmentList.length}台</Text>
          </View>

          {equipmentList.map((equipment) => (
            <View key={equipment.id} className="flex items-center px-4 py-3 border-b border-border">
              <View className="flex-1 min-w-0">
                <View className="flex items-center gap-2">
                  <Text className="block text-sm font-medium text-foreground">{equipment.name}</Text>
                  <Badge className="bg-muted text-muted-foreground">{equipment.model}</Badge>
                </View>
                <View className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                  <Text className="block">运行 <Text className={`font-medium ${equipment.runningHours > 0 ? 'text-success' : ''}`}>{equipment.runningHours}h</Text></Text>
                  <Text className="block">停机 <Text className={`font-medium ${equipment.stoppedHours > 0 ? 'text-warning' : ''}`}>{equipment.stoppedHours}h</Text></Text>
                </View>
              </View>
              <View className="flex items-center gap-2">
                {getStatusBadge(equipment.status)}
              </View>
            </View>
          ))}
        </Card>

        {/* 运行率趋势 */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <View className="flex items-center justify-between mb-3">
              <View className="flex items-center gap-2">
                <View className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
                  <TrendingUp size={16} color="#2F6BFF" />
                </View>
                <Text className="block text-base font-semibold text-foreground">运行率趋势</Text>
              </View>
              <View className="text-sm text-primary font-medium">
                <Text className="block">详细图表</Text>
              </View>
            </View>
            <View className="flex items-center gap-2 py-3">
              <Text className="block text-xs text-muted-foreground">近7日运行率:</Text>
              <Text className="block text-sm font-semibold text-success">↑ 整体稳定</Text>
            </View>
            <View className="h-16 bg-muted rounded-lg flex items-center justify-center">
              <Text className="block text-xs text-muted-foreground">趋势图表区域</Text>
            </View>
          </CardContent>
        </Card>

        {/* 导出按钮 */}
        <View className="flex-1 bg-primary text-primary-foreground py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 mb-4">
          <Download size={16} color="#ffffff" />
          <Text className="block">导出报表</Text>
        </View>
      </View>

      {/* 底部导航 */}
      <View className="fixed bottom-0 left-0 right-0 bg-card border-t border-border z-50">
        <View className="flex justify-around py-2">
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('reports')}>
            <Factory size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">报表</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('production')}>
            <Factory size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">生产</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('attendance')}>
            <Users size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">考勤</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('material')}>
            <Package size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">物料</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-primary">
            <Cpu size={20} color="#2F6BFF" />
            <Text className="block text-xs mt-1 text-primary">设备</Text>
          </View>
        </View>
      </View>
    </View>
  )
}