import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useRouter, usePullDownRefresh } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Users, CalendarDays, ChevronDown, Download, Clock, CircleCheck, Settings2, Sun, Moon } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface AttendanceSummary {
  expectedDays: number
  actualDays: number
  actualEmployees: number
  currentWorkingEmployees: number
  currentTotalHours: number
  dayShiftCount: number
  nightShiftCount: number
}

interface Employee {
  id: number
  name: string
  employeeNo: string
  team: string
  shift: string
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
  const [showShiftPanel, setShowShiftPanel] = useState(false)
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null)
  const [activeEmployeeIds, setActiveEmployeeIds] = useState<Set<number>>(new Set())

  const teamOptions = ['全部班组', '管理', '班组B', '班组C', '后处理组']
  const shiftOptions = ['白班', '夜班', '轮班']
  
  // 班次转换函数
  const shiftToDisplay = (shift: string) => {
    const map = { 'day': '白班', 'night': '夜班', 'rotating': '轮班' }
    return map[shift] || shift || '白班'
  }
  
  const shiftToDb = (shift: string) => {
    const map = { '白班': 'day', '夜班': 'night', '轮班': 'rotating' }
    return map[shift] || shift || 'day'
  }

  useEffect(() => {
    fetchAttendanceData()
    fetchActiveEmployees()
  }, [selectedTeam, selectedStartDate, selectedEndDate])

  usePullDownRefresh(async () => {
    await fetchAttendanceData()
    await fetchActiveEmployees()
    Taro.stopPullDownRefresh()
  })

  const fetchActiveEmployees = async () => {
    try {
      const res = await Network.request({
        url: '/api/attendance/active-employees',
      })
      console.log('当前上机员工:', res.data)
      if (res.data?.data) {
        const ids = new Set<number>()
        const list = Array.isArray(res.data.data) ? res.data.data : []
        list.forEach((item: any) => {
          if (item.employee_id) ids.add(item.employee_id)
        })
        setActiveEmployeeIds(ids)
      }
    } catch (e) {
      console.log('获取上机员工失败:', e)
    }
  }

  const fetchAttendanceData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/attendance',
        method: 'POST',
        data: { 
          team: selectedTeam === '全部班组' ? '' : (selectedTeam === '管理' ? 'A' : (selectedTeam === '后处理组' ? 'D' : selectedTeam.replace('班组', ''))),  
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
        actualEmployees: 0,
        currentWorkingEmployees: 0,
        currentTotalHours: 0,
        dayShiftCount: 0,
        nightShiftCount: 0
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
    if (employees.length === 0) {
      Taro.showToast({ title: '暂无数据可导出', icon: 'none' })
      return
    }
    
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // H5端直接使用window.open下载
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      const teamParam = selectedTeam || ''
      window.open(`${baseUrl}/api/reports/export/attendance?team=${teamParam}&startDate=${selectedStartDate}&endDate=${selectedEndDate}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const params = new URLSearchParams({
        team: selectedTeam,
        startDate: selectedStartDate,
        endDate: selectedEndDate
      })
      console.log('开始下载考勤报表:', `/api/reports/export/attendance?${params.toString()}`)
      const result = await Network.downloadFile({
        url: `/api/reports/export/attendance?${params.toString()}`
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

  // 打开班次安排面板
  const openShiftPanel = (employee: Employee) => {
    // 将数据库值转换为显示值
    setEditingEmployee({ 
      ...employee, 
      shift: shiftToDisplay(employee.shift) 
    })
    setShowShiftPanel(true)
  }

  // 保存班次安排
  const handleSaveShift = async () => {
    if (!editingEmployee) return
    
    Taro.showLoading({ title: '保存中...' })
    try {
      await Network.request({
        url: '/api/reports/assign-shift',
        method: 'POST',
        data: {
          employeeId: editingEmployee.id,
          team: editingEmployee.team,
          shift: shiftToDb(editingEmployee.shift) // 转换为数据库值
        }
      })
      Taro.hideLoading()
      Taro.showToast({ title: '保存成功', icon: 'success' })
      setShowShiftPanel(false)
      fetchAttendanceData() // 刷新数据
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '保存失败', icon: 'error' })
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
                  <View className="w-12 h-12 rounded-full bg-success bg-opacity-10 flex items-center justify-center mb-2">
                    <CircleCheck size={20} color="#16A37B" />
                  </View>
                  <Text className="block text-xl font-bold text-success">{summary.actualDays}</Text>
                  <Text className="block text-xs text-muted-foreground">实出勤</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-primary bg-opacity-10 flex items-center justify-center mb-2">
                    <Users size={20} color="#2F6BFF" />
                  </View>
                  <Text className="block text-xl font-bold text-primary">{summary.actualEmployees || 0}</Text>
                  <Text className="block text-xs text-muted-foreground">出勤人数</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-warning bg-opacity-10 flex items-center justify-center mb-2">
                    <Users size={20} color="#F59E0B" />
                  </View>
                  <Text className="block text-xl font-bold text-warning">{summary.currentWorkingEmployees || 0}</Text>
                  <Text className="block text-xs text-muted-foreground">当前开机</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="w-12 h-12 rounded-full bg-primary bg-opacity-10 flex items-center justify-center mb-2">
                    <Clock size={20} color="#2F6BFF" />
                  </View>
                  <Text className="block text-xl font-bold text-primary">{(summary.currentTotalHours || 0).toFixed(1)}h</Text>
                  <Text className="block text-xs text-muted-foreground">当前总工时</Text>
                </View>
              </View>
              <View className="flex justify-around pt-4 border-t border-border">
                <View className="flex flex-col items-center">
                  <View className="flex items-center gap-2">
                    <Sun size={16} color="#F59E0B" />
                    <Text className="block text-sm font-semibold text-foreground">{summary.dayShiftCount || 0}</Text>
                  </View>
                  <Text className="block text-xs text-muted-foreground mt-1">白班人数</Text>
                </View>
                <View className="flex flex-col items-center">
                  <View className="flex items-center gap-2">
                    <Moon size={16} color="#6366F1" />
                    <Text className="block text-sm font-semibold text-foreground">{summary.nightShiftCount || 0}</Text>
                  </View>
                  <Text className="block text-xs text-muted-foreground mt-1">夜班人数</Text>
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
                employees.map((emp, idx) => {
                  const isActive = activeEmployeeIds.has(emp.id)
                  return (
                  <View key={idx} className={`flex items-center justify-between py-3 border-b border-border last:border-b-0 ${isActive ? 'bg-green-50' : ''}`}>
                    <View className="flex items-center gap-3">
                      <View className={`w-8 h-8 rounded-full flex items-center justify-center ${isActive ? 'bg-green-100' : 'bg-muted'}`}>
                        <Text className="block text-xs text-muted-foreground">{emp.name.charAt(0)}</Text>
                      </View>
                      <View>
                        <Text className="block text-sm font-medium text-foreground">{emp.name}</Text>
                        <View className="flex items-center gap-1">
                          <Text className="block text-xs text-muted-foreground">{emp.employeeNo}</Text>
                          {isActive && <Badge className="bg-green-500 text-white text-[10px] px-1 py-0">开机</Badge>}
                        </View>
                      </View>
                    </View>
                    <View className="flex items-center gap-3">
                      {/* 班组/班次显示 */}
                      <View className="flex flex-col items-center">
                        <Badge className="bg-primary bg-opacity-10 text-primary text-xs">
                          {emp.team === 'A' ? '管理' : (emp.team === 'D' ? '后处理组' : (emp.team ? `班组${emp.team}` : '未分配'))}
                        </Badge>
                        <Text className="block text-xs text-muted-foreground mt-1">{shiftToDisplay(emp.shift)}</Text>
                      </View>
                      {/* 出勤/工时 */}
                      <View className="flex flex-col items-center">
                        <Text className="block text-sm font-semibold text-foreground">{emp.actualDays}</Text>
                        <Text className="block text-xs text-muted-foreground">出勤</Text>
                      </View>
                      <View className="flex flex-col items-center">
                        <Text className="block text-sm font-semibold text-foreground">{(emp.totalHours || 0).toFixed(1)}h</Text>
                        <Text className="block text-xs text-muted-foreground">工时</Text>
                      </View>
                      {/* 设置按钮 */}
                      <View 
                        className="p-2 rounded-lg bg-muted"
                        onClick={() => openShiftPanel(emp)}
                      >
                        <Settings2 size={16} color="#637089" />
                      </View>
                    </View>
                  </View>
                )})
              )}
            </CardContent>
          </Card>
        )}
      </View>

      {/* 班次安排弹窗 */}
      {showShiftPanel && editingEmployee && (
        <View className="fixed inset-0 z-50 flex items-end justify-center bg-black bg-opacity-50" onClick={() => setShowShiftPanel(false)}>
          <View 
            className="w-full bg-card rounded-t-2xl p-4"
            style={{ maxHeight: '60%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <View className="flex items-center justify-between mb-4">
              <Text className="block text-lg font-semibold text-foreground">安排班次</Text>
              <Text className="block text-sm text-muted-foreground">{editingEmployee.name}</Text>
            </View>
            
            {/* 班组选择 */}
            <View className="mb-4">
              <Text className="block text-sm text-muted-foreground mb-2">选择班组</Text>
              <View className="flex gap-2">
                {['A', 'B', 'C', 'D'].map(t => (
                  <View 
                    key={t}
                    className={`flex-1 py-2 rounded-lg text-center ${editingEmployee.team === t ? 'bg-primary' : 'bg-muted'}`}
                    onClick={() => setEditingEmployee({ ...editingEmployee, team: t })}
                  >
                    <Text className={`block text-sm ${editingEmployee.team === t ? 'text-white' : 'text-foreground'}`}>{t === 'A' ? '管理' : (t === 'D' ? '后处理组' : `班组${t}`)}</Text>
                  </View>
                ))}
              </View>
            </View>
            
            {/* 班次选择 */}
            <View className="mb-6">
              <Text className="block text-sm text-muted-foreground mb-2">选择班次</Text>
              <View className="flex gap-2">
                {shiftOptions.map(s => (
                  <View 
                    key={s}
                    className={`flex-1 py-2 rounded-lg text-center ${editingEmployee.shift === s ? 'bg-primary' : 'bg-muted'}`}
                    onClick={() => setEditingEmployee({ ...editingEmployee, shift: s })}
                  >
                    <Text className={`block text-sm ${editingEmployee.shift === s ? 'text-white' : 'text-foreground'}`}>{s}</Text>
                  </View>
                ))}
              </View>
            </View>
            
            {/* 保存按钮 */}
            <View className="flex gap-3">
              <View 
                className="flex-1 py-3 rounded-lg bg-muted text-center"
                onClick={() => setShowShiftPanel(false)}
              >
                <Text className="block text-sm text-foreground">取消</Text>
              </View>
              <View 
                className="flex-1 py-3 rounded-lg bg-primary text-center"
                onClick={handleSaveShift}
              >
                <Text className="block text-sm text-white">保存</Text>
              </View>
            </View>
          </View>
        </View>
      )}
    </View>
  )
}
