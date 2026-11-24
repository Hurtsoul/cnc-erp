import { WebLayout } from '@/web/layout'
import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { ArrowRight } from 'lucide-react-taro'

const STATUS_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  pending: { bg: '#FEF3C7', text: '#92400E', border: '#FCD34D' },
  confirmed: { bg: '#DBEAFE', text: '#1E40AF', border: '#93C5FD' },
  in_production: { bg: '#E8F0FF', text: '#2F6BFF', border: '#93C5FD' },
  quality_check: { bg: '#EDE9FE', text: '#6D28D9', border: '#C4B5FD' },
  ready_ship: { bg: '#FED7AA', text: '#9A3412', border: '#FDBA74' },
  shipped: { bg: '#D1FAE5', text: '#065F46', border: '#6EE7B7' },
  completed: { bg: '#E6F7F1', text: '#16A37B', border: '#6EE7B7' },
}

const LIFECYCLE_ORDER = ['pending', 'confirmed', 'in_production', 'quality_check', 'ready_ship', 'shipped', 'completed']
const LIFECYCLE_LABELS: Record<string, string> = {
  pending: '待接单', confirmed: '已确认', in_production: '生产中',
  quality_check: '质检中', ready_ship: '待出货', shipped: '已出货', completed: '已完成',
}

interface PipelineOrder {
  id: number
  order_no: string
  customer_name: string
  product_name?: string
  quantity: number
  priority: number
  status: string
  deadline?: string
  tracking_no?: string
}

interface PipelineData {
  pipeline: Record<string, PipelineOrder[]>
  stats: { status: string; label: string; step: number; count: number }[]
  total: number
}

