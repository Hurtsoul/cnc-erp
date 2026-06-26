import { useState, useEffect } from 'react'
import { View, Text, Picker, ScrollView } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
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
      const result = await Network.downloadFile({
        url: `/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`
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
      console.error('导出失败:', error)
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

  // 生成Y轴刻度（返回5个刻度值）
  const generateYAxisTicks = (min: number, max: number) => {
    const range = max - min
    const step = range / 4
    return [max, max - step, max - 2 * step, max - 3 * step, min]
  }

  // 计算折线点位置（返回百分比位置数组）
  const calculateLinePoints = (data: number[], min: number, max: number) => {
    const range = max - min || 1
    return data.map(value => ((value - min) / range) * 100)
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
              {/* 开机率趋势 - 折线图 */}
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View className="flex items-center gap-2 mb-3">
                    <Activity size={16} color="#2F6BFF" />
                    <Text className="block text-base font-semibold text-foreground">开机率趋势</Text>
                  </View>
                  {/* 折线图区域 */}
                  <View className="flex h-36">
                    {/* Y轴刻度 */}
                    <View className="w-12 flex flex-col items-end justify-between pr-2">
                      {generateYAxisTicks(getMinStartupRate(), getMaxStartupRate()).map((tick, idx) => (
                        <Text key={idx} className="block text-xs text-muted-foreground">{Math.round(tick)}%</Text>
                      ))}
                    </View>
                    {/* 折线图主体 */}
                    <View className="flex-1 flex flex-col">
                      {/* 数据点和折线区域 */}
                      <View className="flex-1 relative border-l border-b border-border">
                        {/* 绘制折线 */}
                        {(() => {
                          const points = calculateLinePoints(trendData.map(t => t.startupRate), getMinStartupRate(), getMaxStartupRate())
                          return points.map((percent, idx) => {
                            if (idx === 0) return null
                            const prevPercent = points[idx - 1]
                            const x1 = ((idx - 1) / (points.length - 1)) * 100
                            const x2 = (idx / (points.length - 1)) * 100
                            const y1 = 100 - prevPercent
                            const y2 = 100 - percent
                            // 计算线段长度和角度
                            const dx = x2 - x1
                            const dy = y2 - y1
                            const length = Math.sqrt(dx * dx + dy * dy)
                            const angle = Math.atan2(dy, dx) * 180 / Math.PI
                            return (
                              <View
                                key={idx}
                                style={{
                                  position: 'absolute',
                                  left: `${x1}%`,
                                  bottom: `${y1}%`,
                                  width: `${length}%`,
                                  height: '2px',
                                  backgroundColor: '#2F6BFF',
                                  transformOrigin: 'left center',
                                  transform: `rotate(${angle}deg)`,
                                }}
                              />
                            )
                          })
                        })()}
                        {/* 数据点 */}
                        {calculateLinePoints(trendData.map(t => t.startupRate), getMinStartupRate(), getMaxStartupRate()).map((percent, idx) => (
                          <View
                            key={idx}
                            style={{
                              position: 'absolute',
                              left: `${(idx / (trendData.length - 1)) * 100}%`,
                              bottom: `${percent}%`,
                              width: '6px',
                              height: '6px',
                              borderRadius: '3px',
                              backgroundColor: '#2F6BFF',
                              transform: 'translate(-50%, 50%)',
                            }}
                          />
                        ))}
                      </View>
                      {/* X轴日期标签 */}
                      <View className="h-6 flex justify-between px-1">
                        {trendData.filter((_, idx) => idx % 5 === 0 || idx === trendData.length - 1).map((t, idx, arr) => (
                          <Text 
                            key={idx} 
                            className="block text-xs text-muted-foreground"
                            style={{ width: `${100 / arr.length}%`, textAlign: 'center' }}
                          >
                            {t.dateDisplay}
                          </Text>
                        ))}
                      </View>
                    </View>
                  </View>
                  <View className="flex items-center justify-center gap-4 mt-3 pt-3 border-t border-border">
                    <Text className="block text-sm text-muted-foreground">最高: <Text className="text-primary font-semibold">{Math.max(...trendData.map(t => t.startupRate))}%</Text></Text>
                    <Text className="block text-sm text-muted-foreground">平均: <Text className="text-foreground font-semibold">{summary?.avgStartupRate}%</Text></Text>
                    <Text className="block text-sm text-muted-foreground">最低: <Text className="text-muted-foreground font-semibold">{getMinStartupRate()}%</Text></Text>
                  </View>
                </CardContent>
              </Card>

              {/* 生产时间趋势 - 折线图 */}
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View className="flex items-center gap-2 mb-3">
                    <Clock size={16} color="#16A37B" />
                    <Text className="block text-base font-semibold text-foreground">生产时间趋势</Text>
                  </View>
                  {/* 折线图区域 */}
                  <View className="flex h-36">
                    {/* Y轴刻度 */}
                    <View className="w-12 flex flex-col items-end justify-between pr-2">
                      {generateYAxisTicks(getMinProductionHours(), getMaxProductionHours()).map((tick, idx) => (
                        <Text key={idx} className="block text-xs text-muted-foreground">{tick.toFixed(1)}h</Text>
                      ))}
                    </View>
                    {/* 折线图主体 */}
                    <View className="flex-1 flex flex-col">
                      {/* 数据点和折线区域 */}
                      <View className="flex-1 relative border-l border-b border-border">
                        {/* 绘制折线 */}
                        {(() => {
                          const points = calculateLinePoints(trendData.map(t => t.productionHours), getMinProductionHours(), getMaxProductionHours())
                          return points.map((percent, idx) => {
                            if (idx === 0) return null
                            const prevPercent = points[idx - 1]
                            const x1 = ((idx - 1) / (points.length - 1)) * 100
                            const x2 = (idx / (points.length - 1)) * 100
                            const y1 = 100 - prevPercent
                            const y2 = 100 - percent
                            const dx = x2 - x1
                            const dy = y2 - y1
                            const length = Math.sqrt(dx * dx + dy * dy)
                            const angle = Math.atan2(dy, dx) * 180 / Math.PI
                            return (
                              <View
                                key={idx}
                                style={{
                                  position: 'absolute',
                                  left: `${x1}%`,
                                  bottom: `${y1}%`,
                                  width: `${length}%`,
                                  height: '2px',
                                  backgroundColor: '#16A37B',
                                  transformOrigin: 'left center',
                                  transform: `rotate(${angle}deg)`,
                                }}
                              />
                            )
                          })
                        })()}
                        {/* 数据点 */}
                        {calculateLinePoints(trendData.map(t => t.productionHours), getMinProductionHours(), getMaxProductionHours()).map((percent, idx) => (
                          <View
                            key={idx}
                            style={{
                              position: 'absolute',
                              left: `${(idx / (trendData.length - 1)) * 100}%`,
                              bottom: `${percent}%`,
                              width: '6px',
                              height: '6px',
                              borderRadius: '3px',
                              backgroundColor: '#16A37B',
                              transform: 'translate(-50%, 50%)',
                            }}
                          />
                        ))}
                      </View>
                      {/* X轴日期标签 */}
                      <View className="h-6 flex justify-between px-1">
                        {trendData.filter((_, idx) => idx % 5 === 0 || idx === trendData.length - 1).map((t, idx, arr) => (
                          <Text 
                            key={idx} 
                            className="block text-xs text-muted-foreground"
                            style={{ width: `${100 / arr.length}%`, textAlign: 'center' }}
                          >
                            {t.dateDisplay}
                          </Text>
                        ))}
                      </View>
                    </View>
                  </View>
                  <View className="flex items-center justify-center gap-4 mt-3 pt-3 border-t border-border">
                    <Text className="block text-sm text-muted-foreground">最高: <Text className="text-success font-semibold">{Math.max(...trendData.map(t => t.productionHours)).toFixed(1)}h</Text></Text>
                    <Text className="block text-sm text-muted-foreground">总计: <Text className="text-foreground font-semibold">{summary?.totalHours?.toFixed(1)}h</Text></Text>
                    <Text className="block text-sm text-muted-foreground">最低: <Text className="text-muted-foreground font-semibold">{getMinProductionHours().toFixed(1)}h</Text></Text>
                  </View>
                </CardContent>
              </Card>

              {/* 产量趋势 - 折线图 */}
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View className="flex items-center gap-2 mb-3">
                    <ChartBarBig size={16} color="#F59E0B" />
                    <Text className="block text-base font-semibold text-foreground">产量趋势</Text>
                  </View>
                  {/* 折线图区域 */}
                  <View className="flex h-36">
                    {/* Y轴刻度 */}
                    <View className="w-12 flex flex-col items-end justify-between pr-2">
                      {generateYAxisTicks(getMinOutput(), getMaxOutput()).map((tick, idx) => (
                        <Text key={idx} className="block text-xs text-muted-foreground">{Math.round(tick)}件</Text>
                      ))}
                    </View>
                    {/* 折线图主体 */}
                    <View className="flex-1 flex flex-col">
                      {/* 数据点和折线区域 */}
                      <View className="flex-1 relative border-l border-b border-border">
                        {/* 绘制折线 */}
                        {(() => {
                          const points = calculateLinePoints(trendData.map(t => t.totalOutput), getMinOutput(), getMaxOutput())
                          return points.map((percent, idx) => {
                            if (idx === 0) return null
                            const prevPercent = points[idx - 1]
                            const x1 = ((idx - 1) / (points.length - 1)) * 100
                            const x2 = (idx / (points.length - 1)) * 100
                            const y1 = 100 - prevPercent
                            const y2 = 100 - percent
                            const dx = x2 - x1
                            const dy = y2 - y1
                            const length = Math.sqrt(dx * dx + dy * dy)
                            const angle = Math.atan2(dy, dx) * 180 / Math.PI
                            return (
                              <View
                                key={idx}
                                style={{
                                  position: 'absolute',
                                  left: `${x1}%`,
                                  bottom: `${y1}%`,
                                  width: `${length}%`,
                                  height: '2px',
                                  backgroundColor: '#F59E0B',
                                  transformOrigin: 'left center',
                                  transform: `rotate(${angle}deg)`,
                                }}
                              />
                            )
                          })
                        })()}
                        {/* 数据点 */}
                        {calculateLinePoints(trendData.map(t => t.totalOutput), getMinOutput(), getMaxOutput()).map((percent, idx) => (
                          <View
                            key={idx}
                            style={{
                              position: 'absolute',
                              left: `${(idx / (trendData.length - 1)) * 100}%`,
                              bottom: `${percent}%`,
                              width: '6px',
                              height: '6px',
                              borderRadius: '3px',
                              backgroundColor: '#F59E0B',
                              transform: 'translate(-50%, 50%)',
                            }}
                          />
                        ))}
                      </View>
                      {/* X轴日期标签 */}
                      <View className="h-6 flex justify-between px-1">
                        {trendData.filter((_, idx) => idx % 5 === 0 || idx === trendData.length - 1).map((t, idx, arr) => (
                          <Text 
                            key={idx} 
                            className="block text-xs text-muted-foreground"
                            style={{ width: `${100 / arr.length}%`, textAlign: 'center' }}
                          >
                            {t.dateDisplay}
                          </Text>
                        ))}
                      </View>
                    </View>
                  </View>
                  <View className="flex items-center justify-center gap-4 mt-3 pt-3 border-t border-border">
                    <Text className="block text-sm text-muted-foreground">最高: <Text className="text-warning font-semibold">{Math.max(...trendData.map(t => t.totalOutput))}件</Text></Text>
                    <Text className="block text-sm text-muted-foreground">总计: <Text className="text-foreground font-semibold">{summary?.totalOutput}件</Text></Text>
                    <Text className="block text-sm text-muted-foreground">最低: <Text className="text-muted-foreground font-semibold">{getMinOutput()}件</Text></Text>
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
