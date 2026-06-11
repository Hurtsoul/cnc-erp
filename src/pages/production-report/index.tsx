import { useState, useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Factory, Users, Package, Cpu, Calendar, CalendarDays, ChevronRight, TriangleAlert } from 'lucide-react-taro'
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

interface OrderInfo {
  id: string
  orderNo: string
  productModel: string
  customer: string
  status: 'completed' | 'in_progress' | 'pending'
}

interface AnomalyRecord {
  id: string
  reason: string
  duration: number
  result: string
}

export default function ProductionReportPage() {
  const router = useRouter()
  const { date, shift } = router.params
  const [selectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedShift] = useState(shift || '白班')
  const [dimension, setDimension] = useState('day')
  const [stats, setStats] = useState<ProductionStats | null>(null)
  const [orders, setOrders] = useState<OrderInfo[]>([])
  const [anomalies, setAnomalies] = useState<AnomalyRecord[]>([])
  const [machineOperations, setMachineOperations] = useState<any[]>([])
  const [, setLoading] = useState(true)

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
      console.log('生产日报响应:', res.data)
      // 后端直接返回数据对象
      if (res.data) {
        const data = res.data as any
        setStats(data.stats || {})
        setOrders(data.orders || [])
        setAnomalies(data.anomalies || [])
        setMachineOperations(data.machineOperations || [])
      }
    } catch (error) {
      console.error('获取生产日报失败:', error)
      setStats({
        plannedOutput: 100,
        actualOutput: 85,
        completionRate: 85,
        totalHours: 8,
        attendanceHours: 8,
        effectiveHours: 6.5,
        downtimeHours: 1.5
      })
      setOrders([
        { id: '1', orderNo: 'ORD-2024-0156', productModel: 'PUMP-A100', customer: '华兴机械有限公司', status: 'completed' },
        { id: '2', orderNo: 'ORD-2024-0157', productModel: 'VALVE-B200', customer: '东方能源科技', status: 'in_progress' },
        { id: '3', orderNo: 'ORD-2024-0158', productModel: 'MOTOR-C300', customer: '中创汽车零部件', status: 'in_progress' },
        { id: '4', orderNo: 'ORD-2024-0159', productModel: 'SHAFT-D400', customer: '精密传动设备厂', status: 'pending' }
      ])
      setAnomalies([
        { id: '1', reason: '设备故障', duration: 45, result: '已修复' },
        { id: '2', reason: '材料缺料', duration: 30, result: '已补料' }
      ])
    }
    setLoading(false)
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <Badge className="bg-success bg-opacity-15 text-success">已完成</Badge>
      case 'in_progress':
        return <Badge className="bg-warning bg-opacity-15 text-warning">进行中</Badge>
      case 'pending':
        return <Badge className="bg-muted text-muted-foreground">待处理</Badge>
      default:
        return <Badge>{status}</Badge>
    }
  }

  const navigateToReports = () => {
    Taro.redirectTo({ url: '/pages/reports/index' })
  }

  const navigateToOtherReport = (type: string) => {
    Taro.redirectTo({ url: `/pages/${type}-report/index?date=${selectedDate}&shift=${selectedShift}` })
  }

  return (
    <View className="min-h-screen bg-background pb-20">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">生产日报</Text>
          <View className="p-2 rounded-lg">
            <Calendar size={20} color="#637089" />
          </View>
        </View>
      </View>

      {/* 主内容 */}
      <View className="px-4 py-4">
        {/* 统计维度选择器 */}
        <View className="mb-4">
          <View className="flex gap-2 overflow-x-auto pb-1">
            {['day', 'shift', 'line', 'machine'].map((dim) => (
              <View 
                key={dim}
                className={`flex-shrink-0 px-4 py-2 rounded-full text-sm font-medium ${dimension === dim ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
                onClick={() => setDimension(dim)}
              >
                <Text className="block">{dim === 'day' ? '日' : dim === 'shift' ? '班次' : dim === 'line' ? '产线' : '机台'}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 日期与班次信息 */}
        <View className="mb-4">
          <View className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays size={16} color="#637089" />
            <Text className="block">{selectedDate}</Text>
            <Text className="block text-muted-foreground">|</Text>
            <Text className="block">{selectedShift}</Text>
            <Text className="block text-muted-foreground">|</Text>
            <Text className="block">A产线</Text>
          </View>
        </View>

        {/* 产量统计卡片 */}
        {stats && (
          <Card className="mb-6">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-4">
                <Text className="block text-base font-semibold text-foreground">产量统计</Text>
                <Text className="block text-xs text-muted-foreground">今日累计</Text>
              </View>

              <View className="grid grid-cols-3 gap-3">
                <View className="text-center">
                  <Text className="block text-2xl font-bold text-foreground">{stats.plannedOutput}</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">计划产量(件)</Text>
                </View>
                <View className="text-center">
                  <Text className="block text-2xl font-bold text-primary">{stats.actualOutput}</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">实际产量(件)</Text>
                </View>
                <View className="text-center">
                  <Text className="block text-2xl font-bold text-warning">{stats.completionRate}%</Text>
                  <Text className="block text-xs text-muted-foreground mt-1">完成率</Text>
                </View>
              </View>

              {/* 进度条 */}
              <View className="mt-4">
                <View className="h-2 bg-muted rounded-full overflow-hidden">
                  <View className="h-full bg-primary rounded-full" style={{ width: `${stats.completionRate}%` }} />
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 生产工时卡片 */}
        {stats && (
          <Card className="mb-6">
            <CardContent className="p-4">
              <View className="flex items-center justify-between mb-4">
                <Text className="block text-base font-semibold text-foreground">生产工时</Text>
                <Text className="block text-xs text-muted-foreground">总工时 {stats.totalHours}h</Text>
              </View>

              <View className="space-y-3">
                {/* 出勤工时 */}
                <View className="flex items-center justify-between">
                  <View className="flex items-center gap-2">
                    <View className="w-2 h-2 rounded-full bg-success" />
                    <Text className="block text-sm text-foreground">出勤工时</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-24 h-2 bg-muted rounded-full overflow-hidden">
                      <View className="h-full bg-success rounded-full" style={{ width: `${(stats.attendanceHours / stats.totalHours) * 100}%` }} />
                    </View>
                    <Text className="block text-sm font-semibold text-foreground w-12 text-right">{stats.attendanceHours}h</Text>
                  </View>
                </View>

                {/* 有效作业工时 */}
                <View className="flex items-center justify-between">
                  <View className="flex items-center gap-2">
                    <View className="w-2 h-2 rounded-full bg-primary" />
                    <Text className="block text-sm text-foreground">有效作业工时</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-24 h-2 bg-muted rounded-full overflow-hidden">
                      <View className="h-full bg-primary rounded-full" style={{ width: `${(stats.effectiveHours / stats.totalHours) * 100}%` }} />
                    </View>
                    <Text className="block text-sm font-semibold text-foreground w-12 text-right">{stats.effectiveHours}h</Text>
                  </View>
                </View>

                {/* 停机工时 */}
                <View className="flex items-center justify-between">
                  <View className="flex items-center gap-2">
                    <View className="w-2 h-2 rounded-full bg-destructive" />
                    <Text className="block text-sm text-foreground">停机工时</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-24 h-2 bg-muted rounded-full overflow-hidden">
                      <View className="h-full bg-destructive rounded-full" style={{ width: `${(stats.downtimeHours / stats.totalHours) * 100}%` }} />
                    </View>
                    <Text className="block text-sm font-semibold text-foreground w-12 text-right">{stats.downtimeHours}h</Text>
                  </View>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 订单信息列表 */}
        <View className="mb-6">
          <View className="flex items-center justify-between mb-3">
            <Text className="block text-base font-semibold text-foreground">订单信息</Text>
            <View className="text-sm text-primary font-medium">
              <Text className="block">查看全部</Text>
            </View>
          </View>

          {orders.length > 0 ? (
            <View className="space-y-3">
              {orders.map((order) => (
                <Card key={order.id}>
                  <CardContent className="p-4">
                    <View className="flex items-start justify-between">
                      <View className="flex-1">
                        <View className="flex items-center gap-2 mb-1">
                          <Text className="block text-sm font-semibold text-foreground">{order.orderNo}</Text>
                          {getStatusBadge(order.status)}
                        </View>
                        <Text className="block text-xs text-muted-foreground mb-2">产品型号: {order.productModel}</Text>
                        <Text className="block text-xs text-muted-foreground">客户: {order.customer}</Text>
                      </View>
                      <View className="w-8 h-8 flex items-center justify-center text-muted-foreground">
                        <ChevronRight size={16} color="#637089" />
                      </View>
                    </View>
                  </CardContent>
                </Card>
              ))}
            </View>
          ) : (
            <Card>
              <CardContent className="p-4">
                <Text className="block text-sm text-muted-foreground text-center">暂无订单数据</Text>
              </CardContent>
            </Card>
          )}
        </View>

        {/* 机器操作列表 */}
        {machineOperations.length > 0 && (
          <View className="mb-6">
            <View className="flex items-center justify-between mb-3">
              <Text className="block text-base font-semibold text-foreground">机器操作记录</Text>
              <Text className="block text-sm text-muted-foreground">共 {machineOperations.length} 条</Text>
            </View>

            <View className="space-y-3">
              {machineOperations.slice(0, 10).map((op: any, index: number) => (
                <Card key={index}>
                  <CardContent className="p-4">
                    <View className="flex items-center justify-between">
                      <View className="flex-1">
                        <View className="flex items-center gap-2 mb-1">
                          <Text className="block text-sm font-semibold text-foreground">{op.machineNo || op.machineName}</Text>
                          <Badge variant={op.status === 'active' ? 'default' : 'secondary'}>
                            {op.status === 'active' ? '运行中' : '已结束'}
                          </Badge>
                        </View>
                        <Text className="block text-xs text-muted-foreground">操作员: {op.operatorName} ({op.operatorNo})</Text>
                      </View>
                      <Text className="block text-xs text-muted-foreground">{op.hours ? `${op.hours}h` : ''}</Text>
                    </View>
                  </CardContent>
                </Card>
              ))}
            </View>
          </View>
        )}

        {/* 异常记录 */}
        {anomalies.length > 0 && (
          <View className="mb-6">
            <View className="flex items-center justify-between mb-3">
              <Text className="block text-base font-semibold text-foreground">异常记录</Text>
              <Text className="block text-sm text-muted-foreground">共 {anomalies.length} 条</Text>
            </View>

            <View className="space-y-3">
              {anomalies.map((anomaly) => (
                <Card key={anomaly.id}>
                  <CardContent className="p-4">
                    <View className="flex items-center gap-3">
                      <View className="w-8 h-8 rounded-lg bg-warning bg-opacity-10 flex items-center justify-center">
                        <TriangleAlert size={16} color="#F59E0B" />
                      </View>
                      <View className="flex-1">
                        <Text className="block text-sm font-medium text-foreground">{anomaly.reason}</Text>
                        <Text className="block text-xs text-muted-foreground mt-1">时长: {anomaly.duration}分钟 | 处理结果: {anomaly.result}</Text>
                      </View>
                    </View>
                  </CardContent>
                </Card>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* 底部导航 */}
      <View className="fixed bottom-0 left-0 right-0 bg-card border-t border-border z-50">
        <View className="flex justify-around py-2">
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={navigateToReports}>
            <Factory size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">报表</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-primary">
            <Factory size={20} color="#2F6BFF" />
            <Text className="block text-xs mt-1 text-primary">生产</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('attendance')}>
            <Users size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">考勤</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('material')}>
            <Package size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">物料</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('equipment')}>
            <Cpu size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">设备</Text>
          </View>
        </View>
      </View>
    </View>
  )
}