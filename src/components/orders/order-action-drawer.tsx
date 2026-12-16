import { View, Text } from '@tarojs/components'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Wrench, FileText, Pencil, CircleCheck, Trash2, UserRound } from 'lucide-react-taro'
import type { Order } from './types'

interface OrderActionDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: Order | null
  onProcessManage?: () => void
  onProductionRecord?: () => void
  onEdit?: () => void
  onComplete?: () => void
  onDelete?: () => void
  /** 接单人：转交 / 释放认领 */
  onTransfer?: () => void
}

export function OrderActionDrawer({
  open,
  onOpenChange,
  order,
  onProcessManage,
  onProductionRecord,
  onEdit,
  onComplete,
  onDelete,
  onTransfer,
}: OrderActionDrawerProps) {
  if (!order) return null

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[85vh]">
      <View className="px-4 pt-2 pb-6" style={{ paddingBottom: 'calc(32px + env(safe-area-inset-bottom))' }}>
        {/* 订单摘要 */}
        <View className="bg-surface-container rounded-xl p-3 mb-4">
          <Text className="block text-sm font-semibold text-on-surface mb-1">{order.order_no}</Text>
          <Text className="block text-xs text-on-surface-variant">
            {order.part_number} · {order.customer_name} · {order.quantity}件
          </Text>
        </View>

        {/* 操作按钮组 */}
        <View className="flex flex-col gap-2">
          {onTransfer && (
            <Button
              variant="outline"
              className="justify-start gap-3 h-11 bg-surface-container-low border-none"
              onClick={() => { onOpenChange(false); onTransfer() }}
            >
              <UserRound size={18} color="var(--primary)" />
              <View className="flex flex-col items-start">
                <Text className="text-sm text-on-surface">接单人 · 转交 / 释放</Text>
                <Text className="block text-xs text-on-surface-variant">
                  {order.claimed_by_name ? `当前：${order.claimed_by_name}` : '当前：待领取'}
                </Text>
              </View>
            </Button>
          )}

          <Button
            variant="outline"
            className="justify-start gap-3 h-11 bg-surface-container-low border-none"
            onClick={() => { onOpenChange(false); onProcessManage?.() }}
          >
            <Wrench size={18} color="var(--primary)" />
            <Text className="text-sm text-on-surface">工序管理</Text>
          </Button>

          <Button
            variant="outline"
            className="justify-start gap-3 h-11 bg-surface-container-low border-none"
            onClick={() => { onOpenChange(false); onProductionRecord?.() }}
          >
            <FileText size={18} color="var(--info)" />
            <Text className="text-sm text-on-surface">生产记录</Text>
          </Button>

          <Button
            variant="outline"
            className="justify-start gap-3 h-11 bg-surface-container-low border-none"
            onClick={() => { onOpenChange(false); onEdit?.() }}
          >
            <Pencil size={18} color="var(--on-surface-variant)" />
            <Text className="text-sm text-on-surface">编辑订单</Text>
          </Button>

          <Separator className="my-1" />

          {order.status !== 'completed' && (
            <Button
              variant="outline"
              className="justify-start gap-3 h-11 border-none"
              style={{ backgroundColor: 'rgba(34, 197, 94, 0.1)' }}
              onClick={() => { onOpenChange(false); onComplete?.() }}
            >
              <CircleCheck size={18} color="var(--success)" />
              <Text className="text-success">标记完成</Text>
            </Button>
          )}

          <Button
            variant="outline"
            className="justify-start gap-3 h-11 border-none"
            style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)' }}
            onClick={() => { onOpenChange(false); onDelete?.() }}
          >
            <Trash2 size={18} color="var(--error)" />
            <Text className="text-error">删除订单</Text>
          </Button>
        </View>
      </View>
      </DrawerContent>
    </Drawer>
  )
}
