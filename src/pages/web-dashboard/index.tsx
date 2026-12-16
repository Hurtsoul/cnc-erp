import { WebLayout } from '@/web/layout'
import { useState, useRef, useMemo } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text, Image } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { ClipboardList, Users, Factory, TrendingUp, TriangleAlert, Truck, Clock, CalendarClock, Printer } from 'lucide-react-taro'

interface DashboardStats {
  inProductionOrders: number
  todayOutput: number
  attendanceCount: number
  machineUtilization: number
  machineRate: number
  runningMachines: number
  totalMachines: number
}

interface OrderOverview {
  total: number
  pending: number
  in_progress: number
  completed: number
  overdue: number
}

interface TrendData {
  labels: string[]
  orders: number[]
  output: number[]
  attendance: number[]
}

interface DeliveryWarning {
  id: number
  order_no: string
  customer_name: string
  product_name: string
  quantity: number
  deadline: string
  status: string
  tracking_no: string
  daysLeft: number
  urgency: 'critical' | 'urgent' | 'normal'
}

interface EquipRecord {
  id: number
  machineId: number
  machineNo: string
  machineName: string
  machineStatus: string
  status: string
  operatorName: string
  operatorNo: string
  teamName: string
  shiftName: string
  partNumber: string
  processName: string
  cavityCount: number
  setupTime: number
  setupTimeTotal: number
  outputQuantity: number
  productionTime: number
  submitter: string
  setupPerson: string
  startTime: string
  endTime: string
  workHours: number
}

interface MaterialRecord {
  orderNo: string
  partNumber: string
  processName: string
  machineNo: string
  operatorName: string
  outputQuantity: number
  workHours: number
}

interface OrderProcess {
  id: number
  process_name: string
  status: string
}

interface OrderRow {
  id: number
  order_no: string
  customer_name: string
  product_name: string
  part_number: string
  quantity: number
  completed_quantity: number
  status: string
  deadline: string
  processes?: OrderProcess[]
}

const ORDER_STATUS_TEXT: Record<string, string> = {
  pending: '待处理',
  confirmed: '已确认',
  scheduled: '已排程',
  in_progress: '生产中',
  producing: '生产中',
  to_outsource: '待外发',
  partial_stock: '部分入库',
  outsourced: '外发中',
  to_pack: '待包装',
  shipped: '已发货',
  invoiced: '已开票',
  paid: '已回款',
  paused: '已暂停',
  completed: '已完成',
  qc: '质检中',
  overdue: '已逾期',
  cancelled: '已取消',
}


function formatTime(value?: string): string {
  if (!value || value === '-') return '-'
  const str = String(value)
  // "2026-11-20 09:24:12" 或 ISO，只保留 HH:mm
  const m = str.match(/(\d{2}:\d{2})/)
  return m ? m[1] : str
}

function partLabel(value?: string): string {
  return !value || value === '-' ? '未绑定料号' : value
}

function formatMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return '0 秒'
  if (minutes < 1) return `${Math.round(minutes * 60)} 秒`
  return `${minutes.toFixed(1)} 分`
}

function formatHours(hours?: number): string {
  const h = Number(hours || 0)
  if (!h) return '0h'
  if (h < 1) return `${Math.round(h * 60)}min`
  return `${h.toFixed(1)}h`
}

