import { WebLayout } from '@/web/layout'
import { useState, useEffect, useRef } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { useLiveSync } from '@/hooks/use-live-sync'
import { Pencil, RotateCcw, RefreshCw, ClipboardList, ListChecks, CalendarClock } from 'lucide-react-taro'
import { Checkbox } from '@/components/ui/checkbox'
import { BatchBar } from '@/web/batch-bar'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import { runBulkCreate, runBulkDelete } from '@/web/bulk-actions'
import { ScheduleOrderDialog } from '@/web/schedule-order-dialog'
import { getSessionUser } from '@/utils/session'

/** 排程数据源：订单工序（order_processes），与小程序车间作业同源 */
interface ScheduleRow {
  id: number
  order_id: number
  order_no?: string | null
  customer_name?: string | null
  process_name: string
  sequence?: number
  status: string
  machine_id?: number | null
  machine_name?: string | null
  machine_no?: string | null
  employee_id?: number | null
  employee_name?: string | null
  start_time?: string | null
  end_time?: string | null
  planned_start_time?: string | null
  planned_end_time?: string | null
  scheduled_at?: string | null
  scheduled_by?: string | null
  schedule_state?: 'unscheduled' | 'scheduled' | 'started' | 'finished' | string
  output_quantity?: number
  order_quantity?: number
  progress_percent?: number
  delivery_date?: string | null
}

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

const GRID_COLS = '60px 130px 120px 110px 90px 150px 150px 90px 80px 70px'
const GRID_COLS_BATCH = `28px ${GRID_COLS}`

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: '待开工', color: '#637089' },
  producing: { label: '生产中', color: '#2F6BFF' },
  in_progress: { label: '生产中', color: '#2F6BFF' },
  paused: { label: '已暂停', color: '#F59E0B' },
  completed: { label: '已完成', color: '#16A34A' },
}

const SCHEDULE_STATE_MAP: Record<string, { label: string; color: string }> = {
  unscheduled: { label: '未排程', color: '#8C97AB' },
  scheduled: { label: '已排程', color: '#2F6BFF' },
  started: { label: '已开工', color: '#F59E0B' },
  finished: { label: '已完工', color: '#16A34A' },
}

