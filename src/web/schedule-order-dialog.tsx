import { useEffect, useMemo, useState } from 'react'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { getSessionUser } from '@/utils/session'
import { Search, CalendarClock } from 'lucide-react-taro'

interface MachineOption {
  id: number
  name: string
  machine_no?: string
}

interface EmployeeOption {
  id: number
  name: string
  employee_no?: string
}

interface OrderLite {
  id: number
  order_no: string
  customer_name?: string | null
  product_name?: string | null
  part_number?: string | null
  quantity?: number
  status?: string
  delivery_date?: string | null
}

interface ProcessLite {
  id: number
  process_name: string
  sequence?: number
  status: string
  machine_id?: number | null
  machine_name?: string | null
  employee_id?: number | null
  output_quantity?: number | null
  planned_start_time?: string | null
  planned_end_time?: string | null
  /** 输入框里正在编辑的原始文本（避免边输边转 ISO 导致回显跳变） */
  plannedStartText?: string
  plannedEndText?: string
  /** 本次排程计入的加工数量（默认订单数量，可微调） */
  outputText?: string
}

interface ScheduleOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}

const COLUMNS = '52px 100px 150px 130px 130px 130px 90px'

const toInputValue = (value?: string | null) => {
  if (!value) return ''
  return value.substring(0, 16).replace('T', ' ')
}

