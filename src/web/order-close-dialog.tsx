import { useEffect, useState } from 'react'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Network } from '@/network'
import type { Order } from '@/components/orders/types'

interface OrderCloseDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: Order | null
  onDone?: () => void
}

/**
 * 订单结单（车间动态平衡）
 * - 工序未全部完成、首件未确认、外协未闭环、账面未到料都不再死锁，改为「确认项」；
 * - 首次提交返回 409 + blockers，这里原样展示，用户确认后再带 force 提交；
 * - 强制结单必须填写原因，后端会写进操作日志/状态日志。
 */
export function OrderCloseDialog({ open, onOpenChange, order, onDone }: OrderCloseDialogProps) {
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [blockers, setBlockers] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const remain = Number(order?.quantity || 0) - Number(order?.completed_quantity || 0)
    setQuantity(String(remain > 0 ? remain : 0))
    setReason('')
    setBlockers([])
  }, [open, order?.id, order?.quantity, order?.completed_quantity])

  const handleClose = async () => {
    if (!order) return
    const qty = Number(quantity) || 0
    if (qty < 0) {
      Taro.showToast({ title: '结单数量不能为负数', icon: 'none' })
      return
    }
    const force = blockers.length > 0
    if (force && !reason.trim()) {
      Taro.showToast({ title: '请填写结单原因/备注（会写入操作日志）', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      const res = await Network.request({
        url: `/api/orders/${order.id}/close`,
        method: 'POST',
        data: { quantity: qty, note: reason.trim(), force },
      })
      const body: any = res.data || {}
      console.log('[订单结单] 响应:', body)
      if (body.code === 409 && body.data?.needConfirm) {
        setBlockers(body.data.blockers || [])
        Taro.showToast({ title: '还有未完成项，确认原因后再点一次结单', icon: 'none', duration: 3000 })
        return
      }
      if (body.code === 200) {
        Taro.showToast({ title: body.msg || '已结单', icon: 'success' })
        onOpenChange(false)
        onDone?.()
        return
      }
      Taro.showToast({ title: body.msg || '结单失败', icon: 'none', duration: 3000 })
    } catch (err: any) {
      console.error('[订单结单] 失败:', err)
      Taro.showToast({ title: err?.message || '结单失败', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={{ maxWidth: '520px', width: '92vw' }}>
        <DialogHeader>
          <DialogTitle>订单结单 - {order?.order_no || ''}</DialogTitle>
        </DialogHeader>
        <View style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '6px' }}>
          <Text style={{ fontSize: '12px', color: '#637089' }}>
            工序没全部完成也能结单：系统会把未完成项列出来让你确认，确认后正常结单并留痕，不会卡住。
          </Text>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <Text style={{ fontSize: '11px', color: '#637089' }}>结单数量（实际完成数）</Text>
            <Input value={quantity} onInput={(e: any) => setQuantity(e.detail.value)} placeholder="例如 18" />
          </View>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <Text style={{ fontSize: '11px', color: '#637089' }}>
              结单原因 / 备注{blockers.length > 0 ? '（必填）' : '（选填）'}
            </Text>
            <Input
              value={reason}
              onInput={(e: any) => setReason(e.detail.value)}
              placeholder="如：昨天已加工完，今天补流程入账；或客户只要 18 件"
            />
          </View>
          {blockers.length > 0 ? (
            <View style={{ backgroundColor: '#FFF7ED', border: '1px solid #FED7AA', borderRadius: '8px', padding: '10px' }}>
              <Text style={{ fontSize: '11px', color: '#B45309', display: 'block', marginBottom: '4px' }}>
                当前还有这些情况（确认后可继续结单）：
              </Text>
              {blockers.map((item) => (
                <Text key={item} style={{ fontSize: '11px', color: '#B45309', display: 'block' }}>
                  · {item}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            <Text style={{ fontSize: '12px' }}>取消</Text>
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void handleClose()}>
            <Text style={{ fontSize: '12px', color: '#fff' }}>
              {busy ? '结单中…' : blockers.length > 0 ? '确认结单（已了解上述情况）' : '结单'}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
