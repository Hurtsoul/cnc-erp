import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { usePullDownRefresh } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { CalendarDays, ChevronDown, User, Factory, Users, Package, Activity, Target, Clock, TrendingUp, CircleCheck, Sun, Moon } from 'lucide-react-taro'
import { Network } from '@/network'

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

interface ActiveEmployee {
  employeeName: string
  employeeNo: string
  machineNo: string
  startTime: string
}

interface AttendanceSummary {
  expectedDays: number
  actualDays: number
  attendanceRate: number
  lateCount: number
  earlyLeaveCount: number
  overtimeHours: number
  dayShiftCount: number
  nightShiftCount: number
  currentWorkingEmployees: number
  currentTotalHours: number
  activeEmployeeList?: ActiveEmployee[]
}

interface MaterialSummary {
  totalRecords: number
  totalOutput: number
  uniqueOrders: number
  uniqueParts: number
}

// 装夹时间报表数据
interface SetupTimeRecord {
  date: string
  employeeId: number
  employeeCode: string
  employeeName: string
  totalSetupTime: number          // 总装夹时间（秒）
  totalSetupTimeHours: string     // 总装夹时间（小时，格式化）
  machineCount: number            // 操作机台数
  detailCount: number             // 明细记录数
}

interface SetupTimeSummary {
  totalSetupTime: number          // 所有员工总装夹时间（秒）
  totalSetupTimeHours: string     // 所有员工总装夹时间（小时）
  employeeCount: number           // 有装夹时间的员工数
  machineCount: number            // 涉及机台数
  dateCount: number               // 统计天数
}

// 装夹时间排行（30天）
interface SetupRankingItem {
  employeeId: number
  employeeName: string
  employeeNo: string
  team: string
  totalSetupTimeHours: string
  totalRecords: number
  machineCount: number
}

interface SetupRankingSummary {
  totalEmployees: number
  totalSetupTimeHours: string
  avgSetupTimeHours: string
}

// 生成过去60天的日期列表
function generateDateList(): string[] {
  const dates: string[] = []
  const today = new Date()
  for (let i = 0; i < 60; i++) {
    const date = new Date(today)
    date.setDate(today.getDate() - i)
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    dates.push(`${year}-${month}-${day}`)
  }
  return dates
}

// 生成日期显示列表
function generateDateDisplayList(): string[] {
  const displays: string[] = []
  const today = new Date()
  for (let i = 0; i < 60; i++) {
    const date = new Date(today)
    date.setDate(today.getDate() - i)
    displays.push(`${date.getMonth() + 1}月${date.getDate()}日`)
  }
  return displays
}

const dateList = generateDateList()
const dateDisplayList = generateDateDisplayList()