const toIso = (value: string): string | null => {
  if (!value.trim()) return null
  const d = new Date(value.trim().replace(' ', 'T'))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * 按订单带出工序做排程
 * - 左侧选订单 → 自动带出该订单的工序清单（按 sequence 排序，保留工艺顺序）
 * - 每道工序可单独指派机台/操作人/计划起止时间，也可一键套用「统一机台 + 统一日期」
 * - 保存走 /api/processes/batch-schedule，直接写回 order_processes（车间端/订单详情立即同步）
 */
export function ScheduleOrderDialog({ open, onOpenChange, onDone }: ScheduleOrderDialogProps) {
  const [keyword, setKeyword] = useState('')
  const [orders, setOrders] = useState<OrderLite[]>([])
  const [searching, setSearching] = useState(false)
  const [order, setOrder] = useState<OrderLite | null>(null)
  const [processes, setProcesses] = useState<ProcessLite[]>([])
  const [loadingProcesses, setLoadingProcesses] = useState(false)
  const [machines, setMachines] = useState<MachineOption[]>([])
  const [employees, setEmployees] = useState<EmployeeOption[]>([])

  // 统一套用
  const [bulkMachine, setBulkMachine] = useState('')
  const [bulkEmployee, setBulkEmployee] = useState('')
  const [bulkDate, setBulkDate] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setKeyword('')
    setOrders([])
    setOrder(null)
    setProcesses([])
    setBulkMachine('')
    setBulkEmployee('')
    setBulkDate(new Date().toISOString().split('T')[0])
    void fetchOptions()
  }, [open])

  const fetchOptions = async () => {
    try {
      const [machineRes, employeeRes] = await Promise.all([
        Network.request({ url: '/api/machines', method: 'GET' }),
        Network.request({ url: '/api/auth/employees', method: 'GET' }),
      ])
      setMachines(machineRes.data?.data || [])
      setEmployees(employeeRes.data?.data || [])
    } catch (err) {
      console.error('[按订单排程] 选项加载失败:', err)
    }
  }

  const searchOrders = async () => {
    const key = keyword.trim()
    if (!key) {
      Taro.showToast({ title: '输入订单号 / 料号 / 客户名再搜', icon: 'none' })
      return
    }
    setSearching(true)
    try {
      const res = await Network.request({
        url: `/api/orders/search?keyword=${encodeURIComponent(key)}`,
        method: 'GET',
      })
      const list: OrderLite[] = res.data?.data || []
      console.log('[按订单排程] 搜索订单:', list.length, list[0])
      setOrders(list.slice(0, 20))
      if (!list.length) Taro.showToast({ title: '没搜到订单', icon: 'none' })
    } catch (err) {
      console.error('[按订单排程] 搜索失败:', err)
    } finally {
      setSearching(false)
    }
  }

  const pickOrder = async (item: OrderLite) => {
    setOrder(item)
    setLoadingProcesses(true)
    try {
      const res = await Network.request({ url: `/api/processes/order/${item.id}`, method: 'GET' })
      const list: ProcessLite[] = res.data?.data || []
      console.log('[按订单排程] 带出工序:', list.length)
      setProcesses(
        list.map((row) => ({
          ...row,
          plannedStartText: toInputValue(row.planned_start_time),
          plannedEndText: toInputValue(row.planned_end_time),
          outputText: String(Number(row.output_quantity) || Number(item.quantity) || ''),
        })),
      )
      if (!list.length) Taro.showToast({ title: '这张单还没有工序，请先到订单里加工序', icon: 'none', duration: 2500 })
    } catch (err) {
      console.error('[按订单排程] 工序加载失败:', err)
    } finally {
      setLoadingProcesses(false)
    }
  }

  const patchRow = (id: number, patch: Partial<ProcessLite>) => {
    setProcesses((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const applyBulk = () => {
    if (!processes.length) return
    // 统一日期 + 顺序：从当天 08:00 开始，每道工序顺延 4 小时（可后续单独微调）
    const baseDate = bulkDate || new Date().toISOString().split('T')[0]
    let cursor = new Date(`${baseDate}T08:00:00`)
    setProcesses((prev) =>
      prev.map((row) => {
        const start = new Date(cursor.getTime())
        const end = new Date(start.getTime() + 4 * 60 * 60 * 1000)
        cursor = end
        return {
          ...row,
          plannedStartText: toInputValue(start.toISOString()),
          plannedEndText: toInputValue(end.toISOString()),
          outputText: row.outputText || String(Number(order?.quantity) || ''),
          machine_id: bulkMachine ? Number(bulkMachine) : row.machine_id ?? null,
          machine_name: bulkMachine
            ? machines.find((m) => String(m.id) === bulkMachine)?.name || row.machine_name || null
            : row.machine_name ?? null,
          employee_id: bulkEmployee ? Number(bulkEmployee) : row.employee_id ?? null,
          planned_start_time: start.toISOString(),
          planned_end_time: end.toISOString(),
        }
      }),
    )
    Taro.showToast({ title: '已按顺序套用，可逐行微调', icon: 'none' })
  }

  const submit = async () => {
    if (!order) {
      Taro.showToast({ title: '请先选择订单', icon: 'none' })
      return
    }
    if (!processes.length) {
      Taro.showToast({ title: '这张单没有工序可排程', icon: 'none' })
      return
    }
    const items = processes
      .filter((row) => row.machine_id || row.employee_id || row.planned_start_time)
      .map((row) => ({
        id: row.id,
        machine_id: row.machine_id ?? null,
        employee_id: row.employee_id ?? null,
        planned_start_time: row.planned_start_time ?? null,
        planned_end_time: row.planned_end_time ?? null,
        quantity: row.outputText === '' || row.outputText === undefined ? null : Math.max(0, Number(row.outputText) || 0),
      }))
    if (!items.length) {
      Taro.showToast({ title: '还没有填任何机台或计划时间', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      const res = await Network.request({
        url: '/api/processes/batch-schedule',
        method: 'POST',
        data: { items, operator_id: Number(getSessionUser()?.id) || undefined },
      })
      const body: any = res.data || {}
      console.log('[按订单排程] 保存响应:', body)
      if (body.code === 200) {
        Taro.showToast({ title: body.msg || '排程已保存并计入加工数量', icon: 'success' })
        onOpenChange(false)
        onDone?.()
      } else {
        Taro.showToast({ title: body.msg || '排程保存失败', icon: 'none', duration: 2500 })
      }
    } catch (err: any) {
      console.error('[按订单排程] 保存失败:', err)
      Taro.showToast({ title: err?.errMsg || '排程保存失败', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  const machineOptions = useMemo(() => machines, [machines])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={{ maxWidth: '900px' }}>
        <DialogHeader>
          <DialogTitle>按订单带出工序排程</DialogTitle>
        </DialogHeader>

        <View style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '4px 0' }}>
          {/* 搜索区 */}
          <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Input
                className="w-full"
                style={{ fontSize: '13px' }}
                placeholder="输入订单号 / 料号 / 客户名，例如 PO-C123456-1000001"
                value={keyword}
                onInput={(e) => setKeyword(e.detail.value)}
              />
            </View>
            <Button variant="outline" disabled={searching} onClick={() => void searchOrders()} style={{ height: '36px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                <Search size={14} color="#152033" />
                <Text style={{ fontSize: '13px' }}>{searching ? '搜索中' : '搜索订单'}</Text>
              </View>
            </Button>
          </View>

          {orders.length > 0 && !order && (
            <View
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                maxHeight: '220px',
                overflowY: 'auto',
                border: '1px solid #E6EAF2',
                borderRadius: '10px',
                padding: '8px',
              }}
            >
              {orders.map((item) => (
                <View
                  key={item.id}
                  onClick={() => void pickOrder(item)}
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: '#F6F8FB',
                    cursor: 'pointer',
                  }}
                >
                  <Text style={{ fontSize: '13px', fontWeight: 600, color: '#2F6BFF' }}>{item.order_no}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>{item.customer_name || '-'}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>{item.part_number || item.product_name || '-'}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>数量 {item.quantity ?? '-'}</Text>
                  <View style={{ flex: 1 }} />
                  <Text style={{ fontSize: '12px', color: '#8C97AB' }}>点此带出工序</Text>
                </View>
              ))}
            </View>
          )}

          {order && (
            <>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <Badge variant="outline">
                  <Text style={{ fontSize: '12px', color: '#2F6BFF' }}>{order.order_no}</Text>
                </Badge>
                <Text style={{ fontSize: '12px', color: '#637089' }}>{order.customer_name || '-'}</Text>
                <Text style={{ fontSize: '12px', color: '#637089' }}>
                  {order.part_number || order.product_name || '-'}
                </Text>
                <Text style={{ fontSize: '12px', color: '#637089' }}>订单数量 {order.quantity ?? '-'}</Text>
                <Button variant="outline" onClick={() => setOrder(null)} style={{ height: '28px' }}>
                  <Text style={{ fontSize: '12px' }}>重新选订单</Text>
                </Button>
              </View>

              {/* 统一套用 */}
              <View
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: '#F6F8FB',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  flexWrap: 'wrap',
                }}
              >
                <CalendarClock size={14} color="#637089" />
                <Text style={{ fontSize: '12px', color: '#637089' }}>统一套用</Text>
                <Input
                  style={{ width: '140px', fontSize: '12px' }}
                  placeholder="开始日期 2026-11-20"
                  value={bulkDate}
                  onInput={(e) => setBulkDate(e.detail.value)}
                />
                <Select value={bulkMachine} onValueChange={setBulkMachine}>
                  <SelectTrigger style={{ width: '150px', height: '30px' }}>
                    <SelectValue placeholder="统一机台" />
                  </SelectTrigger>
                  <SelectContent>
                    {machineOptions.map((machine) => (
                      <SelectItem key={machine.id} value={String(machine.id)}>
                        {machine.name}
                        {machine.machine_no ? ` (${machine.machine_no})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={bulkEmployee} onValueChange={setBulkEmployee}>
                  <SelectTrigger style={{ width: '140px', height: '30px' }}>
                    <SelectValue placeholder="统一操作人" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((employee) => (
                      <SelectItem key={employee.id} value={String(employee.id)}>
                        {employee.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" onClick={applyBulk} style={{ height: '30px' }}>
                  <Text style={{ fontSize: '12px' }}>按顺序套用（每道 4 小时）</Text>
                </Button>
              </View>

              {/* 工序清单 */}
              <View
                style={{
                  display: 'grid',
                  gridTemplateColumns: COLUMNS,
                  gap: '8px',
                  padding: '8px 10px',
                  backgroundColor: '#F6F8FB',
                  borderRadius: '8px',
                }}
              >
                {['顺序', '工序', '机台', '操作人', '计划开始', '计划结束', '加工数量'].map((h) => (
                  <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>
                    {h}
                  </Text>
                ))}
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '320px', overflowY: 'auto' }}>
                {loadingProcesses ? (
                  <Text style={{ fontSize: '13px', color: '#637089', padding: '20px', textAlign: 'center' }}>
                    工序加载中...
                  </Text>
                ) : processes.length === 0 ? (
                  <Text style={{ fontSize: '13px', color: '#637089', padding: '20px', textAlign: 'center' }}>
                    这张单还没有工序，请先在订单详情里加好工序再来排程
                  </Text>
                ) : (
                  processes.map((row, index) => (
                    <View
                      key={row.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: COLUMNS,
                        gap: '8px',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderBottom: '1px solid #F0F3F7',
                      }}
                    >
                      <Text style={{ fontSize: '12px', color: '#8C97AB' }}>
                        {row.sequence ?? index}
                      </Text>
                      <Text style={{ fontSize: '13px', color: '#152033' }}>{row.process_name}</Text>
                      <Select
                        value={row.machine_id ? String(row.machine_id) : 'none'}
                        onValueChange={(v) =>
                          patchRow(row.id, {
                            machine_id: v === 'none' ? null : Number(v),
                            machine_name:
                              v === 'none' ? null : machines.find((m) => String(m.id) === v)?.name || null,
                          })
                        }
                      >
                        <SelectTrigger style={{ width: '100%', height: '30px' }}>
                          <SelectValue placeholder="选机台" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">不指派</SelectItem>
                          {machineOptions.map((machine) => (
                            <SelectItem key={machine.id} value={String(machine.id)}>
                              {machine.machine_no || machine.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={row.employee_id ? String(row.employee_id) : 'none'}
                        onValueChange={(v) => patchRow(row.id, { employee_id: v === 'none' ? null : Number(v) })}
                      >
                        <SelectTrigger style={{ width: '100%', height: '30px' }}>
                          <SelectValue placeholder="选操作人" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">不指派</SelectItem>
                          {employees.map((employee) => (
                            <SelectItem key={employee.id} value={String(employee.id)}>
                              {employee.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        style={{ width: '100%', fontSize: '12px' }}
                        placeholder="2026-11-20 08:00"
                        value={row.plannedStartText ?? ''}
                        onInput={(e) =>
                          patchRow(row.id, {
                            plannedStartText: e.detail.value,
                            planned_start_time: toIso(e.detail.value),
                          })
                        }
                      />
                      <Input
                        style={{ width: '100%', fontSize: '12px' }}
                        placeholder="2026-11-20 12:00"
                        value={row.plannedEndText ?? ''}
                        onInput={(e) =>
                          patchRow(row.id, {
                            plannedEndText: e.detail.value,
                            planned_end_time: toIso(e.detail.value),
                          })
                        }
                      />
                      <Input
                        style={{ width: '100%', fontSize: '12px' }}
                        placeholder={`默认 ${order.quantity ?? '-'}`}
                        value={row.outputText ?? ''}
                        onInput={(e) => patchRow(row.id, { outputText: e.detail.value })}
                      />
                    </View>
                  ))
                )}
              </View>
            </>
          )}
        </View>

        <DialogFooter>
          <Text style={{ fontSize: '12px', color: '#8C97AB', marginRight: 'auto' }}>
            保存后：机台/计划时间写回工序，并按「加工数量」自动计入产出（默认=订单数量），订单推进为生产中，不会再要求手工报工
          </Text>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            <Text>取消</Text>
          </Button>
          <Button disabled={busy || !order || !processes.length} onClick={() => void submit()}>
            <Text style={{ color: '#FFFFFF' }}>{busy ? '保存中...' : '保存排程'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
