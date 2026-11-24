import { useState } from 'react'
import Taro, { useDidShow } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Network } from '@/network'
import { Search, Package, ArrowRight, CircleCheck, Circle, Clock } from 'lucide-react-taro'

const LIFECYCLE_LABELS: Record<string, string> = {
  pending: '待接单', confirmed: '已确认', in_production: '生产中',
  quality_check: '质检中', ready_ship: '待出货', shipped: '已出货', completed: '已完成',
}
const LIFECYCLE_ORDER = ['pending', 'confirmed', 'in_production', 'quality_check', 'ready_ship', 'shipped', 'completed']

interface TrackingResult {
  order: Record<string, any>
  processes: Record<string, any>[]
  statusLogs: Record<string, any>[]
  currentStatus: string
  currentStep: number
}

export default function WebTrackingPage() {
  const [trackingNo, setTrackingNo] = useState('')
  const [result, setResult] = useState<TrackingResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [candidates, setCandidates] = useState<Record<string, any>[]>([])
  const [parts, setParts] = useState<Record<string, any>[]>([])

  // 进入页面即加载最近订单，避免只有一个空搜索框
  const loadCandidates = async () => {
    try {
      const res = await Network.request({ url: '/api/orders?limit=8' })
      const raw = res.data?.data ?? []
      const rows: Record<string, any>[] = Array.isArray(raw) ? raw : (raw?.list || raw?.orders || [])
      setCandidates(rows)
    } catch (err) { console.error('[物料跟踪] 候选订单加载失败:', err) }
  }

  useDidShow(() => {
    void loadCandidates()
  })

  const handleSearch = async (code?: string) => {
    const keyword = (typeof code === 'string' && code ? code : trackingNo).trim()
    if (!keyword) {
      Taro.showToast({ title: '请输入跟踪码或订单号', icon: 'none' })
      return
    }
    if (keyword !== trackingNo) setTrackingNo(keyword)
    setLoading(true)
    setError('')
    setResult(null)
    setParts([])
    try {
      const res = await Network.request({ url: `/api/workflow/track/${encodeURIComponent(keyword)}`, method: 'GET' })
      if (res.data?.code === 200 && res.data?.data) {
        setResult(res.data.data)
        const orderId = res.data.data?.order?.id
        if (orderId) {
          Network.request({ url: `/api/order-items?order_id=${orderId}`, method: 'GET' })
            .then((itemsRes) => {
              const list = itemsRes.data?.data || itemsRes.data || []
              setParts(Array.isArray(list) ? list : [])
            })
            .catch(() => setParts([]))
        } else {
          setParts([])
        }
      } else {
        setError(res.data?.msg || '跟踪码不存在')
      }
    } catch (err: any) {
      setError(err?.data?.msg || '查询失败，请检查跟踪码')
    } finally {
      setLoading(false)
    }
  }

  return (
    <WebLayout title="物料跟踪">
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Search bar */}
        <Card>
          <CardContent style={{ padding: '20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <Package size={20} color="#2F6BFF" />
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 12px', border: '1px solid #E6EAF2', flex: 1, maxWidth: '400px' }}>
                <Search size={16} color="#637089" />
                <Input
                  className="w-full bg-transparent border-none"
                  style={{ width: '100%', fontSize: '14px' }}
                  placeholder="输入跟踪码或订单号（如 PO-20261120-001）"
                  value={trackingNo}
                  onInput={(e) => setTrackingNo(e.detail.value)}
                  onConfirm={() => handleSearch()}
                />
              </View>
              <Button onClick={() => handleSearch()} style={{ height: '36px' }}>
                <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>查询</Text>
              </Button>
            </View>
            {candidates.length > 0 ? (
              <View style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <Text style={{ fontSize: '12px', color: '#637089' }}>最近订单（点击直接查询进度）</Text>
                <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '8px' }}>
                  {candidates.map((c) => (
                    <Button
                      key={String(c.id || c.order_no)}
                      variant="outline"
                      onClick={() => handleSearch(String(c.order_no || ''))}
                      style={{ height: '32px' }}
                    >
                      <Text style={{ fontSize: '12px' }}>{c.order_no}</Text>
                    </Button>
                  ))}
                </View>
              </View>
            ) : null}
          </CardContent>
        </Card>

        {/* Error */}
        {error ? (
          <Card><CardContent style={{ padding: '24px', textAlign: 'center' }}><Text style={{ fontSize: '14px', color: '#EF4444' }}>{error}</Text></CardContent></Card>
        ) : null}

        {/* Loading */}
        {loading ? (
          <Card><CardContent style={{ padding: '24px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>查询中...</Text></CardContent></Card>
        ) : null}

        {/* Result */}
        {result ? (
          <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Order info */}
            <Card>
              <CardContent style={{ padding: '20px' }}>
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '12px' }}>
                  订单信息
                </Text>
                <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                  {[
                    { label: '订单号', value: result.order.order_no },
                    { label: '客户', value: result.order.customer_name },
                    { label: '产品', value: result.order.product_name || '-' },
                    { label: '数量', value: String(result.order.quantity) },
                    { label: '跟踪码', value: result.order.tracking_no },
                    { label: '当前状态', value: result.currentStatus },
                    { label: '物料状态', value: result.order.material_status || '-' },
                    { label: '交期', value: result.order.deadline ? new Date(result.order.deadline).toLocaleDateString('zh-CN') : '-' },
                  ].map((item) => (
                    <View key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{item.label}</Text>
                      <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>{item.value}</Text>
                    </View>
                  ))}
                </View>
              </CardContent>
            </Card>

            {/* 零件工艺要求：材料/颜色/后处理/粗糙度/雕刻/检验 */}
            {parts.length > 0 && (
              <Card>
                <CardContent style={{ padding: '20px' }}>
                  <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '12px' }}>
                    零件工艺要求
                  </Text>
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {parts.map((part) => (
                      <View key={String(part.id)} style={{ border: '1px solid #E6EAF2', borderRadius: '8px', padding: '10px 12px' }}>
                        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <Badge>
                            <Text style={{ fontSize: '11px', color: '#FFFFFF' }}>{part.item_no || '-'}</Text>
                          </Badge>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>{part.drawing_no || ''}</Text>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>数量 {part.quantity}</Text>
                        </View>
                        <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '6px' }}>
                          {[
                            { label: '材料', value: [part.material, part.material_color].filter(Boolean).join(' ') },
                            { label: '后处理', value: part.surface_treatment },
                            { label: '粗糙度', value: part.roughness },
                            { label: '雕刻', value: part.engraving_requirement },
                            { label: '检验', value: part.remark_requirement },
                          ].map((field) => (
                            <View
                              key={field.label}
                              style={{
                                padding: '2px 8px',
                                borderRadius: '10px',
                                backgroundColor: field.value ? '#F0F5FF' : '#FFF7ED',
                                border: `1px solid ${field.value ? '#D9E6FF' : '#FDE7C7'}`,
                              }}
                            >
                              <Text style={{ fontSize: '11px', color: field.value ? '#2F6BFF' : '#B45309' }}>
                                {field.label}：{field.value || '未注明'}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ))}
                  </View>
                </CardContent>
              </Card>
            )}

            {/* Lifecycle progress */}
            <Card>
              <CardContent style={{ padding: '20px' }}>
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '16px' }}>
                  全流程进度
                </Text>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0px' }}>
                  {LIFECYCLE_ORDER.map((status, idx) => {
                    const stepIdx = LIFECYCLE_ORDER.indexOf(result.order.status)
                    const isCompleted = idx <= stepIdx
                    const isCurrent = status === result.order.status
                    return (
                      <View key={status} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', flex: 1 }}>
                          <View style={{
                            width: '28px', height: '28px', borderRadius: '50%',
                            backgroundColor: isCompleted ? '#2F6BFF' : '#F0F3F7',
                            border: isCurrent ? '3px solid #2F6BFF' : '2px solid transparent',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}
                          >
                            {isCompleted ? (
                              <CircleCheck size={14} color="#FFFFFF" />
                            ) : (
                              <Circle size={14} color="#637089" />
                            )}
                          </View>
                          <Text style={{ fontSize: '10px', color: isCompleted ? '#2F6BFF' : '#637089', fontWeight: isCurrent ? 700 : 400, textAlign: 'center' }}>
                            {LIFECYCLE_LABELS[status]}
                          </Text>
                        </View>
                        {idx < LIFECYCLE_ORDER.length - 1 ? (
                          <View style={{
                            flex: 0.5, height: '2px',
                            backgroundColor: idx < stepIdx ? '#2F6BFF' : '#E6EAF2',
                            marginBottom: '18px',
                          }}
                          />
                        ) : null}
                      </View>
                    )
                  })}
                </View>
              </CardContent>
            </Card>

            {/* Status change logs */}
            {result.statusLogs.length > 0 ? (
              <Card>
                <CardContent style={{ padding: '20px' }}>
                  <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '12px' }}>
                    状态变更记录
                  </Text>
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {result.statusLogs.map((log, idx) => (
                      <View key={idx} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', padding: '8px 12px', backgroundColor: '#F6F8FB', borderRadius: '6px' }}>
                        <Clock size={12} color="#637089" />
                        <Text style={{ fontSize: '12px', color: '#637089' }}>
                          {new Date(log.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </Text>
                        <Badge variant="outline"><Text style={{ fontSize: '11px', color: '#637089' }}>{log.from_label}</Text></Badge>
                        <ArrowRight size={12} color="#2F6BFF" />
                        <Badge style={{ backgroundColor: '#E8F0FF' }}><Text style={{ fontSize: '11px', color: '#2F6BFF' }}>{log.to_label}</Text></Badge>
                        {log.note ? <Text style={{ fontSize: '11px', color: '#637089', marginLeft: '8px' }}>{log.note}</Text> : null}
                      </View>
                    ))}
                  </View>
                </CardContent>
              </Card>
            ) : null}

            {/* Process list */}
            {result.processes.length > 0 ? (
              <Card>
                <CardContent style={{ padding: '20px' }}>
                  <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', display: 'block', marginBottom: '12px' }}>
                    工序进度
                  </Text>
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {result.processes.map((proc, idx) => (
                      <View key={idx} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px', padding: '8px 12px', backgroundColor: '#F6F8FB', borderRadius: '6px' }}>
                        <Text style={{ fontSize: '12px', color: '#637089', width: '20px' }}>#{idx + 1}</Text>
                        <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033', flex: 1 }}>{proc.process_name}</Text>
                        <Text style={{ fontSize: '12px', color: '#637089' }}>
                          产出: {proc.output_quantity || 0}/{proc.planned_quantity || 0}
                        </Text>
                        <Badge variant="outline" style={{ borderColor: proc.status === 'completed' ? '#16A37B' : proc.status === 'in_progress' ? '#2F6BFF' : '#F59E0B' }}>
                          <Text style={{ fontSize: '11px', color: proc.status === 'completed' ? '#16A37B' : proc.status === 'in_progress' ? '#2F6BFF' : '#F59E0B' }}>
                            {proc.status === 'completed' ? '已完成' : proc.status === 'in_progress' ? '进行中' : '待处理'}
                          </Text>
                        </Badge>
                      </View>
                    ))}
                  </View>
                </CardContent>
              </Card>
            ) : null}
          </View>
        ) : null}
      </View>
    </WebLayout>
  )
}
