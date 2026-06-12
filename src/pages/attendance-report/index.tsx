import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Users, CalendarDays, ChevronDown, Download, UserCheck, Clock, CircleX, CircleCheck, CircleAlert } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface AttendanceSummary {
  expectedDays: number
  actualDays: number
  attendanceRate: number
  lateCount: number
  earlyLeaveCount: number
  overtimeHours: number
}

interface Employee {
  id: number
  name: string
  employeeNo: string
  team: string
  actualDays: number
  lateCount: number
  earlyLeaveCount: number
  totalHours: number
  overtimeHours: number
}

export default function AttendanceReportPage() {
  const router = useRouter()
  const { team, startDate, endDate } = router.params
  const [selectedTeam, setSelectedTeam] = useState(team || '')
  const [selectedStartDate, setSelectedStartDate] = useState(startDate || new Date().toISOString().split('T')[0])
  const [selectedEndDate, setSelectedEndDate] = useState(endDate || new Date().toISOString().split('T')[0])
  const [summary, setSummary] = useState<AttendanceSummary | null>(null)
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)

  const teamOptions = ['全部班组', '班组A', '班组B', '班组C', '班组D']

  useEffect(() => {
    fetchAttendanceData()
  }, [selectedTeam, selectedStartDate, selectedEndDate])

  const fetchAttendanceData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/attendance',
        method: 'POST',
        data: { 
          team: selectedTeam === '全部班组' ? '' : selectedTeam.replace('班组', ''), 
          startDate: selectedStartDate, 
          endDate: selectedEndDate 
        }
      })
      console.log('考勤报表响应:', res.data)
      if (res.data) {
        const data = res.data as any
        setSummary(data.summary || {
          expectedDays: 1,
          actualDays: 0,
          attendanceRate: 0,
          lateCount: 0,
          earlyLeaveCount: 0,
          overtimeHours: 0
        })
        setEmployees(data.employees || [])
      }
    } catch (error) {
      console.error('获取考勤报表失败:', error)
      setSummary({
        expectedDays: 1,
        actualDays: 0,
        attendanceRate: 0,
        lateCount: 0,
        earlyLeaveCount: 0,
        overtimeHours: 0
      })
      setEmployees([])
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

  const handleTeamChange = (e) => {
    setSelectedTeam(teamOptions[e.detail.value])
  }

  const handleStartDateChange = (e) => {
    setSelectedStartDate(dateList[e.detail.value])
  }

  const handleEndDateChange = (e) => {
    setSelectedEndDate(dateList[e.detail.value])
  }

  const handleExport = async () => {
    Taro.showLoading({ title: '导出中...' })
    try {
      await Network.request({
        url: '/api/reports/export',
        method: 'POST',
        data: { 
          team: selectedTeam, 
          startDate: selectedStartDate, 
          endDate: selectedEndDate, 
          type: 'attendance' 
        }
      })
      Taro.hideLoading()
      Taro.showToast({ title: '导出成功', icon: 'success' })
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'error' })
    }
  }

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">人员考勤报表</Text>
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
          {/* 班组选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择班组</Text>
            <Picker mode="selector" range={teamOptions} onChange={handleTeamChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{selectedTeam || '全部班组'}</Text>
                <ChevronDown size={14} color="#637089" />
              </View>
            </Picker>
          </View>
        </View>
        
        <View className="flex gap-3 mb-4">
          {/* 开始日期 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">开始日期</Text>
            <Picker mode="selector" range={dateList.map(d => formatDateDisplay(d))} onChange={handleStartDateChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{formatDateDisplay(selectedStartDate)}</Text>
                <CalendarDays size={14} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 结束日期 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">结束日期</Text>
            <Picker mode="selector" range={dateList.map(d => formatDateDisplay(d))} onChange={handleEndDateChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{formatDateDisplay(selectedEndDate)}</Text>
                <CalendarDays size={14} color="#637089" />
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

        {/* 出勤统计汇总 */}
        {!loading && summary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text className="block text-base font-semibold text-foreground mb-3">出勤统计汇总</Text>
              <View className="flex justify-around py-4">
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-2">
                    <Users size={20} color="#637089" />
                  </View>
                  <Text className="block text-xl font-bold text-foreground">{summary.expectedDays}</Text>
                  <Text className="block text-xs text-muted-foreground">应出勤</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-success bg-opacity-10 flex items-center justify-center mb-2">
                    <CircleCheck size={20} color="#16A37B" />
                  </View>
                  <Text className="block text-xl font-bold text-success">{summary.actualDays}</Text>
                  <Text className="block text-xs text-muted-foreground">实出勤</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-primary bg-opacity-10 flex items-center justify-center mb-2">
                    <UserCheck size={20} color="#2F6BFF" />
                  </View>
                  <Text className="block text-xl font-bold text-primary">{summary.attendanceRate}%</Text>
                  <Text className="block text-xs text-muted-foreground">出勤率</Text>
                </View>
              </View>
              <View className="flex justify-around pt-4 border-t border-border">
                <View className="flex items-center gap-2">
                  <CircleAlert size={14} color="#F59E0B" />
                  <Text className="block text-xs text-muted-foreground">迟到 {summary.lateCount} 次</Text>
                </View>
                <View className="flex items-center gap-2">
                  <CircleX size={14} color="#DC2626" />
                  <Text className="block text-xs text-muted-foreground">早退 {summary.earlyLeaveCount} 次</Text>
                </View>
                <View className="flex items-center gap-2">
                  <Clock size={14} color="#2F6BFF" />
                  <Text className="block text-xs text-muted-foreground">加班 {(summary.overtimeHours || 0).toFixed(1)}h</Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 人员名单列表 */}
        {!loading && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-3">
                <Text className="block text-base font-semibold text-foreground">人员名单</Text>
                <Badge className="bg-muted text-muted-foreground">{employees.length} 人</Badge>
              </View>
              
              {employees.length === 0 ? (
                <View className="flex items-center justify-center py-8">
                  <Text className="block text-muted-foreground">暂无考勤数据</Text>
                </View>
              ) : (
                employees.map((emp, idx) => (
                  <View key={idx} className="flex items-center justify-between py-3 border-b border-border last:border-b-0">
                    <View className="flex items-center gap-3">
                      <View className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                        <Text className="block text-xs text-muted-foreground">{emp.name.charAt(0)}</Text>
                      </View>
                      <View>
                        <Text className="block text-sm font-medium text-foreground">{emp.name}</Text>
                        <Text className="block text-xs text-muted-foreground">{emp.employeeNo}</Text>
                      </View>
                    </View>
                    <View className="flex items-center gap-4">
                      <View className="flex flex-col items-center">
                        <Text className="block text-sm font-semibold text-foreground">{emp.actualDays}</Text>
                        <Text className="block text-xs text-muted-foreground">出勤</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <Text className="block text-sm font-semibold text-foreground">{(emp.totalHours || 0).toFixed(1)}h</Text>
                        <Text className="block text-xs text-muted-foreground">工时</Text>
                      </View>
                      {emp.lateCount > 0 && (
                        <Badge className="bg-warning bg-opacity-15 text-warning text-xs">迟{emp.lateCount}</Badge>
                      )}
                      {emp.earlyLeaveCount > 0 && (
                        <Badge className="bg-destructive bg-opacity-15 text-destructive text-xs">早{emp.earlyLeaveCount}</Badge>
                      )}
                    </View>
                  </View>
                ))
              )}
            </CardContent>
          </Card>
        )}
      </View>
    </View>
  )
}
