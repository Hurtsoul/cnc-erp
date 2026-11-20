import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Network } from '@/network'
import { ClipboardList, Users, Factory, TrendingUp, TriangleAlert, Truck, Clock, CalendarClock } from 'lucide-react-taro'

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

export default function WebDashboardPage() {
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
      const [statsRes, overviewRes, trendRes, warningRes, equipRes] = await Promise.allSettled([
        Network.request({ url: `/api/statistics/report?date=${currentDate}`, method: 'GET' }),
        Network.request({ url: '/api/orders/overview', method: 'GET' }),
        Network.request({ url: '/api/statistics/trend?days=7', method: 'GET' }),
        Network.request({ url: '/api/orders/delivery-warning?days=7', method: 'GET' }),
        Network.request({ url: '/api/reports/equipment', method: 'POST', data: { date: currentDate, machineId: '' } }),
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

  const metricCards = [
    {
      title: '在产订单',
      value: stats.inProductionOrders,
      icon: ClipboardList,
      color: '#2F6BFF',
      bgColor: '#E8F0FF',
      onClick: () => Taro.redirectTo({ url: '/pages/web-orders/index?status=in_progress' }),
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
    { label: '生产中', count: orderOverview.in_progress, color: '#2F6BFF', status: 'in_progress' },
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
    <WebLayout title="数据看板">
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
                <Text style={{ fontSize: '12px', color: '#637089' }}>7天内到期</Text>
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
                            {w.daysLeft <= 0 ? '今日' : `${w.daysLeft}天`}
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
    </WebLayout>
  )
}
