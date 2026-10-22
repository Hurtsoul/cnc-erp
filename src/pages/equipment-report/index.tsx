import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { usePullDownRefresh } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Cpu, CircleCheck, TriangleAlert, Clock, Wrench, User } from 'lucide-react-taro'
import { Network } from '@/network'
import { withPageBoundary } from '@/components/common/with-page-boundary'

interface EquipmentItem {
  id: string
  name: string
  model: string
  status: 'running' | 'stopped' | 'setup'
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
  setupTime: number | null
  setupTimeTotal: number
  outputQuantity: number | null
  productionTime: number | null
  submitter: string | null
  setupPerson?: string | null
  startTime: string
  endTime: string | null
  workHours: number
}

interface Summary {
  totalEquipment: number
  runningEquipment: number
  stoppedEquipment: number
  setupEquipment: number
  idleEquipment: number
  runningRate: number
  totalRecords: number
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

// 格式化北京时间的开始时间和结束时间
function formatBeijingTime(timeStr: string | null): string {
  if (!timeStr) return '-'
  const date = new Date(timeStr)
  // 转换为北京时间（UTC+8）
  const utcTime = date.getTime() + date.getTimezoneOffset() * 60000
  const beijingTime = new Date(utcTime + 8 * 3600000)
  const hours = String(beijingTime.getHours()).padStart(2, '0')
  const minutes = String(beijingTime.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

// 获取当前操作者信息（用于统计留痕）
function getOperatorInfo() {
  try {
    const userInfo = Taro.getStorageSync('userInfo')
    if (userInfo && userInfo.employee_no) {
      return { operatorNo: userInfo.employee_no, operatorName: userInfo.name || userInfo.employee_no }
    }
  } catch (e) {
    // ignore
  }
  return {}
}

function EquipmentReportPage() {
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date()))
  const [selectedStatus, setSelectedStatus] = useState('all')
  const [equipment, setEquipment] = useState<EquipmentItem[]>([])
  const [records, setRecords] = useState<OperationRecord[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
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

  const loadData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/equipment',
        method: 'POST',
        data: { date: selectedDate, machine: '', machineId: '', ...getOperatorInfo() }
      })
      const data = res.data || {}
      setEquipment(data.equipment || [])
      setRecords(data.records || [])
      setSummary(data.summary || null)
      
