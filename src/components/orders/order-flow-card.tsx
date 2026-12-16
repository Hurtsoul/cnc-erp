import { View, Text, Image } from '@tarojs/components'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { Ellipsis, Hand, PackageCheck, ClipboardCheck, ArrowRight } from 'lucide-react-taro'
import type { Order, TraceSummary } from './types'
import {
  STATUS_COLORS,
  STATUS_LABELS,
  buildFlowSteps,
  claimerText,
  currentStageText,
  deliveryBadge,
  isClaimable,
  isMyClaim,
  materialInfo,
  quantityProgress,
} from './order-flow-helpers'

interface OrderFlowCardProps {
  order: Order
  trace?: TraceSummary | null
  meId?: number | null
  thumbnail?: string
  batchMode?: boolean
  selected?: boolean
  highlighted?: boolean
  onToggleSelect?: () => void
  onLongPress?: () => void
  onMoreClick?: () => void
  onOpenTrace?: () => void
  onClaim?: () => void
  onReconcile?: () => void
}

export function OrderFlowCard({
  order,
  trace,
  meId,
  thumbnail,
  batchMode = false,
  selected = false,
  highlighted = false,
  onToggleSelect,
  onLongPress,
  onMoreClick,
  onOpenTrace,
  onClaim,
  onReconcile,
}: OrderFlowCardProps) {
  const delivery = deliveryBadge(order)
  const material = materialInfo(order)
  const steps = buildFlowSteps(order, trace)
  const percent = quantityProgress(order, trace)
  const statusColor = STATUS_COLORS[order.status] || '#637089'
  const claimers = order.claimer_names || (order.claimers || []).map((c) => c.employeeName).filter(Boolean)
  const unclaimed = claimers.length === 0
  const isMine = isMyClaim(order, meId)
  const canClaim = isClaimable(order, meId)
  const materialArrived = order.material_status === 'arrived' || order.material_status === 'in_production' || order.material_status === 'completed'
  const qualified = Number(trace?.qualifiedQuantity ?? 0)
  const stocked = Number(trace?.stockedQuantity ?? 0)
  const defective = Number(trace?.defectiveQuantity ?? 0)

  const PRIMARY_ACTION = (() => {
    if (canClaim) {
      return { label: unclaimed ? '我来接取' : '我也要接取', icon: Hand, onClick: onClaim }
    }
    if (!materialArrived) {
      return { label: '来料对账', icon: ClipboardCheck, onClick: onReconcile }
    }
    return { label: '追踪卡 · 推进', icon: ArrowRight, onClick: onOpenTrace }
  })()

  const PrimaryIcon = PRIMARY_ACTION.icon

  return (
    <View
      className={`rounded-xl bg-card p-3 ${highlighted ? 'border-2' : 'border'}`}
      style={{
        borderColor: highlighted ? '#2F6BFF' : 'var(--border)',
        boxShadow: highlighted ? '0 2px 10px rgba(47,107,255,0.18)' : 'none',
      }}
      onClick={() => (batchMode ? onToggleSelect?.() : onOpenTrace?.())}
      onLongPress={() => {
        if (!batchMode) onLongPress?.()
      }}
    >
      {/* 单号 + 交期徽标 + 更多 */}
      <View className="flex items-center gap-2">
        {batchMode ? (
          <View onClick={(e) => { e.stopPropagation(); onToggleSelect?.() }}>
            <Checkbox checked={selected} onCheckedChange={() => onToggleSelect?.()} />
          </View>
        ) : null}
        {thumbnail ? (
          <Image src={thumbnail} className="w-9 h-9 rounded-md shrink-0" mode="aspectFill" />
        ) : null}
        <View className="flex-1 flex flex-col">
          <Text className="block text-base font-semibold text-foreground" style={{ wordBreak: 'break-all' }}>
            {order.order_no}
          </Text>
          <View className="flex items-center gap-1 mt-1">
            <Text className="block text-xs" style={{ color: '#637089' }}>
              {order.customer_name || '-'}
            </Text>
            <View className="px-1 rounded" style={{ backgroundColor: delivery.bg }}>
              <Text className="block text-xs" style={{ color: delivery.color }}>
                {delivery.text}
              </Text>
            </View>
          </View>
        </View>
        {!batchMode ? (
          <View
            className="w-7 h-7 flex items-center justify-center rounded-md"
            onClick={(e) => { e.stopPropagation(); onMoreClick?.() }}
          >
            <Ellipsis size={18} color="#637089" />
          </View>
        ) : null}
      </View>

      {/* 追踪码 + 状态 */}
      <View className="flex items-center gap-2 mt-2 flex-wrap">
        {trace?.code ? (
          <View className="px-2 py-1 rounded-md" style={{ backgroundColor: 'rgba(47,107,255,0.08)' }}>
            <Text className="block text-xs" style={{ color: '#2F6BFF' }}>
              {trace.code}
            </Text>
          </View>
        ) : (
          <View className="px-2 py-1 rounded-md" style={{ backgroundColor: 'rgba(99,112,137,0.10)' }}>
            <Text className="block text-xs" style={{ color: '#637089' }}>暂无追踪码</Text>
          </View>
        )}
        <Badge variant="outline" className="px-2 py-0" style={{ borderColor: statusColor }}>
          <Text className="block text-xs" style={{ color: statusColor }}>
            {STATUS_LABELS[order.status] || order.status}
          </Text>
        </Badge>
        <View className="px-2 py-1 rounded-md" style={{ backgroundColor: material.bg }}>
          <Text className="block text-xs" style={{ color: material.color }}>{material.text}</Text>
        </View>
      </View>

      {/* 料号 + 品名 */}
      <View className="mt-2">
        <Text className="block text-sm text-foreground" style={{ wordBreak: 'break-all' }}>
          {order.part_number || '无料号'}
          {order.product_name ? ` · ${order.product_name}` : ''}
        </Text>
      </View>

      {/* 数量进度 */}
      <View className="mt-2">
        <View className="flex items-center justify-between">
          <Text className="block text-xs" style={{ color: '#637089' }}>
            需求 {order.quantity} · 合格 {qualified} · 入库 {stocked}
            {defective > 0 ? ` · 不良 ${defective}` : ''}
          </Text>
          <Text className="block text-xs" style={{ color: '#2F6BFF' }}>{percent}%</Text>
        </View>
        <Progress value={percent} className="mt-1" />
      </View>

      {/* 当前环节 + 接单人 */}
      <View className="flex items-center justify-between mt-2 gap-2">
        <Text className="block text-xs flex-1" style={{ color: '#637089' }}>
          {currentStageText(order, trace)}
        </Text>
        <View className="px-2 py-1 rounded-md" style={{ backgroundColor: unclaimed ? 'rgba(239,68,68,0.10)' : isMine ? 'rgba(47,107,255,0.10)' : 'rgba(22,163,123,0.10)' }}>
          <Text className="block text-xs" style={{ color: unclaimed ? '#EF4444' : isMine ? '#2F6BFF' : '#16A37B' }}>
            {unclaimed ? '待接取' : `已接取：${claimerText(order)}${isMine ? '（含我）' : ''}`}
          </Text>
        </View>
      </View>

      {/* 关键进程条 */}
      <View className="flex items-center mt-3">
        {steps.map((step, index) => {
          const color = step.state === 'done' ? '#16A37B' : step.state === 'active' ? '#2F6BFF' : '#CBD5E1'
          return (
            <View key={step.key} className="flex items-center" style={{ flex: index === steps.length - 1 ? '0 0 auto' : '1 1 0' }}>
              <View className="flex flex-col items-center" style={{ width: 'auto' }}>
                <View
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '999px',
                    backgroundColor: step.state === 'todo' ? '#fff' : color,
                    border: `1px solid ${color}`,
                  }}
                />
                <Text className="block mt-1" style={{ color, fontSize: '10px', whiteSpace: 'nowrap' }}>
                  {step.label}
                </Text>
              </View>
              {index < steps.length - 1 ? (
                <View style={{ flex: 1, height: '1px', backgroundColor: step.state === 'done' ? '#16A37B' : '#E2E8F0', marginBottom: '14px', marginLeft: '2px', marginRight: '2px' }} />
              ) : null}
            </View>
          )
        })}
      </View>

      {/* 主操作按钮（1~2 个） */}
      {!batchMode ? (
        <View className="flex items-center gap-2 mt-3">
          <Button
            size="sm"
            className="flex-1 h-9"
            onClick={(e) => { e.stopPropagation(); PRIMARY_ACTION.onClick?.() }}
          >
            <PrimaryIcon size={15} color="#fff" />
            <Text className="text-sm text-white">{PRIMARY_ACTION.label}</Text>
          </Button>
          {unclaimed || !materialArrived ? (
            <Button
              size="sm"
              variant="outline"
              className="h-9 px-3"
              onClick={(e) => { e.stopPropagation(); onOpenTrace?.() }}
            >
              <PackageCheck size={15} color="#2F6BFF" />
              <Text className="text-sm" style={{ color: '#2F6BFF' }}>追踪卡</Text>
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
