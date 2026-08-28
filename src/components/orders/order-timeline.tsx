import { View, Text } from '@tarojs/components'
import { Package, Truck, Play, CircleCheck, TriangleAlert, Pause, Settings, Clock } from 'lucide-react-taro'
import type { Order } from './types'

export interface TimelineEvent {
  id: string
  type: string
  title: string
  description: string
  order_id: number
  order_no: string
  time: string
  icon: string
  color: string
}

interface OrderTimelineProps {
  events: TimelineEvent[]
  onOrderClick?: (order: Order) => void
}

const getIcon = (iconName: string, color: string) => {
  const size = 20
  const colorMap: Record<string, string> = {
    blue: '#3b82f6',
    green: '#22c55e',
    red: '#ef4444',
    orange: '#f97316',
    cyan: '#06b6d4',
    gray: '#6b7280',
  }
  const iconColor = colorMap[color] || colorMap.gray

  switch (iconName) {
    case 'Package':
      return <Package size={size} color={iconColor} />
    case 'Truck':
      return <Truck size={size} color={iconColor} />
    case 'Play':
      return <Play size={size} color={iconColor} />
    case 'CheckCircle':
      return <CircleCheck size={size} color={iconColor} />
    case 'AlertTriangle':
      return <TriangleAlert size={size} color={iconColor} />
    case 'Pause':
      return <Pause size={size} color={iconColor} />
    case 'Settings':
      return <Settings size={size} color={iconColor} />
    default:
      return <Clock size={size} color={iconColor} />
  }
}

const formatTime = (timeStr: string) => {
  const date = new Date(timeStr)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / 60000)
  const diffHours = Math.floor(diffMs / 3600000)
  const diffDays = Math.floor(diffMs / 86400000)

  if (diffMins < 1) return '刚刚'
  if (diffMins < 60) return `${diffMins}分钟前`
  if (diffHours < 24) return `${diffHours}小时前`
  if (diffDays < 7) return `${diffDays}天前`
  
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  return `${month}-${day} ${hours}:${minutes}`
}

export function OrderTimeline({ events, onOrderClick }: OrderTimelineProps) {
  if (!events || events.length === 0) {
    return (
      <View className="flex flex-col items-center justify-center py-12">
        <Clock size={48} color="#d1d5db" />
        <Text className="block text-gray-400 text-sm mt-3">暂无时间线事件</Text>
      </View>
    )
  }

  return (
    <View className="px-4 py-3">
      {events.map((event, index) => (
        <View key={event.id} className="flex mb-4">
          {/* 时间线左侧 */}
          <View className="flex flex-col items-center mr-3">
            <View className={`w-10 h-10 rounded-full flex items-center justify-center ${
              event.color === 'blue' ? 'bg-blue-50' :
              event.color === 'green' ? 'bg-green-50' :
              event.color === 'red' ? 'bg-red-50' :
              event.color === 'orange' ? 'bg-orange-50' :
              event.color === 'cyan' ? 'bg-cyan-50' :
              'bg-gray-50'
            }`}
            >
              {getIcon(event.icon, event.color)}
            </View>
            {index < events.length - 1 && (
              <View className="w-1 flex-1 bg-gray-200 mt-2" />
            )}
          </View>

          {/* 事件内容 */}
          <View className="flex-1 pb-2">
            <View className="flex items-center justify-between mb-1">
              <Text className="block text-sm font-medium text-gray-900">{event.title}</Text>
              <Text className="text-xs text-gray-400">{formatTime(event.time)}</Text>
            </View>
            <Text className="block text-xs text-gray-500 mb-2">{event.description}</Text>
            <View 
              className="inline-flex items-center px-2 py-1 rounded bg-gray-100"
              onClick={() => onOrderClick?.({ id: event.order_id, order_no: event.order_no } as Order)}
            >
              <Text className="text-xs text-gray-600">订单: {event.order_no}</Text>
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}
