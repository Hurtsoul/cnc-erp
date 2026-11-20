import { View, Text, Image } from '@tarojs/components'
import { Package, Clock, CircleCheck, TriangleAlert } from 'lucide-react-taro'
import type { Order } from './types'

interface OrderKanbanProps {
  orders: Order[]
  onOrderClick: (order: Order) => void
}

// 工序状态列定义
const COLUMNS = [
  { key: 'pending', label: '待处理', color: 'bg-orange-500', textColor: 'text-orange-600', bgColor: 'bg-orange-50' },
  { key: 'in_progress', label: '进行中', color: 'bg-blue-500', textColor: 'text-blue-600', bgColor: 'bg-blue-50' },
  { key: 'completed', label: '已完成', color: 'bg-green-500', textColor: 'text-green-600', bgColor: 'bg-green-50' },
]

// 获取订单的主要工序状态
function getOrderProcessStatus(order: Order): string {
  if (!order.processes || order.processes.length === 0) {
    return order.status === 'completed' ? 'completed' : 'pending'
  }

  const completedCount = order.processes.filter(p => p.status === 'completed').length
  const inProgressCount = order.processes.filter(p => p.status === 'in_progress').length

  if (completedCount === order.processes.length) return 'completed'
  if (inProgressCount > 0) return 'in_progress'
  return 'pending'
}

// 获取优先级样式
function getPriorityStyle(priority: number) {
  if (priority >= 8) {
    return { bg: 'bg-red-50', text: 'text-red-600', border: 'border-red-200', label: '高' }
  } else if (priority >= 5) {
    return { bg: 'bg-yellow-50', text: 'text-yellow-600', border: 'border-yellow-200', label: '中' }
  } else {
    return { bg: 'bg-gray-50', text: 'text-gray-500', border: 'border-gray-200', label: '低' }
  }
}

// 获取状态图标
function getStatusIcon(status: string) {
  switch (status) {
    case 'completed':
      return <CircleCheck size={14} color="#10b981" />
    case 'in_progress':
      return <Clock size={14} color="#3b82f6" />
    default:
      return <Package size={14} color="#f97316" />
  }
}

export function OrderKanban({ orders, onOrderClick }: OrderKanbanProps) {
  // 按工序状态分组订单
  const groupedOrders = {
    pending: orders.filter(o => getOrderProcessStatus(o) === 'pending'),
    in_progress: orders.filter(o => getOrderProcessStatus(o) === 'in_progress'),
    completed: orders.filter(o => getOrderProcessStatus(o) === 'completed'),
  }

  return (
    <View className="flex flex-col gap-4 p-4">
      {/* 统计概览 */}
      <View className="flex gap-3 mb-2">
        {COLUMNS.map(col => (
          <View key={col.key} className={`flex-1 ${col.bgColor} rounded-xl p-3`}>
            <View className="flex items-center justify-between">
              <Text className="text-xs text-gray-600">{col.label}</Text>
              <Text className={`text-lg font-bold ${col.textColor}`}>
                {groupedOrders[col.key as keyof typeof groupedOrders].length}
              </Text>
            </View>
          </View>
        ))}
      </View>

      {/* 看板列 */}
      <View className="flex gap-3 overflow-x-auto pb-4" style={{ WebkitOverflowScrolling: 'touch' }}>
        {COLUMNS.map(col => {
          const columnOrders = groupedOrders[col.key as keyof typeof groupedOrders]
          return (
            <View key={col.key} className="flex-shrink-0 w-64">
              {/* 列头 */}
              <View className="flex items-center justify-between mb-3 px-2">
                <View className="flex items-center gap-2">
                  <View className={`w-2 h-2 rounded-full ${col.color}`} />
                  <Text className="text-sm font-medium text-gray-700">{col.label}</Text>
                </View>
                <Text className="text-xs text-gray-400 bg-gray-100 px-2 py-1 rounded-full">
                  {columnOrders.length}
                </Text>
              </View>

              {/* 卡片列表 */}
              <View className="flex flex-col gap-2">
                {columnOrders.length === 0 ? (
                  <View className="bg-gray-50 rounded-xl p-4 border-2 border-dashed border-gray-200">
                    <Text className="text-xs text-gray-400 text-center block">暂无订单</Text>
                  </View>
                ) : (
                  columnOrders.map(order => {
                    const priorityStyle = getPriorityStyle(order.priority)
                    const completedCount = order.processes?.filter(p => p.status === 'completed').length || 0
                    const totalCount = order.processes?.length || 0
                    const progress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0

                    return (
                      <View
                        key={order.id}
                        onClick={() => onOrderClick(order)}
                        className="bg-white rounded-xl p-3 shadow-sm border border-gray-100 active:scale-98 transition-transform"
                      >
                        {/* 顶部：缩略图 + 订单号 + 优先级 */}
                        <View className="flex items-center justify-between mb-2" style={{ gap: '8px' }}>
                          {order.thumbnail ? (
                            <Image
                              src={order.thumbnail}
                              mode="aspectFill"
                              style={{ width: '40px', height: '40px', borderRadius: '6px', flexShrink: 0, border: '1px solid #E6EAF2', backgroundColor: '#F6F8FB' }}
                            />
                          ) : (
                            <View
                              className="flex items-center justify-center"
                              style={{ width: '40px', height: '40px', borderRadius: '6px', flexShrink: 0, backgroundColor: '#F6F8FB', border: '1px solid #E6EAF2' }}
                            >
                              <Package size={16} color="#B0B8C6" />
                            </View>
                          )}
                          <Text className="text-xs font-medium text-gray-900 truncate flex-1">
                            {order.order_no}
                          </Text>
                          <View className={`${priorityStyle.bg} ${priorityStyle.text} ${priorityStyle.border} border px-2 py-1 rounded`}>
                            <Text className="text-[10px]">{priorityStyle.label}</Text>
                          </View>
                        </View>

                        {/* 料号 */}
                        <Text className="text-xs text-gray-500 block mb-2 truncate">
                          {order.part_number}
                        </Text>

                        {/* 客户 */}
                        <Text className="text-xs text-gray-600 block mb-2 truncate">
                          {order.customer_name}
                        </Text>

                        {/* 进度条 */}
                        <View className="mb-2">
                          <View className="flex items-center justify-between mb-1">
                            <Text className="text-[10px] text-gray-400">进度</Text>
                            <Text className="text-[10px] text-gray-500">{progress}%</Text>
                          </View>
                          <View className="h-1 bg-gray-100 rounded-full overflow-hidden">
                            <View
                              className={`h-full rounded-full transition-all ${col.color}`}
                              style={{ width: `${progress}%` }}
                            />
                          </View>
                        </View>

                        {/* 底部信息 */}
                        <View className="flex items-center justify-between">
                          <View className="flex items-center gap-1">
                            {getStatusIcon(getOrderProcessStatus(order))}
                            <Text className="text-[10px] text-gray-500">
                              {completedCount}/{totalCount}
                            </Text>
                          </View>
                          {order.tracking_no && (
                            <Text className="text-[10px] text-gray-400 font-mono">
                              {order.tracking_no.slice(-6)}
                            </Text>
                          )}
                        </View>

                        {/* 交期警告 */}
                        {order.deadline && new Date(order.deadline) < new Date() && order.status !== 'completed' && (
                          <View className="flex items-center gap-1 mt-2 pt-2 border-t border-red-100">
                            <TriangleAlert size={10} color="#ef4444" />
                            <Text className="text-[10px] text-red-500">已逾期</Text>
                          </View>
                        )}
                      </View>
                    )
                  })
                )}
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )
}