const fmtTime = (t?: string | null) => {
  if (!t) return '-'
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function WebScheduleContent() {
  const [rows, setRows] = useState<ScheduleRow[]>([])
  const [machines, setMachines] = useState<MachineOption[]>([])
  const [employees, setEmployees] = useState<EmployeeOption[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFilter, setDateFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [onlyScheduled, setOnlyScheduled] = useState(true)

  const [showFormDialog, setShowFormDialog] = useState(false)

  // 批量修改排程
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchStatus, setBatchStatus] = useState('')
  const [batchMachine, setBatchMachine] = useState('')
  const [batchEmployee, setBatchEmployee] = useState('')
  const [showBulkCreate, setShowBulkCreate] = useState(false)
  const [showOrderDialog, setShowOrderDialog] = useState(false)

  // 排程留痕需要操作人（后端优先 token / x-operator-id，这里兜底走 body）
  const operatorId = Number(getSessionUser()?.id) || undefined
  const [current, setCurrent] = useState<ScheduleRow | null>(null)
  const [formData, setFormData] = useState({
    machine_id: '',
    employee_id: '',
    planned_start_time: '',
    planned_end_time: '',
    start_time: '',
    end_time: '',
    output_quantity: '',
    status: 'pending',
  })

  const silentRef = useRef(false)
  useLiveSync(['order_processes'], () => fetchSchedules(), { silentRef })

  useDidShow(() => {
    fetchSchedules()
    fetchOptions()
  })

  useEffect(() => {
    fetchSchedules()
  }, [dateFilter, statusFilter])

  const fetchSchedules = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const params: string[] = []
      if (dateFilter) params.push(`date=${dateFilter}`)
      if (statusFilter !== 'all') params.push(`status=${statusFilter}`)
      const url = `/api/processes/schedule${params.length ? `?${params.join('&')}` : ''}`
      const res = await Network.request({ url, method: 'GET' })
      const data: ScheduleRow[] = res.data?.data || []
      setRows(data)
    } catch (err) {
      console.error('[Web排程] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const fetchOptions = async () => {
    try {
      const [machineRes, employeeRes] = await Promise.all([
        Network.request({ url: '/api/machines', method: 'GET' }),
        Network.request({ url: '/api/auth/employees', method: 'GET' }),
      ])
      setMachines(machineRes.data?.data || [])
      setEmployees(employeeRes.data?.data || [])
    } catch (err) {
      console.error('[Web排程] 选项加载失败:', err)
    }
  }

  const isScheduled = (r: ScheduleRow) =>
    r.schedule_state ? r.schedule_state !== 'unscheduled' : Boolean(r.machine_id || r.employee_id || r.planned_start_time)

  const visibleRows = onlyScheduled ? rows.filter(isScheduled) : rows

  const scheduledCount = rows.filter(isScheduled).length
  const startedCount = rows.filter((r) => r.schedule_state === 'started').length
  const todayStr = new Date().toISOString().split('T')[0]
  const todayCount = rows.filter((r) => (r.planned_start_time || r.start_time || '').startsWith(todayStr)).length

  const handleEdit = (item: ScheduleRow) => {
    setCurrent(item)
    setFormData({
      machine_id: item.machine_id ? String(item.machine_id) : '',
      employee_id: item.employee_id ? String(item.employee_id) : '',
      // 排程弹窗编辑的是「计划时间」，实际开工/完工时间由车间报工写入，只读展示
      planned_start_time: item.planned_start_time ? item.planned_start_time.substring(0, 16).replace('T', ' ') : '',
      planned_end_time: item.planned_end_time ? item.planned_end_time.substring(0, 16).replace('T', ' ') : '',
      start_time: item.start_time ? item.start_time.substring(0, 16).replace('T', ' ') : '',
      end_time: item.end_time ? item.end_time.substring(0, 16).replace('T', ' ') : '',
      // 排程提交即计入加工数量：默认填订单数量（工序已有产出则沿用），可按实际微调
      output_quantity: String(item.output_quantity || item.order_quantity || ''),
      status: item.status || 'pending',
    })
    setShowFormDialog(true)
  }

  const toIso = (value: string): string | null => {
    if (!value.trim()) return null
    const normalized = value.trim().replace(' ', 'T')
    const d = new Date(normalized)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }

  const handleSave = async () => {
    if (!current) return
    if (formData.planned_start_time && !toIso(formData.planned_start_time)) {
      Taro.showToast({ title: '计划开始格式应为 2026-11-20 08:00', icon: 'none' })
      return
    }
    if (formData.planned_end_time && !toIso(formData.planned_end_time)) {
      Taro.showToast({ title: '计划结束格式应为 2026-11-20 17:00', icon: 'none' })
      return
    }
    try {
      await Network.request({
        url: `/api/processes/${current.id}`,
        method: 'PUT',
        data: {
          machine_id: formData.machine_id ? Number(formData.machine_id) : null,
          employee_id: formData.employee_id ? Number(formData.employee_id) : null,
          planned_start_time: toIso(formData.planned_start_time),
          planned_end_time: toIso(formData.planned_end_time),
          // 传了就按这个数量计入产出；留空则后端自动按订单数量带入
          output_quantity:
            formData.output_quantity.trim() === '' ? undefined : Math.max(0, Number(formData.output_quantity) || 0),
          status: formData.status,
          operator_id: operatorId,
        },
      })
      setShowFormDialog(false)
      fetchSchedules()
      Taro.showToast({ title: '排程已保存并计入加工数量', icon: 'success' })
    } catch (err) {
      console.error('[保存排程] 失败:', err)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    }
  }

  const handleClear = async (item: ScheduleRow) => {
    try {
      await Network.request({
        url: `/api/processes/${item.id}`,
        method: 'PUT',
        data: {
          machine_id: null,
          employee_id: null,
          planned_start_time: null,
          planned_end_time: null,
          operator_id: operatorId,
        },
      })
      fetchSchedules()
      Taro.showToast({ title: '已取消排程', icon: 'success' })
    } catch (err) {
      console.error('[取消排程] 失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const metricCards = [
    { title: '工序总数', value: rows.length },
    { title: '已排程', value: scheduledCount },
    { title: '已开工', value: startedCount },
    { title: '今日排程', value: todayCount },
  ]

  // ===== 批量修改排程 =====
  const selectedIdList = Object.keys(selectedIds)
    .filter((key) => selectedIds[key])
    .map((key) => Number(key))
  const selectedCount = selectedIdList.length

  const handleBulkCreate = async (newRows: Array<Record<string, string>>) => {
    const data = await runBulkCreate('/api/processes/bulk', newRows)
    if (data) fetchSchedules()
  }

  const handleBulkDelete = async () => {
    const ok = await runBulkDelete('/api/processes/batch-delete', selectedIdList, '工序')
    if (ok) {
      setSelectedIds({})
      fetchSchedules()
    }
  }

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const toggleSelectAll = () => {
    if (visibleRows.length > 0 && selectedCount === visibleRows.length) {
      setSelectedIds({})
      return
    }
    const next: Record<string, boolean> = {}
    visibleRows.forEach((row) => {
      next[String(row.id)] = true
    })
    setSelectedIds(next)
  }

  const toggleBatchMode = () => {
    setBatchMode((prev) => !prev)
    setSelectedIds({})
    setBatchStatus('')
    setBatchMachine('')
    setBatchEmployee('')
  }

  const handleBatchApply = async (patch: Record<string, unknown>) => {
    if (!selectedIdList.length) {
      Taro.showToast({ title: '请先选择工序', icon: 'none' })
      return
    }
    setBatchBusy(true)
    try {
      const res = await Network.request({
        url: '/api/processes/batch-update',
        method: 'POST',
        data: { ids: selectedIdList, patch, operator_id: operatorId },
      })
      const count = res.data?.data?.count ?? selectedIdList.length
      Taro.showToast({ title: `已更新 ${count} 道工序`, icon: 'success' })
      setSelectedIds({})
      fetchSchedules()
    } catch (err) {
      console.error('[批量修改排程] 失败:', err)
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatchBusy(false)
    }
  }

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Metrics */}
        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
          {metricCards.map((m) => (
            <Card key={m.title}>
              <CardContent style={{ padding: '18px 20px' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>{m.title}</Text>
                <Text style={{ display: 'block', fontSize: '26px', fontWeight: 700, color: '#152033', marginTop: '6px' }}>
                  {m.value}
                </Text>
              </CardContent>
            </Card>
          ))}
        </View>

        {/* Filters */}
        <Card>
          <CardContent style={{ padding: '14px 20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <View style={{ width: '160px' }}>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="日期 2026-11-20"
                  value={dateFilter}
                  onInput={(e) => setDateFilter(e.detail.value)}
                />
              </View>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger style={{ width: '130px' }}>
                  <SelectValue placeholder="状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态</SelectItem>
                  <SelectItem value="pending">待开工</SelectItem>
                  <SelectItem value="producing">生产中</SelectItem>
                  <SelectItem value="completed">已完成</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant={onlyScheduled ? 'default' : 'outline'}
                onClick={() => setOnlyScheduled((v) => !v)}
                style={{ height: '36px' }}
              >
                <Text style={{ fontSize: '13px', color: onlyScheduled ? '#FFFFFF' : '#152033' }}>
                  {onlyScheduled ? '仅看已排程' : '显示全部工序'}
                </Text>
              </Button>
              <Button
                variant={batchMode ? 'default' : 'outline'}
                onClick={toggleBatchMode}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ListChecks size={14} color={batchMode ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '13px', color: batchMode ? '#FFFFFF' : undefined }}>
                    {batchMode ? '退出批量' : '批量修改'}
                  </Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => setShowOrderDialog(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <CalendarClock size={14} color="#152033" />
                  <Text style={{ fontSize: '13px' }}>按订单带出工序排程</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => setShowBulkCreate(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ClipboardList size={14} color="#152033" />
                  <Text style={{ fontSize: '13px' }}>批量新增工序</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={fetchSchedules} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <RefreshCw size={14} color="#152033" />
                  <Text style={{ fontSize: '13px' }}>刷新</Text>
                </View>
              </Button>
              <View style={{ flex: 1 }} />
              <Button
                variant="outline"
                onClick={() => Taro.redirectTo({ url: '/pages/web-orders/index' })}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ClipboardList size={14} color="#152033" />
                  <Text style={{ fontSize: '13px' }}>到订单里加工序</Text>
                </View>
              </Button>
            </View>
            <Text style={{ display: 'block', fontSize: '12px', color: '#8C97AB', marginTop: '10px' }}>
              排程与车间小程序同源：这里为订单工序指派机台、操作人与起止时间，车间端立即同步
            </Text>
          </CardContent>
        </Card>

        {/* Table */}
        <Card>
          <CardContent style={{ padding: '0' }}>
            <View style={{ overflowX: 'auto' }}>
            <View
              style={{
                display: 'grid',
                gridTemplateColumns: batchMode ? GRID_COLS_BATCH : GRID_COLS,
                minWidth: '1080px',
                padding: '12px 16px',
                backgroundColor: '#F6F8FB',
                borderBottom: '1px solid #E6EAF2',
                gap: '8px',
              }}
            >
              {batchMode && (
                <Checkbox
                  checked={visibleRows.length > 0 && selectedCount === visibleRows.length}
                  onCheckedChange={toggleSelectAll}
                />
              )}
              {['工序ID', '订单号', '工序', '机台', '操作人', '计划时间', '实际时间', '排程状态', '工序状态', '操作'].map((h) => (
                <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>
                  {h}
                </Text>
              ))}
            </View>
            </View>
            {loading ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
              </View>
            ) : visibleRows.length === 0 ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>
                  {onlyScheduled
                    ? '当前还没有已排程的工序：点上方「按订单带出工序排程」按顺序排，或点「显示全部工序」逐条排'
                    : '暂无工序数据，请先在订单详情里给这张单加好工序'}
                </Text>
              </View>
            ) : (
              visibleRows.map((item) => {
                const sInfo = STATUS_MAP[item.status] || STATUS_MAP.pending
                return (
                  <View
                    key={item.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: batchMode ? GRID_COLS_BATCH : GRID_COLS,
                      minWidth: '1080px',
                      padding: '12px 16px',
                      borderBottom: '1px solid #F0F3F7',
                      gap: '8px',
                      alignItems: 'center',
                    }}
                  >
                    {batchMode && (
                      <Checkbox checked={!!selectedIds[String(item.id)]} onCheckedChange={() => toggleSelect(item.id)} />
                    )}
                    <Text style={{ fontSize: '13px', color: '#637089' }}>#{item.id}</Text>
                    <Text style={{ fontSize: '13px', color: '#2F6BFF' }}>{item.order_no || '-'}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033' }}>
                      {item.process_name}
                      {item.sequence !== undefined ? ` (${item.sequence})` : ''}
                    </Text>
                    <Text style={{ fontSize: '13px', color: item.machine_name ? '#152033' : '#8C97AB' }}>
                      {item.machine_name || '未指派'}
                    </Text>
                    <Text style={{ fontSize: '13px', color: item.employee_name ? '#152033' : '#8C97AB' }}>
                      {item.employee_name || '未指派'}
                    </Text>
                    <View>
                      <Text style={{ display: 'block', fontSize: '12px', color: '#152033' }}>
                        {fmtTime(item.planned_start_time)}
                      </Text>
                      <Text style={{ display: 'block', fontSize: '11px', color: '#8C97AB' }}>
                        至 {fmtTime(item.planned_end_time)}
                      </Text>
                    </View>
                    <View>
                      <Text style={{ display: 'block', fontSize: '12px', color: '#637089' }}>
                        {fmtTime(item.start_time)}
                      </Text>
                      <Text style={{ display: 'block', fontSize: '11px', color: '#8C97AB' }}>
                        至 {fmtTime(item.end_time)}
                      </Text>
                    </View>
                    <Badge
                      variant="outline"
                      style={{
                        borderColor: (SCHEDULE_STATE_MAP[item.schedule_state || 'unscheduled'] || SCHEDULE_STATE_MAP.unscheduled).color,
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: '11px',
                          color: (SCHEDULE_STATE_MAP[item.schedule_state || 'unscheduled'] || SCHEDULE_STATE_MAP.unscheduled).color,
                        }}
                      >
                        {(SCHEDULE_STATE_MAP[item.schedule_state || 'unscheduled'] || SCHEDULE_STATE_MAP.unscheduled).label}
                        {item.progress_percent ? ` ${item.progress_percent}%` : ''}
                      </Text>
                    </Badge>
                    <Badge variant="outline" style={{ borderColor: sInfo.color, justifyContent: 'center' }}>
                      <Text style={{ fontSize: '11px', color: sInfo.color }}>{sInfo.label}</Text>
                    </Badge>
                    <View style={{ display: 'flex', flexDirection: 'row', gap: '10px' }}>
                      <View onClick={() => handleEdit(item)} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Pencil size={14} color="#2F6BFF" />
                      </View>
                      <View onClick={() => handleClear(item)} style={{ padding: '4px', cursor: 'pointer' }}>
                        <RotateCcw size={14} color="#EF4444" />
                      </View>
                    </View>
                  </View>
                )
              })
            )}
          </CardContent>
        </Card>
      </View>

      {/* Edit Dialog */}
      <Dialog open={showFormDialog} onOpenChange={setShowFormDialog}>
        <DialogContent style={{ maxWidth: '520px' }}>
          <DialogHeader>
            <DialogTitle>
              排程 {current?.order_no ? `${current.order_no} · ` : ''}
              {current?.process_name}
            </DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 0' }}>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>机台</Text>
                <Select
                  value={formData.machine_id || 'none'}
                  onValueChange={(v) => setFormData({ ...formData, machine_id: v === 'none' ? '' : v })}
                >
                  <SelectTrigger style={{ width: '100%' }}>
                    <SelectValue placeholder="选择机台" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不指派</SelectItem>
                    {machines.map((m) => (
                      <SelectItem key={m.id} value={String(m.id)}>
                        {m.name}
                        {m.machine_no ? ` (${m.machine_no})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>操作人</Text>
                <Select
                  value={formData.employee_id || 'none'}
                  onValueChange={(v) => setFormData({ ...formData, employee_id: v === 'none' ? '' : v })}
                >
                  <SelectTrigger style={{ width: '100%' }}>
                    <SelectValue placeholder="选择操作人" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不指派</SelectItem>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={String(e.id)}>
                        {e.name}
                        {e.employee_no ? ` (${e.employee_no})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>
            </View>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>计划开始</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="2026-11-20 08:00"
                  value={formData.planned_start_time}
                  onInput={(e) => setFormData({ ...formData, planned_start_time: e.detail.value })}
                />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>计划结束</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  placeholder="2026-11-20 17:00"
                  value={formData.planned_end_time}
                  onInput={(e) => setFormData({ ...formData, planned_end_time: e.detail.value })}
                />
              </View>
            </View>
            <View
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                backgroundColor: '#F6F8FB',
                borderRadius: '8px',
                padding: '10px 12px',
              }}
            >
              <Text style={{ fontSize: '12px', color: '#637089' }}>
                实际开工：{fmtTime(current?.start_time)}　实际完工：{fmtTime(current?.end_time)}
              </Text>
              <Text style={{ fontSize: '12px', color: '#8C97AB' }}>
                计划时间由排程填写；实际开工/完工时间由车间开工报工自动写入，不会互相覆盖
              </Text>
              {current?.scheduled_by ? (
                <Text style={{ fontSize: '12px', color: '#8C97AB' }}>
                  上次排程人：{current.scheduled_by}　{fmtTime(current.scheduled_at)}
                </Text>
              ) : null}
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>加工数量（排程即计入产出）</Text>
              <Input
                className="w-full"
                style={{ fontSize: '13px' }}
                placeholder={`默认按订单数量 ${current?.order_quantity ?? '-'}`}
                value={formData.output_quantity}
                onInput={(e) => setFormData({ ...formData, output_quantity: e.detail.value })}
              />
            </View>
            <View
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: 'rgba(47,107,255,0.08)',
                borderRadius: '8px',
                padding: '8px 10px',
              }}
            >
              <Text style={{ fontSize: '12px', color: '#2F6BFF' }}>
                保存排程后：这道工序直接算作已加工，产出按上面的数量计入（默认=订单数量），订单推进为「生产中」，不需要再手工报工
              </Text>
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>工序状态</Text>
              <Select value={formData.status} onValueChange={(v) => setFormData({ ...formData, status: v })}>
                <SelectTrigger style={{ width: '100%' }}>
                  <SelectValue placeholder="状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">待开工</SelectItem>
                  <SelectItem value="producing">生产中</SelectItem>
                  <SelectItem value="paused">已暂停</SelectItem>
                  <SelectItem value="completed">已完成</SelectItem>
                </SelectContent>
              </Select>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowFormDialog(false)}>
              <Text>取消</Text>
            </Button>
            <Button onClick={handleSave}>
              <Text style={{ color: '#FFFFFF' }}>保存</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ScheduleOrderDialog
        open={showOrderDialog}
        onOpenChange={setShowOrderDialog}
        onDone={fetchSchedules}
      />
      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title="批量新增工序（可跨订单）"
        fields={[
          { key: 'order_no', label: '订单号', required: true },
          { key: 'process_name', label: '工序名称', required: true },
          { key: 'machine_name', label: '机台(名称/编号)' },
          { key: 'operator_name', label: '操作人(姓名/工号)' },
          { key: 'cavity_count', label: '模穴数' },
          { key: 'notes', label: '备注' },
        ]}
        sample={'PO-C123456-1000001\t粗车\tCNC加工中心-01\t杨龙龙\t1\t按图纸加工'}
        hint="订单号需已存在于系统；同一订单的多道工序可连续多行。"
        onSubmit={handleBulkCreate}
      />

      {batchMode && (
        <BatchBar
          selectedCount={selectedCount}
          total={visibleRows.length}
          busy={batchBusy}
          onSelectAll={toggleSelectAll}
          onExit={toggleBatchMode}
        >
          <Select value={batchStatus} onValueChange={setBatchStatus}>
            <SelectTrigger style={{ width: '112px', height: '28px' }}>
              <SelectValue placeholder="批量状态" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">待处理</SelectItem>
              <SelectItem value="in_progress">进行中</SelectItem>
              <SelectItem value="completed">已完成</SelectItem>
              <SelectItem value="exception">异常</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={batchBusy || !batchStatus}
            onClick={() => void handleBatchApply({ status: batchStatus })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用状态</Text>
          </Button>

          <Select value={batchMachine} onValueChange={setBatchMachine}>
            <SelectTrigger style={{ width: '140px', height: '28px' }}>
              <SelectValue placeholder="批量机台" />
            </SelectTrigger>
            <SelectContent>
              {machines.map((machine) => (
                <SelectItem key={machine.id} value={String(machine.id)}>
                  {machine.machine_no || machine.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={batchBusy || !batchMachine}
            onClick={() => void handleBatchApply({ machine_id: Number(batchMachine) })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用机台</Text>
          </Button>

          <Select value={batchEmployee} onValueChange={setBatchEmployee}>
            <SelectTrigger style={{ width: '140px', height: '28px' }}>
              <SelectValue placeholder="批量操作人" />
            </SelectTrigger>
            <SelectContent>
              {employees.map((employee) => (
                <SelectItem key={employee.id} value={String(employee.id)}>
                  {employee.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={batchBusy || !batchEmployee}
            onClick={() => void handleBatchApply({ employee_id: Number(batchEmployee) })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用操作人</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy || !selectedCount}
            onClick={() => void handleBulkDelete()}
            style={{ height: '28px', borderColor: '#FCA5A5' }}
          >
            <Text style={{ fontSize: '12px', color: '#DC2626' }}>删除所选</Text>
          </Button>
        </BatchBar>
      )}

    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebSchedulePage() {
  return (
    <WebLayout>
      <WebScheduleContent />
    </WebLayout>
  )
}