export default function ReportsPage() {
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date()))
  const [activeTab, setActiveTab] = useState('production')
  const [selectedTeam, setSelectedTeam] = useState('全部班组')
  const [selectedShift, setSelectedShift] = useState('全天')
  
  // 生产日报数据
  const [productionStats, setProductionStats] = useState<ProductionStats | null>(null)
  
  // 人员考勤数据
  const [attendanceSummary, setAttendanceSummary] = useState<AttendanceSummary | null>(null)
  
  // 物料台账数据
  const [materialSummary, setMaterialSummary] = useState<MaterialSummary | null>(null)
  
  // 装夹时间数据
  const [setupTimeRecords, setSetupTimeRecords] = useState<SetupTimeRecord[]>([])
  const [setupTimeSummary, setSetupTimeSummary] = useState<SetupTimeSummary | null>(null)
  const [setupRanking, setSetupRanking] = useState<SetupRankingItem[]>([])
  const [setupRankingSummary, setSetupRankingSummary] = useState<SetupRankingSummary | null>(null)
  
  const [loading, setLoading] = useState(false)

  function formatDate(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  function formatDateDisplay(dateStr: string): string {
    const date = new Date(dateStr)
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }

  // 加载生产日报数据
  const loadProductionData = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/production',
        method: 'POST',
        data: { date: selectedDate, shift: selectedShift, dimension: 'all' }
      })
      console.log('生产日报数据:', res.data)
      const data = res.data || {}
      setProductionStats(data.stats || null)
    } catch (error) {
      console.error('加载生产日报失败:', error)
    }
  }

  // 加载人员考勤数据
  const loadAttendanceData = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/attendance',
        method: 'POST',
        data: { team: selectedTeam, startDate: selectedDate, endDate: selectedDate }
      })
      console.log('人员考勤数据:', res.data)
      const data = res.data || {}
      setAttendanceSummary(data.summary || null)
    } catch (error) {
      console.error('加载人员考勤失败:', error)
    }
  }

  // 加载物料台账数据
  const loadMaterialData = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/material',
        method: 'POST',
        data: { date: selectedDate }
      })
      console.log('物料台账数据:', res.data)
      const data = res.data || {}
      setMaterialSummary(data.summary || null)
    } catch (error) {
      console.error('加载物料台账失败:', error)
    }
  }

  // 加载装夹时间数据
  const loadSetupTimeData = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/setup-time',
        method: 'GET',
        data: {
          startDate: selectedDate,
          endDate: selectedDate
        }
      })
      console.log('装夹时间数据:', res.data)
      const data = res.data || {}
      // 后端返回的是 dailyData 和 employeeSummary，需要适配
      const dailyData = data.dailyData || []
      const summary = data.summary || null
      
      // 转换 dailyData 到 setupTimeRecords 格式
      const records: SetupTimeRecord[] = dailyData.map((d: any) => ({
        date: d.date,
        employeeId: d.employeeId,
        employeeCode: d.employeeNo,
        employeeName: d.employeeName,
        totalSetupTime: d.totalSetupTimeSeconds || 0,
        totalSetupTimeHours: String(d.totalSetupTimeHours || 0),
        machineCount: d.machines?.length || 0,
        detailCount: d.recordCount || 0
      }))
      
      setSetupTimeRecords(records)
      // 从 records 计算总机台数
      const totalMachines = records.reduce((sum, r) => sum + r.machineCount, 0)
      // 转换 summary 格式，适配前端接口定义
      if (summary) {
        setSetupTimeSummary({
          totalSetupTime: summary.totalSetupTimeSeconds || 0,
          totalSetupTimeHours: String(summary.totalSetupTimeHours || 0),
          employeeCount: summary.uniqueEmployees || 0,
          machineCount: totalMachines, // 从 records 计算总机台数
          dateCount: summary.uniqueDays || 0
        })
      } else {
        setSetupTimeSummary(null)
      }
    } catch (error) {
      console.error('加载装夹时间失败:', error)
    }
  }

  // 加载30天装夹时间排行
  const loadSetupRanking = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/setup-time-ranking',
        method: 'GET',
        data: { days: 30 }
      })
      console.log('装夹时间排行:', res.data)
      const d = res.data?.data || res.data || {}
      setSetupRanking(d.ranking || [])
      setSetupRankingSummary(d.summary || null)
    } catch (error) {
      console.error('加载装夹时间排行失败:', error)
    }
  }

  // 根据当前Tab加载对应数据
  const loadData = async () => {
    setLoading(true)
    switch (activeTab) {
      case 'production':
        await loadProductionData()
        break
      case 'attendance':
        await loadAttendanceData()
        break
      case 'material':
        await loadMaterialData()
        break
      case 'setupTime':
        await loadSetupTimeData()
        await loadSetupRanking()
        await loadSetupRanking()
        break
    }
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [selectedDate, activeTab, selectedTeam, selectedShift])

  // 下拉刷新
  usePullDownRefresh(() => {
    loadData()
    Taro.stopPullDownRefresh()
  })

  const handleDateChange = (e) => {
    const idx = parseInt(e.detail.value, 10)
    setSelectedDate(dateList[idx])
  }

  const handleTeamChange = (e) => {
    const idx = e.detail.value
    const teams = ['全部班组', '管理', 'B班组', 'C班组', '后处理组']
    setSelectedTeam(teams[idx])
  }

  // 导出报表
  const handleExport = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    let exportUrl = ''
    switch (activeTab) {
      case 'production':
        exportUrl = `/api/reports/export/daily-summary?date=${selectedDate}`
        break
      case 'attendance':
        exportUrl = `/api/reports/export/attendance?startDate=${selectedDate}&endDate=${selectedDate}&team=${selectedTeam}`
        break
      case 'material':
        exportUrl = `/api/reports/export/material?date=${selectedDate}`
        break
    }
    
    if (isH5) {
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      window.open(`${baseUrl}${exportUrl}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      console.log('开始下载文件:', exportUrl)
      const result = await Network.downloadFile({ url: exportUrl })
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

  const tabOptions = [
    { key: 'production', label: '生产日报', icon: Factory },
    { key: 'attendance', label: '人员考勤', icon: Users },
    { key: 'material', label: '物料台账', icon: Package },
    { key: 'setupTime', label: '装夹时间', icon: Clock },
  ]

  return (
    <View style={{ minHeight: '100vh', backgroundColor: '#F6F8FB' }}>
      {/* 顶部导航 */}
      <View style={{ position: 'sticky', top: 0, zIndex: 50, backgroundColor: '#FFFFFF', borderBottom: '1px solid #E6EAF2', padding: '12px 16px' }}>
        <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ display: 'block', fontSize: '18px', fontWeight: '600', color: '#152033' }}>统计报表</Text>
          <View style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <View style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: 'rgba(47,107,255,0.1)' }} onClick={handleExport}>
              <Text style={{ fontSize: '12px', color: '#2F6BFF', display: 'block' }}>导出报表</Text>
            </View>
          </View>
        </View>
      </View>

      {/* 筛选器 */}
      <View style={{ padding: '16px' }}>
        <View style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
          {/* 日期选择 */}
          <View style={{ flex: 1 }}>
            <Text style={{ display: 'block', fontSize: '12px', color: '#637089', marginBottom: '8px' }}>选择日期</Text>
            <Picker mode="selector" range={dateDisplayList} value={dateList.indexOf(selectedDate) >= 0 ? dateList.indexOf(selectedDate) : 0} onChange={handleDateChange}>
              <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0F3F7', borderRadius: '12px', padding: '8px 12px' }}>
                <Text style={{ display: 'block', fontSize: '14px', color: '#152033' }}>{formatDateDisplay(selectedDate)}</Text>
                <CalendarDays size={14} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 班次筛选（仅生产日报Tab显示） */}
          {activeTab === 'production' && (
            <View style={{ flex: 1 }}>
              <Text style={{ display: 'block', fontSize: '12px', color: '#637089', marginBottom: '8px' }}>选择班次</Text>
              <Picker mode="selector" range={['全天', '白班', '夜班']} value={['全天', '白班', '夜班'].indexOf(selectedShift)} onChange={(e) => setSelectedShift(['全天', '白班', '夜班'][e.detail.value])}>
                <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0F3F7', borderRadius: '12px', padding: '8px 12px' }}>
                  <Text style={{ display: 'block', fontSize: '14px', color: '#152033' }}>{selectedShift}</Text>
                  <ChevronDown size={14} color="#637089" />
                </View>
              </Picker>
            </View>
          )}
          
          {/* 班组筛选（仅人员考勤Tab显示） */}
          {activeTab === 'attendance' && (
            <View style={{ flex: 1 }}>
              <Text style={{ display: 'block', fontSize: '12px', color: '#637089', marginBottom: '8px' }}>选择班组</Text>
              <Picker mode="selector" range={['全部班组', '管理', 'B班组', 'C班组', '后处理组']} value={['全部班组', '管理', 'B班组', 'C班组', '后处理组'].indexOf(selectedTeam)} onChange={handleTeamChange}>
                <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0F3F7', borderRadius: '12px', padding: '8px 12px' }}>
                  <Text style={{ display: 'block', fontSize: '14px', color: '#152033' }}>{selectedTeam}</Text>
                  <ChevronDown size={14} color="#637089" />
                </View>
              </Picker>
            </View>
          )}
        </View>

        {/* 报表类型Tab */}
        <View style={{ marginBottom: '16px' }}>
          <View style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '8px' }}>
            {tabOptions.map(tab => {
              const isActive = activeTab === tab.key
              return (
                <View 
                  key={tab.key}
                  style={{ 
                    flexShrink: 0,
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: '6px', 
                    padding: '8px 14px', 
                    borderRadius: '12px',
                    backgroundColor: isActive ? '#2F6BFF' : '#F0F3F7'
                  }}
                  onClick={() => setActiveTab(tab.key)}
                >
                  <tab.icon size={14} color={isActive ? '#FFFFFF' : '#637089'} />
                  <Text 
                    style={{ 
                      display: 'block', 
                      fontSize: '13px', 
                      fontWeight: isActive ? '600' : '400',
                      color: isActive ? '#FFFFFF' : '#637089'
                    }}
                  >
                    {tab.label}
                  </Text>
                </View>
              )
            })}
          </View>
        </View>

        {/* 加载状态 */}
        {loading && (
          <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
            <Text style={{ display: 'block', color: '#637089' }}>加载中...</Text>
          </View>
        )}

        {/* 生产日报概览 */}
        {!loading && activeTab === 'production' && productionStats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>生产日报概览</Text>
              <View style={{ display: 'flex', justifyContent: 'space-around', padding: '16px 0' }}>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(47,107,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Activity size={20} color="#2F6BFF" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#2F6BFF', display: 'block' }}>{productionStats.startupRate}%</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>开机率</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(22,163,123,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Factory size={20} color="#16A37B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#16A37B', display: 'block' }}>{productionStats.activeMachines}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>活动机台</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(245,158,11,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Clock size={20} color="#F59E0B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#F59E0B', display: 'block' }}>{productionStats.totalHours}h</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>生产时间</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(239,68,68,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Target size={20} color="#EF4444" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#EF4444', display: 'block' }}>{productionStats.totalOutput}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>总产量</Text>
                </View>
              </View>
              
              {/* 补充统计 */}
              <View style={{ paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}>
                <View style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <View style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <User size={14} color="#637089" />
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>参与员工</Text>
                  </View>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>{productionStats.employeeCount} 人</Text>
                </View>
                <View style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <View style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Package size={14} color="#637089" />
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>生产料号</Text>
                  </View>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>{productionStats.partNumberCount} 种</Text>
                </View>
                <View style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <View style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <TrendingUp size={14} color="#637089" />
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>记录数</Text>
                  </View>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>{productionStats.recordCount} 条</Text>
                </View>
              </View>

              {/* 查看详情 */}
              <View 
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}
                onClick={() => Taro.navigateTo({ url: `/pages/production-report/index?date=${selectedDate}` })}
              >
                <Text style={{ fontSize: '13px', color: '#2F6BFF', display: 'block' }}>查看详细报表</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 人员考勤概览 */}
        {!loading && activeTab === 'attendance' && attendanceSummary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>人员考勤概览</Text>
              
              {/* 主要统计 */}
              <View style={{ display: 'flex', justifyContent: 'space-around', padding: '16px 0' }}>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(47,107,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Users size={20} color="#2F6BFF" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#2F6BFF', display: 'block' }}>{attendanceSummary.actualDays}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>实出勤</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(22,163,123,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <CircleCheck size={20} color="#16A37B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#16A37B', display: 'block' }}>{attendanceSummary.attendanceRate}%</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>出勤率</Text>
                </View>
              </View>
              
              {/* 班次统计 */}
              <View style={{ paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}>
                <View style={{ display: 'flex', justifyContent: 'space-around', marginBottom: '12px' }}>
                  <View style={{ display: 'flex', alignItems: 'center' }}>
                    <Sun size={16} color="#F59E0B" style={{ marginRight: '6px' }} />
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>白班</Text>
                    <Text style={{ fontSize: '14px', fontWeight: '600', color: '#F59E0B', display: 'block', marginLeft: '6px' }}>{attendanceSummary.dayShiftCount}人</Text>
                  </View>
                  <View style={{ display: 'flex', alignItems: 'center' }}>
                    <Moon size={16} color="#2F6BFF" style={{ marginRight: '6px' }} />
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>夜班</Text>
                    <Text style={{ fontSize: '14px', fontWeight: '600', color: '#2F6BFF', display: 'block', marginLeft: '6px' }}>{attendanceSummary.nightShiftCount}人</Text>
                  </View>
                </View>
                
                {/* 当前状态 */}
                <View style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>当前开机</Text>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#16A37B', display: 'block' }}>{attendanceSummary.currentWorkingEmployees}人</Text>
                </View>
                <View style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>当前总工时</Text>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>{attendanceSummary.currentTotalHours?.toFixed(1) || '0.0'} h</Text>
                </View>
                
                {/* 正在开机人员列表 */}
                {attendanceSummary.activeEmployeeList && attendanceSummary.activeEmployeeList.length > 0 && (
                  <View style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #E6EAF2' }}>
                    <Text style={{ fontSize: '13px', color: '#637089', display: 'block', marginBottom: '8px' }}>正在开机人员</Text>
                    <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {attendanceSummary.activeEmployeeList.map((emp, index) => (
                        <View key={index} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', backgroundColor: '#F5F7FA', borderRadius: '6px' }}>
                          <View style={{ display: 'flex', alignItems: 'center' }}>
                            <View style={{ width: '6px', height: '6px', borderRadius: '3px', backgroundColor: '#16A37B', marginRight: '8px' }} />
                            <Text style={{ fontSize: '13px', color: '#152033', display: 'block' }}>{emp.employeeName}</Text>
                            <Text style={{ fontSize: '12px', color: '#637089', display: 'block', marginLeft: '8px' }}>({emp.employeeNo})</Text>
                          </View>
                          <View style={{ display: 'flex', alignItems: 'center' }}>
                            <Text style={{ fontSize: '12px', color: '#2F6BFF', display: 'block' }}>{emp.machineNo}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                )}
              </View>

              {/* 查看详情 */}
              <View 
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}
                onClick={() => Taro.navigateTo({ url: `/pages/attendance-report/index?team=${selectedTeam}&startDate=${selectedDate}&endDate=${selectedDate}` })}
              >
                <Text style={{ fontSize: '13px', color: '#2F6BFF', display: 'block' }}>查看详细报表</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 物料台账概览 */}
        {!loading && activeTab === 'material' && materialSummary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>物料台账概览</Text>
              <View style={{ display: 'flex', justifyContent: 'space-around', padding: '16px 0' }}>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(47,107,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Package size={20} color="#2F6BFF" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#2F6BFF', display: 'block' }}>{materialSummary.totalRecords}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>记录数</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(22,163,123,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Target size={20} color="#16A37B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#16A37B', display: 'block' }}>{materialSummary.totalOutput}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>总产量</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(245,158,11,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Activity size={20} color="#F59E0B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#F59E0B', display: 'block' }}>{materialSummary.uniqueOrders}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>关联订单</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: '#F0F3F7', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Package size={20} color="#637089" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#152033', display: 'block' }}>{materialSummary.uniqueParts}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>料号种类</Text>
                </View>
              </View>

              {/* 查看详情 */}
              <View 
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}
                onClick={() => Taro.navigateTo({ url: `/pages/material-report/index?date=${selectedDate}` })}
              >
                <Text style={{ fontSize: '13px', color: '#2F6BFF', display: 'block' }}>查看详细报表</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 装夹时间概览 */}
        {!loading && activeTab === 'setupTime' && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>装夹时间统计</Text>
              <Text style={{ fontSize: '12px', color: '#637089', display: 'block', marginBottom: '16px' }}>
                计算公式：当班产量 × 装夹时间（秒）的总和
              </Text>

              {/* 日期显示 */}
              <View style={{ display: 'flex', alignItems: 'center', marginBottom: '16px' }}>
                <Text style={{ fontSize: '14px', color: '#637089', display: 'block', marginRight: '8px' }}>统计日期：</Text>
                <View style={{ display: 'flex', alignItems: 'center', backgroundColor: '#F5F7FA', borderRadius: '8px', padding: '8px 12px' }}>
                  <CalendarDays size={16} color="#2F6BFF" />
                  <Text style={{ fontSize: '14px', color: '#152033', display: 'block', marginLeft: '4px' }}>{formatDateDisplay(selectedDate)}</Text>
                </View>
              </View>

              {/* 总装夹时间统计 */}
              {setupTimeSummary && (
                <View style={{ backgroundColor: '#F5F7FA', borderRadius: '12px', padding: '16px', marginBottom: '16px' }}>
                  <View style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>当日总装夹时间</Text>
                    <Text style={{ fontSize: '18px', fontWeight: '600', color: '#8B5CF6', display: 'block' }}>
                      {setupTimeSummary.totalSetupTime > 0
                        ? `${setupTimeSummary.totalSetupTimeHours} 小时`
                        : '暂无数据'}
                    </Text>
                  </View>
                  <View style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>参与员工数</Text>
                    <Text style={{ fontSize: '18px', fontWeight: '600', color: '#152033', display: 'block' }}>{setupTimeSummary.employeeCount} 人</Text>
                  </View>
                  <View style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>涉及机台数</Text>
                    <Text style={{ fontSize: '18px', fontWeight: '600', color: '#152033', display: 'block' }}>{setupTimeSummary.machineCount} 台</Text>
                  </View>
                </View>
              )}

              {/* 员工装夹时间列表 */}
              {setupTimeRecords && setupTimeRecords.length > 0 && (
                <View>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>员工装夹时间明细</Text>
                  {setupTimeRecords.map((item: SetupTimeRecord, index: number) => (
                    <View
                      key={index}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '8px',
                        padding: '12px 16px',
                        marginBottom: '8px',
                        border: '1px solid #E6EAF2',
                      }}
                    >
                      <View style={{ display: 'flex', alignItems: 'center' }}>
                        <View
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '18px',
                            backgroundColor: 'rgba(139,92,246,0.1)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: '12px',
                          }}
                        >
                          <User size={18} color="#8B5CF6" />
                        </View>
                        <View>
                          <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>{item.employeeName || '未知员工'}</Text>
                          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>工号：{item.employeeCode || '-'}</Text>
                        </View>
                      </View>
                      <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                        <Text style={{ fontSize: '16px', fontWeight: '600', color: '#8B5CF6', display: 'block' }}>
                          {item.totalSetupTime > 0
                            ? `${(item.totalSetupTime / 3600).toFixed(3)} h`
                            : '0 h'}
                        </Text>
                        <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
                          {item.machineCount} 台机台
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* 空数据提示 */}
              {(!setupTimeRecords || setupTimeRecords.length === 0) && !loading && (
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '32px' }}>
                  <Clock size={48} color="#E6EAF2" />
                  <Text style={{ fontSize: '14px', color: '#637089', display: 'block', marginTop: '12px' }}>当日暂无装夹时间数据</Text>
                  <Text style={{ fontSize: '12px', color: '#9CA3AF', display: 'block', marginTop: '4px' }}>请选择其他日期查看</Text>
                </View>
              )}

              {/* 30天装夹时间排行 */}
              {setupRanking.length > 0 && (
                <View style={{ marginTop: '16px' }}>
                  <View style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>员工装夹时间排行（近30天）</Text>
                    {setupRankingSummary && (
                      <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
                        共{setupRankingSummary.totalEmployees}人 · 平均{setupRankingSummary.avgSetupTimeHours}h
                      </Text>
                    )}
                  </View>
                  {setupRanking.map((item: SetupRankingItem, index: number) => (
                    <View
                      key={`rank-${index}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        marginBottom: '6px',
                        backgroundColor: index < 3 ? '#FEF3C7' : '#F9FAFB',
                        borderRadius: '8px',
                        borderLeft: index === 0 ? '3px solid #F59E0B' : index === 1 ? '3px solid #D1D5DB' : index === 2 ? '3px solid #CD7F32' : '3px solid transparent'
                      }}
                    >
                      <View style={{ display: 'flex', alignItems: 'center' }}>
                        <View style={{
                          width: '24px', height: '24px', borderRadius: '12px',
                          backgroundColor: index === 0 ? '#F59E0B' : index === 1 ? '#9CA3AF' : index === 2 ? '#CD7F32' : '#E5E7EB',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          marginRight: '10px', flexShrink: 0
                        }}
                        >
                          <Text style={{ fontSize: '12px', fontWeight: '600', color: index < 3 ? '#fff' : '#637089', display: 'block' }}>
                            {index + 1}
                          </Text>
                        </View>
                        <View>
                          <Text style={{ fontSize: '14px', fontWeight: '500', color: '#152033', display: 'block' }}>{item.employeeName}</Text>
                          <Text style={{ fontSize: '11px', color: '#637089', display: 'block' }}>{item.employeeNo} · {item.team || '-'} · {item.machineCount}台</Text>
                        </View>
                      </View>
                      <Text style={{ fontSize: '15px', fontWeight: '600', color: '#8B5CF6', display: 'block' }}>
                        {item.totalSetupTimeHours}h
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </CardContent>
          </Card>
        )}
      </View>
    </View>
  )
}