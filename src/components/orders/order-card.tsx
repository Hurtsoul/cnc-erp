import { View, Text } from '@tarojs/components'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import type { Order } from './types'

interface OrderCardProps {
  order: Order
  selected?: boolean
  batchMode?: boolean
  onClick?: () => void
  onLongPress?: () => void
  onToggleSelect?: () => void
}

const STATUS_COLORS: Record<string, string> = {
  pending: '#2F6BFF',
  producing: '#8B5CF6',
  completed: '#16A37B',
  overdue: '#EF4444',
}

const STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  producing: '生产中',
  completed: '已完成',
  overdue: '已逾期',
}

const STATUS_BADGE_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  pending: 'default',
  producing: 'secondary',
  completed: 'default',
  overdue: 'destructive',
}

const PRIORITY_LABELS: Record<number, string> = {
  0: 'P0',
  1: 'P1',
  2: 'P2',
  3: 'P3',
}

const PRIORITY_COLORS: Record<string, string> = {
  P0: 'bg-error bg-opacity-10 text-error',
  P1: 'bg-warning bg-opacity-10 text-warning',
  P2: 'bg-primary bg-opacity-10 text-primary',
  P3: 'bg-on-surface-variant bg-opacity-10 text-on-surface-variant',
}

export function OrderCard({ order, selected = false, batchMode = false, onClick, onLongPress }: OrderCardProps) {
  // Calculate progress from processes
  const processes = order.processes || []
  const totalProcesses = processes.length
  const completedProcesses = processes.filter(p => p.status === 'completed').length
  const progress = totalProcesses > 0 ? (completedProcesses / totalProcesses) * 100 : 0

  const status = order.status === 'overdue' ? 'overdue' : order.status
  const borderColor = STATUS_COLORS[status] || STATUS_COLORS.pending
  const priorityLabel = PRIORITY_LABELS[order.priority] || 'P3'

  const handleLongPress = () => {
    onLongPress?.()
  }

  return (
    <View
      className={`flex bg-surface rounded-xl shadow-card cursor-pointer transition-all active:scale-98 ${batchMode ? 'items-center' : ''}`}
      style={{ borderLeft: `4px solid ${borderColor}` }}
      onClick={onClick}
      onLongPress={handleLongPress}
    >
      {batchMode && (
        <View className="flex items-center justify-center w-10 flex-shrink-0 pl-2">
          <View className={`w-5 h-5 rounded border-2 flex items-center justify-center ${selected ? 'bg-primary border-primary' : 'border-outline'}`}>
            {selected && <Text className="text-on-primary text-xs">✓</Text>}
          </View>
        </View>
      )}
      <View className="flex-1 p-3 min-w-0">
        {/* 顶部：订单号 + 状态 */}
        <View className="flex items-center justify-between mb-2">
          <Text className="text-sm font-semibold text-on-surface truncate flex-1">
            {order.order_no}
          </Text>
          <Badge variant={STATUS_BADGE_VARIANT[status]} className="ml-2 text-xs px-2 py-0">
            {STATUS_LABELS[status]}
          </Badge>
        </View>

        {/* 中部：料号 + 客户 + 数量 + 优先级 */}
        <View className="flex items-center gap-2 mb-2 flex-wrap">
          {order.part_number && (
            <Text className="text-xs text-on-surface-variant">{order.part_number}</Text>
          )}
          {order.part_number && order.customer_name && (
            <Text className="text-xs text-on-surface-variant opacity-50">•</Text>
          )}
          <Text className="text-xs text-on-surface-variant">{order.customer_name}</Text>
          <Text className="text-xs text-on-surface-variant opacity-50">•</Text>
          <Text className="text-xs text-on-surface-variant">{order.quantity}件</Text>
          <View className={`px-2 py-0 rounded ${PRIORITY_COLORS[priorityLabel] || PRIORITY_COLORS.P3}`}>
            <Text className="text-xs font-medium">{priorityLabel}</Text>
          </View>
        </View>

        {/* 底部：进度条 + 交期 */}
        <View className="flex items-center gap-2">
          <View className="flex-1">
            <Progress value={progress} className="h-2" />
          </View>
          <Text className="text-xs text-on-surface-variant flex-shrink-0">
            {completedProcesses}/{totalProcesses}
          </Text>
          <Text className={`text-xs flex-shrink-0 ${order.status === 'overdue' ? 'text-error font-medium' : 'text-on-surface-variant'}`}>
            {order.deadline ? order.deadline.substring(0, 10) : '-'}
          </Text>
        </View>
      </View>
    </View>
  )
}
