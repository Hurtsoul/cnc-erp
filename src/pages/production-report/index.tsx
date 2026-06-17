import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Download, Target, BadgeCheck, TrendingUp, Clock, UserCheck, Settings, CircleAlert } from 'lucide-react-taro'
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
}

export default function ProductionReportPage() {
  const router = useRouter()
  const { date, shift } = router.params
  const [selectedDate, setSelectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedShift, setSelectedShift] = useState(shift || '白班')
  const [dimension, setDimension] = useState('day')
  const [stats, setStats] = useState<ProductionStats | null>(null)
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
        setStats(data.stats || {
          plannedOutput: 0,
          actualOutput: 0,
          completionRate: 0,
          totalHours: 0,
          attendanceHours: 0,
          effectiveHours: 0,
          downtimeHours: 0
        })
        setMachineOperations(data.machineOperations || [])
      }
    } catch (error) {
      console.error('获取生产日报失败:', error)
      setStats({
        plannedOutput: 0,
        actualOutput: 0,
        completionRate: 0,
        totalHours: 0,
        attendanceHours: 0,
        effectiveHours: 0,
        downtimeHours: 0
      })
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

  // 甘特图数据已集成到machineOperations渲染中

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
      // H5端直接使用window.open下载
      const shiftParam = selectedShift === '白班' ? 'day' : selectedShift === '夜班' ? 'night' : 'all'
      window.open(`${PROJECT_DOMAIN}/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      // 使用Network下载文件
      const shiftParam = selectedShift === '白班' ? 'day' : selectedShift === '夜班' ? 'night' : 'all'
      const result = await Network.downloadFile({
        url: `/api/reports/export/production?date=${selectedDate}&shift=${shiftParam}`
      })
      
      if (result.statusCode === 200) {
        // 打开文档预览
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

  // 按状态分组机器操作
  const runningMachines = machineOperations.filter(m => m.status === 'active' || !m.endTime)
  const endedMachines = machineOperations.filter(m => m.status === 'ended' && m.endTime)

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
          
          {/* 班次选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择班次</Text>
            <Picker mode="selector" range={shiftOptions} onChange={handleShiftChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{selectedShift}</Text>
                <ChevronDown size={14} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 维度选择 */}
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

        {/* 加载状态 */}
        {loading && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">加载中...</Text>
          </View>
        )}

        {/* 产量统计 */}
        {!loading && stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text className="block text-base font-semibold text-foreground mb-3">产量统计</Text>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <View className="flex items-center gap-2">
                  <Target size={14} color="#2F6BFF" />
                  <Text className="block text-sm text-foreground">计划产量</Text>
                </View>
                <Text className="block text-sm font-semibold text-foreground">{stats.plannedOutput} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <View className="flex items-center gap-2">
                  <BadgeCheck size={14} color="#16A37B" />
                  <Text className="block text-sm text-foreground">实际产量</Text>
                </View>
                <Text className="block text-sm font-semibold text-success">{stats.actualOutput} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2">
                <View className="flex items-center gap-2">
                  <TrendingUp size={14} color="#F59E0B" />
                  <Text className="block text-sm text-foreground">完成率</Text>
                </View>
                <Text className="block text-sm font-semibold text-warning">{stats.completionRate}%</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 生产工时 */}
        {!loading && stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text className="block text-base font-semibold text-foreground mb-3">生产工时</Text>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <View className="flex items-center gap-2">
                  <Clock size={14} color="#2F6BFF" />
                  <Text className="block text-sm text-foreground">总工时</Text>
                </View>
                <Text className="block text-sm font-semibold text-foreground">{(stats.totalHours || 0).toFixed(1)} h</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <View className="flex items-center gap-2">
                  <UserCheck size={14} color="#16A37B" />
                  <Text className="block text-sm text-foreground">出勤工时</Text>
                </View>
                <Text className="block text-sm font-semibold text-success">{(stats.attendanceHours || 0).toFixed(1)} h</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <View className="flex items-center gap-2">
                  <Settings size={14} color="#2F6BFF" />
                  <Text className="block text-sm text-foreground">有效作业工时</Text>
                </View>
                <Text className="block text-sm font-semibold text-primary">{(stats.effectiveHours || 0).toFixed(1)} h</Text>
              </View>
              <View className="flex items-center justify-between py-2">
                <View className="flex items-center gap-2">
                  <CircleAlert size={14} color="#DC2626" />
                  <Text className="block text-sm text-foreground">停机工时</Text>
                </View>
                <Text className="block text-sm font-semibold text-destructive">{(stats.downtimeHours || 0).toFixed(1)} h</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 机器操作记录 */}
        {!loading && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-3">
                <Text className="block text-base font-semibold text-foreground">机器操作记录</Text>
                <Badge className="bg-muted text-muted-foreground">{machineOperations.length} 条</Badge>
              </View>
              
              {machineOperations.length === 0 ? (
                <View className="flex items-center justify-center py-8">
                  <Text className="block text-muted-foreground">暂无数据</Text>
                </View>
              ) : (
                <>
                  {/* 运行中的机器 */}
                  {runningMachines.length > 0 && (
                    <View className="mb-3">
                      <Text className="block text-xs text-muted-foreground mb-2">运行中 ({runningMachines.length})</Text>
                      {runningMachines.slice(0, 10).map((m, idx) => (
                        <View key={idx} className="flex items-center justify-between py-2 border-b border-border">
                          <View className="flex items-center gap-2">
                            <Badge className="bg-success bg-opacity-15 text-success text-xs">{m.machineNo}</Badge>
                            <Text className="block text-sm text-foreground">{m.employeeName}</Text>
                          </View>
                          <View className="flex items-center gap-2">
                            <Text className="block text-xs text-muted-foreground">{m.hours?.toFixed(1) || '0'}h</Text>
                            {m.partNumber && <Text className="block text-xs text-primary">{m.partNumber}</Text>}
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                  
                  {/* 已结束的机器 */}
                  {endedMachines.length > 0 && (
                    <View>
                      <Text className="block text-xs text-muted-foreground mb-2">已完成 ({endedMachines.length})</Text>
                      {endedMachines.slice(0, 10).map((m, idx) => (
                        <View key={idx} className="flex items-center justify-between py-2 border-b border-border">
                          <View className="flex items-center gap-2">
                            <Badge className="bg-muted text-muted-foreground text-xs">{m.machineNo}</Badge>
                            <Text className="block text-sm text-foreground">{m.employeeName}</Text>
                          </View>
                          <View className="flex items-center gap-2">
                            <Text className="block text-xs text-muted-foreground">{m.hours?.toFixed(1) || '0'}h</Text>
                            {m.partNumber && <Text className="block text-xs text-muted-foreground">{m.partNumber}</Text>}
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* 甘特图展示 */}
        {!loading && machineOperations.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text className="block text-base font-semibold text-foreground mb-3">生产时间线（甘特图）</Text>
              <View className="overflow-x-auto">
                {/* 时间刻度 */}
                <View className="flex flex-row border-b border-border mb-2 pb-1" style={{ minWidth: '800px' }}>
                  <View className="w-16 flex-shrink-0">
                    <Text className="block text-xs text-muted-foreground">设备</Text>
                  </View>
                  {Array.from({ length: 24 }, (_, i) => (
                    <View key={i} className="flex-1 text-center">
                      <Text className="block text-xs text-muted-foreground">{i.toString().padStart(2, '0')}</Text>
                    </View>
                  ))}
                </View>
                
                {/* 甘特图条目 */}
                {machineOperations.slice(0, 20).map((m, idx) => {
                  const startTime = m.startTime ? new Date(m.startTime) : null
                  const endTime = m.endTime ? new Date(m.endTime) : new Date()
                  const startHour = startTime ? startTime.getHours() + startTime.getMinutes() / 60 : 0
                  const endHour = endTime ? endTime.getHours() + endTime.getMinutes() / 60 : 24
                  const leftPercent = (startHour / 24) * 100
                  const widthPercent = Math.min(((endHour - startHour) / 24) * 100, 100 - leftPercent)
                  
                  return (
                    <View key={idx} className="flex flex-row items-center py-1 border-b border-border" style={{ minWidth: '800px' }}>
                      <View className="w-16 flex-shrink-0">
                        <Text className="block text-xs text-foreground truncate">{m.machineNo}</Text>
                      </View>
                      <View className="flex-1 relative h-5 bg-muted rounded">
                        <View
                          className={`absolute h-5 rounded ${m.status === 'active' ? 'bg-success' : 'bg-primary'}`}
                          style={{
                            left: `${Math.max(0, leftPercent)}%`,
                            width: `${Math.max(2, Math.min(widthPercent, 100 - leftPercent))}%`
                          }}
                        >
                          <Text className="block text-xs text-white px-1 truncate">{m.employeeName}</Text>
                        </View>
                      </View>
                    </View>
                  )
                })}
                
                {/* 图例 */}
                <View className="flex flex-row gap-4 mt-3 pt-2 border-t border-border">
                  <View className="flex items-center gap-1">
                    <View className="w-3 h-3 bg-success rounded" />
                    <Text className="block text-xs text-muted-foreground">运行中</Text>
                  </View>
                  <View className="flex items-center gap-1">
                    <View className="w-3 h-3 bg-primary rounded" />
                    <Text className="block text-xs text-muted-foreground">已完成</Text>
                  </View>
                </View>
              </View>
            </CardContent>
          </Card>
        )}
      </View>
    </View>
  )
}
