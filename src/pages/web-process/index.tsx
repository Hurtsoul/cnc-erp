import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { Search, ListChecks, Plus } from 'lucide-react-taro'
import { Checkbox } from '@/components/ui/checkbox'
import { BatchBar } from '@/web/batch-bar'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import { runBulkCreate, runBulkDelete } from '@/web/bulk-actions'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Order, Process } from '@/components/orders/types'

/** 零件工艺要求（跟随工序流转） */
type PartRequirement = {
  id: number
  item_no: string | null
  material: string | null
  material_color: string | null
  surface_treatment: string | null
  roughness: string | null
  engraving_requirement: string | null
  remark_requirement: string | null
  quantity: number
}

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: '待处理', color: '#F59E0B' },
  in_progress: { label: '进行中', color: '#2F6BFF' },
  completed: { label: '已完成', color: '#16A37B' },
  exception: { label: '异常', color: '#EF4444' },
}

export default function WebProcessPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const selectedOrderRef = useRef<Order | null>(null)
  const [processes, setProcesses] = useState<Process[]>([])
  const [loading, setLoading] = useState(false)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [parts, setParts] = useState<PartRequirement[]>([])
  const [showRequirements, setShowRequirements] = useState(true)

  // 批量修改工序
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchStatus, setBatchStatus] = useState('')
  const [batchMachine, setBatchMachine] = useState('')
  const [batchEmployee, setBatchEmployee] = useState('')
  const [showBulkCreate, setShowBulkCreate] = useState(false)

  // Action dialog
  const [showActionDialog, setShowActionDialog] = useState(false)
  const [actionType, setActionType] = useState<'start' | 'complete' | 'output' | 'exception'>('start')
  const [currentProcess, setCurrentProcess] = useState<Process | null>(null)
  const [actionData, setActionData] = useState({ machineId: '', employeeId: '', outputQuantity: '', notes: '' })

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  const autoSelectedRef = useRef(false)

  useLiveSync(['order_processes', 'attendance_records'], () => {
    void fetchOrders()
    if (selectedOrderRef.current) void handleSelectOrder(selectedOrderRef.current)
  }, { silentRef })


  useDidShow(() => {
    fetchOrders()
  })

  const fetchOrders = async () => {
    try {
      const res = await Network.request({ url: '/api/orders', method: 'GET' })
      const data: Order[] = res.data?.data || res.data || []
      setOrders(data)
      // 首次进入自动选中第一张订单，避免右侧工序区空白
      if (!autoSelectedRef.current && data.length > 0) {
        autoSelectedRef.current = true
        void handleSelectOrder(data[0])
      }
    } catch (err) {
      console.error('[工序] 加载订单失败:', err)
    }
  }

  const handleSelectOrder = async (order: Order) => {
    setSelectedOrder(order)
    selectedOrderRef.current = order
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: `/api/processes/order/${order.id}`, method: 'GET' })
      setProcesses(res.data?.data || res.data || [])
      const itemsRes = await Network.request({ url: `/api/order-items?order_id=${order.id}`, method: 'GET' })
      setParts(itemsRes.data?.data || itemsRes.data || [])
    } catch (err) {
      console.error('[工序] 加载失败:', err)
      setProcesses([])
    } finally {
      setLoading(false)
    }
  }

  const handleAction = (process_: Process, type: 'start' | 'complete' | 'output' | 'exception') => {
    setCurrentProcess(process_)
    setActionType(type)
    setActionData({ machineId: '', employeeId: '', outputQuantity: '', notes: '' })
    setShowActionDialog(true)
  }

  const handleConfirmAction = async () => {
    if (!currentProcess) return
    try {
      const urlMap = {
        start: `/api/processes/${currentProcess.id}/start`,
        complete: `/api/processes/${currentProcess.id}/complete`,
        output: `/api/processes/${currentProcess.id}/report`,
        exception: `/api/processes/${currentProcess.id}/report`,
      }
      const dataMap = {
        start: { machineId: Number(actionData.machineId), employeeId: Number(actionData.employeeId) },
        complete: { outputQuantity: Number(actionData.outputQuantity) },
        output: { report_type: 'OUTPUT', quantity: Number(actionData.outputQuantity), notes: actionData.notes },
        exception: { report_type: 'EXCEPTION', notes: actionData.notes },
      }
      await Network.request({
        url: urlMap[actionType],
        method: 'POST',
        data: dataMap[actionType],
      })
      setShowActionDialog(false)
      // Refresh processes
      if (selectedOrder) {
        const res = await Network.request({ url: `/api/processes/order/${selectedOrder.id}`, method: 'GET' })
        setProcesses(res.data?.data || res.data || [])
      }
      Taro.showToast({ title: '操作成功', icon: 'success' })
    } catch (err) {
      console.error('[工序操作] 失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const filteredOrders = searchKeyword
    ? orders.filter((o) => o.order_no?.toLowerCase().includes(searchKeyword.toLowerCase()) || o.customer_name?.toLowerCase().includes(searchKeyword.toLowerCase()))
    : orders

  const getActionButtons = (proc: Process) => {
    const buttons: { label: string; type: 'start' | 'complete' | 'output' | 'exception'; color: string }[] = []
    if (proc.status === 'pending') {
      buttons.push({ label: '开始', type: 'start', color: '#2F6BFF' })
    }
    if (proc.status === 'in_progress') {
      buttons.push({ label: '记录产出', type: 'output', color: '#16A37B' })
      buttons.push({ label: '完成', type: 'complete', color: '#16A37B' })
    }
    buttons.push({ label: '异常', type: 'exception', color: '#EF4444' })
    return buttons
  }

  /** 工序级「工艺要求已核对」确认，形成流程节点 */
  const toggleRequirementCheck = async (proc: Process) => {
    const next = !proc.requirement_checked
    const userInfo = Taro.getStorageSync('userInfo')
    try {
      await Network.request({
        url: `/api/processes/${proc.id}`,
        method: 'PUT',
        data: {
          requirement_checked: next,
          requirement_checked_at: next ? new Date().toISOString() : null,
          requirement_checked_by: next ? userInfo?.name || '' : null,
        },
      })
      setProcesses((prev) => prev.map((row) => (row.id === proc.id ? { ...row, requirement_checked: next } : row)))
      Taro.showToast({ title: next ? '已确认工艺要求' : '已取消确认', icon: 'none' })
    } catch (err) {
      console.error('[工序] 工艺要求确认失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  // ===== 批量修改工序 =====
  const selectedIdList = Object.keys(selectedIds)
    .filter((key) => selectedIds[key])
    .map((key) => Number(key))
  const selectedCount = selectedIdList.length

  const handleBulkCreate = async (rows: Array<Record<string, string>>) => {
    if (!selectedOrder) return
    const data = await runBulkCreate(`/api/processes/order/${selectedOrder.id}/bulk`, rows)
    if (data) await handleSelectOrder(selectedOrder)
  }

  const handleBulkDelete = async () => {
    const ok = await runBulkDelete('/api/processes/batch-delete', selectedIdList, '工序')
    if (ok) {
      setSelectedIds({})
      if (selectedOrderRef.current) await handleSelectOrder(selectedOrderRef.current)
    }
  }

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const toggleSelectAll = () => {
    if (processes.length > 0 && selectedCount === processes.length) {
      setSelectedIds({})
      return
    }
    const next: Record<string, boolean> = {}
    processes.forEach((proc) => {
      next[String(proc.id)] = true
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
    if (!Object.keys(patch).length) {
      Taro.showToast({ title: '请先选择要修改的内容', icon: 'none' })
      return
    }
    setBatchBusy(true)
    try {
      const res = await Network.request({
        url: '/api/processes/batch-update',
        method: 'POST',
        data: { ids: selectedIdList, patch },
      })
      const count = res.data?.data?.count ?? selectedIdList.length
      Taro.showToast({ title: `已修改 ${count} 道工序`, icon: 'success' })
      setSelectedIds({})
      setBatchStatus('')
      setBatchMachine('')
      setBatchEmployee('')
      await fetchOrders()
      if (selectedOrderRef.current) await handleSelectOrder(selectedOrderRef.current)
    } catch (err) {
      console.error('[批量修改工序] 失败:', err)
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatchBusy(false)
    }
  }

  return (
    <WebLayout title="工序管理">
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Order selector */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033', whiteSpace: 'nowrap' }}>选择订单</Text>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 12px', border: '1px solid #E6EAF2', flex: 1, maxWidth: '360px' }}>
                <Search size={16} color="#637089" />
                <Input
                  className="w-full bg-transparent border-none"
                  style={{ width: '100%', fontSize: '13px' }}
                  placeholder="搜索订单号或客户名..."
                  value={searchKeyword}
                  onInput={(e) => setSearchKeyword(e.detail.value)}
                />
              </View>
              {selectedOrder && (
                <Badge>
                  <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>
                    已选: {selectedOrder.order_no}
                  </Text>
                </Badge>
              )}
              <View style={{ flex: 1 }} />
              {selectedOrder && (
                <Button variant="outline" onClick={() => setShowBulkCreate(true)} style={{ height: '30px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                    <Plus size={13} color="#637089" />
                    <Text style={{ fontSize: '12px' }}>批量新增工序</Text>
                  </View>
                </Button>
              )}
              {selectedOrder && processes.length > 0 && (
                <Button
                  variant={batchMode ? 'default' : 'outline'}
                  onClick={toggleBatchMode}
                  style={{ height: '30px' }}
                >
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                    <ListChecks size={13} color={batchMode ? '#FFFFFF' : '#637089'} />
                    <Text style={{ fontSize: '12px', color: batchMode ? '#FFFFFF' : undefined }}>
                      {batchMode ? '退出批量' : '批量修改'}
                    </Text>
                  </View>
                </Button>
              )}
            </View>
            {/* Order list dropdown */}
            {searchKeyword && filteredOrders.length > 0 && (
              <View style={{ marginTop: '8px', maxHeight: '200px', overflow: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
                {filteredOrders.slice(0, 10).map((order) => (
                  <View
                    key={order.id}
                    onClick={() => { handleSelectOrder(order); setSearchKeyword('') }}
                    style={{
                      padding: '10px 12px',
                      borderBottom: '1px solid #F0F3F7',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      backgroundColor: selectedOrder?.id === order.id ? '#F0F3F7' : 'transparent',
                    }}
                  >
                    <View>
                      <Text style={{ fontSize: '13px', fontWeight: 500, color: '#2F6BFF' }}>{order.order_no}</Text>
                      <Text style={{ fontSize: '12px', color: '#637089', marginLeft: '8px' }}>{order.customer_name}</Text>
                    </View>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>数量: {order.quantity}</Text>
                  </View>
                ))}
              </View>
            )}
          </CardContent>
        </Card>

        {/* 零件工艺要求（随工序流转，操作工按此执行） */}
        {selectedOrder && parts.length > 0 && (
          <Card>
            <CardContent style={{ padding: '0' }}>
              <View
                onClick={() => setShowRequirements((prev) => !prev)}
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: showRequirements ? '1px solid #E6EAF2' : 'none', cursor: 'pointer' }}
              >
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#1B2437' }}>
                  零件工艺要求（{parts.length} 个料号）
                </Text>
                <Text style={{ fontSize: '12px', color: '#637089' }}>{showRequirements ? '收起' : '展开'}</Text>
              </View>
              {showRequirements && (
                <View>
                  {parts.map((part) => (
                    <View
                      key={part.id}
                      style={{ padding: '10px 16px', borderBottom: '1px solid #F0F3F7' }}
                    >
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <Text style={{ fontSize: '13px', fontWeight: 600, color: '#2F6BFF' }}>{part.item_no || '-'}</Text>
                        <Text style={{ fontSize: '11px', color: '#637089' }}>数量 {part.quantity}</Text>
                      </View>
                      <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '6px' }}>
                        {[
                          { label: '材料', value: [part.material, part.material_color].filter(Boolean).join(' ') },
                          { label: '后处理', value: part.surface_treatment },
                          { label: '粗糙度', value: part.roughness },
                          { label: '雕刻', value: part.engraving_requirement },
                          { label: '检验', value: part.remark_requirement },
                        ].map((field) => (
                          <View
                            key={field.label}
                            style={{
                              padding: '2px 8px',
                              borderRadius: '10px',
                              backgroundColor: field.value ? '#F0F5FF' : '#FFF7ED',
                              border: `1px solid ${field.value ? '#D9E6FF' : '#FDE7C7'}`,
                            }}
                          >
                            <Text style={{ fontSize: '11px', color: field.value ? '#2F6BFF' : '#B45309' }}>
                              {field.label}：{field.value || '未注明'}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </CardContent>
          </Card>
        )}

        {/* Process table */}
        {!selectedOrder ? (
          <Card>
            <CardContent style={{ padding: '60px', textAlign: 'center' }}>
              <Text style={{ fontSize: '14px', color: '#637089' }}>请先选择一个订单查看工序</Text>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent style={{ padding: '0' }}>
              <View
                style={{
                  display: 'grid',
                  gridTemplateColumns: batchMode
                    ? '28px 50px 120px 70px 80px 80px 80px 80px 120px 120px 84px 150px'
                    : '50px 120px 70px 80px 80px 80px 80px 120px 120px 84px 150px',
                  padding: '12px 16px',
                  backgroundColor: '#F6F8FB',
                  borderBottom: '1px solid #E6EAF2',
                  gap: '8px',
                }}
              >
                {batchMode && (
                  <Checkbox
                    checked={processes.length > 0 && selectedCount === processes.length}
                    onCheckedChange={toggleSelectAll}
                  />
                )}
                {['序号', '工序名', '状态', '机台', '操作人', '产出/计划', '开始时间', '完成时间', '异常备注', '要求核对', '操作'].map((h) => (
                  <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{h}</Text>
                ))}
              </View>
              {loading ? (
                <View style={{ padding: '40px', textAlign: 'center' }}>
                  <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
                </View>
              ) : processes.length === 0 ? (
                <View style={{ padding: '40px', textAlign: 'center' }}>
                  <Text style={{ fontSize: '13px', color: '#637089' }}>该订单暂无工序数据</Text>
                </View>
              ) : (
                processes.map((proc, idx) => {
                  const sInfo = STATUS_MAP[proc.status] || STATUS_MAP.pending
                  const actions = getActionButtons(proc)
                  return (
                    <View
                      key={proc.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: batchMode
                    ? '28px 50px 120px 70px 80px 80px 80px 80px 120px 120px 160px'
                    : '50px 120px 70px 80px 80px 80px 80px 120px 120px 160px',
                        padding: '12px 16px',
                        borderBottom: '1px solid #F0F3F7',
                        gap: '8px',
                        alignItems: 'center',
                      }}
                    >
                      {batchMode && (
                        <Checkbox
                          checked={!!selectedIds[String(proc.id)]}
                          onCheckedChange={() => toggleSelect(proc.id)}
                        />
                      )}
                      <Text style={{ fontSize: '13px', color: '#637089' }}>{idx + 1}</Text>
                      <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>{proc.process_name}</Text>
                      <Badge variant="outline" style={{ borderColor: sInfo.color, justifyContent: 'center' }}>
                        <Text style={{ fontSize: '11px', color: sInfo.color }}>{sInfo.label}</Text>
                      </Badge>
                      <Text style={{ fontSize: '12px', color: '#152033' }}>{proc.machine_name || '-'}</Text>
                      <Text style={{ fontSize: '12px', color: '#152033' }}>{proc.operator_name || '-'}</Text>
                      <Text style={{ fontSize: '12px', color: '#152033' }}>{proc.output_quantity || 0}/{proc.planned_quantity || 0}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>
                        {proc.start_time ? new Date(proc.start_time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-'}
                      </Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>
                        {proc.end_time ? new Date(proc.end_time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-'}
                      </Text>
                      <Text style={{ fontSize: '11px', color: proc.exception_note ? '#EF4444' : '#637089' }} numberOfLines={1}>
                        {proc.exception_note || '-'}
                      </Text>
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '2px' }}>
                        <Checkbox
                          checked={!!proc.requirement_checked}
                          onCheckedChange={() => void toggleRequirementCheck(proc)}
                        />
                        <Text style={{ fontSize: '10px', color: proc.requirement_checked ? '#16A37B' : '#B45309' }}>
                          {proc.requirement_checked ? '已确认' : '待确认'}
                        </Text>
                      </View>
                      <View style={{ display: 'flex', flexDirection: 'row', gap: '4px', flexWrap: 'wrap' }}>
                        {actions.map((btn) => (
                          <View
                            key={btn.type}
                            onClick={() => handleAction(proc, btn.type)}
                            style={{
                              padding: '2px 8px',
                              borderRadius: '4px',
                              backgroundColor: btn.color + '15',
                              cursor: 'pointer',
                            }}
                          >
                            <Text style={{ fontSize: '11px', color: btn.color }}>{btn.label}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )
                })
              )}
            </CardContent>
          </Card>
        )}
      </View>

      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title={`批量新增工序${selectedOrder ? ` - ${selectedOrder.order_no}` : ''}`}
        fields={[
          { key: 'process_name', label: '工序名称', required: true },
          { key: 'machine_name', label: '机台(名称/编号)' },
          { key: 'operator_name', label: '操作人(姓名/工号)' },
          { key: 'cavity_count', label: '模穴数' },
          { key: 'notes', label: '备注' },
        ]}
        sample={'粗车\tCNC加工中心-01\t杨龙龙\t1\t按图纸加工'}
        hint="工序名称必填；机台、操作人可留空，填写时需与系统中名称/编号一致，找不到会提示失败原因。"
        onSubmit={handleBulkCreate}
      />

      {batchMode && (
        <BatchBar
          selectedCount={selectedCount}
          total={processes.length}
          busy={batchBusy}
          onSelectAll={toggleSelectAll}
          onExit={toggleBatchMode}
        >
          <Select value={batchStatus} onValueChange={setBatchStatus}>
            <SelectTrigger style={{ width: '118px', height: '28px' }}>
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
          <View style={{ width: '110px' }}>
            <Input
              value={batchMachine}
              type="number"
              placeholder="批量机台ID"
              onInput={(e) => setBatchMachine(e.detail.value)}
              style={{ height: '28px', fontSize: '12px' }}
            />
          </View>
          <Button
            size="sm"
            disabled={batchBusy || !batchMachine}
            onClick={() => void handleBatchApply({ machine_id: Number(batchMachine) })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用机台</Text>
          </Button>
          <View style={{ width: '120px' }}>
            <Input
              value={batchEmployee}
              type="number"
              placeholder="批量操作人ID"
              onInput={(e) => setBatchEmployee(e.detail.value)}
              style={{ height: '28px', fontSize: '12px' }}
            />
          </View>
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

      {/* Action Dialog */}
      <Dialog open={showActionDialog} onOpenChange={setShowActionDialog}>
        <DialogContent style={{ maxWidth: '400px' }}>
          <DialogHeader>
            <DialogTitle>
              {actionType === 'start' ? '开始加工' : actionType === 'complete' ? '完成工序' : actionType === 'output' ? '记录产出' : '标记异常'}
              {' - '}{currentProcess?.process_name}
            </DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 0' }}>
            {actionType === 'start' && (
              <>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>机台ID</Text>
                  <Input className="w-full" style={{ fontSize: '13px' }} placeholder="机台ID" type="number" value={actionData.machineId} onInput={(e) => setActionData({ ...actionData, machineId: e.detail.value })} />
                </View>
                <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>操作人ID</Text>
                  <Input className="w-full" style={{ fontSize: '13px' }} placeholder="操作人ID" type="number" value={actionData.employeeId} onInput={(e) => setActionData({ ...actionData, employeeId: e.detail.value })} />
                </View>
              </>
            )}
            {(actionType === 'complete' || actionType === 'output') && (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>产出数量</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="0" type="number" value={actionData.outputQuantity} onInput={(e) => setActionData({ ...actionData, outputQuantity: e.detail.value })} />
              </View>
            )}
            {(actionType === 'output' || actionType === 'exception') && (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>{actionType === 'exception' ? '异常描述 *' : '备注'}</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder={actionType === 'exception' ? '请描述异常情况' : '可选'} value={actionData.notes} onInput={(e) => setActionData({ ...actionData, notes: e.detail.value })} />
              </View>
            )}
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowActionDialog(false)}><Text>取消</Text></Button>
            <Button onClick={handleConfirmAction}><Text style={{ color: '#FFFFFF' }}>确认</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </WebLayout>
  )
}
