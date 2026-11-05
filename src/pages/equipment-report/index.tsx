import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { usePullDownRefresh } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { CalendarDays, ChevronDown, Cpu, CircleCheck, TriangleAlert, Clock, Wrench, Download, Pencil, Check, X } from 'lucide-react-taro'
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
  operatorNo?: string
  team?: string
  teamName?: string
  shift?: string
  shiftName?: string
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
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editOutput, setEditOutput] = useState('')
  const [savingId, setSavingId] = useState<number | null>(null)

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

  // 下载单条操作记录的 80×50mm 标签 PDF
  const handleDownloadLabel = async (record: OperationRecord) => {
    if (downloadingId !== null) return
    setDownloadingId(record.id)
    Taro.showLoading({ title: '生成标签...' })
    try {
      const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
      const url = `/api/reports/equipment-label/${record.id}`
      if (isH5) {
        const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
        const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
        const token = Taro.getStorageSync('token')
        // H5 带 token 下载 blob，避免直接 open 丢鉴权
        const resp = await fetch(`${baseUrl}${url}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!resp.ok) throw new Error('标签生成失败')
        const blob = await resp.blob()
        const blobUrl = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = blobUrl
        a.download = `设备标签_${record.machineNo}_${record.id}.pdf`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
      } else {
        const result = await Network.downloadFile({ url })
        const filePath = result.tempFilePath || result.filePath
        if (result.statusCode === 200 && filePath) {
          await Taro.openDocument({ filePath, fileType: 'pdf', showMenu: true })
        } else {
          throw new Error(`下载失败: ${result.statusCode}`)
        }
      }
      Taro.hideLoading()
      Taro.showToast({ title: '标签已生成', icon: 'success' })
    } catch (error: any) {
      console.error('下载标签失败:', error)
      Taro.hideLoading()
      Taro.showToast({ title: error?.message || '标签下载失败', icon: 'none' })
    } finally {
      setDownloadingId(null)
    }
  }

  const startEditOutput = (record: OperationRecord) => {
    setEditingId(record.id)
    // 以「总数」为编辑目标：总数 = 当班产量 × 一模出几个
    const cavity = record.cavityCount || 1
    setEditOutput(String((record.outputQuantity ?? 0) * cavity))
  }

  const cancelEditOutput = () => {
    setEditingId(null)
    setEditOutput('')
  }

  // 保存产量修改（复用考勤更新接口）
  const saveOutput = async (record: OperationRecord) => {
    const value = parseInt(editOutput, 10)
    if (!Number.isFinite(value) || value < 0) {
      Taro.showToast({ title: '请输入有效产量', icon: 'none' })
      return
    }
    if (savingId !== null) return
    // 编辑目标是「总数」，存库时换算为当班产量（当班产量 = 总数 ÷ 一模出几个）
    const cavity = record.cavityCount || 1
    if (cavity > 1 && value % cavity !== 0) {
      Taro.showToast({ title: `总数需为「一模出${cavity}个」的整数倍`, icon: 'none' })
      return
    }
    const newOutput = cavity > 1 ? Math.floor(value / cavity) : value
    setSavingId(record.id)
    try {
      const res = await Network.request({
        url: '/api/attendance/update-machine-info',
        method: 'POST',
        data: { record_id: record.id, output_quantity: newOutput }
      })
      const body = res.data || {}
      if (body.code === 200 || body.success || body.data) {
        // 局部更新当前记录，避免整页重拉
        setRecords(prev => prev.map(r => r.id === record.id ? {
          ...r,
          outputQuantity: newOutput,
          setupTimeTotal: r.setupTime ? newOutput * Number(r.setupTime) : 0
        } : r))
        Taro.showToast({ title: '产量已更新', icon: 'success' })
        setEditingId(null)
        setEditOutput('')
      } else {
        throw new Error(body.msg || body.message || '保存失败')
      }
    } catch (error: any) {
      console.error('更新产量失败:', error)
      Taro.showToast({ title: error?.message || '保存失败', icon: 'none' })
    } finally {
      setSavingId(null)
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

        {/* 操作记录标签列表（每条 80×50 标签效果，宽高比 8:5） */}
        {!loading && filteredRecords.length > 0 && (
          <View style={{ marginBottom: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <Text style={{ fontSize: '16px', fontWeight: '600', color: '#152033', display: 'block' }}>操作记录标签</Text>
              <Badge style={{ backgroundColor: 'rgba(47,107,255,0.1)' }}><Text style={{ color: '#2F6BFF', fontSize: '12px' }}>{filteredRecords.length} 条 · 80×50mm</Text></Badge>
            </View>

            <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {filteredRecords.map((record) => {
                const statusColor = record.status === '运行中' ? '#16A37B' :
                  record.status === '调机中' ? '#F59E0B' : '#637089'
                const isEditing = editingId === record.id
                const isSaving = savingId === record.id
                const isDownloading = downloadingId === record.id
                const teamLabel = record.teamName || '未分组'
                const shiftLabel = record.shiftName || record.shift || ''
                const formatDur = (v?: number | null) => {
                  if (v === null || v === undefined) return '-'
                  const h = Math.floor(v / 60)
                  const m = Math.round(v % 60)
                  return h > 0 ? `${h}小时${m > 0 ? m + '分' : ''}` : `${m}分`
                }
                // 装夹时间 = 装夹时间 × 当班产量，单位小时，保留两位小数（setupTimeTotal 单位：秒）
                const formatSetupHours = (v?: number | null) => {
                  if (v === null || v === undefined) return '-'
                  return `${(v / 3600).toFixed(2)}小时`
                }

                return (
                  <View
                    key={record.id}
                    style={{
                      position: 'relative',
                      backgroundColor: '#FFFFFF',
                      borderRadius: '8px',
                      border: '1.5px solid #152033',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      boxShadow: '0 2px 6px rgba(21,32,51,0.08)'
                    }}
                  >
                    {/* 标签头：机台号 + 当班产量（可编辑） + 状态 */}
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '8px', backgroundColor: '#152033', padding: '6px 10px', flexShrink: 0 }}>
                      <Text style={{ color: '#FFFFFF', fontSize: '14px', fontWeight: '700', display: 'block', flexShrink: 0 }}>{record.machineNo}</Text>
                      {isEditing ? (
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px', flex: 1, justifyContent: 'flex-end' }}>
                          <Input
                            type="number"
                            value={editOutput}
                            focus
                            className="h-6 w-16 px-1 text-xs font-bold text-[#C0392B]"
                            onFocus={(e) => {
                              const node = e?.target as unknown as { select?: () => void }
                              node?.select?.()
                            }}
                            onInput={(e) => setEditOutput(e.detail.value.replace(/[^0-9]/g, ''))}
                          />
                          <View onClick={() => !isSaving && saveOutput(record)} style={{ width: '22px', height: '22px', borderRadius: '4px', backgroundColor: '#16A37B', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: isSaving ? 0.5 : 1 }}>
                            <Check size={13} color="#FFFFFF" />
                          </View>
                          <View onClick={cancelEditOutput} style={{ width: '22px', height: '22px', borderRadius: '4px', backgroundColor: '#3A4760', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <X size={13} color="#FFFFFF" />
                          </View>
                        </View>
                      ) : (
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px', flex: 1, justifyContent: 'flex-end' }} onClick={() => startEditOutput(record)}>
                          <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: '10px', display: 'block' }}>产量</Text>
                          <Text style={{ color: '#FF8A80', fontSize: '14px', fontWeight: '700', display: 'block' }}>{((record.outputQuantity ?? 0) * ((record.cavityCount ?? 0) || 1))}</Text>
                          <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: '10px', display: 'block' }}>个</Text>
                          <Pencil size={11} color="#8FA3C4" />
                        </View>
                      )}
                      <Text style={{ color: '#FFFFFF', fontSize: '10px', fontWeight: '600', display: 'block', flexShrink: 0, backgroundColor: statusColor, padding: '1px 6px', borderRadius: '4px' }}>{record.status}</Text>
                    </View>

                    {/* 标签内容：完整字段，两列布局 */}
                    <View style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      {/* 料号 */}
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>料号</Text>
                        <Text style={{ fontSize: '12px', color: '#152033', fontWeight: '600', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{record.partNumber || '无料号'}</Text>
                      </View>

                      {/* 工序 + 班次 */}
                      <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                        <View style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>工序</Text>
                          <Text style={{ fontSize: '12px', color: '#152033', fontWeight: '600', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{record.processName || '-'}</Text>
                        </View>
                        <View style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>班次</Text>
                          <Text style={{ fontSize: '12px', color: '#152033', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                            {teamLabel}{shiftLabel ? `·${shiftLabel}` : ''}
                          </Text>
                        </View>
                      </View>

                      {/* 操作员 + 工号 */}
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>操作员</Text>
                        <Text style={{ fontSize: '12px', color: '#152033', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                          {record.operatorName || '未分配'}{record.operatorNo ? `（${record.operatorNo}）` : ''}
                        </Text>
                      </View>

                      {/* 调机员 + 装夹时间 */}
                      <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                        <View style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>调机</Text>
                          <Text style={{ fontSize: '12px', color: '#152033', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{record.setupPerson || '-'}</Text>
                        </View>
                        <View style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>装夹</Text>
                          <Text style={{ fontSize: '12px', color: '#152033', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{formatSetupHours(record.setupTimeTotal)}</Text>
                        </View>
                      </View>

                      {/* 操作时段 + 生产时长 */}
                      <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                        <View style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>时段</Text>
                          <Text style={{ fontSize: '11px', color: '#637089', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                            {(record.startTime || '-').slice(5, 16)}~{(record.endTime && record.endTime !== '-') ? record.endTime.slice(5, 16) : '在机'}
                          </Text>
                        </View>
                        <View style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ fontSize: '11px', color: '#9AA5B8', display: 'block', width: '38px', flexShrink: 0 }}>生产</Text>
                          <Text style={{ fontSize: '11px', color: '#637089', display: 'block', flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{formatDur(record.productionTime)}</Text>
                        </View>
                      </View>

                      {/* 记录号 */}
                      <Text style={{ fontSize: '10px', color: '#9AA5B8', display: 'block', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                        记录 #{record.id}
                      </Text>
                    </View>

                    {/* 标签底：下载按钮 */}
                    <View
                      onClick={() => handleDownloadLabel(record)}
                      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '4px', padding: '6px 8px', borderTop: '1px dashed #D5DCE8', backgroundColor: isDownloading ? '#EAF1FF' : '#F6F8FB', flexShrink: 0 }}
                    >
                      <Download size={12} color={isDownloading ? '#9AA5B8' : '#2F6BFF'} />
                      <Text style={{ fontSize: '11px', color: isDownloading ? '#9AA5B8' : '#2F6BFF', fontWeight: '600', display: 'block' }}>{isDownloading ? '生成中...' : '下载标签'}</Text>
                    </View>
                  </View>
                )
              })}
            </View>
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
