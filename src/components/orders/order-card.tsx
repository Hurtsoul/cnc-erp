import { View, Text } from '@tarojs/components'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Ellipsis } from 'lucide-react-taro'
import type { Order } from './types'

interface OrderCardProps {
  order: Order
  selected?: boolean
  batchMode?: boolean
  onClick?: () => void
  onLongPress?: () => void
  onToggleSelect?: () => void
  onMoreClick?: () => void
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

const PRIORITY_STYLES: Record<string, { backgroundColor: string; color: string }> = {
  P0: { backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#EF4444' },
  P1: { backgroundColor: 'rgba(249, 115, 22, 0.1)', color: '#F97316' },
  P2: { backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#3B82F6' },
  P3: { backgroundColor: 'rgba(107, 114, 128, 0.1)', color: '#6B7280' },
}

export function OrderCard({ order, selected = false, batchMode = false, onClick, onLongPress, onMoreClick }: OrderCardProps) {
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

  const handleMoreClick = (e: any) => {
    e.stopPropagation()
    onMoreClick?.()
  }

  return (
    <View
      className={`flex bg-surface rounded-xl shadow-card cursor-pointer transition-all active:scale-98 overflow-hidden ${batchMode ? 'items-center' : ''}`}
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
      <View className="flex-1 p-4 overflow-hidden" style={{ minWidth: 0 }}>
        {/* 顶部：订单号 + 状态 + 更多按钮 */}
        <View className="flex items-center mb-3" style={{ gap: '8px' }}>
          <Text className="text-base font-semibold text-on-surface truncate" style={{ flex: 1, minWidth: 0 }}>
            {order.order_no}
          </Text>
          <View className="flex items-center flex-shrink-0" style={{ gap: '8px' }}>
            <Badge variant={STATUS_BADGE_VARIANT[status]} className="text-sm px-2 py-1 flex-shrink-0">
              {STATUS_LABELS[status]}
            </Badge>
            {!batchMode && onMoreClick && (
              <View onClick={handleMoreClick} className="flex-shrink-0" style={{ padding: '8px' }}>
                <Ellipsis size={20} color="#94A3B8" />
              </View>
            )}
          </View>
        </View>

        {/* 中部：料号 + 客户 + 数量 + 优先级 */}
        <View className="flex items-center mb-3" style={{ gap: '8px', flexWrap: 'wrap' }}>
          {order.part_number ? (
            <Text className="text-sm text-on-surface-variant truncate" style={{ maxWidth: '40%' }}>{order.part_number}</Text>
          ) : null}
          {order.customer_name ? (
            <Text className="text-sm text-on-surface-variant truncate" style={{ maxWidth: '35%' }}>{order.customer_name}</Text>
          ) : null}
          <Text className="text-sm text-on-surface-variant flex-shrink-0">{order.quantity}件</Text>
          <View className="flex-shrink-0" style={{ backgroundColor: PRIORITY_STYLES[priorityLabel]?.backgroundColor || PRIORITY_STYLES.P3.backgroundColor, borderRadius: '4px', paddingLeft: '8px', paddingRight: '8px', paddingTop: '2px', paddingBottom: '2px' }}>
            <Text style={{ fontSize: '12px', fontWeight: 500, color: PRIORITY_STYLES[priorityLabel]?.color || PRIORITY_STYLES.P3.color }}>{priorityLabel}</Text>
          </View>
        </View>

        {/* 底部：进度条 + 交期 */}
        <View className="flex items-center" style={{ gap: '10px' }}>
          <View className="flex-1" style={{ minWidth: 0 }}>
            <Progress value={progress} className="h-2" />
          </View>
          <Text className="text-sm text-on-surface-variant flex-shrink-0">
            {completedProcesses}/{totalProcesses}
          </Text>
          <Text className={`text-sm flex-shrink-0 ${order.status === 'overdue' ? 'text-error font-medium' : 'text-on-surface-variant'}`}>
            交期 {order.deadline ? order.deadline.substring(0, 10) : '-'}
          </Text>
        </View>
      </View>
    </View>
  )
}
