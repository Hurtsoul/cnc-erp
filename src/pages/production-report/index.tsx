import { useState, useEffect } from 'react'
import { View, Text, Picker, ScrollView } from '@tarojs/components'
import Taro, { useRouter, usePullDownRefresh } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Download, Clock, Cpu, Package, Activity, Users, ChartBarBig, Wrench, CircleCheck, TriangleAlert } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface ProductionStats {
  startupRate: number
  activeMachines: number
  totalMachines: number
  totalOutput: number
  totalHours: number
  effectiveHours: number
  employeeCount: number
  partNumberCount: number
  recordCount: number
}

interface TrendData {
  date: string
  dateDisplay: string
  startupRate: number
  productionHours: number
  totalOutput: number
  activeMachines: number
}

interface EmployeeOutput {
  employeeId: number
  employeeName: string
  employeeNo: string
  totalOutput: number
  totalHours: number
}

interface PartNumberStats {
  partNumber: string
  machineCount: number
  totalOutput: number          // 当班产量(模)
  cavityCount?: number         // 一模出(个)
  totalRealOutput?: number     // 真实个数(个)
  totalHours: number
}

interface MachineOperation {
  id: number
  machineId: number
  machineNo: string
  employeeId: number
  employeeName: string
  employeeNo: string
  status: string
  startTime: string
  endTime: string | null
  hours: number
  partNumber: string
  processName: string
  outputQuantity: number
}

