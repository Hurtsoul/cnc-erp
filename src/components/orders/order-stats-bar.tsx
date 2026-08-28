import { View, Text } from '@tarojs/components'
import { Package, Clock, CircleCheck, TriangleAlert } from 'lucide-react-taro'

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
  { key: 'all', label: '全部', icon: Package, color: '#2F6BFF' },
  { key: 'pending', label: '待处理', icon: Clock, color: '#F59E0B' },
  { key: 'producing', label: '生产中', icon: Package, color: '#2F6BFF' },
  { key: 'completed', label: '已完成', icon: CircleCheck, color: '#16A37B' },
  { key: 'overdue', label: '已逾期', icon: TriangleAlert, color: '#EF4444' },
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
    <View 
      className="mx-4 mt-3 mb-3 rounded-2xl"
      style={{
        backgroundColor: '#FFFFFF',
        padding: '16px 12px',
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
      }}
    >
      {/* 标题行 */}
      <View className="flex items-center mb-3" style={{ gap: '8px' }}>
        <View 
          style={{
            width: '4px',
            height: '16px',
            backgroundColor: '#2F6BFF',
            borderRadius: '2px',
          }}
        />
        <Text style={{ fontSize: '14px', fontWeight: 600, color: '#1E293B' }}>
          订单概览
        </Text>
        <Text style={{ fontSize: '12px', color: '#94A3B8', marginLeft: 'auto' }}>
          共 {stats.total} 个订单
        </Text>
      </View>

      {/* 统计卡片网格 */}
      <View className="flex" style={{ justifyContent: 'space-between', gap: '8px' }}>
        {FILTERS.map((filter) => {
          const isActive = activeFilter === filter.key
          const count = getCount(filter.key)
          const Icon = filter.icon
          return (
            <View
              key={filter.key}
              className="flex flex-col items-center rounded-xl"
              style={{
                flex: 1,
                padding: '12px 4px',
                backgroundColor: isActive ? `${filter.color}15` : '#F8FAFC',
                borderWidth: '1px',
                borderStyle: 'solid',
                borderColor: isActive ? filter.color : 'transparent',
              }}
              onClick={() => onFilterChange(filter.key)}
            >
              <Icon size={20} color={isActive ? filter.color : '#94A3B8'} />
              <Text
                className="font-bold mt-1 leading-tight"
                style={{ fontSize: '20px', color: isActive ? filter.color : '#1E293B' }}
              >
                {count}
              </Text>
              <Text
                className="font-medium mt-1"
                style={{ fontSize: '11px', color: isActive ? filter.color : '#64748B' }}
              >
                {filter.label}
              </Text>
            </View>
          )
        })}
      </View>
    </View>
  )
}
