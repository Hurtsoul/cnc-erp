import { useState, useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Factory, Users, Package, Cpu, Calendar, CalendarDays, ChevronDown, ChevronRight, Target, BadgeCheck, TrendingUp, UserCheck, PackageOpen, Settings, TriangleAlert } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface ReportSummary {
  date: string
  shift: string
  plannedOutput: number
  actualOutput: number
  qualityRate: number
  completionRate: number
  attendanceCount: number
  totalEmployees: number
  attendanceRate: number
  materialRemaining: number
  materialConsumption: number
  materialLossRate: number
  equipmentRunning: number
  equipmentTotal: number
  equipmentRunningRate: number
}

export default function ReportsPage() {
  const [selectedDate] = useState(new Date().toISOString().split('T')[0])
  const [selectedShift] = useState('白班')
  const [activeTab, setActiveTab] = useState('production')
  const [summary, setSummary] = useState<ReportSummary | null>(null)
  const [, setLoading] = useState(true)

  useEffect(() => {
    fetchReportSummary()
  }, [selectedDate, selectedShift])

  const fetchReportSummary = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/summary',
        method: 'POST',
        data: { date: selectedDate, shift: selectedShift }
      })
      console.log('报表汇总响应:', res.data)
      // 后端直接返回数据对象，不包裹在data字段中
      if (res.data) {
        setSummary(res.data as ReportSummary)
      }
    } catch (error) {
      console.error('获取报表汇总失败:', error)
      // 模拟数据
      setSummary({
        date: selectedDate,
        shift: selectedShift,
        plannedOutput: 1000,
        actualOutput: 850,
        qualityRate: 98.5,
        completionRate: 85,
        attendanceCount: 18,
        totalEmployees: 20,
        attendanceRate: 90,
        materialRemaining: 500,
        materialConsumption: 120,
        materialLossRate: 2.4,
        equipmentRunning: 35,
        equipmentTotal: 40,
        equipmentRunningRate: 87.5
      })
    }
    setLoading(false)
  }

  const formatDateDisplay = (dateStr: string) => {
    const date = new Date(dateStr)
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }

  const navigateToDetail = (type: string) => {
    Taro.navigateTo({ url: `/pages/${type}-report/index?date=${selectedDate}&shift=${selectedShift}` })
  }

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">统计报表</Text>
          <View className="p-2 rounded-lg">
            <Calendar size={20} color="#637089" />
          </View>
        </View>
      </View>

      {/* 主内容 */}
      <View className="px-4 py-4">
        {/* 日期和班次选择器 */}
        <View className="flex gap-3 mb-4">
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择日期</Text>
            <View className="flex items-center justify-between bg-muted rounded-xl px-4 py-3">
              <Text className="block text-sm text-foreground">{formatDateDisplay(selectedDate)}</Text>
              <CalendarDays size={16} color="#637089" />
            </View>
          </View>
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择班次</Text>
            <View className="flex items-center justify-between bg-muted rounded-xl px-4 py-3">
              <Text className="block text-sm text-foreground">{selectedShift}</Text>
              <ChevronDown size={16} color="#637089" />
            </View>
          </View>
        </View>

        {/* 报表类型Tab */}
        <View className="mb-6">
          <View className="flex gap-2 overflow-x-auto pb-2">
            <View 
              className={`flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${activeTab === 'production' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
              onClick={() => setActiveTab('production')}
            >
              <Factory size={16} color={activeTab === 'production' ? '#ffffff' : '#637089'} />
              <Text className="block">生产日报</Text>
            </View>
            <View 
              className={`flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${activeTab === 'attendance' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
              onClick={() => setActiveTab('attendance')}
            >
              <Users size={16} color={activeTab === 'attendance' ? '#ffffff' : '#637089'} />
              <Text className="block">人员考勤</Text>
            </View>
            <View 
              className={`flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${activeTab === 'material' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
              onClick={() => setActiveTab('material')}
            >
              <Package size={16} color={activeTab === 'material' ? '#ffffff' : '#637089'} />
              <Text className="block">物料台账</Text>
            </View>
            <View 
              className={`flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${activeTab === 'equipment' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
              onClick={() => setActiveTab('equipment')}
            >
              <Cpu size={16} color={activeTab === 'equipment' ? '#ffffff' : '#637089'} />
              <Text className="block">设备运行</Text>
            </View>
          </View>
        </View>

        {/* 当前报表预览 */}
        {summary && (
          <Card className="mb-6">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-3">
                <Text className="block text-base font-semibold text-foreground">
                  {activeTab === 'production' ? '生产日报概览' : 
                   activeTab === 'attendance' ? '人员考勤概览' : 
                   activeTab === 'material' ? '物料台账概览' : '设备运行概览'}
                </Text>
                <Text className="block text-xs text-muted-foreground">{summary.date} {summary.shift}</Text>
              </View>

              {/* 生产日报数据 */}
              {activeTab === 'production' && (
                <>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-primary bg-opacity-10 flex items-center justify-center">
                        <Target size={16} color="#2F6BFF" />
                      </View>
                      <Text className="block text-sm text-foreground">计划产量</Text>
                    </View>
                    <Text className="block text-base font-semibold text-foreground">{summary.plannedOutput.toLocaleString()} 件</Text>
                  </View>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-success bg-opacity-10 flex items-center justify-center">
                        <BadgeCheck size={16} color="#16A37B" />
                      </View>
                      <Text className="block text-sm text-foreground">实际产量</Text>
                    </View>
                    <Text className="block text-base font-semibold text-success">{summary.actualOutput.toLocaleString()} 件</Text>
                  </View>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-primary bg-opacity-10 flex items-center justify-center">
                        <BadgeCheck size={16} color="#2F6BFF" />
                      </View>
                      <Text className="block text-sm text-foreground">合格率</Text>
                    </View>
                    <Text className="block text-base font-semibold text-foreground">{summary.qualityRate}%</Text>
                  </View>
                  <View className="flex items-center justify-between py-3">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-warning bg-opacity-10 flex items-center justify-center">
                        <TrendingUp size={16} color="#F59E0B" />
                      </View>
                      <Text className="block text-sm text-foreground">完成率</Text>
                    </View>
                    <Text className="block text-base font-semibold text-warning">{summary.completionRate}%</Text>
                  </View>
                </>
              )}

              {/* 人员考勤数据 */}
              {activeTab === 'attendance' && (
                <>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-primary bg-opacity-10 flex items-center justify-center">
                        <UserCheck size={16} color="#2F6BFF" />
                      </View>
                      <Text className="block text-sm text-foreground">实出勤人数</Text>
                    </View>
                    <Text className="block text-base font-semibold text-foreground">{summary.attendanceCount} 人</Text>
                  </View>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center">
                        <Users size={16} color="#637089" />
                      </View>
                      <Text className="block text-sm text-foreground">应出勤人数</Text>
                    </View>
                    <Text className="block text-base font-semibold text-foreground">{summary.totalEmployees} 人</Text>
                  </View>
                  <View className="flex items-center justify-between py-3">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-success bg-opacity-10 flex items-center justify-center">
                        <BadgeCheck size={16} color="#16A37B" />
                      </View>
                      <Text className="block text-sm text-foreground">出勤率</Text>
                    </View>
                    <Text className="block text-base font-semibold text-success">{summary.attendanceRate}%</Text>
                  </View>
                </>
              )}

              {/* 物料台账数据 */}
              {activeTab === 'material' && (
                <>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-primary bg-opacity-10 flex items-center justify-center">
                        <PackageOpen size={16} color="#2F6BFF" />
                      </View>
                      <Text className="block text-sm text-foreground">剩余库存</Text>
                    </View>
                    <Text className="block text-base font-semibold text-foreground">{summary.materialRemaining} kg</Text>
                  </View>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-destructive bg-opacity-10 flex items-center justify-center">
                        <Package size={16} color="#DC2626" />
                      </View>
                      <Text className="block text-sm text-foreground">消耗量</Text>
                    </View>
                    <Text className="block text-base font-semibold text-destructive">{summary.materialConsumption} kg</Text>
                  </View>
                  <View className="flex items-center justify-between py-3">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-warning bg-opacity-10 flex items-center justify-center">
                        <TriangleAlert size={16} color="#F59E0B" />
                      </View>
                      <Text className="block text-sm text-foreground">损耗率</Text>
                    </View>
                    <Text className="block text-base font-semibold text-warning">{summary.materialLossRate}%</Text>
                  </View>
                </>
              )}

              {/* 设备运行数据 */}
              {activeTab === 'equipment' && (
                <>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-success bg-opacity-10 flex items-center justify-center">
                        <Settings size={16} color="#16A37B" />
                      </View>
                      <Text className="block text-sm text-foreground">运行设备</Text>
                    </View>
                    <Text className="block text-base font-semibold text-success">{summary.equipmentRunning} 台</Text>
                  </View>
                  <View className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center">
                        <Cpu size={16} color="#637089" />
                      </View>
                      <Text className="block text-sm text-foreground">总设备数</Text>
                    </View>
                    <Text className="block text-base font-semibold text-foreground">{summary.equipmentTotal} 台</Text>
                  </View>
                  <View className="flex items-center justify-between py-3">
                    <View className="flex items-center gap-2">
                      <View className="w-8 h-8 rounded-lg bg-primary bg-opacity-10 flex items-center justify-center">
                        <TrendingUp size={16} color="#2F6BFF" />
                      </View>
                      <Text className="block text-sm text-foreground">运行率</Text>
                    </View>
                    <Text className="block text-base font-semibold text-primary">{summary.equipmentRunningRate}%</Text>
                  </View>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* 查看详情按钮 */}
        <Card className="mb-4" onClick={() => navigateToDetail(activeTab)}>
          <CardContent className="p-4">
            <View className="flex items-center justify-between">
              <View className="flex items-center gap-3">
                <View className="w-10 h-10 bg-primary-container rounded-xl flex items-center justify-center">
                  {activeTab === 'production' && <Factory size={20} color="#2F6BFF" />}
                  {activeTab === 'attendance' && <Users size={20} color="#2F6BFF" />}
                  {activeTab === 'material' && <Package size={20} color="#2F6BFF" />}
                  {activeTab === 'equipment' && <Cpu size={20} color="#2F6BFF" />}
                </View>
                <View>
                  <Text className="block text-base font-semibold text-foreground">
                    {activeTab === 'production' ? '查看生产日报详情' : 
                     activeTab === 'attendance' ? '查看人员考勤详情' : 
                     activeTab === 'material' ? '查看物料台账详情' : '查看设备运行详情'}
                  </Text>
                  <Text className="block text-xs text-muted-foreground mt-1">点击查看完整报表</Text>
                </View>
              </View>
              <ChevronRight size={20} color="#637089" />
            </View>
          </CardContent>
        </Card>

        {/* 其他报表入口 */}
        <View className="grid grid-cols-2 gap-3">
          {['production', 'attendance', 'material', 'equipment'].filter(t => t !== activeTab).map((type) => (
            <Card key={type} onClick={() => navigateToDetail(type)}>
              <CardContent className="p-3">
                <View className="flex items-center gap-2">
                  <View className="w-8 h-8 bg-muted rounded-lg flex items-center justify-center">
                    {type === 'production' && <Factory size={16} color="#637089" />}
                    {type === 'attendance' && <Users size={16} color="#637089" />}
                    {type === 'material' && <Package size={16} color="#637089" />}
                    {type === 'equipment' && <Cpu size={16} color="#637089" />}
                  </View>
                  <Text className="block text-sm font-medium text-foreground">
                    {type === 'production' ? '生产日报' : 
                     type === 'attendance' ? '人员考勤' : 
                     type === 'material' ? '物料台账' : '设备运行'}
                  </Text>
                </View>
              </CardContent>
            </Card>
          ))}
        </View>
      </View>
    </View>
  )
}