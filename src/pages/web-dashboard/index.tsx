import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Network } from '@/network'
import { ClipboardList, Users, Factory, TrendingUp } from 'lucide-react-taro'

interface DashboardStats {
  inProductionOrders: number
  todayOutput: number
  attendanceCount: number
  machineUtilization: number
}

interface OrderOverview {
  total: number
  pending: number
  in_progress: number
  completed: number
  overdue: number
}

export default function WebDashboardPage() {
  const [stats, setStats] = useState<DashboardStats>({
    inProductionOrders: 0,
    todayOutput: 0,
    attendanceCount: 0,
    machineUtilization: 0,
  })
  const [orderOverview, setOrderOverview] = useState<OrderOverview>({
    total: 0,
    pending: 0,
    in_progress: 0,
    completed: 0,
    overdue: 0,
  })
  const [loading, setLoading] = useState(true)
  const [currentDate] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })

  useDidShow(() => {
    fetchData()
  })

  const fetchData = async () => {
    setLoading(true)
    try {
      const [statsRes, overviewRes] = await Promise.allSettled([
        Network.request({ url: `/api/statistics/report?date=${currentDate}`, method: 'GET' }),
        Network.request({ url: '/api/orders/overview', method: 'GET' }),
      ])

      if (statsRes.status === 'fulfilled' && statsRes.value?.data?.data) {
        const d = statsRes.value.data.data
        setStats({
          inProductionOrders: d.inProductionOrders || d.in_progress_orders || 0,
          todayOutput: d.todayOutput || d.total_output || 0,
          attendanceCount: d.attendanceCount || d.attendance_count || 0,
          machineUtilization: d.machineUtilization || d.machine_utilization || 0,
        })
      }

      if (overviewRes.status === 'fulfilled' && overviewRes.value?.data?.data) {
        const d = overviewRes.value.data.data
        setOrderOverview({
          total: d.total || 0,
          pending: d.pending || 0,
          in_progress: d.in_progress || 0,
          completed: d.completed || 0,
          overdue: d.overdue || 0,
        })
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
      title: '设备利用率',
      value: `${stats.machineUtilization}%`,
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

  return (
    <WebLayout title="数据看板">
      <View style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {/* Metric cards */}
        <View
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '16px',
          }}
        >
          {metricCards.map((card) => (
            <Card
              key={card.title}
              style={{ cursor: 'pointer', transition: 'box-shadow 0.15s' }}
              onClick={card.onClick}
            >
              <CardContent style={{ padding: '20px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <Text style={{ fontSize: '13px', color: '#637089', fontWeight: 500 }}>{card.title}</Text>
                  <View
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: card.bgColor,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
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

        {/* Order overview */}
        <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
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
                        <View
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            backgroundColor: item.color,
                            borderRadius: '4px',
                            transition: 'width 0.3s',
                          }}
                        />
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
                  总订单数：
                  <Text style={{ fontWeight: 600, color: '#152033' }}>{loading ? '--' : orderOverview.total}</Text>
                </Text>
              </View>
            </CardContent>
          </Card>

          {/* Quick actions */}
          <Card>
            <CardContent style={{ padding: '20px' }}>
              <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', marginBottom: '16px', display: 'block' }}>
                快捷操作
              </Text>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {[
                  { label: '新建订单', desc: '创建新的生产订单', path: '/pages/web-orders/index' },
                  { label: '查看排程', desc: '管理生产排程计划', path: '/pages/web-schedule/index' },
                  { label: '工序管理', desc: '查看和管理工序进度', path: '/pages/web-process/index' },
                  { label: '生产报表', desc: '查看生产统计数据', path: '/pages/web-reports/index' },
                ].map((action) => (
                  <View
                    key={action.label}
                    onClick={() => Taro.redirectTo({ url: action.path })}
                    style={{
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px',
                      borderRadius: '8px',
                      backgroundColor: '#F6F8FB',
                      cursor: 'pointer',
                      transition: 'background-color 0.15s',
                    }}
                  >
                    <View>
                      <Text style={{ fontSize: '14px', fontWeight: 500, color: '#152033', display: 'block' }}>
                        {action.label}
                      </Text>
                      <Text style={{ fontSize: '12px', color: '#637089' }}>{action.desc}</Text>
                    </View>
                    <Text style={{ fontSize: '13px', color: '#2F6BFF' }}>前往 →</Text>
                  </View>
                ))}
              </View>
            </CardContent>
          </Card>
        </View>
      </View>
    </WebLayout>
  )
}
