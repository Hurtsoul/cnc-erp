import { useState, useEffect } from 'react'
import { View, Text, Picker, ScrollView } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Download, TrendingUp, Clock, Cpu, Package, Activity } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface ProductionStats {
  plannedOutput: number
  actualOutput: number
  completionRate: number
  totalHours: number
  attendanceHours: number
  effectiveHours: number
  downtimeHours: number
  startupRate: number
  activeMachines: number
  totalMachines: number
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
  totalOutput: number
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
  const [selectedDate, setSelectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedShift, setSelectedShift] = useState(shift || '白班')
  const [dimension, setDimension] = useState('day')
  const [stats, setStats] = useState<ProductionStats | null>(null)
  const [trendData, setTrendData] = useState<TrendData[]>([])
  const [employeeOutput, setEmployeeOutput] = useState<EmployeeOutput[]>([])
  const [partNumberStats, setPartNumberStats] = useState<PartNumberStats[]>([])
  const [machineOperations, setMachineOperations] = useState<MachineOperation[]>([])
  const [loading, setLoading] = useState(true)

  const shiftOptions = ['白班', '夜班', '全天']
  const dimensionOptions = ['日', '班次', '产线', '机台']

  useEffect(() => {
    fetchProductionData()
  }, [selectedDate, selectedShift, dimension])

  const fetchProductionData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/production',
        method: 'POST',
        data: { date: selectedDate, shift: selectedShift, dimension }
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
      const shiftParam = selectedShift === '白班' ? 'day' : selectedShift === '夜班' ? 'night' : 'all'
      window.open(`${PROJECT_DOMAIN}/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`, '_blank')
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

          {loading && (
            <View className="flex items-center justify-center py-8">
              <Text className="block text-muted-foreground">加载中...</Text>
            </View>
          )}

          {/* 概览统计卡片 */}
          {!loading && stats && (
            <Card className="mb-4">
              <CardContent className="p-4">
                <Text className="block text-base font-semibold text-foreground mb-3">当日概览</Text>
                <View className="grid grid-cols-2 gap-3">
                  <View className="bg-primary bg-opacity-10 rounded-xl p-3">
                    <View className="flex items-center gap-2 mb-1">
                      <Activity size={14} color="#2F6BFF" />
                      <Text className="block text-xs text-muted-foreground">开机率</Text>
                    </View>
                    <Text className="block text-xl font-bold text-primary">{stats.startupRate}%</Text>
                    <Text className="block text-xs text-muted-foreground mt-1">{stats.activeMachines}/{stats.totalMachines} 台</Text>
                  </View>
                  <View className="bg-success bg-opacity-10 rounded-xl p-3">
                    <View className="flex items-center gap-2 mb-1">
                      <Clock size={14} color="#16A37B" />
                      <Text className="block text-xs text-muted-foreground">生产时间</Text>
                    </View>
                    <Text className="block text-xl font-bold text-success">{stats.totalHours} h</Text>
                    <Text className="block text-xs text-muted-foreground mt-1">有效 {stats.effectiveHours}h</Text>
                  </View>
                  <View className="bg-warning bg-opacity-10 rounded-xl p-3">
                    <View className="flex items-center gap-2 mb-1">
                      <TrendingUp size={14} color="#F59E0B" />
                      <Text className="block text-xs text-muted-foreground">完成率</Text>
                    </View>
                    <Text className="block text-xl font-bold text-warning">{stats.completionRate}%</Text>
                    <Text className="block text-xs text-muted-foreground mt-1">{stats.actualOutput}/{stats.plannedOutput} 件</Text>
                  </View>
                  <View className="bg-destructive bg-opacity-10 rounded-xl p-3">
                    <View className="flex items-center gap-2 mb-1">
                      <Clock size={14} color="#DC2626" />
                      <Text className="block text-xs text-muted-foreground">停机时间</Text>
                    </View>
                    <Text className="block text-xl font-bold text-destructive">{stats.downtimeHours} h</Text>
                    <Text className="block text-xs text-muted-foreground mt-1">出勤 {stats.attendanceHours}h</Text>
                  </View>
                </View>
              </CardContent>
            </Card>
          )}

          {/* 15天生产趋势 */}
          {!loading && trendData.length > 0 && (
            <Card className="mb-4">
              <CardContent className="p-4">
                <Text className="block text-base font-semibold text-foreground mb-3">15天生产趋势</Text>
                
                {/* 开机率趋势 */}
                <View className="mb-4">
                  <Text className="block text-xs text-muted-foreground mb-2">开机率</Text>
                  <View className="flex items-end gap-1 h-20">
                    {trendData.map((t, idx) => (
                      <View key={idx} className="flex-1 flex flex-col items-center">
                        <View 
                          className="w-full bg-primary rounded-t" 
                          style={{ height: `${(t.startupRate / getMaxStartupRate()) * 100}%`, minHeight: '4px' }}
                        />
                      </View>
                    ))}
                  </View>
                  <View className="flex justify-between mt-1">
                    <Text className="block text-xs text-muted-foreground">{trendData[0]?.dateDisplay}</Text>
                    <Text className="block text-xs text-muted-foreground">{trendData[trendData.length - 1]?.dateDisplay}</Text>
                  </View>
                </View>

                {/* 生产时间趋势 */}
                <View className="mb-4">
                  <Text className="block text-xs text-muted-foreground mb-2">生产时间 (h)</Text>
                  <View className="flex items-end gap-1 h-20">
                    {trendData.map((t, idx) => (
                      <View key={idx} className="flex-1 flex flex-col items-center">
                        <View 
                          className="w-full bg-success rounded-t" 
                          style={{ height: `${(t.productionHours / getMaxProductionHours()) * 100}%`, minHeight: '4px' }}
                        />
                      </View>
                    ))}
                  </View>
                  <View className="flex justify-between mt-1">
                    <Text className="block text-xs text-muted-foreground">{trendData[0]?.dateDisplay}</Text>
                    <Text className="block text-xs text-muted-foreground">{trendData[trendData.length - 1]?.dateDisplay}</Text>
                  </View>
                </View>

                {/* 产量趋势 */}
                <View>
                  <Text className="block text-xs text-muted-foreground mb-2">产量 (件)</Text>
                  <View className="flex items-end gap-1 h-20">
                    {trendData.map((t, idx) => (
                      <View key={idx} className="flex-1 flex flex-col items-center">
                        <View 
                          className="w-full bg-warning rounded-t" 
                          style={{ height: `${(t.totalOutput / getMaxOutput()) * 100}%`, minHeight: '4px' }}
                        />
                      </View>
                    ))}
                  </View>
                  <View className="flex justify-between mt-1">
                    <Text className="block text-xs text-muted-foreground">{trendData[0]?.dateDisplay}</Text>
                    <Text className="block text-xs text-muted-foreground">{trendData[trendData.length - 1]?.dateDisplay}</Text>
                  </View>
                </View>
              </CardContent>
            </Card>
          )}

          {/* 员工产量统计 */}
          {!loading && employeeOutput.length > 0 && (
            <Card className="mb-4">
              <CardContent className="p-4">
                <View className="flex items-center justify-between mb-3">
                  <Text className="block text-base font-semibold text-foreground">员工产量统计</Text>
                  <Badge className="bg-muted text-muted-foreground">{employeeOutput.length} 人</Badge>
                </View>
                {employeeOutput.slice(0, 10).map((e, idx) => (
                  <View key={idx} className="flex items-center justify-between py-2 border-b border-border">
                    <View className="flex items-center gap-2">
                      <View className="w-6 h-6 rounded-full bg-primary bg-opacity-20 flex items-center justify-center">
                        <Text className="block text-xs text-primary font-semibold">{idx + 1}</Text>
                      </View>
                      <View>
                        <Text className="block text-sm text-foreground">{e.employeeName}</Text>
                        <Text className="block text-xs text-muted-foreground">{e.employeeNo}</Text>
                      </View>
                    </View>
                    <View className="text-right">
                      <Text className="block text-sm font-semibold text-foreground">{e.totalOutput} 件</Text>
                      <Text className="block text-xs text-muted-foreground">{e.totalHours}h</Text>
                    </View>
                  </View>
                ))}
              </CardContent>
            </Card>
          )}

          {/* 料号机台统计 */}
          {!loading && partNumberStats.length > 0 && (
            <Card className="mb-4">
              <CardContent className="p-4">
                <View className="flex items-center justify-between mb-3">
                  <Text className="block text-base font-semibold text-foreground">料号机台统计</Text>
                  <Badge className="bg-muted text-muted-foreground">{partNumberStats.length} 种</Badge>
                </View>
                {partNumberStats.slice(0, 10).map((p, idx) => (
                  <View key={idx} className="flex items-center justify-between py-2 border-b border-border">
                    <View className="flex items-center gap-2">
                      <Package size={14} color="#637089" />
                      <View>
                        <Text className="block text-sm text-foreground">{p.partNumber}</Text>
                        <Text className="block text-xs text-muted-foreground">{p.totalHours}h</Text>
                      </View>
                    </View>
                    <View className="text-right">
                      <View className="flex items-center gap-1">
                        <Cpu size={12} color="#2F6BFF" />
                        <Text className="block text-sm font-semibold text-primary">{p.machineCount} 台</Text>
                      </View>
                      <Text className="block text-xs text-muted-foreground">{p.totalOutput} 件</Text>
                    </View>
                  </View>
                ))}
              </CardContent>
            </Card>
          )}

          {/* 机器操作记录 */}
          {!loading && machineOperations.length > 0 && (
            <Card className="mb-4">
              <CardContent className="p-4">
                <View className="flex items-center justify-between mb-3">
                  <Text className="block text-base font-semibold text-foreground">机器操作记录</Text>
                  <Badge className="bg-muted text-muted-foreground">{machineOperations.length} 条</Badge>
                </View>
                {machineOperations.slice(0, 15).map((m, idx) => (
                  <View key={idx} className="flex items-center justify-between py-2 border-b border-border">
                    <View className="flex items-center gap-2">
                      <Badge className={m.status === 'active' ? 'bg-success bg-opacity-20 text-success text-xs' : 'bg-muted text-muted-foreground text-xs'}>
                        {m.machineNo}
                      </Badge>
                      <View>
                        <Text className="block text-sm text-foreground">{m.employeeName}</Text>
                        <Text className="block text-xs text-muted-foreground">{m.partNumber}</Text>
                      </View>
                    </View>
                    <View className="text-right">
                      <Text className="block text-sm text-foreground">{m.hours?.toFixed(1) || '0'}h</Text>
                      <Text className="block text-xs text-muted-foreground">{m.outputQuantity} 件</Text>
                    </View>
                  </View>
                ))}
              </CardContent>
            </Card>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
