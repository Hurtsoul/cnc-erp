import { useState } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CalendarDays, Replace } from 'lucide-react-taro'
import { normalizeBeijingDate, todayBeijingDate } from '@/utils/date'

interface BatchEditDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  onBatchUpdate: (
    fields: Partial<{
      customer_name: string
      product_name: string
      quantity: number
      priority: number
      status: string
      deadline: string
      part_number: string
    }>,
    replacePartNumber?: { old_part_number: string; new_part_number: string }
  ) => Promise<boolean>
}

const STATUS_OPTIONS = [
  { value: 'pending', label: '待处理' },
  { value: 'producing', label: '生产中' },
  { value: 'completed', label: '已完成' },
]

export function BatchEditDialog({ open, onOpenChange, count, onBatchUpdate }: BatchEditDialogProps) {
  const [enableCustomer, setEnableCustomer] = useState(false)
  const [customerName, setCustomerName] = useState('')
  const [enableProduct, setEnableProduct] = useState(false)
  const [productName, setProductName] = useState('')
  const [enableQuantity, setEnableQuantity] = useState(false)
  const [quantity, setQuantity] = useState('')
  const [enablePriority, setEnablePriority] = useState(false)
  const [priority, setPriority] = useState('2')
  const [enableStatus, setEnableStatus] = useState(false)
  const [status, setStatus] = useState('producing')
  const [enablePartNumber, setEnablePartNumber] = useState(false)
  const [partNumber, setPartNumber] = useState('')
  const [enableDeadline, setEnableDeadline] = useState(false)
  const [deadline, setDeadline] = useState(todayBeijingDate())

  // 料号替换（整体模式以外：将选中订单中 part_number=old 的批量替换为 new）
  const [enableReplace, setEnableReplace] = useState(false)
  const [oldPartNumber, setOldPartNumber] = useState('')
  const [newPartNumber, setNewPartNumber] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const reset = () => {
    setEnableCustomer(false); setCustomerName('')
    setEnableProduct(false); setProductName('')
    setEnableQuantity(false); setQuantity('')
    setEnablePriority(false); setPriority('2')
    setEnableStatus(false); setStatus('producing')
    setEnablePartNumber(false); setPartNumber('')
    setEnableDeadline(false); setDeadline(todayBeijingDate())
    setEnableReplace(false); setOldPartNumber(''); setNewPartNumber('')
  }

  const handleSubmit = async () => {
    const hasFields =
      enableCustomer || enableProduct || enableQuantity || enablePriority || enableStatus || enablePartNumber || enableDeadline

    if (!hasFields && !(enableReplace && oldPartNumber && newPartNumber)) {
      return
    }

    // 料号替换模式：仅需 old/new
    if (!hasFields) {
      if (!enableReplace || !oldPartNumber.trim() || !newPartNumber.trim()) return
      setSubmitting(true)
      const ok = await onBatchUpdate({}, {
        old_part_number: oldPartNumber.trim(),
        new_part_number: newPartNumber.trim(),
      })
      setSubmitting(false)
      if (ok) { reset(); onOpenChange(false) }
      return
    }

    // 勾选字段填值校验
    if ((enableCustomer && !customerName.trim()) ||
        (enableProduct && !productName.trim()) ||
        (enablePartNumber && !partNumber.trim())) {
      return
    }

    const fields: Record<string, unknown> = {}
    if (enableCustomer) fields.customer_name = customerName.trim()
    if (enableProduct) fields.product_name = productName.trim()
    if (enablePartNumber) fields.part_number = partNumber.trim()
    if (enableQuantity && quantity) fields.quantity = parseInt(quantity)
    if (enablePriority) fields.priority = parseInt(priority)
    if (enableStatus) fields.status = status
    if (enableDeadline) fields.deadline = normalizeBeijingDate(deadline) || ''

    const replacePart = enableReplace && oldPartNumber.trim() && newPartNumber.trim()
      ? { old_part_number: oldPartNumber.trim(), new_part_number: newPartNumber.trim() }
      : undefined

    setSubmitting(true)
    const ok = await onBatchUpdate(fields as any, replacePart)
    setSubmitting(false)
    if (ok) { reset(); onOpenChange(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>批量修改订单（{count} 条）</DialogTitle>
        </DialogHeader>

        <View className="flex flex-col gap-4 py-2">
          {/* 整体修改区（按需勾选要修改的字段） */}
          <View className="flex flex-col gap-3">
            {[
              { key: 'enableCustomer', label: '客户', check: enableCustomer, setCheck: setEnableCustomer },
              { key: 'enableProduct', label: '产品名称', check: enableProduct, setCheck: setEnableProduct },
              { key: 'enablePriority', label: '优先级', check: enablePriority, setCheck: setEnablePriority },
              { key: 'enableStatus', label: '状态', check: enableStatus, setCheck: setEnableStatus },
              { key: 'enableQuantity', label: '数量', check: enableQuantity, setCheck: setEnableQuantity },
              { key: 'enablePartNumber', label: '料号', check: enablePartNumber, setCheck: setEnablePartNumber },
              { key: 'enableDeadline', label: '交期', check: enableDeadline, setCheck: setEnableDeadline },
            ].map(item => (
              <View key={item.key} className="flex items-center justify-between">
                <Text className="text-sm">{item.label}</Text>
                <Switch checked={item.check} onCheckedChange={item.setCheck} />
              </View>
            ))}
          </View>

          {enableCustomer && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">客户</Label>
              <View className="bg-surface-container rounded-lg px-3 py-2">
                <Input className="w-full bg-transparent border-none p-0 text-sm text-on-surface" placeholder="新的客户名称" value={customerName} onInput={(e) => setCustomerName(e.detail.value)} />
              </View>
            </View>
          )}

          {enableProduct && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">产品名称</Label>
              <View className="bg-surface-container rounded-lg px-3 py-2">
                <Input className="w-full bg-transparent border-none p-0 text-sm text-on-surface" placeholder="新的产品名称" value={productName} onInput={(e) => setProductName(e.detail.value)} />
              </View>
            </View>
          )}

          {enablePartNumber && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">料号</Label>
              <View className="bg-surface-container rounded-lg px-3 py-2">
                <Input className="w-full bg-transparent border-none p-0 text-sm text-on-surface" placeholder="新的料号" value={partNumber} onInput={(e) => setPartNumber(e.detail.value)} />
              </View>
            </View>
          )}

          {enablePriority && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">优先级</Label>
              <Select value={priority} onValueChange={setPriority}>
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
          )}

          {enableStatus && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">状态</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="bg-surface-container rounded-lg h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </View>
          )}

          {enableQuantity && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">数量</Label>
              <View className="bg-surface-container rounded-lg px-3 py-2">
                <Input className="w-full bg-transparent border-none p-0 text-sm text-on-surface" type="number" placeholder="新的数量" value={quantity} onInput={(e) => setQuantity(e.detail.value)} />
              </View>
            </View>
          )}

          {enableDeadline && (
            <View className="flex flex-col gap-1">
              <Label className="text-xs text-on-surface-variant">交期</Label>
              <Picker mode="date" start={todayBeijingDate()} end="2100-12-31" value={deadline} onChange={(e) => setDeadline(e.detail.value)}>
                <View className="bg-surface-container rounded-lg px-3 py-2 flex flex-row items-center justify-between">
                  <Text className="text-sm text-on-surface">{deadline}</Text>
                  <CalendarDays size={16} color="#8b93a1" />
                </View>
              </Picker>
            </View>
          )}

          {/* 料号替换快捷操作 */}
          <View className="border-t border-border pt-3 flex flex-col gap-2">
            <View className="flex items-center justify-between">
              <View className="flex items-center gap-1">
                <Replace size={14} color="#2F6BFF" />
                <Text className="text-sm font-medium">料号一键替换</Text>
              </View>
              <Switch checked={enableReplace} onCheckedChange={setEnableReplace} />
            </View>
            <Text className="text-xs text-on-surface-variant">
              将选中订单中料号等于「旧料号」的订单，统一替换为「新料号」
            </Text>
            {enableReplace && (
              <View className="flex gap-2">
                <View className="flex-1 flex flex-col gap-1">
                  <View className="bg-surface-container rounded-lg px-3 py-2">
                    <Input className="w-full bg-transparent border-none p-0 text-sm text-on-surface" placeholder="旧料号" value={oldPartNumber} onInput={(e) => setOldPartNumber(e.detail.value)} />
                  </View>
                </View>
                <View className="flex-1 flex flex-col gap-1">
                  <View className="bg-surface-container rounded-lg px-3 py-2">
                    <Input className="w-full bg-transparent border-none p-0 text-sm text-on-surface" placeholder="新料号" value={newPartNumber} onInput={(e) => setNewPartNumber(e.detail.value)} />
                  </View>
                </View>
              </View>
            )}
          </View>
        </View>

        <DialogFooter className="gap-2">
          <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
            <Text>取消</Text>
          </Button>
          <Button className="flex-1" disabled={submitting} onClick={handleSubmit}>
            <Text>{submitting ? '提交中...' : '应用修改'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}