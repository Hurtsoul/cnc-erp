import { View, Text, ScrollView } from '@tarojs/components'

interface OrderStatsBarProps {
  stats: {
    total: number
    pending: number
    producing: number
    completed: number
    overdue: number
  }
  activeFilter: string
  onFilterChange: (filter: string) => void
}

const FILTERS = [
  { key: 'all', label: '全部', get: (s: OrderStatsBarProps['stats']) => s.total, color: '#2F6BFF' },
  { key: 'pending', label: '待处理', get: (s: OrderStatsBarProps['stats']) => s.pending, color: '#F59E0B' },
  { key: 'producing', label: '生产中', get: (s: OrderStatsBarProps['stats']) => s.producing, color: '#8B5CF6' },
  { key: 'completed', label: '已完成', get: (s: OrderStatsBarProps['stats']) => s.completed, color: '#16A37B' },
  { key: 'overdue', label: '已逾期', get: (s: OrderStatsBarProps['stats']) => s.overdue, color: '#EF4444' },
]

export function OrderStatsBar({ stats, activeFilter, onFilterChange }: OrderStatsBarProps) {
  return (
    <ScrollView scrollX enhanced showScrollbar={false} className="whitespace-nowrap" style={{ width: '100%' }}>
      <View className="flex items-center gap-2 px-4 pb-2">
        {FILTERS.map((filter) => {
          const isActive = activeFilter === filter.key
          const count = filter.get(stats)
          return (
            <View
              key={filter.key}
              className="flex items-center gap-1 rounded-full px-3 py-2"
              style={{
                backgroundColor: isActive ? filter.color : '#F1F5F9',
                flexShrink: 0,
              }}
              onClick={() => onFilterChange(filter.key)}
            >
              <Text
                className="text-sm leading-none"
                style={{ color: isActive ? '#FFFFFF' : '#64748B', fontWeight: isActive ? 600 : 400 }}
              >
                {filter.label}
              </Text>
              <Text
                className="text-xs leading-none"
                style={{
                  color: isActive ? 'rgba(255,255,255,0.85)' : '#94A3B8',
                  fontWeight: isActive ? 600 : 500,
                }}
              >
                {count}
              </Text>
            </View>
          )
        })}
      </View>
    </ScrollView>
  )
}