export default function ProductionReportPage() {
  const router = useRouter()
  const { date, shift } = router.params
  // 默认选择昨天（更有可能有数据）
  const getDefaultDate = () => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    return yesterday.toISOString().split('T')[0]
  }
  
  const [selectedDate, setSelectedDate] = useState(date || getDefaultDate())
  const [selectedShift, setSelectedShift] = useState(shift || '全天')
  const [dimension, setDimension] = useState('day')
  const [stats, setStats] = useState<ProductionStats | null>(null)
  const [trendData, setTrendData] = useState<TrendData[]>([])
  const [employeeOutput, setEmployeeOutput] = useState<EmployeeOutput[]>([])
  const [partNumberStats, setPartNumberStats] = useState<PartNumberStats[]>([])
  const [machineOperations, setMachineOperations] = useState<MachineOperation[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('overview')

  const shiftOptions = ['白班', '夜班', '全天']
  const dimensionOptions = ['日', '班次', '产线', '机台']
  const tabs = [
    { key: 'overview', label: '概览' },
    { key: 'trend', label: '30天趋势' },
    { key: 'employee', label: '员工产量' },
    { key: 'part', label: '料号统计' }
  ]

  useEffect(() => {
    fetchProductionData()
  }, [selectedDate, selectedShift, dimension])

  usePullDownRefresh(async () => {
    await fetchProductionData()
    Taro.stopPullDownRefresh()
  })

  const fetchProductionData = async () => {
    setLoading(true)
    try {
      const shiftParam = selectedShift === '白班' ? 'day' : selectedShift === '夜班' ? 'night' : 'all'
      const res = await Network.request({
        url: '/api/reports/production',
        method: 'POST',
        data: { date: selectedDate, shift: shiftParam, dimension }
      })
      console.log('生产日报响应:', res.data)
      if (res.data) {
        const data = res.data as any
        setStats(data.stats || null)
        setTrendData(data.trendData || [])
        setEmployeeOutput(data.employeeOutput || [])
        setPartNumberStats(data.partNumberStats || [])
        setMachineOperations(data.machineOperations || [])
      }
    } catch (error) {
      console.error('获取生产日报失败:', error)
      setStats(null)
      setTrendData([])
      setEmployeeOutput([])
      setPartNumberStats([])
      setMachineOperations([])
    }
    setLoading(false)
  }

  const formatDateDisplay = (dateStr: string) => {
    const d = new Date(dateStr)
    return `${d.getMonth() + 1}/${d.getDate()}`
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

  const handleDateChange = (e) => {
    setSelectedDate(dateList[e.detail.value])
  }

  const handleShiftChange = (e) => {
    setSelectedShift(shiftOptions[e.detail.value])
  }

  const handleDimensionChange = (e) => {
    setDimension(['day', 'shift', 'line', 'machine'][e.detail.value])
  }

  const handleExport = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      const shiftParam = selectedShift === '白班' ? 'day' : selectedShift === '夜班' ? 'night' : 'all'
      window.open(`${baseUrl}/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const shiftParam = selectedShift === '白班' ? 'day' : selectedShift === '夜班' ? 'night' : 'all'
      console.log('开始下载生产报表:', `/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`)
      const result = await Network.downloadFile({
        url: `/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`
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

  // 获取趋势图最大值
  const getMaxStartupRate = () => Math.max(...trendData.map(t => t.startupRate), 100)
  const getMaxProductionHours = () => Math.max(...trendData.map(t => t.productionHours), 1)
  const getMaxOutput = () => Math.max(...trendData.map(t => t.totalOutput), 1)

  // 获取趋势图最小值（用于Y轴范围）
  const getMinStartupRate = () => Math.min(...trendData.filter(t => t.startupRate > 0).map(t => t.startupRate), 0)
  const getMinProductionHours = () => Math.min(...trendData.filter(t => t.productionHours > 0).map(t => t.productionHours), 0)
  const getMinOutput = () => Math.min(...trendData.filter(t => t.totalOutput > 0).map(t => t.totalOutput), 0)

  // 计算柱状图高度百分比（基于最小值和最大值范围）
  const calculateBarHeight = (value: number, min: number, max: number) => {
    const range = max - min || 1
    const percent = ((value - min) / range) * 100
    return Math.max(0, Math.min(100, percent)) // 确保在 0-100 范围内
  }

  // 计算汇总数据
  const getSummaryData = () => {
    if (trendData.length === 0) return null
    const totalHours = trendData.reduce((sum, t) => sum + t.productionHours, 0)
    const totalOutput = trendData.reduce((sum, t) => sum + t.totalOutput, 0)
    const avgStartupRate = Math.round(trendData.reduce((sum, t) => sum + t.startupRate, 0) / trendData.length)
    return { totalHours, totalOutput, avgStartupRate }
  }

  const summary = getSummaryData()

  // 统计状态
  const stoppedRecords = machineOperations.filter(m => m.status === 'stopped' || m.status === '停机' || m.status === '修机')
  const setupRecords = machineOperations.filter(m => m.status === 'setup' || m.status === '调机中')

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">生产日报</Text>
          <View className="flex items-center gap-2">
            <View className="p-2 rounded-lg bg-muted" onClick={handleExport}>
              <Download size={18} color="#637089" />
            </View>
          </View>
        </View>
      </View>

      <ScrollView scrollY className="h-screen">
        <View className="px-4 py-4 pb-20">
          {/* 筛选器 */}
          <View className="flex gap-3 mb-4">
            <View className="flex-1">
              <Text className="block text-xs text-muted-foreground mb-2">选择日期</Text>
              <Picker mode="selector" range={dateList.map(d => formatDateDisplay(d))} onChange={handleDateChange}>
                <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                  <Text className="block text-sm text-foreground">{formatDateDisplay(selectedDate)}</Text>
                  <CalendarDays size={14} color="#637089" />
                </View>
              </Picker>
            </View>
            
            <View className="flex-1">
              <Text className="block text-xs text-muted-foreground mb-2">选择班次</Text>
              <Picker mode="selector" range={shiftOptions} onChange={handleShiftChange}>
                <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                  <Text className="block text-sm text-foreground">{selectedShift}</Text>
                  <ChevronDown size={14} color="#637089" />
                </View>
              </Picker>
            </View>
            
            <View className="flex-1">
              <Text className="block text-xs text-muted-foreground mb-2">统计维度</Text>
              <Picker mode="selector" range={dimensionOptions} onChange={handleDimensionChange}>
                <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                  <Text className="block text-sm text-foreground">{dimensionOptions[['day', 'shift', 'line', 'machine'].indexOf(dimension)]}</Text>
                  <ChevronDown size={14} color="#637089" />
                </View>
              </Picker>
            </View>
          </View>

          {/* Tab 切换 */}
          <View className="flex gap-2 mb-4 bg-muted rounded-xl p-1">
            {tabs.map(tab => (
              <View 
                key={tab.key}
                className={`flex-1 py-2 rounded-lg ${activeTab === tab.key ? 'bg-primary' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <Text className={`block text-center text-sm ${activeTab === tab.key ? 'text-primary-foreground font-semibold' : 'text-muted-foreground'}`}>
                  {tab.label}
                </Text>
              </View>
            ))}
          </View>

          {loading && (
            <View className="flex items-center justify-center py-8">
              <Text className="block text-muted-foreground">加载中...</Text>
            </View>
          )}

          {/* 概览 Tab */}
          {!loading && activeTab === 'overview' && (
            <View>
              {/* 设备统计汇总 */}
              {stats && (
                <Card className="mb-4">
                  <CardContent className="p-4">
                    <Text className="block text-base font-semibold text-foreground mb-3">设备统计汇总</Text>
                    <View className="flex justify-around py-4">
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-2">
                          <Cpu size={20} color="#637089" />
                        </View>
                        <Text className="block text-xl font-bold text-foreground">{stats.totalMachines}</Text>
                        <Text className="block text-xs text-muted-foreground">总机台</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-success bg-opacity-10 flex items-center justify-center mb-2">
                          <CircleCheck size={20} color="#16A37B" />
                        </View>
                        <Text className="block text-xl font-bold text-success">{stats.activeMachines}</Text>
                        <Text className="block text-xs text-muted-foreground">运行中</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-warning bg-opacity-10 flex items-center justify-center mb-2">
                          <Wrench size={20} color="#F59E0B" />
                        </View>
                        <Text className="block text-xl font-bold text-warning">{setupRecords.length}</Text>
                        <Text className="block text-xs text-muted-foreground">调机中</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-destructive bg-opacity-10 flex items-center justify-center mb-2">
                          <TriangleAlert size={20} color="#EF4444" />
                        </View>
                        <Text className="block text-xl font-bold text-destructive">{stoppedRecords.length}</Text>
                        <Text className="block text-xs text-muted-foreground">停机</Text>
                      </View>
                    </View>
                    <View className="flex items-center justify-center pt-4 border-t border-border">
                      <Text className="block text-sm text-muted-foreground mr-2">开机率</Text>
                      <Text className="block text-lg font-bold text-primary">{stats.startupRate}%</Text>
                    </View>
                  </CardContent>
                </Card>
              )}

              {/* 生产统计汇总 */}
              {stats && (
                <Card className="mb-4">
                  <CardContent className="p-4">
                    <Text className="block text-base font-semibold text-foreground mb-3">生产统计汇总</Text>
                    <View className="flex justify-around py-4">
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-primary bg-opacity-10 flex items-center justify-center mb-2">
                          <Package size={20} color="#2F6BFF" />
                        </View>
                        <Text className="block text-xl font-bold text-foreground">{stats.totalOutput || 0}</Text>
                        <Text className="block text-xs text-muted-foreground">总产量(件)</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-success bg-opacity-10 flex items-center justify-center mb-2">
                          <Clock size={20} color="#16A37B" />
                        </View>
                        <Text className="block text-xl font-bold text-foreground">{stats.totalHours?.toFixed(1) || 0}</Text>
                        <Text className="block text-xs text-muted-foreground">生产时间(h)</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-warning bg-opacity-10 flex items-center justify-center mb-2">
                          <Users size={20} color="#F59E0B" />
                        </View>
                        <Text className="block text-xl font-bold text-foreground">{stats.employeeCount || employeeOutput.length}</Text>
                        <Text className="block text-xs text-muted-foreground">参与员工</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <View className="w-12 h-12 rounded-full bg-primary bg-opacity-10 flex items-center justify-center mb-2">
                          <Activity size={20} color="#2F6BFF" />
                        </View>
                        <Text className="block text-xl font-bold text-foreground">{stats.partNumberCount || partNumberStats.length}</Text>
                        <Text className="block text-xs text-muted-foreground">生产料号</Text>
                      </View>
                    </View>
                  </CardContent>
                </Card>
              )}

              {/* 30天汇总 */}
              {summary && (
                <Card className="mb-4">
                  <CardContent className="p-4">
                    <Text className="block text-base font-semibold text-foreground mb-3">30天汇总</Text>
                    <View className="grid grid-cols-3 gap-3">
                      <View className="text-center">
                        <Text className="block text-xl font-bold text-foreground">{summary.avgStartupRate}%</Text>
                        <Text className="block text-xs text-muted-foreground">平均开机率</Text>
                      </View>
                      <View className="text-center">
                        <Text className="block text-xl font-bold text-foreground">{summary.totalHours?.toFixed(1)}</Text>
                        <Text className="block text-xs text-muted-foreground">总工时(h)</Text>
                      </View>
                      <View className="text-center">
                        <Text className="block text-xl font-bold text-foreground">{summary.totalOutput}</Text>
                        <Text className="block text-xs text-muted-foreground">总产量(件)</Text>
                      </View>
                    </View>
                  </CardContent>
                </Card>
              )}

              {/* 今日机器操作记录 */}
              {machineOperations.length > 0 && (
                <Card>
                  <CardContent className="p-4">
                    <View className="flex items-center justify-between mb-3">
                      <Text className="block text-base font-semibold text-foreground">操作记录</Text>
                      <Badge className="bg-muted text-muted-foreground">{machineOperations.length} 条</Badge>
                    </View>
                    {machineOperations.slice(0, 10).map((m, idx) => {
                      const statusColor = m.status === 'active' || m.status === '运行中' ? '#16A37B' :
                        m.status === 'setup' || m.status === '调机中' ? '#F59E0B' : '#637089'
                      return (
                        <View key={idx} className="flex items-center justify-between py-2 border-b border-border">
                          <View className="flex items-center gap-2">
                            <View className="px-2 py-1 rounded" style={{ backgroundColor: `${statusColor}20` }}>
                              <Text className="block text-xs" style={{ color: statusColor }}>{m.machineNo}</Text>
                            </View>
                            <View>
                              <Text className="block text-sm text-foreground">{m.employeeName}</Text>
                              <Text className="block text-xs text-muted-foreground">{m.partNumber || '-'}</Text>
                            </View>
                          </View>
                          <View className="text-right">
                            <Text className="block text-sm text-foreground">{m.hours?.toFixed(1) || '0'}h</Text>
                            <Text className="block text-xs text-muted-foreground">{m.outputQuantity || 0} 件</Text>
                          </View>
                        </View>
                      )
                    })}
                  </CardContent>
                </Card>
              )}
            </View>
          )}

          {/* 30天趋势 Tab */}
          {!loading && activeTab === 'trend' && trendData.length > 0 && (
            <View>
              {/* 开机率趋势 - 柱状图 */}
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View className="flex items-center justify-between mb-3">
                    <View className="flex items-center gap-2">
                      <Activity size={16} color="#3B82F6" />
                      <Text className="block text-base font-semibold text-foreground">开机率趋势</Text>
                    </View>
                    <Text className="block text-xs text-muted-foreground">近30天</Text>
                  </View>
                  {/* 图表区域 */}
                  <View className="flex h-28 mb-2">
                    {/* Y轴刻度 */}
                    <View className="w-10 flex flex-col items-end justify-between pr-2 py-1">
                      <Text className="block text-xs text-muted-foreground">{getMaxStartupRate()}%</Text>
                      <Text className="block text-xs text-muted-foreground">{Math.round((getMaxStartupRate() + getMinStartupRate()) / 2)}%</Text>
                      <Text className="block text-xs text-muted-foreground">{getMinStartupRate()}%</Text>
                    </View>
                    {/* 柱状图主体 */}
                    <View className="flex-1 flex items-end gap-1 border-l border-b border-border pl-1 pb-1">
                      {trendData.map((t, idx) => (
                        <View key={idx} className="flex-1 flex flex-col items-center justify-end h-full">
                          <View 
                            className="w-full max-w-3 rounded-t transition-all"
                            style={{ 
                              height: `${calculateBarHeight(t.startupRate, getMinStartupRate(), getMaxStartupRate())}%`,
                              backgroundColor: t.startupRate > 80 ? '#22C55E' : t.startupRate > 50 ? '#3B82F6' : '#EF4444',
                              minHeight: t.startupRate > 0 ? '4px' : '0px'
                            }}
                          />
                        </View>
                      ))}
                    </View>
                  </View>
                  {/* X轴日期 */}
                  <View className="flex justify-between pl-10">
                    {trendData.filter((_, idx) => idx % 7 === 0).map((t, idx) => (
                      <Text key={idx} className="block text-xs text-muted-foreground">{t.dateDisplay}</Text>
                    ))}
                  </View>
                  {/* 统计汇总 */}
                  <View className="flex items-center justify-center gap-6 mt-3 pt-3 border-t border-border">
                    <View className="flex items-center gap-1">
                      <View className="w-2 h-2 rounded-full bg-green-500" />
                      <Text className="block text-sm text-muted-foreground">最高: <Text className="text-foreground font-semibold">{Math.max(...trendData.map(t => t.startupRate))}%</Text></Text>
                    </View>
                    <View className="flex items-center gap-1">
                      <View className="w-2 h-2 rounded-full bg-blue-500" />
                      <Text className="block text-sm text-muted-foreground">平均: <Text className="text-foreground font-semibold">{summary?.avgStartupRate}%</Text></Text>
                    </View>
                    <View className="flex items-center gap-1">
                      <View className="w-2 h-2 rounded-full bg-red-500" />
                      <Text className="block text-sm text-muted-foreground">最低: <Text className="text-foreground font-semibold">{getMinStartupRate()}%</Text></Text>
                    </View>
                  </View>
                </CardContent>
              </Card>

              {/* 生产时间趋势 - 柱状图 */}
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View className="flex items-center justify-between mb-3">
                    <View className="flex items-center gap-2">
                      <Clock size={16} color="#10B981" />
                      <Text className="block text-base font-semibold text-foreground">生产时间趋势</Text>
                    </View>
                    <Text className="block text-xs text-muted-foreground">近30天</Text>
                  </View>
                  {/* 图表区域 */}
                  <View className="flex h-28 mb-2">
                    {/* Y轴刻度 */}
                    <View className="w-10 flex flex-col items-end justify-between pr-2 py-1">
                      <Text className="block text-xs text-muted-foreground">{getMaxProductionHours().toFixed(1)}h</Text>
                      <Text className="block text-xs text-muted-foreground">{((getMaxProductionHours() + getMinProductionHours()) / 2).toFixed(1)}h</Text>
                      <Text className="block text-xs text-muted-foreground">{getMinProductionHours().toFixed(1)}h</Text>
                    </View>
                    {/* 柱状图主体 */}
                    <View className="flex-1 flex items-end gap-1 border-l border-b border-border pl-1 pb-1">
                      {trendData.map((t, idx) => (
                        <View key={idx} className="flex-1 flex flex-col items-center justify-end h-full">
                          <View 
                            className="w-full max-w-3 rounded-t transition-all"
                            style={{ 
                              height: `${calculateBarHeight(t.productionHours, getMinProductionHours(), getMaxProductionHours())}%`,
                              backgroundColor: '#10B981',
                              minHeight: t.productionHours > 0 ? '4px' : '0px'
                            }}
                          />
                        </View>
                      ))}
                    </View>
                  </View>
                  {/* X轴日期 */}
                  <View className="flex justify-between pl-10">
                    {trendData.filter((_, idx) => idx % 7 === 0).map((t, idx) => (
                      <Text key={idx} className="block text-xs text-muted-foreground">{t.dateDisplay}</Text>
                    ))}
                  </View>
                  {/* 统计汇总 */}
                  <View className="flex items-center justify-center gap-6 mt-3 pt-3 border-t border-border">
                    <Text className="block text-sm text-muted-foreground">最高: <Text className="text-foreground font-semibold">{Math.max(...trendData.map(t => t.productionHours)).toFixed(1)}h</Text></Text>
                    <Text className="block text-sm text-muted-foreground">总计: <Text className="text-foreground font-semibold">{summary?.totalHours?.toFixed(1)}h</Text></Text>
                    <Text className="block text-sm text-muted-foreground">最低: <Text className="text-foreground font-semibold">{getMinProductionHours().toFixed(1)}h</Text></Text>
                  </View>
                </CardContent>
              </Card>

              {/* 产量趋势 - 柱状图 */}
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View className="flex items-center justify-between mb-3">
                    <View className="flex items-center gap-2">
                      <ChartBarBig size={16} color="#F59E0B" />
                      <Text className="block text-base font-semibold text-foreground">产量趋势</Text>
                    </View>
                    <Text className="block text-xs text-muted-foreground">近30天</Text>
                  </View>
                  {/* 图表区域 */}
                  <View className="flex h-28 mb-2">
                    {/* Y轴刻度 */}
                    <View className="w-10 flex flex-col items-end justify-between pr-2 py-1">
                      <Text className="block text-xs text-muted-foreground">{Math.round(getMaxOutput())}件</Text>
                      <Text className="block text-xs text-muted-foreground">{Math.round((getMaxOutput() + getMinOutput()) / 2)}件</Text>
                      <Text className="block text-xs text-muted-foreground">{Math.round(getMinOutput())}件</Text>
                    </View>
                    {/* 柱状图主体 */}
                    <View className="flex-1 flex items-end gap-1 border-l border-b border-border pl-1 pb-1">
                      {trendData.map((t, idx) => (
                        <View key={idx} className="flex-1 flex flex-col items-center justify-end h-full">
                          <View 
                            className="w-full max-w-3 rounded-t transition-all"
                            style={{ 
                              height: `${calculateBarHeight(t.totalOutput, getMinOutput(), getMaxOutput())}%`,
                              backgroundColor: '#F59E0B',
                              minHeight: t.totalOutput > 0 ? '4px' : '0px'
                            }}
                          />
                        </View>
                      ))}
                    </View>
                  </View>
                  {/* X轴日期 */}
                  <View className="flex justify-between pl-10">
                    {trendData.filter((_, idx) => idx % 7 === 0).map((t, idx) => (
                      <Text key={idx} className="block text-xs text-muted-foreground">{t.dateDisplay}</Text>
                    ))}
                  </View>
                  {/* 统计汇总 */}
                  <View className="flex items-center justify-center gap-6 mt-3 pt-3 border-t border-border">
                    <Text className="block text-sm text-muted-foreground">最高: <Text className="text-foreground font-semibold">{Math.max(...trendData.map(t => t.totalOutput))}件</Text></Text>
                    <Text className="block text-sm text-muted-foreground">总计: <Text className="text-foreground font-semibold">{summary?.totalOutput}件</Text></Text>
                    <Text className="block text-sm text-muted-foreground">最低: <Text className="text-foreground font-semibold">{getMinOutput()}件</Text></Text>
                  </View>
                </CardContent>
              </Card>
            </View>
          )}

          {/* 员工产量 Tab */}
          {!loading && activeTab === 'employee' && employeeOutput.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <View className="flex items-center justify-between mb-3">
                  <View className="flex items-center gap-2">
                    <Users size={16} color="#2F6BFF" />
                    <Text className="block text-base font-semibold text-foreground">员工产量排行</Text>
                  </View>
                  <Badge className="bg-muted text-muted-foreground">{employeeOutput.length} 人</Badge>
                </View>
                {employeeOutput.map((e, idx) => (
                  <View key={idx} className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-3">
                      <View
                        className={`w-8 h-8 rounded-full flex items-center justify-center ${
                          idx === 0 ? 'bg-warning bg-opacity-20' : 
                          idx === 1 ? 'bg-gray-300 bg-opacity-30' : 
                          idx === 2 ? 'bg-orange-400 bg-opacity-20' : 'bg-muted'
                        }`}
                      >
                        <Text
                          className={`block text-sm font-semibold ${
                            idx === 0 ? 'text-warning' : 
                            idx === 1 ? 'text-gray-500' : 
                            idx === 2 ? 'text-orange-500' : 'text-muted-foreground'
                          }`}
                        >{idx + 1}</Text>
                      </View>
                      <View>
                        <Text className="block text-sm text-foreground font-medium">{e.employeeName}</Text>
                        <Text className="block text-xs text-muted-foreground">{e.employeeNo}</Text>
                      </View>
                    </View>
                    <View className="text-right">
                      <Text className="block text-lg font-bold text-foreground">{e.totalOutput} 件</Text>
                      <Text className="block text-xs text-muted-foreground">{e.totalHours?.toFixed(1)}h</Text>
                    </View>
                  </View>
                ))}
              </CardContent>
            </Card>
          )}

          {/* 料号统计 Tab */}
          {!loading && activeTab === 'part' && partNumberStats.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <View className="flex items-center justify-between mb-3">
                  <View className="flex items-center gap-2">
                    <Package size={16} color="#16A37B" />
                    <Text className="block text-base font-semibold text-foreground">料号机台统计</Text>
                  </View>
                  <Badge className="bg-muted text-muted-foreground">{partNumberStats.length} 种</Badge>
                </View>
                {partNumberStats.map((p, idx) => (
                  <View key={idx} className="flex items-center justify-between py-3 border-b border-border">
                    <View className="flex items-center gap-3">
                      <View className="p-2 bg-primary bg-opacity-10 rounded-lg">
                        <Package size={14} color="#2F6BFF" />
                      </View>
                      <View>
                        <Text className="block text-sm text-foreground font-medium">{p.partNumber}</Text>
                        <Text className="block text-xs text-muted-foreground">{p.machineCount} 台机台 · 一模出{p.cavityCount || 1}个</Text>
                      </View>
                    </View>
                    <View className="text-right">
                      <Text className="block text-lg font-bold text-foreground">{p.totalRealOutput || p.totalOutput} 个</Text>
                      <Text className="block text-xs text-muted-foreground">{p.totalOutput}模 · {p.totalHours?.toFixed(1)}h</Text>
                    </View>
                  </View>
                ))}
              </CardContent>
            </Card>
          )}

          {/* 空状态 */}
          {!loading && activeTab === 'trend' && trendData.length === 0 && (
            <View className="flex items-center justify-center py-8">
              <Text className="block text-muted-foreground">暂无趋势数据</Text>
            </View>
          )}
          {!loading && activeTab === 'employee' && employeeOutput.length === 0 && (
            <View className="flex items-center justify-center py-8">
              <Text className="block text-muted-foreground">暂无员工数据</Text>
            </View>
          )}
          {!loading && activeTab === 'part' && partNumberStats.length === 0 && (
            <View className="flex items-center justify-center py-8">
              <Text className="block text-muted-foreground">暂无料号数据</Text>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
