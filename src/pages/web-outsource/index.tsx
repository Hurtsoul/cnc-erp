import { WebLayout } from '@/web/layout'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus, Search, RefreshCw, Upload, Send, PackageCheck, ClipboardCheck, Ellipsis,
} from 'lucide-react-taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BulkImportDialog } from '@/web/bulk-import-dialog'
import './index.css'

interface OutsourceOrder {
  id: number
  order_id?: number | null
  part_id?: string | null
  process_route_id?: number | null
  supplier_id?: number | null
  status?: string
  quantity?: number
  unit_price?: number
  total_price?: number
  remark?: string
  surface_treatment?: string | null
  orders?: { id: number; order_no: string; customer_name?: string }
  parts?: { part_id: string; part_no?: string; part_name?: string }
  process_routes?: { id: number; process_name: string; process_type?: string }
  suppliers?: { id: number; name: string }
}

interface PendingTask {
  task_id: string
  order_id: number
  order_no: string
  customer_name?: string
  order_status?: string
  part_no: string
  surface_treatment: string
  quantity: number
  delivery_date?: string | null
}

interface Supplier {
  id: number
  name: string
}

interface RowData {
  key: string
  kind: 'pending' | 'order'
  orderNo: string
  partNo: string
  surfaceTreatment: string
  quantity: number
  supplierName: string
  unitPrice: number
  totalPrice: number
  status: string
  deliveryDate?: string | null
  order?: OutsourceOrder
  task?: PendingTask
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  pending: { label: '待发送', className: 'bg-slate-100 text-slate-600 border-slate-200' },
  sent: { label: '已发送', className: 'bg-blue-50 text-blue-600 border-blue-200' },
  returned: { label: '已返回', className: 'bg-amber-50 text-amber-600 border-amber-200' },
  qualified: { label: '已质检', className: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  to_send: { label: '待外发', className: 'bg-violet-50 text-violet-600 border-violet-200' },
}

const IMPORT_COLUMNS = [
  { key: 'order_no', label: '订单号', required: true, aliases: ['订单', '订单编号', 'PO', 'po_no'] },
  { key: 'part_no', label: '零件号', required: true, aliases: ['零件', '零件ID', '零件编号', 'part_id'] },
  { key: 'process_name', label: '表处工序', aliases: ['工序', '工序名称', '表处要求', '表面处理', '工艺'] },
  { key: 'supplier_name', label: '供应商', aliases: ['外发供应商', '厂家'] },
  { key: 'quantity', label: '数量' },
  { key: 'unit_price', label: '单价', aliases: ['加工单价'] },
  { key: 'status', label: '状态', aliases: ['外发状态'] },
  { key: 'remark', label: '备注', aliases: ['说明'] },
]

const EMPTY_FORM = {
  order_no: '',
  part_no: '',
  process_name: '',
  supplier_id: '',
  quantity: '',
  unit_price: '',
  status: 'pending',
  remark: '',
}

export function WebOutsourceContent() {
  const [orders, setOrders] = useState<OutsourceOrder[]>([])
  const [pendingTasks, setPendingTasks] = useState<PendingTask[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editingOrder, setEditingOrder] = useState<OutsourceOrder | null>(null)
  const [form, setForm] = useState({ ...EMPTY_FORM })

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [orderRes, pendingRes, supplierRes] = await Promise.all([
        Network.request({ url: '/api/outsource-orders' }),
        Network.request({ url: '/api/outsource-orders/pending' }),
        Network.request({ url: '/api/suppliers' }),
      ])
      console.log('[外发管理] 外发单:', orderRes.data?.data)
      console.log('[外发管理] 待外发任务:', pendingRes.data?.data)
      setOrders((orderRes.data?.data || []) as OutsourceOrder[])
      setPendingTasks((pendingRes.data?.data || []) as PendingTask[])
      setSuppliers((supplierRes.data?.data || []) as Supplier[])
    } catch (error) {
      console.error('[外发管理] 加载失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const rows = useMemo<RowData[]>(() => {
    const pendingRows: RowData[] = pendingTasks.map((task) => ({
      key: task.task_id,
      kind: 'pending',
      orderNo: task.order_no || `#${task.order_id}`,
      partNo: task.part_no,
      surfaceTreatment: task.surface_treatment,
      quantity: Number(task.quantity) || 0,
      supplierName: '',
      unitPrice: 0,
      totalPrice: 0,
      status: 'to_send',
      deliveryDate: task.delivery_date,
      task,
    }))

    const orderRows: RowData[] = orders
      // 默认只展示「订单明细里确实有表处要求」的外发单，避免没有外发需求的空记录占列表
      .filter((order) => (showAll ? true : Boolean(order.surface_treatment)))
      .map((order) => ({
        key: `order-${order.id}`,
        kind: 'order',
        orderNo: order.orders?.order_no || (order.order_id ? `#${order.order_id}` : '-'),
        partNo: order.parts?.part_no || order.parts?.part_id || order.part_id || '-',
        surfaceTreatment: order.surface_treatment || order.process_routes?.process_name || '',
        quantity: Number(order.quantity) || 0,
        supplierName: order.suppliers?.name || '',
        unitPrice: Number(order.unit_price) || 0,
        totalPrice: Number(order.total_price) || 0,
        status: order.status || 'pending',
        order,
      }))

    return [...pendingRows, ...orderRows]
  }, [pendingTasks, orders, showAll])

