import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { View, Text, Picker } from '@tarojs/components'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CalendarDays } from 'lucide-react-taro'
import { normalizeBeijingDate, todayBeijingDate } from '@/utils/date'
import type { Order } from './types'

interface OrderFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order?: Order | null
  onSubmit: (data: Partial<Order>) => void
}

export function OrderFormDialog({ open, onOpenChange, order, onSubmit }: OrderFormDialogProps) {
  const isEdit = !!order
  const [formData, setFormData] = useState({
    order_no: '',
    part_number: '',
    customer_name: '',
    quantity: 0,
    priority: 2,
    deadline: '',
  })

  useEffect(() => {
    if (order) {
      setFormData({
        order_no: order.order_no,
        part_number: order.part_number || '',
        customer_name: order.customer_name || '',
        quantity: order.quantity,
        priority: order.priority ?? 2,
        deadline: normalizeBeijingDate(order.deadline),
      })
    } else {
      setFormData({
        order_no: '',
        part_number: '',
        customer_name: '',
        quantity: 0,
        priority: 2,
        deadline: '',
      })
    }
  }, [order, open])

  const handleSubmit = () => {
    const orderNo = formData.order_no.trim()
    const partNumber = formData.part_number.trim()
    const customerName = formData.customer_name.trim()

    if (!orderNo) {
      Taro.showToast({ title: '请输入订单号', icon: 'none' })
      return
    }
    if (!partNumber) {
      Taro.showToast({ title: '请输入料号', icon: 'none' })
      return
    }
    if (!customerName) {
      Taro.showToast({ title: '请输入客户名称', icon: 'none' })
      return
    }
    if (!Number.isFinite(formData.quantity) || formData.quantity <= 0) {
      Taro.showToast({ title: '请输入大于 0 的订单数量', icon: 'none' })
      return
    }

    onSubmit({
      ...formData,
      order_no: orderNo,
      part_number: partNumber,
      customer_name: customerName,
      // 交期可留空，空串交由后端置为未设置(null)
      deadline: (formData.deadline || '').trim()
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{isEdit ? '编辑订单' : '新建订单'}</DialogTitle>
        </DialogHeader>

        <View className="flex flex-col gap-4 py-2">
          <View className="flex flex-col gap-1">
            <Label className="text-xs text-on-surface-variant">订单号 *</Label>
            <View className="bg-surface-container rounded-lg px-3 py-2">
              <Input
                className="w-full bg-transparent border-none p-0 text-sm text-on-surface"
                placeholder="请输入订单号"
                value={formData.order_no}
                onInput={(e) => setFormData({ ...formData, order_no: e.detail.value })}
              />
            </View>
          </View>

          <View className="flex flex-col gap-1">
            <Label className="text-xs text-on-surface-variant">料号</Label>
            <View className="bg-surface-container rounded-lg px-3 py-2">
              <Input
                className="w-full bg-transparent border-none p-0 text-sm text-on-surface"
                placeholder="请输入料号"
                value={formData.part_number}
                onInput={(e) => setFormData({ ...formData, part_number: e.detail.value })}
              />
            </View>
          </View>

          <View className="flex flex-col gap-1">
            <Label className="text-xs text-on-surface-variant">客户</Label>
            <View className="bg-surface-container rounded-lg px-3 py-2">
              <Input
                className="w-full bg-transparent border-none p-0 text-sm text-on-surface"
                placeholder="请输入客户名称"
                value={formData.customer_name}
                onInput={(e) => setFormData({ ...formData, customer_name: e.detail.value })}
              />
            </View>
          </View>

          <View className="flex gap-3">
            <View className="flex-1 flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">数量</Label>
              <View className="bg-surface-container rounded-lg px-3 py-2">
                <Input
                  className="w-full bg-transparent border-none p-0 text-sm text-on-surface"
                  type="number"
                  placeholder="0"
                  value={formData.quantity.toString()}
                  onInput={(e) => setFormData({ ...formData, quantity: parseInt(e.detail.value) || 0 })}
                />
              </View>
            </View>

            <View className="flex-1 flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">优先级</Label>
              <Select
                value={formData.priority.toString()}
                onValueChange={(value) => setFormData({ ...formData, priority: parseInt(value) })}
              >
                <SelectTrigger className="bg-surface-container rounded-lg h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">P0 - 紧急</SelectItem>
                  <SelectItem value="1">P1 - 高</SelectItem>
                  <SelectItem value="2">P2 - 中</SelectItem>
                  <SelectItem value="3">P3 - 低</SelectItem>
                </SelectContent>
              </Select>
            </View>
          </View>

          <View className="flex flex-col gap-1">
            <Label className="text-xs text-on-surface-variant">交期</Label>
            <Picker
              mode="date"
              start={todayBeijingDate()}
              end="2100-12-31"
              value={formData.deadline || todayBeijingDate()}
              onChange={(e) => setFormData({ ...formData, deadline: e.detail.value })}
            >
              <View className="bg-surface-container rounded-lg px-3 py-2 flex flex-row items-center justify-between">
                <Text className={`text-sm ${formData.deadline ? 'text-on-surface' : 'text-on-surface-variant'}`}>
                  {formData.deadline || '请选择交期'}
                </Text>
                <CalendarDays size={16} color="#8b93a1" />
              </View>
            </Picker>
          </View>
        </View>

        <DialogFooter className="gap-2">
          <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
            <Text>取消</Text>
          </Button>
          <Button className="flex-1" onClick={handleSubmit}>
            <Text>{isEdit ? '保存' : '创建'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
