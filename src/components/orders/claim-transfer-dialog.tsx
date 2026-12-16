import { useEffect, useMemo, useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Order } from './types'

interface Employee {
  id: number
  name: string
  employee_no?: string | null
  position?: string | null
  is_active?: boolean
}

interface ClaimTransferDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: Order | null
  onTransfer: (employee: { id: number; name: string }) => Promise<boolean>
  onRelease: () => Promise<boolean>
}

/** 转交 / 退出接取（多人协作：只处理本人那一条记录，强制留痕由后端写操作日志） */
export function ClaimTransferDialog({ open, onOpenChange, order, onTransfer, onRelease }: ClaimTransferDialogProps) {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [keyword, setKeyword] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setKeyword('')
    setLoading(true)
    Network.request({ url: '/api/auth/employees', method: 'GET' })
      .then((res) => {
        const list = res.data?.data
        setEmployees(Array.isArray(list) ? list.filter((e: Employee) => e.is_active !== false) : [])
      })
      .catch(() => setEmployees([]))
      .finally(() => setLoading(false))
  }, [open])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return employees.filter((e) => {
      const takenIds = order?.claimer_ids || (order?.claimers || []).map((c) => c.employeeId) || []
      if (takenIds.some((id) => Number(id) === Number(e.id))) return false
      if (!kw) return true
      return (
        String(e.name || '').toLowerCase().includes(kw) ||
        String(e.employee_no || '').toLowerCase().includes(kw) ||
        String(e.position || '').toLowerCase().includes(kw)
      )
    })
  }, [employees, keyword, order?.claimer_ids, order?.claimers])

  const handleTransfer = async (employee: Employee) => {
    setSubmitting(true)
    try {
      const ok = await onTransfer({ id: employee.id, name: employee.name })
      if (ok) onOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  const handleRelease = async () => {
    const result = await Taro.showModal({
      title: '退出接取',
      content:
        (order?.claimer_names || []).filter(Boolean).length > 1
          ? '退出后其他接取人仍继续负责该订单，确定退出吗？'
          : '如果你是唯一接取人，退出后该订单回到「可接取」，确定退出吗？',
    })
    if (!result.confirm) return
    setSubmitting(true)
    try {
      const ok = await onRelease()
      if (ok) onOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full">
        <DialogHeader>
          <DialogTitle>转交 / 退出接取</DialogTitle>
          <DialogDescription>
            {order
              ? `${order.order_no} · 已接取：${(order.claimer_names || []).filter(Boolean).join('、') || '暂无人接取'}（可多人协作，转交只影响你自己那一条）`
              : ''}
          </DialogDescription>
        </DialogHeader>

        <Input
          className="w-full"
          value={keyword}
          placeholder="搜索同事姓名 / 工号 / 岗位"
          onInput={(e) => setKeyword(e.detail.value)}
        />

        <ScrollView scrollY style={{ maxHeight: '46vh' }}>
          {loading ? (
            <View className="py-6 flex items-center justify-center">
              <Text className="text-sm text-muted-foreground">加载同事列表...</Text>
            </View>
          ) : filtered.length === 0 ? (
            <View className="py-6 flex items-center justify-center">
              <Text className="text-sm text-muted-foreground">没有可转交的同事</Text>
            </View>
          ) : (
            <View className="flex flex-col">
              {filtered.map((employee) => (
                <View
                  key={employee.id}
                  className="flex items-center justify-between py-3 border-b border-border"
                  onClick={() => !submitting && handleTransfer(employee)}
                >
                  <View className="flex flex-col">
                    <Text className="block text-sm text-foreground">{employee.name}</Text>
                    <Text className="block text-xs text-muted-foreground">
                      {[employee.employee_no, employee.position].filter(Boolean).join(' · ') || '无工号'}
                    </Text>
                  </View>
                  <Text className="text-xs" style={{ color: '#2F6BFF' }}>转给他</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>

        <DialogFooter>
          <View className="flex items-center gap-2 w-full">
            <Button variant="outline" className="flex-1 h-10" onClick={() => onOpenChange(false)}>
              <Text className="text-sm">关闭</Text>
            </Button>
            <Button variant="destructive" className="flex-1 h-10" disabled={submitting} onClick={handleRelease}>
              <Text className="text-sm text-white">退出接取</Text>
            </Button>
          </View>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
