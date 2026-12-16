import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { Play, Pause, CircleX, History, ArrowRight } from 'lucide-react-taro'

// 状态定义
const STATUS_CONFIG: Record<string, { label: string; color: string; icon: string }> = {
  pending: { label: '待排产', color: '#F59E0B', icon: '📋' },
  producing: { label: '生产中', color: '#3B82F6', icon: '🏭' },
  to_outsource: { label: '待外发', color: '#8B5CF6', icon: '📦' },
  partial_stock: { label: '部分入库', color: '#0EA5E9', icon: '📥' },
  outsourced: { label: '外发中', color: '#A855F7', icon: '🚚' },
  to_pack: { label: '待包装', color: '#F97316', icon: '📦' },
  shipped: { label: '已发货', color: '#16A37B', icon: '✅' },
  invoiced: { label: '已开票', color: '#0EA5E9', icon: '🧾' },
  paid: { label: '已回款', color: '#16A37B', icon: '💰' },
  paused: { label: '暂停', color: '#637089', icon: '⏸️' },
  cancelled: { label: '已取消', color: '#EF4444', icon: '❌' },
}

interface StatusLog {
  id: number
  order_id: number
  from_status: string
  to_status: string
  operator: string
  note?: string
  created_at: string
}

interface OrderStatusManagerProps {
  orderId: number
  orderNo: string
  currentStatus: string
  onStatusChange?: () => void
}