  const filteredRows = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase()
    if (!keyword) return rows
    return rows.filter((row) => [row.orderNo, row.partNo, row.surfaceTreatment, row.supplierName]
      .some((value) => String(value || '').toLowerCase().includes(keyword)))
  }, [rows, searchTerm])

  const stats = useMemo(() => {
    const pendingCount = rows.filter((row) => row.kind === 'pending').length
    const sentCount = rows.filter((row) => row.kind === 'order' && row.status === 'sent').length
    const backCount = rows.filter((row) => row.kind === 'order' && (row.status === 'returned' || row.status === 'qualified')).length
    const amount = rows.reduce((sum, row) => sum + (row.totalPrice || 0), 0)
    return { pendingCount, sentCount, backCount, amount }
  }, [rows])

  const openCreate = (task?: PendingTask) => {
    setEditingOrder(null)
    setForm(task
      ? {
        order_no: task.order_no,
        part_no: task.part_no,
        process_name: '',
        supplier_id: '',
        quantity: String(task.quantity ?? ''),
        unit_price: '',
        status: 'pending',
        remark: task.surface_treatment ? `表处要求：${task.surface_treatment}` : '',
      }
      : { ...EMPTY_FORM })
    setFormOpen(true)
  }

  const openEdit = (order: OutsourceOrder) => {
    setEditingOrder(order)
    setForm({
      order_no: order.orders?.order_no || '',
      part_no: order.parts?.part_no || order.parts?.part_id || order.part_id || '',
      process_name: order.process_routes?.process_name || '',
      supplier_id: order.supplier_id ? String(order.supplier_id) : '',
      quantity: String(order.quantity ?? ''),
      unit_price: String(order.unit_price ?? ''),
      status: order.status || 'pending',
      remark: order.remark || '',
    })
    setFormOpen(true)
  }

  const handleSubmit = async () => {
    if (!form.part_no.trim()) {
      Taro.showToast({ title: '请填写零件号', icon: 'none' })
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        order_no: form.order_no.trim(),
        part_no: form.part_no.trim(),
        process_name: form.process_name.trim(),
        supplier_id: form.supplier_id ? Number(form.supplier_id) : undefined,
        quantity: Number(form.quantity) || 0,
        unit_price: Number(form.unit_price) || 0,
        status: form.status,
        remark: form.remark,
      }
      console.log('[外发管理] 提交外发单:', payload)
      const res = editingOrder
        ? await Network.request({ url: `/api/outsource-orders/${editingOrder.id}`, method: 'PUT', data: payload })
        : await Network.request({ url: '/api/outsource-orders', method: 'POST', data: payload })
      console.log('[外发管理] 提交结果:', res.data)
      if (res.data?.code !== 200) {
        Taro.showToast({ title: res.data?.msg || res.data?.message || '保存失败', icon: 'none' })
        return
      }
      Taro.showToast({ title: editingOrder ? '更新成功' : '创建成功', icon: 'success' })
      setFormOpen(false)
      setEditingOrder(null)
      void loadAll()
    } catch (error) {
      console.error('[外发管理] 提交失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleStatusChange = async (order: OutsourceOrder, status: string) => {
    try {
      const res = await Network.request({
        url: `/api/outsource-orders/${order.id}/status`,
        method: 'POST',
        data: { status, qualified_by: '网页端' },
      })
      console.log('[外发管理] 状态更新:', status, res.data)
      Taro.showToast({ title: '状态已更新', icon: 'success' })
      void loadAll()
    } catch (error) {
      console.error('[外发管理] 状态更新失败:', error)
      Taro.showToast({ title: '状态更新失败', icon: 'none' })
    }
  }

  const handleDelete = async (order: OutsourceOrder) => {
    try {
      await Network.request({ url: `/api/outsource-orders/${order.id}`, method: 'DELETE' })
      Taro.showToast({ title: '已删除', icon: 'success' })
      void loadAll()
    } catch (error) {
      console.error('[外发管理] 删除失败:', error)
      Taro.showToast({ title: '删除失败', icon: 'none' })
    }
  }

  const handleImport = async (importRows: Record<string, string>[]) => {
    console.log('[外发管理] 批量导入行数:', importRows.length, importRows.slice(0, 3))
    const res = await Network.request({
      url: '/api/outsource-orders/batch',
      method: 'POST',
      data: { rows: importRows },
    })
    console.log('[外发管理] 批量导入结果:', res.data)
    void loadAll()
    return res.data?.data || {}
  }

  const renderStatus = (row: RowData) => {
    const meta = STATUS_META[row.status] || STATUS_META.pending
    return (
      <Badge variant="outline" className={meta.className}>
        <Text className="text-xs">{row.kind === 'pending' ? '待外发' : meta.label}</Text>
      </Badge>
    )
  }

  return (
    <View className="flex flex-col gap-5 px-8 py-6">
      <View className="flex items-center justify-between">
        <View>
          <Text className="block text-xl font-semibold text-foreground">外发管理</Text>
          <Text className="block text-sm text-muted-foreground mt-1">
            只显示订单明细里填写了表处要求的零件，没有表处需求的订单不会出现在这里
          </Text>
        </View>
        <View className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void loadAll()}>
            <RefreshCw size={14} color="#637089" />
            <Text className="text-sm">刷新</Text>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload size={14} color="#2F6BFF" />
            <Text className="text-sm">批量导入</Text>
          </Button>
          <Button size="sm" onClick={() => openCreate()}>
            <Plus size={14} color="#FFFFFF" />
            <Text className="text-sm">新增外发</Text>
          </Button>
        </View>
      </View>

      <View className="grid grid-cols-4 gap-3">
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">待外发（有表处需求）</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">{stats.pendingCount}</Text>
        </View>
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">已发送</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">{stats.sentCount}</Text>
        </View>
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">已返回 / 已质检</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">{stats.backCount}</Text>
        </View>
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">外发金额合计</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">¥{stats.amount.toLocaleString('zh-CN')}</Text>
        </View>
      </View>

      <View className="flex items-center gap-3">
        <View className="w-80">
          <View className="flex items-center gap-2 rounded-lg border border-input bg-background px-3">
            <Search size={16} color="#8A93A6" />
            <Input
              className="h-10 w-full border-0 bg-transparent px-0 text-sm"
              placeholder="搜索订单号 / 零件号 / 表处要求 / 供应商"
              value={searchTerm}
              onInput={(e) => setSearchTerm(e.detail.value)}
            />
          </View>
        </View>
        <Button variant={showAll ? 'secondary' : 'ghost'} size="sm" onClick={() => setShowAll((prev) => !prev)}>
          <Text className="text-sm">{showAll ? '只看有表处需求' : '显示全部外发单'}</Text>
        </Button>
      </View>

      <View className="rounded-xl border border-border bg-card overflow-hidden">
        <Table minWidth={1180}>
          <TableHeader>
            <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
              <TableHead className="w-48">
                <Text className="text-xs font-semibold text-muted-foreground">订单号</Text>
              </TableHead>
              <TableHead className="w-32">
                <Text className="text-xs font-semibold text-muted-foreground">零件号</Text>
              </TableHead>
              <TableHead>
                <Text className="text-xs font-semibold text-muted-foreground">表处要求</Text>
              </TableHead>
              <TableHead className="w-20 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">数量</Text>
              </TableHead>
              <TableHead className="w-40">
                <Text className="text-xs font-semibold text-muted-foreground">供应商</Text>
              </TableHead>
              <TableHead className="w-24 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">单价</Text>
              </TableHead>
              <TableHead className="w-28 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">金额</Text>
              </TableHead>
              <TableHead className="w-24">
                <Text className="text-xs font-semibold text-muted-foreground">状态</Text>
              </TableHead>
              <TableHead className="w-48 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">操作</Text>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={9}>
                  <View className="flex items-center justify-center w-full py-12">
                    <Text className="text-sm text-muted-foreground">加载中...</Text>
                  </View>
                </TableCell>
              </TableRow>
            ) : filteredRows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={9}>
                  <View className="flex flex-col items-center justify-center w-full py-16">
                    <ClipboardCheck size={36} color="#C7CDDA" />
                    <Text className="block text-sm text-muted-foreground mt-3">暂无需要外发的表处需求</Text>
                    <Text className="block text-xs text-muted-foreground mt-1">
                      在订单明细里填写「表处要求」（如阳极氧化、电镀、热处理）后会自动出现在这里
                    </Text>
                  </View>
                </TableCell>
              </TableRow>
            ) : (
              filteredRows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="w-48">
                    <Text className="block text-sm font-medium text-foreground">{row.orderNo}</Text>
                    {row.task?.customer_name ? (
                      <Text className="block text-xs text-muted-foreground mt-1">{row.task.customer_name}</Text>
                    ) : null}
                  </TableCell>
                  <TableCell className="w-32">
                    <Text className="text-sm text-foreground">{row.partNo}</Text>
                  </TableCell>
                  <TableCell>
                    <Text className="block text-sm text-foreground">{row.surfaceTreatment || '-'}</Text>
                    {row.order?.process_routes?.process_name ? (
                      <Text className="block text-xs text-muted-foreground mt-1">
                        工序：{row.order.process_routes.process_name}
                      </Text>
                    ) : null}
                  </TableCell>
                  <TableCell className="w-20 text-right">
                    <Text className="text-sm text-foreground">{row.quantity}</Text>
                  </TableCell>
                  <TableCell className="w-40">
                    <Text className="text-sm text-muted-foreground">{row.supplierName || '-'}</Text>
                  </TableCell>
                  <TableCell className="w-24 text-right">
                    <Text className="text-sm text-muted-foreground">{row.unitPrice ? `¥${row.unitPrice}` : '-'}</Text>
                  </TableCell>
                  <TableCell className="w-28 text-right">
                    <Text className="text-sm text-foreground">{row.totalPrice ? `¥${row.totalPrice}` : '-'}</Text>
                  </TableCell>
                  <TableCell className="w-24">{renderStatus(row)}</TableCell>
                  <TableCell className="w-48 text-right">
                    <View className="flex items-center justify-end gap-1">
                      {row.kind === 'pending' ? (
                        <Button size="sm" className="px-2" onClick={() => openCreate(row.task)}>
                          <Text className="text-sm">建外发单</Text>
                        </Button>
                      ) : (
                        <View className="flex items-center justify-end gap-1">
                          {row.status === 'pending' ? (
                            <Button variant="outline" size="sm" className="px-2" onClick={() => handleStatusChange(row.order!, 'sent')}>
                              <Send size={12} color="#2F6BFF" />
                              <Text className="text-sm">发送</Text>
                            </Button>
                          ) : null}
                          {row.status === 'sent' ? (
                            <Button variant="outline" size="sm" className="px-2" onClick={() => handleStatusChange(row.order!, 'returned')}>
                              <PackageCheck size={12} color="#B45309" />
                              <Text className="text-sm">返回</Text>
                            </Button>
                          ) : null}
                          {row.status === 'returned' ? (
                            <Button variant="outline" size="sm" className="px-2" onClick={() => handleStatusChange(row.order!, 'qualified')}>
                              <ClipboardCheck size={12} color="#16A37B" />
                              <Text className="text-sm">质检</Text>
                            </Button>
                          ) : null}
                          <DropdownMenu>
                            <DropdownMenuTrigger>
                              <Button variant="ghost" size="sm" className="h-9 w-9 px-0">
                                <Ellipsis size={18} color="#4B5563" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => openEdit(row.order!)}>
                                <Text className="text-sm">编辑外发单</Text>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleDelete(row.order!)}>
                                <Text className="text-sm text-red-600">删除外发单</Text>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </View>
                      )}
                    </View>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </View>

      <BulkImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title="批量导入外发单"
        description="一行一条外发记录，订单号 / 零件号 / 供应商会自动匹配系统档案；相同「订单 + 零件 + 工序」的记录按新数据覆盖。"
        columns={IMPORT_COLUMNS}
        sample="PO-C1632427-1035303-981258	4B59B76	阳极氧化	东莞市仟凯金属科技有限公司	9	8.5	待发送"
        hint="支持上传 .xlsx / .xls，或从 Excel 复制多行粘贴（Tab 分隔）；状态可填 待发送 / 已发送 / 已返回 / 已质检。"
        templateName="外发单导入"
        onSubmit={handleImport}
      />

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">
                {editingOrder ? '编辑外发单' : '新增外发单'}
              </Text>
            </DialogTitle>
          </DialogHeader>
          <View className="flex flex-col gap-3">
            <View className="grid grid-cols-2 gap-3">
              <View>
                <Label>
                  <Text className="text-sm">订单号</Text>
                </Label>
                <Input
                  className="mt-2"
                  placeholder="PO-xxxx"
                  value={form.order_no}
                  onInput={(e) => setForm({ ...form, order_no: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">零件号 *</Text>
                </Label>
                <Input
                  className="mt-2"
                  placeholder="如 4B59B76"
                  value={form.part_no}
                  onInput={(e) => setForm({ ...form, part_no: e.detail.value })}
                />
              </View>
            </View>

            <View className="grid grid-cols-2 gap-3">
              <View>
                <Label>
                  <Text className="text-sm">表处工序</Text>
                </Label>
                <Input
                  className="mt-2"
                  placeholder="如 阳极氧化（可留空）"
                  value={form.process_name}
                  onInput={(e) => setForm({ ...form, process_name: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">外发供应商</Text>
                </Label>
                <Select
                  value={form.supplier_id}
                  onValueChange={(value: string) => setForm({ ...form, supplier_id: value })}
                >
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder="选择供应商" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((supplier) => (
                      <SelectItem key={supplier.id} value={String(supplier.id)}>
                        {supplier.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>
            </View>

            <View className="grid grid-cols-3 gap-3">
              <View>
                <Label>
                  <Text className="text-sm">数量</Text>
                </Label>
                <Input
                  className="mt-2"
                  type="number"
                  placeholder="0"
                  value={form.quantity}
                  onInput={(e) => setForm({ ...form, quantity: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">单价</Text>
                </Label>
                <Input
                  className="mt-2"
                  type="digit"
                  placeholder="0.00"
                  value={form.unit_price}
                  onInput={(e) => setForm({ ...form, unit_price: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">状态</Text>
                </Label>
                <Select value={form.status} onValueChange={(value: string) => setForm({ ...form, status: value })}>
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder="选择状态" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">待发送</SelectItem>
                    <SelectItem value="sent">已发送</SelectItem>
                    <SelectItem value="returned">已返回</SelectItem>
                    <SelectItem value="qualified">已质检</SelectItem>
                  </SelectContent>
                </Select>
              </View>
            </View>

            <View>
              <Label>
                <Text className="text-sm">备注</Text>
              </Label>
              <Textarea
                className="mt-2"
                placeholder="选填"
                value={form.remark}
                onInput={(e) => setForm({ ...form, remark: e.detail.value })}
              />
            </View>
          </View>
          <DialogFooter>
            <View className="flex items-center justify-end gap-2 w-full">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                <Text className="text-sm">取消</Text>
              </Button>
              <Button onClick={() => void handleSubmit()} disabled={submitting}>
                <Text className="text-sm">{submitting ? '保存中...' : '保存'}</Text>
              </Button>
            </View>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  )
}

export default function WebOutsource() {
  return (
    <WebLayout>
      <WebOutsourceContent />
    </WebLayout>
  )
}
