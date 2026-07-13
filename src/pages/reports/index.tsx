import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Cpu, CircleCheck, TriangleAlert, Clock, Wrench, User, Factory, Users, Package, Activity, Target, TrendingUp, Sun, Moon } from 'lucide-react-taro'
import { Network } from '@/network'

interface EquipmentSummary {
  totalEquipment: number
  runningEquipment: number
  setupEquipment: number
  stoppedEquipment: number
  runningRate: number
  totalRecords: number
}

interface OperationRecord {
  id: number
  machineNo: string
  machineName: string
  machineStatus: string
  status: string
  operatorName: string
  employeeNo: string
  partNumber: string | null
  processName: string | null
  cavityCount: number | null
  outputQuantity: number | null
  startTime: string
  endTime: string | null
  workHours: number
}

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
  const [activeTab, setActiveTab] = useState('equipment')
  const [selectedStatus, setSelectedStatus] = useState('all')
  const [selectedTeam, setSelectedTeam] = useState('全部班组')
  
  // 设备报表数据
  const [equipmentSummary, setEquipmentSummary] = useState<EquipmentSummary | null>(null)
  const [equipmentRecords, setEquipmentRecords] = useState<OperationRecord[]>([])
  const [equipmentList, setEquipmentList] = useState<any[]>([])
  
  // 生产日报数据
  const [productionStats, setProductionStats] = useState<ProductionStats | null>(null)
  
  // 人员考勤数据
  const [attendanceSummary, setAttendanceSummary] = useState<AttendanceSummary | null>(null)
  
  // 物料台账数据
  const [materialSummary, setMaterialSummary] = useState<MaterialSummary | null>(null)
  
  // 装夹时间数据
  const [setupTimeRecords, setSetupTimeRecords] = useState<SetupTimeRecord[]>([])
  const [setupTimeSummary, setSetupTimeSummary] = useState<SetupTimeSummary | null>(null)
  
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

  // 加载设备报表数据
  const loadEquipmentData = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/equipment',
        method: 'POST',
        data: { date: selectedDate, machine: '' }
      })
      console.log('设备报表数据:', res.data)
      const data = res.data || {}
      setEquipmentSummary(data.summary || null)
      setEquipmentRecords(data.records || [])
      setEquipmentList(data.equipment || [])
      
      // 如果当天没有数据，且后端返回了建议日期，自动切换
      if ((!data.records || data.records.length === 0) && data.suggestedDate) {
        console.log('当天无数据，自动切换到:', data.suggestedDate)
        setSelectedDate(data.suggestedDate)
      }
    } catch (error) {
      console.error('加载设备报表失败:', error)
    }
  }

  // 加载生产日报数据
  const loadProductionData = async () => {
    try {
      const res = await Network.request({
        url: '/api/reports/production',
        method: 'POST',
        data: { date: selectedDate, shift: '全天', dimension: 'all' }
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

  // 根据当前Tab加载对应数据
  const loadData = async () => {
    setLoading(true)
    switch (activeTab) {
      case 'equipment':
        await loadEquipmentData()
        break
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
        break
    }
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [selectedDate, activeTab, selectedTeam])

  const handleDateChange = (e) => {
    const idx = parseInt(e.detail.value, 10)
    setSelectedDate(dateList[idx])
  }

  const handleStatusChange = (e) => {
    const idx = e.detail.value
    const statuses = ['all', 'running', 'setup', 'stopped']
    setSelectedStatus(statuses[idx])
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
      case 'equipment':
        exportUrl = `/api/reports/export/equipment?date=${selectedDate}&status=${selectedStatus}`
        break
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

  // 发送邮件
  const handleSendEmail = async () => {
    Taro.showLoading({ title: '发送邮件...' })
    try {
      const res = await Network.request({
        url: `/api/notification/send-equipment-report`,
        method: 'POST',
        data: { date: selectedDate }
      })
      
      console.log('发送设备报表响应:', res.data)
      
      if (res.data && res.data.success) {
        Taro.hideLoading()
        Taro.showToast({ title: '邮件发送成功', icon: 'success', duration: 2000 })
      } else {
        throw new Error(res.data?.message || '发送失败')
      }
    } catch (error: any) {
      Taro.hideLoading()
      Taro.showToast({ title: error.message || '发送失败', icon: 'error', duration: 2000 })
    }
  }

  // 按状态筛选设备记录
  const filteredRecords = equipmentRecords.filter(r => {
    if (selectedStatus === 'all') return true
    if (selectedStatus === 'running') return r.status === '运行中'
    if (selectedStatus === 'setup') return r.status === '调机中'
    if (selectedStatus === 'stopped') return r.status === '修机' || r.status === '停机' || r.status === '维修' || r.status === '已结束'
    return true
  })

  // 按状态分组统计
  const runningEquipment = equipmentList.filter(e => e.status === 'running')
  const setupEquipment = equipmentList.filter(e => e.status === 'setup')
  const stoppedEquipment = equipmentList.filter(e => e.status === 'stopped')

  const tabOptions = [
    { key: 'equipment', label: '设备运行', icon: Cpu },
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
            {activeTab === 'equipment' && (
              <View style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: 'rgba(255,107,47,0.1)' }} onClick={handleSendEmail}>
                <Text style={{ fontSize: '12px', color: '#FF6B2F', display: 'block' }}>发送邮件</Text>
              </View>
            )}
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
          
          {/* 设备状态筛选（仅设备运行Tab显示） */}
          {activeTab === 'equipment' && (
            <View style={{ flex: 1 }}>
              <Text style={{ display: 'block', fontSize: '12px', color: '#637089', marginBottom: '8px' }}>设备状态</Text>
              <Picker mode="selector" range={['全部状态', '运行中', '调机中', '修机']} value={['all', 'running', 'setup', 'stopped'].indexOf(selectedStatus)} onChange={handleStatusChange}>
                <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0F3F7', borderRadius: '12px', padding: '8px 12px' }}>
                  <Text style={{ display: 'block', fontSize: '14px', color: '#152033' }}>
                    {selectedStatus === 'all' ? '全部状态' : 
                     selectedStatus === 'running' ? '运行中' :
                     selectedStatus === 'setup' ? '调机中' : '修机'}
                  </Text>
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

        {/* 设备运行报表 */}
        {!loading && activeTab === 'equipment' && equipmentSummary && (
          <>
            {/* 设备统计汇总 */}
            <Card className="mb-4">
              <CardContent className="p-4">
                <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>设备统计汇总</Text>
                <View style={{ display: 'flex', justifyContent: 'space-around', padding: '16px 0' }}>
                  <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: '#F0F3F7', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                      <Cpu size={20} color="#637089" />
                    </View>
                    <Text style={{ fontSize: '20px', fontWeight: '700', color: '#152033', display: 'block' }}>{equipmentSummary.totalEquipment}</Text>
                    <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>总设备</Text>
                  </View>
                  <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(22,163,123,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                      <CircleCheck size={20} color="#16A37B" />
                    </View>
                    <Text style={{ fontSize: '20px', fontWeight: '700', color: '#16A37B', display: 'block' }}>{runningEquipment.length}</Text>
                    <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>运行中</Text>
                  </View>
                  <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(245,158,11,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                      <Wrench size={20} color="#F59E0B" />
                    </View>
                    <Text style={{ fontSize: '20px', fontWeight: '700', color: '#F59E0B', display: 'block' }}>{setupEquipment.length}</Text>
                    <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>调机中</Text>
                  </View>
                  <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(239,68,68,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                      <TriangleAlert size={20} color="#EF4444" />
                    </View>
                    <Text style={{ fontSize: '20px', fontWeight: '700', color: '#EF4444', display: 'block' }}>{stoppedEquipment.length}</Text>
                    <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>修机</Text>
                  </View>
                </View>
                <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}>
                  <Text style={{ fontSize: '14px', color: '#637089', display: 'block', marginRight: '8px' }}>运行率</Text>
                  <Text style={{ fontSize: '18px', fontWeight: '700', color: '#2F6BFF', display: 'block' }}>{equipmentSummary.runningRate}%</Text>
                </View>
              </CardContent>
            </Card>

            {/* 操作记录列表 */}
            {filteredRecords.length > 0 && (
              <Card className="mb-4">
                <CardContent className="p-4">
                  <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block' }}>操作记录</Text>
                    <Badge style={{ backgroundColor: 'rgba(47,107,255,0.1)' }}><Text style={{ color: '#2F6BFF', fontSize: '12px' }}>{filteredRecords.length} 条</Text></Badge>
                  </View>
                  {filteredRecords.slice(0, 10).map((record, idx) => {
                    const statusColor = record.status === '运行中' ? '#16A37B' :
                      record.status === '调机中' ? '#F59E0B' : '#637089'
                    const machineStatusColor = record.machineStatus === '开机' ? '#16A37B' :
                      record.machineStatus === '调机' ? '#F59E0B' :
                      record.machineStatus === '修机' ? '#EF4444' : '#637089'
                    
                    return (
                      <View key={idx} style={{ padding: '12px 0', borderBottom: '1px solid #E6EAF2' }}>
                        <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                          <View style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <View style={{ backgroundColor: `${statusColor}20`, padding: '2px 8px', borderRadius: '4px' }}>
                              <Text style={{ fontSize: '12px', color: statusColor, display: 'block' }}>{record.machineNo}</Text>
                            </View>
                            <Text style={{ fontSize: '14px', color: '#152033', display: 'block' }}>{record.machineName}</Text>
                          </View>
                          <View style={{ backgroundColor: `${machineStatusColor}20`, padding: '2px 8px', borderRadius: '4px' }}>
                            <Text style={{ fontSize: '12px', color: machineStatusColor, display: 'block' }}>{record.machineStatus || '-'}</Text>
                          </View>
                        </View>
                        <View style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                          <User size={12} color="#637089" />
                          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
                            {record.operatorName} ({record.employeeNo || '-'})
                          </Text>
                        </View>
                        {record.partNumber && (
                          <View style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '4px' }}>
                            <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>料号: {record.partNumber}</Text>
                            {record.processName && <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>工序: {record.processName}</Text>}
                          </View>
                        )}
                        {record.outputQuantity && record.outputQuantity > 0 && (
                          <View style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '4px' }}>
                            <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>产量: {record.outputQuantity}</Text>
                            {record.cavityCount && <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>一模出: {record.cavityCount}</Text>}
                          </View>
                        )}
                        <View style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                          <View style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Clock size={12} color="#637089" />
                            <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>{record.workHours.toFixed(1)}h</Text>
                          </View>
                          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
                            {record.startTime} ~ {record.endTime || '进行中'}
                          </Text>
                        </View>
                      </View>
                    )
                  })}
                  {filteredRecords.length > 10 && (
                    <View 
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '12px' }}
                      onClick={() => Taro.navigateTo({ url: `/pages/equipment-report/index?date=${selectedDate}` })}
                    >
                      <Text style={{ fontSize: '13px', color: '#2F6BFF', display: 'block' }}>查看全部 {filteredRecords.length} 条记录</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            )}

            {/* 无数据提示 */}
            {!loading && filteredRecords.length === 0 && equipmentRecords.length > 0 && (
              <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
                <Text style={{ color: '#637089', display: 'block' }}>当前筛选条件下无记录</Text>
              </View>
            )}

            {!loading && equipmentRecords.length === 0 && (
              <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
                <Text style={{ color: '#637089', display: 'block' }}>暂无操作记录</Text>
              </View>
            )}
          </>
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
                <View style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: '14px', color: '#637089', display: 'block' }}>当前总工时</Text>
                  <Text style={{ fontSize: '14px', fontWeight: '600', color: '#152033', display: 'block' }}>{attendanceSummary.currentTotalHours?.toFixed(1) || '0.0'} h</Text>
                </View>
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
            </CardContent>
          </Card>
        )}
      </View>
    </View>
  )
}