export function WebDashboardContent() {
  const [stats, setStats] = useState<DashboardStats>({
    inProductionOrders: 0,
    todayOutput: 0,
    attendanceCount: 0,
    machineUtilization: 0,
    machineRate: 0,
    runningMachines: 0,
    totalMachines: 0,
  })
  const [orderOverview, setOrderOverview] = useState<OrderOverview>({
    total: 0,
    pending: 0,
    in_progress: 0,
    completed: 0,
    overdue: 0,
  })
  const [trend, setTrend] = useState<TrendData>({ labels: [], orders: [], output: [], attendance: [] })
  const [warnings, setWarnings] = useState<DeliveryWarning[]>([])
  const [equipRecords, setEquipRecords] = useState<EquipRecord[]>([])
  const [equipSummary, setEquipSummary] = useState<Record<string, number>>({})
  const [matRecords, setMatRecords] = useState<MaterialRecord[]>([])
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [labelOpen, setLabelOpen] = useState(false)
  const [qrcodes, setQrcodes] = useState<Record<string, string>>({})
  const [machineFilter, setMachineFilter] = useState<'all' | 'running' | 'idle'>('all')
  const [loading, setLoading] = useState(true)
  const [currentDate] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  useLiveSync(['orders', 'order_processes', 'attendance_records', 'schedules'], () => fetchData(), { silentRef })


  useDidShow(() => {
    fetchData()
  })

  const fetchData = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const [statsRes, overviewRes, trendRes, warningRes, equipRes, matRes, orderRes] = await Promise.allSettled([
        Network.request({ url: `/api/statistics/report?date=${currentDate}`, method: 'GET' }),
        Network.request({ url: '/api/orders/overview', method: 'GET' }),
        Network.request({ url: '/api/statistics/trend?days=7', method: 'GET' }),
        Network.request({ url: '/api/orders/delivery-warning?days=7', method: 'GET' }),
        Network.request({ url: '/api/reports/equipment', method: 'POST', data: { date: currentDate, machineId: '' } }),
        Network.request({ url: '/api/reports/material', method: 'POST', data: { date: currentDate } }),
        Network.request({ url: '/api/orders?limit=100', method: 'GET' }),
      ])

      // 7 日趋势（接口直接返回 { labels, orders, output, attendance }，无 data 包裹）
      let todayOutput = 0
      if (trendRes.status === 'fulfilled') {
        const rawTrend = trendRes.value?.data?.data ?? trendRes.value?.data
        if (rawTrend && Array.isArray(rawTrend.labels)) {
          setTrend({
            labels: rawTrend.labels || [],
            orders: rawTrend.orders || [],
            output: rawTrend.output || [],
            attendance: rawTrend.attendance || [],
          })
          const outputs: number[] = rawTrend.output || []
          todayOutput = Number(outputs[outputs.length - 1] ?? 0)
        }
      }

      // 设备开机率（报表口径：运行中机台 / 设备总数）
      let machineRate = 0
      let runningMachines = 0
      let totalMachines = 0
      if (equipRes.status === 'fulfilled') {
        const payload = equipRes.value?.data?.data ?? equipRes.value?.data ?? {}
        const s: Record<string, any> = payload.summary || {}
        runningMachines = Number(s.runningEquipment ?? 0)
        totalMachines = Number(s.totalEquipment ?? 0)
        machineRate = Number(s.runningRate ?? (totalMachines > 0 ? Math.round((runningMachines / totalMachines) * 100) : 0))
        setEquipSummary(s as Record<string, number>)
        setEquipRecords((payload.records || []) as EquipRecord[])
      }

      // 物料台账（结构：{ records, summary }）
      if (matRes.status === 'fulfilled') {
        const payload = matRes.value?.data?.data ?? matRes.value?.data ?? {}
        setMatRecords((payload.records || []) as MaterialRecord[])
      }

      // 订单（含工序数组，用于订单/工序进度）
      if (orderRes.status === 'fulfilled') {
        const payload = orderRes.value?.data?.data ?? orderRes.value?.data ?? []
        const list = Array.isArray(payload) ? payload : (payload.list || payload.orders || [])
        setOrders(list as OrderRow[])
      }

      // 每日统计（结构：{ attendance, machine, order }）
      if (statsRes.status === 'fulfilled') {
        // statistics/report 直接返回统计对象（无 { code, data } 包裹）
        const d = statsRes.value?.data?.data ?? statsRes.value?.data ?? {}
        setStats({
          inProductionOrders: Number(d.order?.activeOrdersCount ?? d.inProductionOrders ?? 0),
          todayOutput,
          attendanceCount: Number(d.attendance?.attendedEmployees ?? d.attendanceCount ?? 0),
          machineUtilization: Math.round(Number(d.machine?.avgUtilizationRate ?? d.machineUtilization ?? 0) * 10) / 10,
          machineRate,
          runningMachines,
          totalMachines: totalMachines || Number(d.machine?.totalMachines ?? 0),
        })
      }

      // 订单概览（结构：{ overview: { today, yesterday, total }, pendingTasks, deadlineOverview }）
      if (overviewRes.status === 'fulfilled') {
        const d = overviewRes.value?.data?.data ?? {}
        setOrderOverview({
          total: Number(d.overview?.total?.orderCount ?? d.total ?? 0),
          pending: Number(d.pendingTasks?.pending ?? d.pending ?? 0),
          in_progress: Number(d.pendingTasks?.producing ?? d.in_progress ?? 0),
          completed: Number(d.pendingTasks?.completed ?? d.completed ?? 0),
          overdue: Number(d.deadlineOverview?.overdue?.count ?? d.overdue ?? 0),
        })
      }

      if (warningRes.status === 'fulfilled' && warningRes.value?.data?.data) {
        setWarnings(warningRes.value.data.data)
      }
    } catch (err) {
      console.error('[Dashboard] 数据加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  // 机台实况：每台机取当天最新一条作业记录
  const machineCards = useMemo(() => {
    const latest = new Map<string, EquipRecord>()
    equipRecords.forEach((r) => {
      const prev = latest.get(r.machineNo)
      if (!prev || String(r.startTime || '') > String(prev.startTime || '')) latest.set(r.machineNo, r)
    })
    return Array.from(latest.values()).sort((a, b) => String(a.machineNo).localeCompare(String(b.machineNo)))
  }, [equipRecords])

  /**
   * 机台状态色板 —— 与排程页「机器状态」按钮完全一致：
   * 开机(运行中)=emerald #10B981 / 调机=amber #F59E0B / 修机=red #EF4444 / 空闲=slate #9CA3AF
   */
  const machineStateMeta = (r: EquipRecord) => {
    const st = String(r.status || '')
    const ms = String(r.machineStatus || '')
    if (st.includes('修机') || ms === '修机' || ms === '维修') {
      return { label: '修机', color: '#EF4444', bg: '#FEF2F2', border: '#FECACA' }
    }
    if (st.includes('调机') || ms === '调机') {
      return { label: '调机中', color: '#F59E0B', bg: '#FFFBEB', border: '#FDE68A' }
    }
    if (isRunning(r)) {
      return { label: '运行中', color: '#10B981', bg: '#F0FDF9', border: '#A7F3D0' }
    }
    return { label: '空闲', color: '#9CA3AF', bg: '#FAFBFD', border: '#E6EAF2' }
  }

  // 运行中判定：必须「作业记录未结束」，避免机台工作状态（开机）残留导致误判运行
  const isRunning = (r: EquipRecord) => {
    const st = String(r.status || '')
    if (st.includes('空闲') || st.includes('停机')) return false
    const finished = Boolean(r.endTime) && String(r.endTime) !== '-'
    if (finished) return false
    return st.includes('运行') || String(r.machineStatus || '') === '开机'
  }

  const visibleMachines = machineCards.filter((r) => {
    if (machineFilter === 'running') return isRunning(r)
    if (machineFilter === 'idle') return !isRunning(r)
    return true
  })

  // 开机人员排行
  const operatorRank = useMemo(() => {
    const map = new Map<string, { name: string; team: string; records: number; hours: number; output: number; pieces: number }>()
    equipRecords.forEach((r) => {
      const key = r.operatorName || '未登记'
      const item = map.get(key) || { name: key, team: r.teamName || '', records: 0, hours: 0, output: 0, pieces: 0 }
      item.records += 1
      item.hours += Number(r.workHours || 0)
      item.output += Number(r.outputQuantity || 0)
      item.pieces += Number(r.outputQuantity || 0) * Math.max(Number(r.cavityCount || 1), 1)
      map.set(key, item)
    })
    return Array.from(map.values()).sort((a, b) => b.records - a.records || b.hours - a.hours)
  }, [equipRecords])

  // 物料台账（按料号聚合）
  const materialRank = useMemo(() => {
    const map = new Map<string, { partNumber: string; orderCount: number; orderSet: Set<string>; output: number; hours: number; machineSet: Set<string> }>()
    matRecords.forEach((r) => {
      const key = partLabel(r.partNumber)
      const item = map.get(key) || { partNumber: key, orderCount: 0, orderSet: new Set<string>(), output: 0, hours: 0, machineSet: new Set<string>() }
      if (r.orderNo) item.orderSet.add(r.orderNo)
      if (r.machineNo) item.machineSet.add(r.machineNo)
      item.output += Number(r.outputQuantity || 0)
      item.hours += Number(r.workHours || 0)
      item.orderCount = item.orderSet.size
      map.set(key, item)
    })
    return Array.from(map.values()).sort((a, b) => b.output - a.output)
  }, [matRecords])

  // 装夹（调机）时间统计
  const setupStats = useMemo(() => {
    const map = new Map<string, { machineNo: string; setter: string; partNumber: string; count: number; minutes: number }>()
    equipRecords.forEach((r) => {
      const totalSeconds = Number(r.setupTimeTotal || 0) || Number(r.setupTime || 0)
      if (!totalSeconds) return
      const item = map.get(r.machineNo) || { machineNo: r.machineNo, setter: '-', partNumber: '-', count: 0, minutes: 0 }
      item.count += 1
      item.minutes += totalSeconds / 60
      if (r.setupPerson) item.setter = r.setupPerson
      if (r.partNumber) item.partNumber = r.partNumber
      map.set(r.machineNo, item)
    })
    return Array.from(map.values()).sort((a, b) => b.minutes - a.minutes)
  }, [equipRecords])

  // 订单进度与工序进度
  const orderProgress = useMemo(() => {
    const todayMs = new Date(`${currentDate}T00:00:00+08:00`).getTime()
    return orders.map((o) => {
      const procs = o.processes || []
      const total = procs.length
      const done = procs.filter((p) => p.status === 'completed').length
      const producing = procs.filter((p) => p.status === 'producing' || p.status === 'in_progress').length
      const deadlineMs = o.deadline ? new Date(o.deadline).getTime() : 0
      const daysLeft = deadlineMs ? Math.ceil((deadlineMs - todayMs) / 86400000) : null
      return {
        ...o,
        totalProcesses: total,
        doneProcesses: done,
        producingProcesses: producing,
        progress: total > 0 ? Math.round((done / total) * 100) : 0,
        daysLeft,
      }
    })
  }, [orders, currentDate])

  // 打开标签预览时懒加载机台二维码
  const openLabels = async () => {
    setLabelOpen(true)
    if (Object.keys(qrcodes).length > 0) return
    try {
      const res = await Network.request({ url: '/api/qrcode/all', method: 'GET' })
      const list = res?.data?.data ?? res?.data ?? []
      const map: Record<string, string> = {}
      ;(Array.isArray(list) ? list : []).forEach((item: any) => {
        if (item?.machineNo && item?.qrcodeDataUrl) map[item.machineNo] = item.qrcodeDataUrl
      })
      setQrcodes(map)
    } catch (err) {
      console.error('[Dashboard] 二维码加载失败:', err)
    }
  }

  // 打印作业标签（H5 专用，小程序端提示）
  const printLabels = () => {
    if (Taro.getEnv() !== Taro.ENV_TYPE.WEB) {
      Taro.showToast({ title: '请使用电脑端打印标签', icon: 'none' })
      return
    }
    const esc = (v: any) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
    const cards = (machineCards.length > 0 ? machineCards : []).map((m) => {
      const qr = qrcodes[m.machineNo]
      return `<div class="tag">
        <div class="head"><span class="no">${esc(m.machineNo)}</span><span class="st">${esc(m.status || m.machineStatus || '-')}</span></div>
        <div class="row"><span class="k">机台</span><span class="v">${esc(m.machineName)}</span></div>
        <div class="row"><span class="k">料号</span><span class="v">${esc(m.partNumber || '-')}</span></div>
        <div class="row"><span class="k">工序</span><span class="v">${esc(m.processName || '-')}</span></div>
        <div class="row"><span class="k">生产</span><span class="v">${esc(m.operatorName || '-')}</span></div>
        <div class="row"><span class="k">调机</span><span class="v">${esc(m.setupPerson || m.submitter || '-')}</span></div>
        <div class="row"><span class="k">开工</span><span class="v">${esc(m.startTime || '-')}</span></div>
        <div class="bottom"><span class="date">${esc(currentDate)}</span>${qr ? `<img class="qr" src="${qr}" />` : ''}</div>
      </div>`
    })
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>机台作业标签 ${esc(currentDate)}</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Microsoft YaHei", sans-serif; color: #111; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm; }
  .tag { border: 1.5px solid #111; border-radius: 3mm; padding: 3mm; page-break-inside: avoid; }
  .head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px dashed #999; padding-bottom: 2mm; margin-bottom: 2mm; }
  .no { font-size: 5mm; font-weight: 700; letter-spacing: 0.5px; }
  .st { font-size: 3mm; }
  .row { display: flex; font-size: 3.2mm; line-height: 5mm; }
  .k { width: 12mm; color: #666; }
  .v { flex: 1; font-weight: 600; }
  .bottom { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 2mm; }
  .date { font-size: 3mm; color: #444; }
  .qr { width: 18mm; height: 18mm; }
</style></head>
<body><div class="grid">${cards.join('')}</div>
<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 300); };</script>
</body></html>`
    const win = window.open('', '_blank')
    if (!win) {
      Taro.showToast({ title: '请允许浏览器弹出窗口后重试', icon: 'none' })
      return
    }
    win.document.write(html)
    win.document.close()
  }

  const metricCards = [
    {
      title: '在产订单',
      value: stats.inProductionOrders,
      icon: ClipboardList,
      color: '#2F6BFF',
      bgColor: '#E8F0FF',
      onClick: () => Taro.redirectTo({ url: '/pages/web-orders/index?status=producing' }),
    },
    {
      title: '今日产出',
      value: stats.todayOutput,
      icon: TrendingUp,
      color: '#16A37B',
      bgColor: '#E6F7F1',
      onClick: () => Taro.redirectTo({ url: '/pages/web-reports/index' }),
    },
    {
      title: '出勤人数',
      value: stats.attendanceCount,
      icon: Users,
      color: '#F59E0B',
      bgColor: '#FEF3C7',
      onClick: () => Taro.redirectTo({ url: '/pages/web-reports/index' }),
    },
    {
      title: '设备开机率',
      value: `${stats.machineRate}%`,
      icon: Factory,
      color: '#8B5CF6',
      bgColor: '#EDE9FE',
      onClick: () => Taro.redirectTo({ url: '/pages/web-schedule/index' }),
    },
  ]

  const statusItems = [
    { label: '待处理', count: orderOverview.pending, color: '#F59E0B', status: 'pending' },
    { label: '生产中', count: orderOverview.in_progress, color: '#2F6BFF', status: 'producing' },
    { label: '已完成', count: orderOverview.completed, color: '#16A37B', status: 'completed' },
    { label: '已逾期', count: orderOverview.overdue, color: '#EF4444', status: 'overdue' },
  ]

  const maxOutput = Math.max(...trend.output, 1)
  const maxOrders = Math.max(...trend.orders, 1)
  const urgencyConfig = {
    critical: { color: '#EF4444', bg: '#FEE2E2', label: '紧急', icon: TriangleAlert },
    urgent: { color: '#F59E0B', bg: '#FEF3C7', label: '关注', icon: Clock },
    normal: { color: '#2F6BFF', bg: '#E8F0FF', label: '正常', icon: CalendarClock },
  }

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {/* Metric cards */}
        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
          {metricCards.map((card) => (
            <Card
              key={card.title}
              style={{ cursor: 'pointer', transition: 'box-shadow 0.15s' }}
              onClick={card.onClick}
            >
              <CardContent style={{ padding: '20px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <Text style={{ fontSize: '13px', color: '#637089', fontWeight: 500 }}>{card.title}</Text>
                  <View style={{ width: '36px', height: '36px', borderRadius: '8px', backgroundColor: card.bgColor, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <card.icon size={18} color={card.color} />
                  </View>
                </View>
                <Text style={{ fontSize: '28px', fontWeight: 700, color: '#152033' }}>
                  {loading ? '--' : card.value}
                </Text>
              </CardContent>
            </Card>
          ))}
        </View>

        {/* 机台运行实况 */}
        <Card>
          <CardContent style={{ padding: '14px 16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap' as const, gap: '8px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <Factory size={15} color="#2F6BFF" />
                <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>机台运行实况</Text>
                <Text style={{ fontSize: '11px', color: '#637089' }}>
                  <Text style={{ fontSize: '11px', fontWeight: 700, color: '#10B981' }}>运行 {equipSummary.runningEquipment ?? machineCards.filter(isRunning).length}</Text>
                  {equipSummary.setupEquipment ? <Text style={{ fontSize: '11px', fontWeight: 700, color: '#F59E0B' }}> · 调机 {equipSummary.setupEquipment}</Text> : null}
                  {equipSummary.stoppedEquipment ? <Text style={{ fontSize: '11px', fontWeight: 700, color: '#EF4444' }}> · 修机 {equipSummary.stoppedEquipment}</Text> : null}
                  <Text style={{ fontSize: '11px', color: '#637089' }}> · 空闲 {equipSummary.idleEquipment ?? machineCards.filter((r) => !isRunning(r)).length} / 共 {equipSummary.totalEquipment ?? machineCards.length} 台</Text>
                </Text>
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                {([
                  { key: 'all', label: '全部', color: '#2F6BFF' },
                  { key: 'running', label: '运行中', color: '#10B981' },
                  { key: 'idle', label: '空闲', color: '#9CA3AF' },
                ] as const).map((tab) => (
                  <View
                    key={tab.key}
                    onClick={() => setMachineFilter(tab.key)}
                    style={{
                      padding: '3px 10px', borderRadius: '10px', cursor: 'pointer',
                      backgroundColor: machineFilter === tab.key ? tab.color : '#F0F3F7',
                    }}
                  >
                    <Text style={{ fontSize: '11px', fontWeight: 600, color: machineFilter === tab.key ? '#FFFFFF' : '#637089' }}>
                      {tab.label}
                    </Text>
                  </View>
                ))}
                <Button variant="outline" size="sm" onClick={openLabels} style={{ height: '26px', padding: '0 10px' }}>
                  <Text style={{ fontSize: '11px' }}>作业标签</Text>
                </Button>
              </View>
            </View>

            {loading ? (
              <Text style={{ fontSize: '12px', color: '#637089' }}>加载中...</Text>
            ) : visibleMachines.length === 0 ? (
              <View style={{ padding: '16px', textAlign: 'center' as const }}>
                <Text style={{ fontSize: '12px', color: '#9CA3AF' }}>今日暂无开机记录</Text>
              </View>
            ) : (
              <View style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(126px, 1fr))', gap: '6px' }}>
                {visibleMachines.map((m) => {
                  const state = machineStateMeta(m)
                  const pieces = Number(m.outputQuantity || 0) * Math.max(Number(m.cavityCount || 1), 1)
                  const clipStyle = { display: 'block', whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' }
                  return (
                    <View
                      key={m.machineNo}
                      style={{
                        position: 'relative',
                        border: `1px solid ${state.border}`,
                        borderLeft: `3px solid ${state.color}`,
                        backgroundColor: state.bg,
                        borderRadius: '7px', padding: '6px 8px',
                      }}
                    >
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                          <View style={{ width: '6px', height: '6px', borderRadius: '3px', backgroundColor: state.color }} />
                          <Text style={{ fontSize: '12px', fontWeight: 700, color: '#152033', lineHeight: '16px' }}>{m.machineNo}</Text>
                        </View>
                        <Text style={{ fontSize: '10px', fontWeight: 700, color: state.color, whiteSpace: 'nowrap' as const }}>
                          {state.label}
                        </Text>
                      </View>
                      <Text style={{ ...clipStyle, fontSize: '10px', color: '#4B5563', lineHeight: '15px' }}>
                        {partLabel(m.partNumber)}
                        {m.processName && m.processName !== '-' ? ` · ${m.processName}` : ''}
                      </Text>
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                        <Text style={{ ...clipStyle, fontSize: '10px', color: '#8A94A6', lineHeight: '15px', flex: 1 }}>
                          {m.operatorName || '-'}
                          {m.setupPerson && m.setupPerson !== '-' ? `/${m.setupPerson}` : ''}
                        </Text>
                        <Text style={{ fontSize: '10px', fontWeight: 600, color: pieces > 0 ? '#2F6BFF' : '#9CA3AF', whiteSpace: 'nowrap' as const }}>
                          {pieces > 0 ? `${pieces}件` : `${Number(m.outputQuantity || 0)}模`}
                        </Text>
                        <Text style={{ fontSize: '10px', color: '#B0B8C6', whiteSpace: 'nowrap' as const }}>
                          {formatHours(m.workHours)}
                        </Text>
                      </View>
                    </View>
                  )
                })}
              </View>
            )}
          </CardContent>
        </Card>

        {/* Delivery warning + Order overview */}
        <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
          {/* Delivery Warning */}
          <Card>
            <CardContent style={{ padding: '20px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <TriangleAlert size={18} color="#EF4444" />
                  <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033' }}>交期预警</Text>
                </View>
                <Text style={{ fontSize: '12px', color: '#637089' }}>已逾期 / 7天内到期</Text>
              </View>

              {loading ? (
                <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
              ) : warnings.length === 0 ? (
                <View style={{ padding: '20px', textAlign: 'center' as const }}>
                  <Text style={{ fontSize: '13px', color: '#9CA3AF' }}>暂无交期预警</Text>
                </View>
              ) : (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {warnings.map((w) => {
                    const cfg = urgencyConfig[w.urgency]
                    return (
                      <View
                        key={w.id}
                        onClick={() => Taro.redirectTo({ url: `/pages/web-orders/index?id=${w.id}` })}
                        style={{
                          display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                          padding: '10px 12px', borderRadius: '8px', backgroundColor: cfg.bg, cursor: 'pointer',
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>
                            {w.order_no} - {w.product_name}
                          </Text>
                          <Text style={{ fontSize: '11px', color: '#637089' }}>
                            {w.customer_name} | {w.quantity}件 | 交期 {w.deadline}
                          </Text>
                        </View>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px', flexShrink: 0, marginLeft: '8px' }}>
                          <cfg.icon size={14} color={cfg.color} />
                          <Text style={{ fontSize: '12px', fontWeight: 600, color: cfg.color }}>
                            {w.daysLeft < 0 ? `逾期${Math.abs(w.daysLeft)}天` : w.daysLeft === 0 ? '今日到期' : `${w.daysLeft}天`}
                          </Text>
                        </View>
                      </View>
                    )
                  })}
                </View>
              )}
            </CardContent>
          </Card>

          {/* Order overview */}
          <Card>
            <CardContent style={{ padding: '20px' }}>
              <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', marginBottom: '16px', display: 'block' }}>
                订单状态概览
              </Text>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {statusItems.map((item) => {
                  const total = orderOverview.total || 1
                  const pct = Math.round((item.count / total) * 100)
                  return (
                    <View
                      key={item.label}
                      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px', cursor: 'pointer' }}
                      onClick={() => Taro.redirectTo({ url: `/pages/web-orders/index?status=${item.status}` })}
                    >
                      <Text style={{ fontSize: '13px', color: '#637089', width: '56px' }}>{item.label}</Text>
                      <View style={{ flex: 1, height: '8px', backgroundColor: '#F0F3F7', borderRadius: '4px', overflow: 'hidden' }}>
                        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: item.color, borderRadius: '4px', transition: 'width 0.3s' }} />
                      </View>
                      <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033', width: '32px', textAlign: 'right' }}>
                        {item.count}
                      </Text>
                    </View>
                  )
                })}
              </View>
              <View style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #E6EAF2' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>
                  总订单数：<Text style={{ fontWeight: 600, color: '#152033' }}>{loading ? '--' : orderOverview.total}</Text>
                </Text>
              </View>
            </CardContent>
          </Card>
        </View>

        {/* 订单与工序进度 */}
        <Card>
          <CardContent style={{ padding: '20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                <ClipboardList size={18} color="#16A37B" />
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033' }}>订单与工序进度</Text>
                <Text style={{ fontSize: '12px', color: '#637089' }}>共 {orderProgress.length} 张订单</Text>
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <View style={{ width: '8px', height: '8px', borderRadius: '4px', backgroundColor: '#16A37B' }} />
                  <Text style={{ fontSize: '11px', color: '#637089' }}>已完成</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <View style={{ width: '8px', height: '8px', borderRadius: '4px', backgroundColor: '#93C5FD' }} />
                  <Text style={{ fontSize: '11px', color: '#637089' }}>在制</Text>
                </View>
                <Text
                  style={{ fontSize: '12px', color: '#2F6BFF', cursor: 'pointer' }}
                  onClick={() => Taro.redirectTo({ url: '/pages/web-orders/index' })}
                >
                  查看全部订单
                </Text>
              </View>
            </View>

            {loading ? (
              <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
            ) : orderProgress.length === 0 ? (
              <View style={{ padding: '24px', textAlign: 'center' as const }}>
                <Text style={{ fontSize: '13px', color: '#9CA3AF' }}>暂无订单数据</Text>
              </View>
            ) : (
              <View>
                <View style={{ display: 'flex', flexDirection: 'row', padding: '0 8px 8px', borderBottom: '1px solid #E6EAF2' }}>
                  {[
                    { label: '订单 / 客户', width: '28%' },
                    { label: '料号', width: '14%' },
                    { label: '数量', width: '10%' },
                    { label: '工序进度', width: '26%' },
                    { label: '交期', width: '14%' },
                    { label: '状态', width: '8%' },
                  ].map((col) => (
                    <Text key={col.label} style={{ width: col.width, fontSize: '12px', color: '#637089', fontWeight: 600 }}>
                      {col.label}
                    </Text>
                  ))}
                </View>
                {orderProgress.map((o) => {
                  const daysLeft = o.daysLeft
                  const deadlineColor = daysLeft === null ? '#637089' : daysLeft < 0 ? '#EF4444' : daysLeft <= 3 ? '#F59E0B' : '#16A37B'
                  const deadlineText = daysLeft === null ? '-' : daysLeft < 0 ? `逾期 ${Math.abs(daysLeft)} 天` : daysLeft === 0 ? '今日到期' : `剩 ${daysLeft} 天`
                  return (
                    <View
                      key={o.id}
                      onClick={() => Taro.redirectTo({ url: `/pages/web-process/index?orderId=${o.id}` })}
                      style={{
                        display: 'flex', flexDirection: 'row', alignItems: 'center',
                        padding: '10px 8px', borderBottom: '1px solid #F4F6FA', cursor: 'pointer',
                      }}
                    >
                      <View style={{ width: '28%', minWidth: 0 }}>
                        <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>
                          {o.order_no}
                        </Text>
                        <Text style={{ fontSize: '11px', color: '#637089', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>
                          {o.customer_name || '-'} · {o.product_name || '-'}
                        </Text>
                      </View>
                      <Text style={{ width: '14%', fontSize: '12px', color: '#637089' }}>{o.part_number || '-'}</Text>
                      <Text style={{ width: '10%', fontSize: '12px', color: '#152033' }}>
                        {o.quantity}
                        {o.completed_quantity ? ` / ${o.completed_quantity}` : ''}
                      </Text>
                      <View style={{ width: '26%', paddingRight: '12px' }}>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                          <View style={{ flex: 1, height: '6px', backgroundColor: '#F0F3F7', borderRadius: '3px', overflow: 'hidden', flexDirection: 'row' as const }}>
                            <View style={{ width: `${o.totalProcesses > 0 ? Math.round((o.doneProcesses / o.totalProcesses) * 100) : 0}%`, height: '100%', backgroundColor: '#16A37B' }} />
                            <View style={{ width: `${o.totalProcesses > 0 ? Math.round((o.producingProcesses / o.totalProcesses) * 100) : 0}%`, height: '100%', backgroundColor: '#93C5FD' }} />
                          </View>
                          <Text style={{ fontSize: '11px', color: '#637089', width: '52px', textAlign: 'right' as const }}>
                            {o.doneProcesses}/{o.totalProcesses}
                          </Text>
                        </View>
                        {o.producingProcesses > 0 && (
                          <Text style={{ fontSize: '10px', color: '#F59E0B', display: 'block', marginTop: '2px' }}>
                            在制 {o.producingProcesses} 道工序
                          </Text>
                        )}
                      </View>
                      <View style={{ width: '14%' }}>
                        <Text style={{ fontSize: '11px', color: '#637089', display: 'block' }}>
                          {(o.deadline || '').slice(0, 10) || '-'}
                        </Text>
                        <Text style={{ fontSize: '11px', fontWeight: 600, color: deadlineColor, display: 'block' }}>
                          {deadlineText}
                        </Text>
                      </View>
                      <Text style={{ width: '8%', fontSize: '12px', color: '#637089' }}>
                        {ORDER_STATUS_TEXT[o.status] || o.status}
                      </Text>
                    </View>
                  )
                })}
              </View>
            )}
          </CardContent>
        </Card>

        {/* 7-day trend chart */}
        <Card>
          <CardContent style={{ padding: '20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
              <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033' }}>近7天趋势</Text>
              <View style={{ display: 'flex', flexDirection: 'row', gap: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <View style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#2F6BFF' }} />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>订单</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <View style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#16A37B' }} />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>产出</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <View style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#F59E0B' }} />
                  <Text style={{ fontSize: '12px', color: '#637089' }}>出勤</Text>
                </View>
              </View>
            </View>

            {trend.labels.length === 0 ? (
              <Text style={{ fontSize: '13px', color: '#9CA3AF' }}>暂无趋势数据</Text>
            ) : (
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', height: '200px', paddingBottom: '24px', position: 'relative' }}>
                {trend.labels.map((label, i) => (
                  <View key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-end', gap: '3px', height: '160px' }}>
                      <View
                        style={{
                          width: '16px',
                          height: `${(trend.orders[i] / maxOrders) * 100}%`,
                          minHeight: trend.orders[i] > 0 ? '4px' : '0',
                          backgroundColor: '#2F6BFF',
                          borderRadius: '3px 3px 0 0',
                          transition: 'height 0.3s',
                        }}
                      />
                      <View
                        style={{
                          width: '16px',
                          height: `${(trend.output[i] / maxOutput) * 100}%`,
                          minHeight: trend.output[i] > 0 ? '4px' : '0',
                          backgroundColor: '#16A37B',
                          borderRadius: '3px 3px 0 0',
                          transition: 'height 0.3s',
                        }}
                      />
                      <View
                        style={{
                          width: '16px',
                          height: `${(trend.attendance[i] / Math.max(...trend.attendance, 1)) * 100}%`,
                          minHeight: trend.attendance[i] > 0 ? '4px' : '0',
                          backgroundColor: '#F59E0B',
                          borderRadius: '3px 3px 0 0',
                          transition: 'height 0.3s',
                        }}
                      />
                    </View>
                    <Text style={{ fontSize: '11px', color: '#637089', position: 'absolute', bottom: '0' }}>{label}</Text>
                  </View>
                ))}
              </View>
            )}
          </CardContent>
        </Card>

        {/* 生产统计：开机人员 / 物料台账 / 装夹时间 */}
        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
          {/* 开机人员 */}
          <Card>
            <CardContent style={{ padding: '20px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <Users size={16} color="#F59E0B" />
                  <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>开机人员</Text>
                </View>
                <Text style={{ fontSize: '11px', color: '#637089' }}>{operatorRank.length} 人</Text>
              </View>
              {operatorRank.length === 0 ? (
                <Text style={{ fontSize: '12px', color: '#9CA3AF' }}>今日暂无开机记录</Text>
              ) : (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {operatorRank.slice(0, 6).map((op) => {
                    const max = Math.max(...operatorRank.map((x) => x.records), 1)
                    return (
                      <View key={op.name}>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                          <Text style={{ fontSize: '12px', color: '#152033', fontWeight: 600 }}>
                            {op.name}
                            {op.team ? <Text style={{ fontSize: '10px', color: '#637089', fontWeight: 400 }}>{` · ${op.team}`}</Text> : null}
                          </Text>
                          <Text style={{ fontSize: '11px', color: '#637089' }}>
                            {op.records} 台次 · {op.pieces > 0 ? `${op.pieces} 件` : `${op.output} 模`}
                          </Text>
                        </View>
                        <View style={{ height: '6px', backgroundColor: '#F0F3F7', borderRadius: '3px', overflow: 'hidden' }}>
                          <View style={{ width: `${Math.round((op.records / max) * 100)}%`, height: '100%', backgroundColor: '#F59E0B', borderRadius: '3px' }} />
                        </View>
                      </View>
                    )
                  })}
                </View>
              )}
            </CardContent>
          </Card>

          {/* 物料台账 */}
          <Card>
            <CardContent style={{ padding: '20px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <Factory size={16} color="#2F6BFF" />
                  <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>物料台账</Text>
                </View>
                <Text style={{ fontSize: '11px', color: '#637089' }}>
                  {materialRank.filter((m) => m.partNumber !== '未绑定料号').length} 个料号
                </Text>
              </View>
              {materialRank.length === 0 ? (
                <Text style={{ fontSize: '12px', color: '#9CA3AF' }}>今日暂无物料记录</Text>
              ) : (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {materialRank.slice(0, 6).map((mat) => {
                    const max = Math.max(...materialRank.map((x) => x.output), 1)
                    return (
                      <View key={mat.partNumber}>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                          <Text style={{ fontSize: '12px', color: '#152033', fontWeight: 600, maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>
                            {mat.partNumber}
                          </Text>
                          <Text style={{ fontSize: '11px', color: '#637089' }}>
                            {mat.output} 模 · {mat.machineSet.size} 台机
                          </Text>
                        </View>
                        <View style={{ height: '6px', backgroundColor: '#F0F3F7', borderRadius: '3px', overflow: 'hidden' }}>
                          <View style={{ width: `${Math.round((mat.output / max) * 100)}%`, height: '100%', backgroundColor: '#2F6BFF', borderRadius: '3px' }} />
                        </View>
                      </View>
                    )
                  })}
                </View>
              )}
            </CardContent>
          </Card>

          {/* 装夹时间 */}
          <Card>
            <CardContent style={{ padding: '20px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <Clock size={16} color="#8B5CF6" />
                  <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>装夹 / 调机时间</Text>
                </View>
                <Text style={{ fontSize: '11px', color: '#637089' }}>{setupStats.length} 台机</Text>
              </View>
              {setupStats.length === 0 ? (
                <Text style={{ fontSize: '12px', color: '#9CA3AF' }}>今日暂无装夹记录</Text>
              ) : (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {setupStats.slice(0, 6).map((s) => (
                    <View key={s.machineNo} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', backgroundColor: '#FAFBFD', borderRadius: '6px' }}>
                      <View style={{ minWidth: 0 }}>
                        <Text style={{ fontSize: '12px', fontWeight: 600, color: '#152033', display: 'block' }}>{s.machineNo}</Text>
                        <Text style={{ fontSize: '10px', color: '#637089' }}>
                          {s.setter} · {s.count} 次
                        </Text>
                      </View>
                      <Text style={{ fontSize: '12px', fontWeight: 600, color: '#8B5CF6', flexShrink: 0 }}>
                        {formatMinutes(s.minutes)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </CardContent>
          </Card>
        </View>

        {/* 设备操作记录 + 标签打印 */}
        <Card>
          <CardContent style={{ padding: '20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                <TrendingUp size={18} color="#2F6BFF" />
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033' }}>设备操作记录</Text>
                <Text style={{ fontSize: '12px', color: '#637089' }}>今日 {equipSummary.totalRecords ?? equipRecords.length} 条</Text>
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                <Button variant="outline" size="sm" onClick={() => Taro.redirectTo({ url: '/pages/web-reports/index' })} style={{ height: '30px' }}>
                  <Text style={{ fontSize: '12px' }}>运行报表</Text>
                </Button>
                <Button size="sm" onClick={openLabels} style={{ height: '30px' }}>
                  <Text style={{ fontSize: '12px' }}>标签打印</Text>
                </Button>
              </View>
            </View>

            {equipRecords.length === 0 ? (
              <View style={{ padding: '24px', textAlign: 'center' as const }}>
                <Text style={{ fontSize: '13px', color: '#9CA3AF' }}>今日暂无设备操作记录</Text>
              </View>
            ) : (
              <View>
                <View style={{ display: 'flex', flexDirection: 'row', padding: '0 8px 8px', borderBottom: '1px solid #E6EAF2' }}>
                  {[
                    { label: '机台', width: '12%' },
                    { label: '生产人员', width: '12%' },
                    { label: '调机人员', width: '12%' },
                    { label: '料号 / 工序', width: '20%' },
                    { label: '产出', width: '10%' },
                    { label: '工时', width: '8%' },
                    { label: '时段', width: '16%' },
                    { label: '状态', width: '10%' },
                  ].map((col) => (
                    <Text key={col.label} style={{ width: col.width, fontSize: '12px', color: '#637089', fontWeight: 600 }}>
                      {col.label}
                    </Text>
                  ))}
                </View>
                {equipRecords.slice(0, 12).map((r) => (
                  <View key={r.id} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', padding: '9px 8px', borderBottom: '1px solid #F4F6FA' }}>
                    <Text style={{ width: '12%', fontSize: '12px', fontWeight: 600, color: '#152033' }}>{r.machineNo}</Text>
                    <Text style={{ width: '12%', fontSize: '12px', color: '#637089' }}>
                      {r.operatorName || '-'}
                      {r.teamName ? <Text style={{ fontSize: '10px', color: '#9CA3AF' }}>{` ${r.teamName}`}</Text> : null}
                    </Text>
                    <Text style={{ width: '12%', fontSize: '12px', color: '#637089' }}>{r.setupPerson || r.submitter || '-'}</Text>
                    <View style={{ width: '20%', minWidth: 0 }}>
                      <Text style={{ fontSize: '12px', color: '#152033', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>
                        {partLabel(r.partNumber)}
                      </Text>
                      <Text style={{ fontSize: '10px', color: '#9CA3AF', display: 'block' }}>{r.processName || '-'}</Text>
                    </View>
                    <Text style={{ width: '10%', fontSize: '12px', color: '#2F6BFF', fontWeight: 600 }}>
                      {Number(r.outputQuantity || 0) * Math.max(Number(r.cavityCount || 1), 1) || Number(r.outputQuantity || 0)}
                    </Text>
                    <Text style={{ width: '8%', fontSize: '12px', color: '#637089' }}>{formatHours(r.workHours)}</Text>
                    <Text style={{ width: '16%', fontSize: '11px', color: '#637089' }}>
                      {formatTime(r.startTime)} - {formatTime(r.endTime)}
                    </Text>
                    <View style={{ width: '10%' }}>
                      <Text style={{ fontSize: '11px', fontWeight: 600, color: String(r.status || '').includes('运行') ? '#16A37B' : '#637089' }}>
                        {r.status || '-'}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </CardContent>
        </Card>

        {/* Quick actions */}
        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
          {[
            { label: '新建订单', desc: '创建生产订单', path: '/pages/web-orders/index', icon: ClipboardList, color: '#2F6BFF' },
            { label: '出货管理', desc: '发货与签收', path: '/pages/web-shipments/index', icon: Truck, color: '#16A37B' },
            { label: '工序管理', desc: '生产进度追踪', path: '/pages/web-process/index', icon: TrendingUp, color: '#F59E0B' },
            { label: '生产报表', desc: '统计分析数据', path: '/pages/web-reports/index', icon: Factory, color: '#8B5CF6' },
          ].map((action) => (
            <Card
              key={action.label}
              style={{ cursor: 'pointer', transition: 'box-shadow 0.15s' }}
              onClick={() => Taro.redirectTo({ url: action.path })}
            >
              <CardContent style={{ padding: '16px', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
                <View style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: action.color + '15', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <action.icon size={20} color={action.color} />
                </View>
                <View style={{ minWidth: 0 }}>
                  <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033', display: 'block' }}>{action.label}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>{action.desc}</Text>
                </View>
              </CardContent>
            </Card>
          ))}
        </View>
      </View>

      {/* 作业标签预览 */}
      {labelOpen && (
        <Dialog open={labelOpen} onOpenChange={setLabelOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center">
                <Printer size={18} color="#2F6BFF" className="mr-2" />
                <Text>机台作业标签</Text>
              </DialogTitle>
            </DialogHeader>
            <View style={{ maxHeight: '52vh', overflow: 'auto', paddingRight: '4px' }}>
              <Text style={{ fontSize: '12px', color: '#637089', display: 'block', marginBottom: '10px' }}>
                共 {machineCards.length} 张 · 打印尺寸 A4（每页 3 列）
              </Text>
              <View style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
                {machineCards.map((m) => (
                  <View key={m.machineNo} style={{ border: '1px solid #CBD5E1', borderRadius: '8px', padding: '10px' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px dashed #E6EAF2', paddingBottom: '6px', marginBottom: '6px' }}>
                      <Text style={{ fontSize: '14px', fontWeight: 700, color: '#152033' }}>{m.machineNo}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{m.status || m.machineStatus || '-'}</Text>
                    </View>
                    <View style={{ display: 'flex', flexDirection: 'row', gap: '10px' }}>
                      <View style={{ flex: 1 }}>
                        {[
                          ['料号', m.partNumber || '-'],
                          ['工序', m.processName || '-'],
                          ['生产', m.operatorName || '-'],
                          ['调机', m.setupPerson || m.submitter || '-'],
                          ['开工', formatTime(m.startTime)],
                        ].map(([k, v]) => (
                          <View key={k} style={{ display: 'flex', flexDirection: 'row' }}>
                            <Text style={{ fontSize: '11px', color: '#9CA3AF', width: '40px' }}>{k}</Text>
                            <Text style={{ fontSize: '11px', color: '#152033', flex: 1 }}>{v}</Text>
                          </View>
                        ))}
                      </View>
                      {qrcodes[m.machineNo] ? (
                        <Image src={qrcodes[m.machineNo]} style={{ width: '56px', height: '56px', flexShrink: 0 }} />
                      ) : (
                        <View style={{ width: '56px', height: '56px', backgroundColor: '#F0F3F7', borderRadius: '4px', flexShrink: 0 }} />
                      )}
                    </View>
                  </View>
                ))}
              </View>
            </View>
            <DialogFooter className="flex-row gap-2">
              <Button variant="outline" onClick={() => setLabelOpen(false)} style={{ flex: 1 }}>
                <Text>关闭</Text>
              </Button>
              <Button onClick={printLabels} style={{ flex: 1 }}>
                <Text>打印标签</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面（用于独立访问）
export default function WebDashboardPage() {
  return (
    <WebLayout>
      <WebDashboardContent />
    </WebLayout>
  )
}