      // 如果当天没有数据，且后端返回了建议日期，自动切换
      if ((!data.records || data.records.length === 0) && data.suggestedDate) {
        setSelectedDate(data.suggestedDate)
        return // 切换日期后会自动重新加载
      }
    } catch (error) {
      console.error('加载设备报表失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'error' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [selectedDate])

  // 下拉刷新
  usePullDownRefresh(async () => {
    await loadData()
    Taro.stopPullDownRefresh()
  })

  const handleDateChange = (e) => {
    const idx = parseInt(e.detail.value, 10)
    setSelectedDate(dateList[idx])
  }

  const handleStatusChange = (e) => {
    const idx = e.detail.value
    const statuses = ['all', 'running', 'setup', 'stopped']
    setSelectedStatus(statuses[idx])
  }

  const handleExport = async () => {
    if (equipment.length === 0) {
      Taro.showToast({ title: '暂无数据可导出', icon: 'none' })
      return
    }
    
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // H5端直接使用window.open下载
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      window.open(`${baseUrl}/api/reports/export/equipment?date=${selectedDate}&status=${selectedStatus}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const params = new URLSearchParams({ date: selectedDate, status: selectedStatus })
      const result = await Network.downloadFile({
        url: `/api/reports/export/equipment?${params.toString()}`
      })
      
      // Taro.downloadFile 返回的是 tempFilePath
      const filePath = result.tempFilePath || result.filePath
      
      if (result.statusCode === 200 && filePath) {
        await Taro.openDocument({
          filePath: filePath,
          fileType: 'xlsx',
          showMenu: true,
          success: () => {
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

  // 导出排程记录
  const handleExportSchedule = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      window.open(`${baseUrl}/api/reports/export/schedule?date=${selectedDate}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const result = await Network.downloadFile({
        url: `/api/reports/export/schedule?date=${selectedDate}`
      })
      
      // Taro.downloadFile 返回的是 tempFilePath
      const filePath = result.tempFilePath || result.filePath
      
      if (result.statusCode === 200 && filePath) {
        await Taro.openDocument({
          filePath: filePath,
          fileType: 'xlsx',
          showMenu: true,
          success: () => {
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

  // 发送设备运行报表邮件
  const handleSendEmail = async () => {
    Taro.showLoading({ title: '发送邮件...' })
    try {
      const res = await Network.request({
        url: `/api/notification/send-equipment-report`,
        method: 'POST',
        data: { date: selectedDate }
      })
      
      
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

  // 按状态筛选（后端返回中文状态）
  const filteredRecords = records.filter(r => {
    if (selectedStatus === 'all') return true
    if (selectedStatus === 'running') return r.status === '运行中'
    if (selectedStatus === 'setup') return r.status === '调机中'
    if (selectedStatus === 'stopped') return r.status === '修机' || r.status === '停机' || r.status === '维修' || r.status === '已结束'
    return true
  }).sort((a, b) => {
    // 按机台号排序
    return a.machineNo.localeCompare(b.machineNo)
  })

  // 按状态分组统计（优先使用后端summary数据，更准确反映当日活动状态）
  const runningCount = summary?.runningEquipment ?? equipment.filter(e => e.status === 'running').length
  const setupCount = summary?.setupEquipment ?? equipment.filter(e => e.status === 'setup').length
  const stoppedCount = summary?.stoppedEquipment ?? equipment.filter(e => e.status === 'stopped').length
  const idleCount = summary?.idleEquipment ?? 0

  return (
    <View style={{ minHeight: '100vh', backgroundColor: '#F6F8FB' }}>
      {/* 顶部导航 */}
      <View style={{ position: 'sticky', top: 0, zIndex: 50, backgroundColor: '#FFFFFF', borderBottom: '1px solid #E6EAF2', padding: '12px 16px' }}>
        <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ display: 'block', fontSize: '18px', fontWeight: '600', color: '#152033' }}>设备运行报表</Text>
          <View style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <View style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: 'rgba(47,107,255,0.1)' }} onClick={handleExportSchedule}>
              <Text style={{ fontSize: '12px', color: '#2F6BFF', display: 'block' }}>导出排程</Text>
            </View>
            <View style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: 'rgba(47,107,255,0.1)' }} onClick={handleExport}>
              <Text style={{ fontSize: '12px', color: '#2F6BFF', display: 'block' }}>导出报表</Text>
            </View>
            <View style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: 'rgba(255,107,47,0.1)' }} onClick={handleSendEmail}>
              <Text style={{ fontSize: '12px', color: '#FF6B2F', display: 'block' }}>发送邮件</Text>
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
          
          {/* 状态筛选 */}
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
        </View>

        {/* 加载状态 */}
        {loading && (
          <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
            <Text style={{ display: 'block', color: '#637089' }}>加载中...</Text>
          </View>
        )}

        {/* 设备统计汇总 */}
        {!loading && summary && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block', marginBottom: '12px' }}>设备统计汇总</Text>
              <View style={{ display: 'flex', justifyContent: 'space-around', padding: '16px 0' }}>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: '#F0F3F7', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Cpu size={20} color="#637089" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#152033', display: 'block' }}>{summary.totalEquipment}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>总设备</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(22,163,123,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <CircleCheck size={20} color="#16A37B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#16A37B', display: 'block' }}>{runningCount}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>运行中</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(245,158,11,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Wrench size={20} color="#F59E0B" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#F59E0B', display: 'block' }}>{setupCount}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>调机中</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: 'rgba(239,68,68,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <TriangleAlert size={20} color="#EF4444" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#EF4444', display: 'block' }}>{stoppedCount}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>修机</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <View style={{ width: '48px', height: '48px', borderRadius: '24px', backgroundColor: '#F0F3F7', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                    <Clock size={20} color="#637089" />
                  </View>
                  <Text style={{ fontSize: '20px', fontWeight: '700', color: '#637089', display: 'block' }}>{idleCount}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>空闲</Text>
                </View>
              </View>
              <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '16px', borderTop: '1px solid #E6EAF2' }}>
                <Text style={{ fontSize: '14px', color: '#637089', display: 'block', marginRight: '8px' }}>运行率</Text>
                <Text style={{ fontSize: '18px', fontWeight: '700', color: '#2F6BFF', display: 'block' }}>{summary.runningRate}%</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 操作记录列表 */}
        {!loading && filteredRecords.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block' }}>操作记录</Text>
                <Badge style={{ backgroundColor: 'rgba(47,107,255,0.1)' }}><Text style={{ color: '#2F6BFF', fontSize: '12px' }}>{filteredRecords.length} 条</Text></Badge>
              </View>
              
              {/* 详细记录列表 - 3D卡片风格 */}
              <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {filteredRecords.map((record, idx) => {
                  const statusColor = record.status === '运行中' ? '#16A37B' :
                    record.status === '调机中' ? '#F59E0B' : '#637089'
                  const machineStatusColor = record.machineStatus === '开机' ? '#16A37B' :
                    record.machineStatus === '调机' ? '#F59E0B' :
                    record.machineStatus === '修机' ? '#EF4444' : '#637089'
                  
                  // 提取数字部分，例如 "CNC-01" -> "01"
                  const machineNumber = record.machineNo.replace('CNC-', '')
                  
                  // 根据机器状态确定3D方块颜色
                  let bgColor, shadowColor
                  if (record.machineStatus === '调机') {
                    bgColor = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'
                    shadowColor = 'rgba(245, 158, 11, 0.4)'
                  } else if (record.machineStatus === '修机') {
                    bgColor = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'
                    shadowColor = 'rgba(239, 68, 68, 0.4)'
                  } else if (record.machineStatus === '开机') {
                    bgColor = 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                    shadowColor = 'rgba(16, 185, 129, 0.4)'
                  } else {
                    bgColor = 'linear-gradient(135deg, #64748b 0%, #475569 100%)'
                    shadowColor = 'rgba(100, 116, 139, 0.4)'
                  }
                  
                  return (
                    <View 
                      key={idx} 
                      style={{ 
                        padding: '10px', 
                        border: '1px solid #E6EAF2', 
                        borderRadius: '8px',
                        position: 'relative',
                        overflow: 'hidden'
                      }}
                    >
                      {/* 3D方块装饰 - 右上角 */}
                      <View 
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          width: '28px',
                          height: '28px',
                          borderRadius: '4px',
                          background: bgColor,
                          boxShadow: `0 2px 4px ${shadowColor}, inset 0 1px 0 rgba(255,255,255,0.2)`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          zIndex: 1
                        }}
                      >
                        <Text style={{ fontSize: '10px', fontWeight: '700', color: '#ffffff', display: 'block' }}>{machineNumber}</Text>
                      </View>
                      
                      {/* 机台号和状态 */}
                      <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', paddingRight: '32px' }}>
                        <View style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <View style={{ backgroundColor: `${statusColor}20`, padding: '2px 8px', borderRadius: '4px' }}>
                            <Text style={{ fontSize: '12px', color: statusColor, display: 'block' }}>{record.machineNo}</Text>
                          </View>
                        </View>
                        <View style={{ backgroundColor: `${machineStatusColor}20`, padding: '2px 8px', borderRadius: '4px' }}>
                          <Text style={{ fontSize: '12px', color: machineStatusColor, display: 'block' }}>{record.machineStatus || '-'}</Text>
                        </View>
                      </View>
                      <View style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                        <User size={12} color="#637089" />
                        <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
                          {record.operatorName} ({record.employeeNo || '-'})
                        </Text>
                      </View>
                      {record.setupPerson && (
                        <View style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                          <Wrench size={12} color="#F59E0B" />
                          <Text style={{ fontSize: '12px', color: '#F59E0B', display: 'block' }}>
                            调机员: {record.setupPerson}
                          </Text>
                        </View>
                      )}
                      {record.partNumber && (
                        <View style={{ marginBottom: '4px' }}>
                          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>料号: {record.partNumber}</Text>
                          {record.processName && <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>工序: {record.processName}</Text>}
                        </View>
                      )}
                      {record.outputQuantity && record.outputQuantity > 0 && (
                        <View style={{ marginBottom: '4px' }}>
                          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>产量: {record.outputQuantity}</Text>
                          {record.cavityCount && <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>一模出: {record.cavityCount}</Text>}
                        </View>
                      )}
                      {/* 装夹时间总和（当班产量×装夹时间）和生产时间 */}
                      <View style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                        {record.setupTimeTotal > 0 && (
                          <View style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Wrench size={12} color="#F59E0B" />
                            <Text style={{ fontSize: '12px', color: '#F59E0B', display: 'block' }}>装夹: {record.setupTimeTotal}秒</Text>
                          </View>
                        )}
                        {record.productionTime !== null && record.productionTime !== undefined && (
                          <View style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Clock size={12} color="#2F6BFF" />
                            <Text style={{ fontSize: '12px', color: '#2F6BFF', display: 'block' }}>生产: {record.productionTime}秒</Text>
                          </View>
                        )}
                      </View>
                      {(record.startTime || record.endTime) && (
                        <View style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Clock size={12} color="#637089" />
                          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
                            {record.startTime ? formatBeijingTime(record.startTime) : '-'} - {record.endTime ? formatBeijingTime(record.endTime) : '进行中'}
                          </Text>
                        </View>
                      )}
                    </View>
                  )
                })}
              </View>
            </CardContent>
          </Card>
        )}

        {/* 无数据提示 */}
        {!loading && filteredRecords.length === 0 && records.length > 0 && (
          <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
            <Text style={{ color: '#637089', display: 'block' }}>当前筛选条件下无记录</Text>
          </View>
        )}

        {!loading && records.length === 0 && (
          <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 0' }}>
            <Text style={{ color: '#637089', display: 'block' }}>暂无操作记录</Text>
          </View>
        )}
      </View>
    </View>
  )
}

export default withPageBoundary(EquipmentReportPage, '设备报表页面渲染出错')
