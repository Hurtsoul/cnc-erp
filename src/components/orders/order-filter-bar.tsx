import { View, Text, ScrollView } from '@tarojs/components'
import { Button } from '@/components/ui/button'
import { TriangleAlert, Clock3, PackageX, UserRound } from 'lucide-react-taro'
import {
  PROGRESS_FILTER_LABELS,
  type AlertFilter,
  type OrderScope,
  type ProgressFilter,
} from './order-flow-helpers'

interface OrderFilterBarProps {
  scope: OrderScope
  scopeCounts: { mine: number; claimable: number; all: number }
  onScopeChange: (scope: OrderScope) => void
  alertCounts: { overdue: number; near: number; material: number }
  alertFilter: AlertFilter
  onAlertFilterChange: (filter: AlertFilter) => void
  progress: ProgressFilter
  progressCounts: Record<ProgressFilter, number>
  onProgressChange: (progress: ProgressFilter) => void
  meName?: string
}

const SCOPE_ITEMS: Array<{ key: OrderScope; label: string }> = [
  { key: 'mine', label: '我的接单' },
  { key: 'claimable', label: '可接取' },
  { key: 'all', label: '全部' },
]

const PROGRESS_KEYS: ProgressFilter[] = ['all', 'material', 'working', 'partial', 'completed']

export function OrderFilterBar({
  scope,
  scopeCounts,
  onScopeChange,
  alertCounts,
  alertFilter,
  onAlertFilterChange,
  progress,
  progressCounts,
  onProgressChange,
  meName,
}: OrderFilterBarProps) {
  const alerts: Array<{ key: Exclude<AlertFilter, null>; label: string; value: number; color: string; bg: string; icon: any }> = [
    { key: 'overdue', label: '已超期', value: alertCounts.overdue, color: '#EF4444', bg: 'rgba(239,68,68,0.10)', icon: TriangleAlert },
    { key: 'near', label: '临近≤3天', value: alertCounts.near, color: '#B45309', bg: 'rgba(245,158,11,0.14)', icon: Clock3 },
    { key: 'material', label: '待料超期', value: alertCounts.material, color: '#B45309', bg: 'rgba(245,158,11,0.14)', icon: PackageX },
  ]

  return (
    <View className="flex flex-col gap-2">
      {/* 范围切换：我的接单 / 可接取 / 全部（多人协作口径） */}
      <View className="flex items-center gap-1 p-1 rounded-xl bg-surface-container">
        {SCOPE_ITEMS.map((item) => {
          const active = scope === item.key
          const count = item.key === 'mine' ? scopeCounts.mine : item.key === 'claimable' ? scopeCounts.claimable : scopeCounts.all
          return (
            <View
              key={item.key}
              className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-lg ${active ? 'bg-card' : ''}`}
              onClick={() => onScopeChange(item.key)}
            >
              {item.key === 'mine' && <UserRound size={13} color={active ? '#2F6BFF' : '#637089'} />}
              <Text
                className="block text-sm"
                style={{ color: active ? '#2F6BFF' : '#637089', fontWeight: active ? 600 : 400 }}
              >
                {item.label}
              </Text>
              <Text
                className="block text-xs"
                style={{ color: active ? '#2F6BFF' : '#94A3B8' }}
              >
                {count}
              </Text>
            </View>
          )
        })}
      </View>

      {meName ? (
        <Text className="block text-xs text-muted-foreground">
          {scope === 'mine'
            ? `当前账号：${meName}（仅显示我已接取的订单）`
            : scope === 'claimable'
              ? `当前账号：${meName}（显示我还没接取的未完工订单，可由多人协作）`
              : `当前账号：${meName}（全部订单，含他人接取）`}
        </Text>
      ) : null}

      {/* 交期预警摘要条：点击可一键筛选 */}
      <View className="flex items-stretch gap-2">
        {alerts.map((item) => {
          const active = alertFilter === item.key
          const IconCmp = item.icon
          return (
            <View
              key={item.key}
              className="flex-1 flex flex-col items-center justify-center py-2 rounded-xl"
              style={{
                backgroundColor: active ? item.bg : 'var(--card)',
                border: `1px solid ${active ? item.color : 'var(--border)'}`,
              }}
              onClick={() => onAlertFilterChange(active ? null : item.key)}
            >
              <View className="flex items-center gap-1">
                <IconCmp size={13} color={item.value > 0 ? item.color : '#94A3B8'} />
                <Text className="block text-base font-semibold" style={{ color: item.value > 0 ? item.color : '#94A3B8' }}>
                  {item.value}
                </Text>
              </View>
              <Text className="block text-xs" style={{ color: item.value > 0 ? item.color : '#94A3B8' }}>
                {item.label}
              </Text>
            </View>
          )
        })}
      </View>

      {/* 进度快捷筛选 */}
      <ScrollView scrollX className="w-full whitespace-nowrap">
        <View className="flex items-center gap-2 pr-2">
          {PROGRESS_KEYS.map((key) => {
            const active = progress === key
            return (
              <Button
                key={key}
                size="sm"
                variant={active ? 'default' : 'outline'}
                className="h-7 px-3"
                onClick={() => onProgressChange(key)}
              >
                <Text className="text-xs" style={{ color: active ? '#fff' : '#4B5563' }}>
                  {PROGRESS_FILTER_LABELS[key]} {progressCounts[key] ?? 0}
                </Text>
              </Button>
            )
          })}
        </View>
      </ScrollView>
    </View>
  )
}
