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
    <View className="flex items-center justify-around mx-4 mt-3 mb-3 bg-surface-container rounded-xl py-3 px-1">
      {FILTERS.map((filter) => {
        const isActive = activeFilter === filter.key
        const count = getCount(filter.key)
        return (
          <View
            key={filter.key}
            className={`flex flex-col items-center px-2 py-1 rounded-lg ${isActive ? 'bg-primary bg-opacity-10' : ''}`}
            onClick={() => onFilterChange(filter.key)}
          >
            <Text className={`text-xl font-bold leading-tight ${isActive ? 'text-primary' : 'text-on-surface-variant'}`}>
              {count}
            </Text>
            <Text className={`text-xs font-medium ${isActive ? 'text-primary' : 'text-on-surface-variant'}`}>
              {filter.label}
            </Text>
          </View>
        )
      })}
    </View>
  )
}
