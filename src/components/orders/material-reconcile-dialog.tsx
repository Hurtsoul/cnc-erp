import { useEffect, useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Order } from './types'

export interface MaterialReconcilePayload {
  expected_quantity: number
  received_quantity: number
  diff_quantity: number
  note?: string
}

interface MaterialReconcileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: Order | null
  onSubmit: (payload: MaterialReconcilePayload) => Promise<boolean>
}

/** 来料入库对账：应到 vs 实到，差异强制说明 */
export function MaterialReconcileDialog({ open, onOpenChange, order, onSubmit }: MaterialReconcileDialogProps) {
  const [expected, setExpected] = useState('')
  const [received, setReceived] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open || !order) return
    setExpected(String(order.material_expected_quantity ?? order.quantity ?? ''))
    setReceived(order.material_received_quantity != null ? String(order.material_received_quantity) : '')
    setNote(order.material_reconcile_note || '')
    setSubmitting(false)
  }, [open, order])

  const expectedNum = Number(expected) || 0
  const receivedNum = Number(received) || 0
  const diff = received ? receivedNum - expectedNum : 0
  const hasDiff = Math.abs(diff) > 0.0001

  const handleSubmit = async () => {
    if (expectedNum <= 0) {
      Taro.showToast({ title: '请填写应到数量', icon: 'none' })
      return
    }
    if (!received || receivedNum < 0) {
      Taro.showToast({ title: '请填写本次实点合格到货数', icon: 'none' })
      return
    }
    if (hasDiff && !note.trim()) {
      Taro.showToast({ title: '数量和应到不一致，请填写对账说明', icon: 'none' })
      return
    }
    setSubmitting(true)
    try {
      const ok = await onSubmit({
        expected_quantity: expectedNum,
        received_quantity: receivedNum,
        diff_quantity: diff,
        note: note.trim() || undefined,
      })
      if (ok) onOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full">
        <DialogHeader>
          <DialogTitle>来料对账</DialogTitle>
          <DialogDescription>
            {order ? `${order.order_no} · ${order.part_number || '无料号'}` : ''}
          </DialogDescription>
        </DialogHeader>

        <View className="flex flex-col gap-3">
          <View>
            <Text className="block text-sm text-muted-foreground mb-1">应到数量（下单数）</Text>
            <Input
              className="w-full"
              type="number"
              value={expected}
              placeholder="应到数量"
              onInput={(e) => setExpected(e.detail.value)}
            />
          </View>

          <View>
            <View className="flex items-center justify-between mb-1">
              <Text className="block text-sm text-muted-foreground">本次实点合格到货数</Text>
              <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => setReceived(String(expectedNum))}>
                <Text className="text-xs" style={{ color: '#2F6BFF' }}>按单全收</Text>
              </Button>
            </View>
            <Input
              className="w-full"
              type="number"
              value={received}
              placeholder="点清后填写实际合格到货数"
              onInput={(e) => setReceived(e.detail.value)}
            />
          </View>

          <View
            className="rounded-lg px-3 py-2 flex items-center justify-between"
            style={{ backgroundColor: hasDiff ? 'rgba(239,68,68,0.08)' : 'rgba(22,163,123,0.08)' }}
          >
            <Text className="block text-sm" style={{ color: hasDiff ? '#EF4444' : '#16A37B' }}>
              差异（实到 - 应到）
            </Text>
            <Text className="block text-sm font-semibold" style={{ color: hasDiff ? '#EF4444' : '#16A37B' }}>
              {received ? (diff > 0 ? `+${diff}` : `${diff}`) : '—'}
            </Text>
          </View>

          <View>
            <Text className="block text-sm text-muted-foreground mb-1">
              对账说明{hasDiff ? '（数量不一致，必填）' : '（可选）'}
            </Text>
            <Textarea
              className="w-full"
              value={note}
              maxlength={200}
              placeholder="如：短少 2 件，供应商补货中；或 3 件外观划伤已退回"
              onInput={(e) => setNote(e.detail.value)}
            />
          </View>

          {order?.material_reconciled_at ? (
            <Text className="block text-xs text-muted-foreground">
              上次对账：{order.material_reconciled_by || '-'} · 实到 {order.material_received_quantity ?? '-'} / 应到{' '}
              {order.material_expected_quantity ?? '-'}
              {order.material_reconcile_note ? `（${order.material_reconcile_note}）` : ''}
            </Text>
          ) : null}
        </View>

        <DialogFooter>
          <View className="flex items-center gap-2 w-full">
            <Button variant="outline" className="flex-1 h-10" onClick={() => onOpenChange(false)}>
              <Text className="text-sm">取消</Text>
            </Button>
            <Button className="flex-1 h-10" disabled={submitting} onClick={handleSubmit}>
              <Text className="text-sm text-white">{submitting ? '提交中...' : '确认到货'}</Text>
            </Button>
          </View>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