export function WebPipelineContent() {
  const [data, setData] = useState<PipelineData | null>(null)
  const [loading, setLoading] = useState(true)

  // Advance dialog
  const [showAdvanceDialog, setShowAdvanceDialog] = useState(false)
  const [selectedOrder, setSelectedOrder] = useState<PipelineOrder | null>(null)
  const [targetStatus, setTargetStatus] = useState('')
  const [note, setNote] = useState('')

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  useLiveSync(['orders', 'order_processes', 'schedules'], () => fetchPipeline(), { silentRef })


  useDidShow(() => { fetchPipeline() })

  const fetchPipeline = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/workflow/pipeline', method: 'GET' })
      setData(res.data?.data || res.data)
    } catch (err) {
      console.error('[全流程] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const getNextStatuses = (currentStatus: string): { value: string; label: string }[] => {
    const map: Record<string, string[]> = {
      pending: ['confirmed', 'cancelled'],
      confirmed: ['in_production', 'cancelled'],
      in_production: ['quality_check'],
      quality_check: ['ready_ship', 'in_production'],
      ready_ship: ['shipped'],
      shipped: ['completed'],
      completed: [],
    }
    return (map[currentStatus] || []).map((s) => ({ value: s, label: LIFECYCLE_LABELS[s] || s }))
  }

  const handleAdvance = (order: PipelineOrder) => {
    const nexts = getNextStatuses(order.status)
    if (nexts.length === 0) {
      Taro.showToast({ title: '该订单已完成', icon: 'none' })
      return
    }
    setSelectedOrder(order)
    setTargetStatus(nexts[0].value)
    setNote('')
    setShowAdvanceDialog(true)
  }

  const confirmAdvance = async () => {
    if (!selectedOrder) return
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      await Network.request({
        url: `/api/workflow/${selectedOrder.id}/advance`,
        method: 'POST',
        data: { target_status: targetStatus, operator_id: userInfo?.id, note },
      })
      setShowAdvanceDialog(false)
      fetchPipeline()
      Taro.showToast({ title: '状态已更新', icon: 'success' })
    } catch (err: any) {
      const msg = err?.data?.msg || err?.message || '操作失败'
      Taro.showToast({ title: msg, icon: 'none' })
    }
  }

  const getPriorityLabel = (p: number) => ({ 1: '紧急', 2: '高', 3: '中', 4: '低' }[p] || '中')
  const getPriorityColor = (p: number) => ({ 1: '#EF4444', 2: '#F59E0B', 3: '#2F6BFF', 4: '#637089' }[p] || '#2F6BFF')

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Pipeline header bar */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '16px' }}>
                {data?.stats?.map((s) => (
                  <View key={s.status} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <View style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: STATUS_COLORS[s.status]?.text || '#637089' }} />
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{s.label}</Text>
                    <Text style={{ fontSize: '14px', fontWeight: 700, color: '#152033' }}>{s.count}</Text>
                  </View>
                ))}
              </View>
              <Button variant="outline" onClick={fetchPipeline} style={{ height: '32px' }}>
                <Text style={{ fontSize: '12px' }}>刷新</Text>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* Pipeline columns */}
        {loading ? (
          <View style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text></View>
        ) : (
          <ScrollView scrollX style={{ whiteSpace: 'nowrap' }}>
            <View style={{ display: 'flex', flexDirection: 'row', gap: '12px', paddingBottom: '8px', minWidth: '1200px' }}>
              {LIFECYCLE_ORDER.map((status) => {
                const orders = data?.pipeline?.[status] || []
                const colors = STATUS_COLORS[status]
                return (
                  <View key={status} style={{ flex: 1, minWidth: '170px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {/* Column header */}
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', backgroundColor: colors.bg, borderRadius: '8px', borderLeft: `3px solid ${colors.text}` }}>
                      <Text style={{ fontSize: '13px', fontWeight: 600, color: colors.text }}>{LIFECYCLE_LABELS[status]}</Text>
                      <Text style={{ fontSize: '12px', fontWeight: 700, color: colors.text }}>{orders.length}</Text>
                    </View>

                    {/* Orders in column */}
                    {orders.length === 0 ? (
                      <View style={{ padding: '16px', textAlign: 'center', backgroundColor: '#FAFBFC', borderRadius: '8px', border: '1px dashed #E6EAF2' }}>
                        <Text style={{ fontSize: '12px', color: '#637089' }}>暂无订单</Text>
                      </View>
                    ) : (
                      orders.slice(0, 10).map((order) => (
                        <View
                          key={order.id}
                          onClick={() => handleAdvance(order)}
                          style={{
                            padding: '10px 12px',
                            backgroundColor: '#FFFFFF',
                            borderRadius: '8px',
                            border: '1px solid #E6EAF2',
                            cursor: 'pointer',
                            boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                          }}
                        >
                          <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <Text style={{ fontSize: '12px', fontWeight: 600, color: '#2F6BFF' }}>{order.order_no}</Text>
                            <Badge variant="outline" style={{ borderColor: getPriorityColor(order.priority), padding: '0 4px' }}>
                              <Text style={{ fontSize: '10px', color: getPriorityColor(order.priority) }}>{getPriorityLabel(order.priority)}</Text>
                            </Badge>
                          </View>
                          <Text style={{ fontSize: '11px', color: '#637089', display: 'block' }} numberOfLines={1}>{order.customer_name}</Text>
                          <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', marginTop: '4px' }}>
                            <Text style={{ fontSize: '11px', color: '#637089' }}>数量: {order.quantity}</Text>
                            {order.deadline ? (
                              <Text style={{ fontSize: '10px', color: '#EF4444' }}>
                                交期: {new Date(order.deadline).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                      ))
                    )}
                    {orders.length > 10 ? (
                      <Text style={{ fontSize: '11px', color: '#637089', textAlign: 'center', padding: '4px' }}>
                        还有 {orders.length - 10} 个...
                      </Text>
                    ) : null}
                  </View>
                )
              })}
            </View>
          </ScrollView>
        )}
      </View>

      {/* Advance Status Dialog */}
      <Dialog open={showAdvanceDialog} onOpenChange={setShowAdvanceDialog}>
        <DialogContent style={{ maxWidth: '400px' }}>
          <DialogHeader>
            <DialogTitle>推进订单状态</DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 0' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
              <Text style={{ fontSize: '13px', color: '#637089' }}>订单</Text>
              <Text style={{ fontSize: '14px', fontWeight: 600, color: '#2F6BFF' }}>{selectedOrder?.order_no}</Text>
            </View>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
              <Text style={{ fontSize: '13px', color: '#637089' }}>当前</Text>
              <Badge style={{ backgroundColor: STATUS_COLORS[selectedOrder?.status || '']?.bg, borderColor: STATUS_COLORS[selectedOrder?.status || '']?.border }}>
                <Text style={{ fontSize: '12px', color: STATUS_COLORS[selectedOrder?.status || '']?.text }}>
                  {LIFECYCLE_LABELS[selectedOrder?.status || ''] || selectedOrder?.status}
                </Text>
              </Badge>
              <ArrowRight size={14} color="#637089" />
              <View style={{ display: 'flex', flexDirection: 'row', gap: '6px' }}>
                {getNextStatuses(selectedOrder?.status || '').map((ns) => (
                  <View
                    key={ns.value}
                    onClick={() => setTargetStatus(ns.value)}
                    style={{
                      padding: '4px 12px',
                      borderRadius: '6px',
                      backgroundColor: targetStatus === ns.value ? '#2F6BFF' : '#F0F3F7',
                      cursor: 'pointer',
                    }}
                  >
                    <Text style={{ fontSize: '12px', color: targetStatus === ns.value ? '#FFFFFF' : '#152033' }}>{ns.label}</Text>
                  </View>
                ))}
              </View>
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>备注（可选）</Text>
              <View style={{ backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '8px 12px', border: '1px solid #E6EAF2' }}>
                <View className="w-full bg-transparent" style={{ width: '100%' }}>
                  <input
                    style={{ width: '100%', fontSize: '13px', border: 'none', outline: 'none', backgroundColor: 'transparent' }}
                    placeholder="如：客户确认交期，开始排产"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </View>
              </View>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAdvanceDialog(false)}><Text>取消</Text></Button>
            <Button onClick={confirmAdvance}><Text style={{ color: '#FFFFFF' }}>确认推进</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebPipelinePage() {
  return (
    <WebLayout>
      <WebPipelineContent />
    </WebLayout>
  )
}
