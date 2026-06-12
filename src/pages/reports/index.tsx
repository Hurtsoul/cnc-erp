import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Factory, Users, Package, Cpu, CalendarDays, ChevronDown, ChevronRight, Target, BadgeCheck, TrendingUp, UserCheck, PackageOpen, Settings, TriangleAlert, Download } from 'lucide-react-taro'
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
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0])
  const [selectedShift, setSelectedShift] = useState('白班')
  const [activeTab, setActiveTab] = useState('production')
  const [summary, setSummary] = useState<ReportSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedTeam, setSelectedTeam] = useState('A班组')

  const shiftOptions = ['白班', '夜班', '全天']
  const teamOptions = ['A班组', 'B班组', 'C班组', '全部']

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
      if (res.data) {
        setSummary(res.data as ReportSummary)
      }
    } catch (error) {
      console.error('获取报表汇总失败:', error)
      setSummary({
        date: selectedDate,
        shift: selectedShift,
        plannedOutput: 0,
        actualOutput: 0,
        qualityRate: 98.5,
        completionRate: 0,
        attendanceCount: 0,
        totalEmployees: 0,
        attendanceRate: 0,
        materialRemaining: 500,
        materialConsumption: 0,
        materialLossRate: 0,
        equipmentRunning: 0,
        equipmentTotal: 40,
        equipmentRunningRate: 0
      })
    }
    setLoading(false)
  }

  const formatDateDisplay = (dateStr: string) => {
    const date = new Date(dateStr)
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }

  // 选择日期
  const handleDateChange = (e) => {
    const idx = e.detail.value
    // 生成最近30天的日期列表
    const dates: string[] = []
    for (let i = 0; i < 30; i++) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      dates.push(d.toISOString().split('T')[0])
    }
    setSelectedDate(dates[idx])
  }

  // 选择班次
  const handleShiftChange = (e) => {
    setSelectedShift(shiftOptions[e.detail.value])
  }

  // 选择班组
  const handleTeamChange = (e) => {
    setSelectedTeam(teamOptions[e.detail.value])
  }

  // 导出报表
  const handleExport = async () => {
    Taro.showLoading({ title: '导出中...' })
    try {
      // 调用导出API
      const res = await Network.request({
        url: '/api/reports/export',
        method: 'POST',
        data: { 
          date: selectedDate, 
          shift: selectedShift, 
          type: activeTab,
          team: selectedTeam
        }
      })
      Taro.hideLoading()
      Taro.showToast({ title: '导出成功', icon: 'success' })
      console.log('导出结果:', res.data)
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'error' })
    }
  }

  const navigateToDetail = (type: string) => {
    Taro.navigateTo({ url: `/pages/${type}-report/index?date=${selectedDate}&shift=${selectedShift}&team=${selectedTeam}` })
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

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">统计报表</Text>
          <View className="flex items-center gap-2">
            <View className="p-2 rounded-lg bg-muted" onClick={handleExport}>
              <Download size={18} color="#637089" />
            </View>
          </View>
        </View>
      </View>

      {/* 主内容 */}
      <View className="px-4 py-4">
        {/* 日期和班次选择器 */}
        <View className="flex gap-3 mb-4">
          {/* 日期选择器 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择日期</Text>
            <Picker mode="selector" range={dateList.map(d => formatDateDisplay(d))} onChange={handleDateChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-4 py-3">
                <Text className="block text-sm text-foreground">{formatDateDisplay(selectedDate)}</Text>
                <CalendarDays size={16} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 班次选择器 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择班次</Text>
            <Picker mode="selector" range={shiftOptions} onChange={handleShiftChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-4 py-3">
                <Text className="block text-sm text-foreground">{selectedShift}</Text>
                <ChevronDown size={16} color="#637089" />
              </View>
            </Picker>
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

        {/* 班组选择器（人员考勤专用） */}
        {activeTab === 'attendance' && (
          <View className="mb-4">
            <Text className="block text-xs text-muted-foreground mb-2">选择班组</Text>
            <Picker mode="selector" range={teamOptions} onChange={handleTeamChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-4 py-3">
                <Text className="block text-sm text-foreground">{selectedTeam}</Text>
                <ChevronDown size={16} color="#637089" />
              </View>
            </Picker>
          </View>
        )}

        {/* 加载状态 */}
        {loading && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">加载中...</Text>
          </View>
        )}

        {/* 当前报表预览 */}
        {!loading && summary && (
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

              {/* 查看详情按钮 */}
              <View 
                className="flex items-center justify-center gap-2 mt-4 pt-4 border-t border-border"
                onClick={() => navigateToDetail(activeTab)}
              >
                <Text className="block text-sm text-primary">查看详细报表</Text>
                <ChevronRight size={16} color="#2F6BFF" />
              </View>
            </CardContent>
          </Card>
        )}
      </View>
    </View>
  )
}
