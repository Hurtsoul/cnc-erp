import { View, Text } from '@tarojs/components'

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
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待处理' },
  { key: 'producing', label: '生产中' },
  { key: 'completed', label: '已完成' },
  { key: 'overdue', label: '已逾期' },
]

export function OrderStatsBar({ stats, activeFilter, onFilterChange }: OrderStatsBarProps) {
  const getCount = (key: string) => {
    switch (key) {
      case 'all': return stats.total
      case 'pending': return stats.pending
      case 'producing': return stats.producing
      case 'completed': return stats.completed
      case 'overdue': return stats.overdue
      default: return 0
    }
  }

  return (
    <View className="flex items-center mx-4 mt-3 mb-3 bg-surface-container rounded-xl py-2" style={{ justifyContent: 'space-between' }}>
      {FILTERS.map((filter) => {
        const isActive = activeFilter === filter.key
        const count = getCount(filter.key)
        return (
          <View
            key={filter.key}
            className="flex flex-col items-center rounded-lg"
            style={{
              flex: 1,
              padding: '4px 0',
              backgroundColor: isActive ? 'rgba(47, 107, 255, 0.1)' : 'transparent',
            }}
            onClick={() => onFilterChange(filter.key)}
          >
            <Text
              className="font-bold leading-tight"
              style={{ fontSize: '18px', color: isActive ? '#2F6BFF' : '#64748B' }}
            >
              {count}
            </Text>
            <Text
              className="font-medium"
              style={{ fontSize: '11px', color: isActive ? '#2F6BFF' : '#64748B' }}
            >
              {filter.label}
            </Text>
          </View>
        )
      })}
    </View>
  )
}