export function OrderStatusManager({ orderId, orderNo, currentStatus, onStatusChange }: OrderStatusManagerProps) {
  const [showLogDialog, setShowLogDialog] = useState(false)
  const [showPauseDialog, setShowPauseDialog] = useState(false)
  const [showCancelDialog, setShowCancelDialog] = useState(false)
  const [statusLogs, setStatusLogs] = useState<StatusLog[]>([])
  const [pauseNote, setPauseNote] = useState('')
  const [cancelNote, setCancelNote] = useState('')
  const [loading, setLoading] = useState(false)

  const statusInfo = STATUS_CONFIG[currentStatus] || { label: currentStatus, color: '#637089', icon: '📋' }

  // 加载状态日志
  const loadStatusLogs = async () => {
    try {
      const res = await Network.request({
        url: `/api/order-status/${orderId}/logs`,
        method: 'GET',
      })
      if (res.data?.code === 200) {
        setStatusLogs(res.data.data || [])
      }
    } catch (error) {
      console.error('加载状态日志失败:', error)
    }
  }

  // 推进状态
  const handleAdvance = async () => {
    if (loading) return
    setLoading(true)
    try {
      const res = await Network.request({
        url: `/api/order-status/${orderId}/advance`,
        method: 'POST',
        data: {
          operator: '当前用户', // TODO: 从登录状态获取
          note: '状态推进',
        },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '状态已推进', icon: 'success' })
        onStatusChange?.()
      } else {
        Taro.showToast({ title: res.data?.msg || '操作失败', icon: 'none' })
      }
    } catch (error) {
      console.error('推进状态失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 暂停订单
  const handlePause = async () => {
    if (loading) return
    setLoading(true)
    try {
      const res = await Network.request({
        url: `/api/order-status/${orderId}/pause`,
        method: 'POST',
        data: {
          operator: '当前用户',
          note: pauseNote,
        },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '订单已暂停', icon: 'success' })
        setShowPauseDialog(false)
        setPauseNote('')
        onStatusChange?.()
      } else {
        Taro.showToast({ title: res.data?.msg || '操作失败', icon: 'none' })
      }
    } catch (error) {
      console.error('暂停订单失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 取消订单
  const handleCancel = async () => {
    if (loading) return
    if (!cancelNote.trim()) {
      Taro.showToast({ title: '请填写取消原因', icon: 'none' })
      return
    }
    setLoading(true)
    try {
      const res = await Network.request({
        url: `/api/order-status/${orderId}/cancel`,
        method: 'POST',
        data: {
          operator: '当前用户',
          note: cancelNote,
        },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '订单已取消', icon: 'success' })
        setShowCancelDialog(false)
        setCancelNote('')
        onStatusChange?.()
      } else {
        Taro.showToast({ title: res.data?.msg || '操作失败', icon: 'none' })
      }
    } catch (error) {
      console.error('取消订单失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 打开日志对话框
  const handleOpenLog = async () => {
    setShowLogDialog(true)
    await loadStatusLogs()
  }

  // 判断是否可以推进
  const canAdvance = currentStatus !== 'cancelled' && currentStatus !== 'paid'
  const canPause = currentStatus !== 'cancelled' && currentStatus !== 'paused' && currentStatus !== 'paid'
  const canCancel = currentStatus !== 'cancelled' && currentStatus !== 'paid'

  return (
    <View className="inline-flex items-center gap-2">
      {/* 当前状态 */}
      <Badge
        style={{ backgroundColor: statusInfo.color }}
        className="text-white px-3 py-1"
      >
        <Text>{statusInfo.icon} {statusInfo.label}</Text>
      </Badge>

      {/* 操作按钮 */}
      <View className="flex items-center gap-1">
        {canAdvance && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleAdvance}
            disabled={loading}
            className="h-7 px-2"
          >
            <Play size={14} color="#16A37B" />
            <Text className="ml-1 text-xs">推进</Text>
          </Button>
        )}

        {canPause && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowPauseDialog(true)}
            disabled={loading}
            className="h-7 px-2"
          >
            <Pause size={14} color="#F59E0B" />
          </Button>
        )}

        {canCancel && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowCancelDialog(true)}
            disabled={loading}
            className="h-7 px-2"
          >
            <CircleX size={14} color="#EF4444" />
          </Button>
        )}

        <Button
          size="sm"
          variant="outline"
          onClick={handleOpenLog}
          className="h-7 px-2"
        >
          <History size={14} color="#2F6BFF" />
        </Button>
      </View>

      {/* 暂停对话框 */}
      <Dialog open={showPauseDialog} onOpenChange={setShowPauseDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>暂停订单</DialogTitle>
          </DialogHeader>
          <View className="py-4">
            <Text className="block text-sm text-gray-600 mb-2">
              订单号: {orderNo}
            </Text>
            <Text className="block text-sm text-gray-600 mb-2">
              暂停原因（可选）
            </Text>
            <textarea
              value={pauseNote}
              onChange={(e) => setPauseNote(e.target.value)}
              placeholder="请输入暂停原因..."
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              rows={3}
            />
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPauseDialog(false)}>
              取消
            </Button>
            <Button onClick={handlePause} disabled={loading}>
              确认暂停
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 取消对话框 */}
      <Dialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>取消订单</DialogTitle>
          </DialogHeader>
          <View className="py-4">
            <Text className="block text-sm text-gray-600 mb-2">
              订单号: {orderNo}
            </Text>
            <Text className="block text-sm text-red-600 mb-2">
              ⚠️ 取消后不可恢复，请填写取消原因
            </Text>
            <textarea
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
              placeholder="请输入取消原因（必填）..."
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              rows={3}
            />
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCancelDialog(false)}>
              返回
            </Button>
            <Button variant="destructive" onClick={handleCancel} disabled={loading}>
              确认取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 状态日志对话框 */}
      <Dialog open={showLogDialog} onOpenChange={setShowLogDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>状态流转日志</DialogTitle>
          </DialogHeader>
          <View className="py-4 max-h-96 overflow-y-auto">
            {statusLogs.length === 0 ? (
              <Text className="text-center text-gray-500 py-8">暂无状态变更记录</Text>
            ) : (
              <View className="space-y-3">
                {statusLogs.map((log) => {
                  const fromInfo = STATUS_CONFIG[log.from_status] || { label: log.from_status, icon: '📋' }
                  const toInfo = STATUS_CONFIG[log.to_status] || { label: log.to_status, icon: '📋' }
                  return (
                    <View
                      key={log.id}
                      className="p-3 bg-gray-50 rounded-lg border border-gray-200"
                    >
                      <View className="flex items-center justify-between mb-2">
                        <View className="flex items-center gap-2">
                          <Text className="text-sm font-medium">{fromInfo.icon} {fromInfo.label}</Text>
                          <ArrowRight size={14} color="#637089" />
                          <Text className="text-sm font-medium">{toInfo.icon} {toInfo.label}</Text>
                        </View>
                        <Text className="text-xs text-gray-500">
                          {new Date(log.created_at).toLocaleString('zh-CN')}
                        </Text>
                      </View>
                      <View className="flex items-center justify-between text-xs text-gray-600">
                        <Text>操作人: {log.operator}</Text>
                        {log.note && <Text>备注: {log.note}</Text>}
                      </View>
                    </View>
                  )
                })}
              </View>
            )}
          </View>
          <DialogFooter>
            <Button onClick={() => setShowLogDialog(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  )
}
