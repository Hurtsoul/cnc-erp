import { WebLayout } from '@/web/layout'
import { View, Text } from '@tarojs/components'
import { useEffect, useMemo, useRef, useState } from 'react'
import Taro from '@tarojs/taro'
import {
  Search, Plus, Package, CircleCheck, Clock, Upload, FileSpreadsheet, Download, Trash2, ShoppingCart, RefreshCw, Ellipsis,
} from 'lucide-react-taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import * as XLSX from 'xlsx'
import './index.css'

interface PurchaseLine {
  id: number
  part_no?: string
  unit_price?: number
  tax_rate?: string
  remark?: string
  material?: string
  material_size?: string
  color?: string
  quantity?: number
  unit?: string
  amount?: number
  weight_kg?: number
  receipt_status?: boolean
  receipt_time?: string
  receipt_by?: string
  delivery_date?: string
}

interface PurchaseOrder {
  id: number
  po_no: string
  supplier_id?: number
  supplier_name?: string
  order_date?: string
  status: string
  assigned_to?: string
  remark?: string
  created_at?: string
  lines?: PurchaseLine[]
}

interface SupplierOption {
  id: number
  name: string
}

interface CreateLineForm {
  part_no: string
  material: string
  material_size: string
  quantity: string
  unit_price: string
  tax_rate: string
}

const EMPTY_LINE: CreateLineForm = {
  part_no: '',
  material: '',
  material_size: '',
  quantity: '',
  unit_price: '',
  tax_rate: '13%',
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  ordered: { label: '已下单', className: 'bg-blue-50 text-blue-600 border-blue-200' },
  received: { label: '已到货', className: 'bg-amber-50 text-amber-600 border-amber-200' },
  stocked: { label: '已入库', className: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
}

const STATUS_TABS = [
  { key: 'all', label: '全部' },
  { key: 'ordered', label: '已下单' },
  { key: 'received', label: '已到货' },
  { key: 'stocked', label: '已入库' },
]

export function WebPurchaseContent() {
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  const [createOpen, setCreateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [currentOrder, setCurrentOrder] = useState<PurchaseOrder | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [form, setForm] = useState({
    po_no: '',
    supplier_id: '',
    order_date: '',
    assigned_to: '',
    remark: '',
  })
  const [formLines, setFormLines] = useState<CreateLineForm[]>([{ ...EMPTY_LINE }])
  const [editOrder, setEditOrder] = useState<PurchaseOrder | null>(null)
  const [lineDialogOpen, setLineDialogOpen] = useState(false)
  const [lineSaving, setLineSaving] = useState(false)
  const [lineDraft, setLineDraft] = useState({
    id: 0,
    po_id: 0,
    part_no: '',
    material: '',
    material_size: '',
    quantity: '',
    unit_price: '',
    tax_rate: '',
    remark: '',
  })

  useEffect(() => {
    loadOrders()
    loadSuppliers()
  }, [])

  const loadOrders = async () => {
    try {
      const res = await Network.request({ url: '/api/purchase', method: 'GET' })
      if (res.data?.code === 200) {
        const list = (res.data.data || []).map((item: any) => ({
          ...item,
          supplier_name: item.supplier_name || item.suppliers?.name || '',
          lines: item.purchase_lines || item.lines || [],
        }))
        setOrders(list)
      }
    } catch (error) {
      console.error('[采购管理] 加载失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const loadSuppliers = async () => {
    try {
      const res = await Network.request({ url: '/api/suppliers', method: 'GET' })
      if (res.data?.code === 200) {
        setSuppliers((res.data.data || []).map((item: any) => ({ id: item.id, name: item.name })))
      }
    } catch (error) {
      console.error('[采购管理] 供应商加载失败:', error)
    }
  }

  const stats = useMemo(() => {
    let lineCount = 0
    let pendingReceipt = 0
    let amount = 0
    orders.forEach((order) => {
      (order.lines || []).forEach((line) => {
        lineCount += 1
        if (!line.receipt_status) pendingReceipt += 1
        amount += Number(line.amount || 0)
      })
    })
    return { orderCount: orders.length, lineCount, pendingReceipt, amount }
  }, [orders])

  const filteredOrders = useMemo(() => {
    const keyword = searchKeyword.trim().toLowerCase()
    return orders.filter((order) => {
      const matchKeyword =
        !keyword ||
        order.po_no.toLowerCase().includes(keyword) ||
        (order.supplier_name || '').toLowerCase().includes(keyword) ||
        (order.assigned_to || '').toLowerCase().includes(keyword)
      const matchStatus = statusFilter === 'all' || order.status === statusFilter
      return matchKeyword && matchStatus
    })
  }, [orders, searchKeyword, statusFilter])

  const resetForm = () => {
    setForm({ po_no: '', supplier_id: '', order_date: '', assigned_to: '', remark: '' })
    setFormLines([{ ...EMPTY_LINE }])
  }

  const handleCreate = async () => {
    if (!form.po_no.trim() || !form.supplier_id || !form.order_date.trim()) {
      Taro.showToast({ title: '请填写采购单号、供应商和下单日期', icon: 'none' })
      return
    }
    setSubmitting(true)
    try {
      if (editOrder) {
        const updateRes = await Network.request({
          url: `/api/purchase/${editOrder.id}`,
          method: 'PUT',
          data: {
            po_no: form.po_no.trim(),
            supplier_id: Number(form.supplier_id),
            order_date: form.order_date.trim(),
            assigned_to: form.assigned_to.trim() || null,
            remark: form.remark.trim() || null,
          },
        })
        if (updateRes.data?.code === 200) {
          Taro.showToast({ title: '已保存', icon: 'success' })
          setCreateOpen(false)
          setEditOrder(null)
          resetForm()
          loadOrders()
        } else {
          Taro.showToast({ title: updateRes.data?.msg || '保存失败', icon: 'none' })
        }
        return
      }

      const lines = formLines
        .filter((line) => line.part_no.trim() || line.material.trim() || line.quantity)
        .map((line) => {
          const quantity = Number(line.quantity || 0)
          const unitPrice = Number(line.unit_price || 0)
          return {
            part_no: line.part_no.trim(),
            material: line.material.trim(),
            material_size: line.material_size.trim(),
            quantity,
            unit_price: unitPrice,
            amount: quantity * unitPrice,
            tax_rate: line.tax_rate.trim(),
            unit: '件',
          }
        })

      const res = await Network.request({
        url: '/api/purchase',
        method: 'POST',
        data: {
          po_no: form.po_no.trim(),
          supplier_id: Number(form.supplier_id),
          order_date: form.order_date.trim(),
          assigned_to: form.assigned_to.trim() || undefined,
          remark: form.remark.trim() || undefined,
          lines,
        },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '创建成功', icon: 'success' })
        setCreateOpen(false)
        resetForm()
        loadOrders()
      } else {
        Taro.showToast({ title: res.data?.msg || '创建失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[采购管理] 创建失败:', error)
      Taro.showToast({ title: '创建失败', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleBulkCreate = async (rows: Record<string, string>[]) => {
    try {
      const res = await Network.request({
        url: '/api/purchase/batch',
        method: 'POST',
        data: { orders: rows },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: `成功创建 ${rows.length} 条采购单`, icon: 'success' })
        loadOrders()
      } else {
        Taro.showToast({ title: res.data?.msg || '批量创建失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[采购管理] 批量创建失败:', error)
      Taro.showToast({ title: '批量创建失败', icon: 'none' })
    }
  }

  const openEditOrder = async (order: PurchaseOrder) => {
    setEditOrder(order)
    setForm({
      po_no: order.po_no || '',
      supplier_id: order.supplier_id ? String(order.supplier_id) : '',
      order_date: order.order_date || '',
      assigned_to: order.assigned_to || '',
      remark: order.remark || '',
    })
    setCreateOpen(true)
  }

  const openLineDialog = (order: PurchaseOrder, line?: any) => {
    setLineDraft({
      id: line?.id || 0,
      po_id: order.id,
      part_no: line?.part_no || '',
      material: line?.material || '',
      material_size: line?.material_size || '',
      quantity: line?.quantity !== undefined ? String(line.quantity) : '',
      unit_price: line?.unit_price !== undefined ? String(line.unit_price) : '',
      tax_rate: line?.tax_rate || '',
      remark: line?.remark || '',
    })
    setLineDialogOpen(true)
  }

  const handleSaveLine = async () => {
    if (!lineDraft.po_id) return
    setLineSaving(true)
    try {
      const quantity = Number(lineDraft.quantity || 0)
      const unitPrice = Number(lineDraft.unit_price || 0)
      const payload = {
        po_id: lineDraft.po_id,
        part_no: lineDraft.part_no.trim() || undefined,
        material: lineDraft.material.trim() || undefined,
        material_size: lineDraft.material_size.trim() || undefined,
        quantity,
        unit_price: unitPrice,
        amount: quantity * unitPrice,
        tax_rate: lineDraft.tax_rate.trim() || undefined,
        remark: lineDraft.remark.trim() || undefined,
      }
      const res = await Network.request({
        url: lineDraft.id ? `/api/purchase/lines/${lineDraft.id}` : '/api/purchase/lines',
        method: lineDraft.id ? 'PUT' : 'POST',
        data: payload,
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: lineDraft.id ? '明细已更新' : '明细已新增', icon: 'success' })
        setLineDialogOpen(false)
        loadOrders()
        if (currentOrder) {
          const detailRes = await Network.request({ url: `/api/purchase/${currentOrder.id}`, method: 'GET' })
          const detail = detailRes.data?.data
          if (detail) {
            setCurrentOrder({
              ...detail,
              supplier_name: detail.supplier_name || detail.suppliers?.name || '',
              lines: detail.purchase_lines || detail.lines || [],
            })
          }
        }
      } else {
        Taro.showToast({ title: res.data?.msg || '保存失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[采购明细] 保存失败:', error)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    } finally {
      setLineSaving(false)
    }
  }

  const handleDeleteLine = (lineId: number) => {
    Taro.showModal({
      title: '删除明细',
      content: '确认删除这条采购明细？',
      success: async (result) => {
        if (!result.confirm) return
        try {
          await Network.request({ url: `/api/purchase/lines/${lineId}`, method: 'DELETE' })
          Taro.showToast({ title: '已删除', icon: 'success' })
          loadOrders()
          if (currentOrder) {
            const detailRes = await Network.request({ url: `/api/purchase/${currentOrder.id}`, method: 'GET' })
            const detail = detailRes.data?.data
            if (detail) {
              setCurrentOrder({
                ...detail,
                supplier_name: detail.supplier_name || detail.suppliers?.name || '',
                lines: detail.purchase_lines || detail.lines || [],
              })
            }
          }
        } catch (error) {
          console.error('[采购明细] 删除失败:', error)
          Taro.showToast({ title: '删除失败', icon: 'none' })
        }
      },
    })
  }

  const handleDeleteOrder = (order: PurchaseOrder) => {
    Taro.showModal({
      title: '删除采购单',
      content: `确认删除 ${order.po_no} 及其明细？`,
      success: async (result) => {
        if (!result.confirm) return
        try {
          await Network.request({ url: `/api/purchase/${order.id}`, method: 'DELETE' })
          Taro.showToast({ title: '已删除', icon: 'success' })
          setDetailOpen(false)
          loadOrders()
        } catch (error) {
          console.error('[采购单] 删除失败:', error)
          Taro.showToast({ title: '删除失败', icon: 'none' })
        }
      },
    })
  }

  // Excel 导入：支持供应商「采购明细台账」原表
  const handleExcelImport = async (e: any) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImporting(true)
    try {
      const data = await file.arrayBuffer()
      const workbook = XLSX.read(data, { cellDates: true })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, blankrows: false, defval: '' })

      const groups = parsePurchaseLedger(matrix)
      if (groups.length === 0) {
        Taro.showToast({ title: '未识别到有效采购数据', icon: 'none' })
        return
      }

      const res = await Network.request({
        url: '/api/purchase/import',
        method: 'POST',
        data: { groups },
      })
      if (res.data?.code === 200) {
        const totalLines = groups.reduce((sum, group) => sum + (group.lines?.length || 0), 0)
        Taro.showToast({ title: `已导入 ${groups.length} 张采购单 / ${totalLines} 条明细`, icon: 'success' })
        setImportOpen(false)
        loadOrders()
      } else {
        Taro.showToast({ title: res.data?.msg || '导入失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[采购管理] 导入失败:', error)
      Taro.showToast({ title: '导入失败，请检查文件格式', icon: 'none' })
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const downloadTemplate = () => {
    const templateData = [
      {
        序号: 1,
        原料厂商: '东莞市仟凯金属科技有限公司',
        采购单号: 'PO-C1632427-1035303',
        下单日期: '2026-11-17',
        零件号: '981258',
        材料种类: '铝合金6061-T6/T651',
        颜色: '',
        材料尺寸: '15*30*51',
        单位: '件',
        数量: 10,
        '单价（元）': 93.64,
        '金额（元）': 936.4,
        税率: '13%',
        交期: '2026-12-08',
        备注: '待供应商报价回签',
      },
    ]
    const ws = XLSX.utils.json_to_sheet(templateData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '物料明细台账')
    XLSX.writeFile(wb, '采购明细台账模板.xlsx')
  }

  const openDetail = async (order: PurchaseOrder) => {
    setCurrentOrder(order)
    setDetailOpen(true)
    try {
      const res = await Network.request({ url: `/api/purchase/${order.id}`, method: 'GET' })
      const detail = res.data?.data
      if (detail) {
        setCurrentOrder({
          ...detail,
          supplier_name: detail.supplier_name || detail.suppliers?.name || '',
          lines: detail.purchase_lines || detail.lines || [],
        })
      }
    } catch (error) {
      console.error('[采购管理] 详情加载失败:', error)
    }
  }

  const handleReceipt = async (lineId: number) => {
    try {
      const res = await Network.request({
        url: `/api/purchase/lines/${lineId}/receipt`,
        method: 'POST',
        data: { receipt_by: '当前用户' },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '入库成功', icon: 'success' })
        loadOrders()
        if (currentOrder) {
          const detailRes = await Network.request({ url: `/api/purchase/${currentOrder.id}`, method: 'GET' })
          const detail = detailRes.data?.data
          if (detail) {
            setCurrentOrder({
              ...detail,
              supplier_name: detail.supplier_name || detail.suppliers?.name || '',
              lines: detail.purchase_lines || detail.lines || [],
            })
          }
        }
      }
    } catch (error) {
      console.error('[采购管理] 入库失败:', error)
      Taro.showToast({ title: '入库失败', icon: 'none' })
    }
  }

  const handleStatusChange = async (orderId: number, status: string) => {
    try {
      const res = await Network.request({
        url: `/api/purchase/${orderId}/status`,
        method: 'PUT',
        data: { status },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '状态已更新', icon: 'success' })
        loadOrders()
      }
    } catch (error) {
      console.error('[采购管理] 状态更新失败:', error)
      Taro.showToast({ title: '状态更新失败', icon: 'none' })
    }
  }

  const renderStatus = (status: string) => {
    const meta = STATUS_META[status] || STATUS_META.ordered
    return (
      <Badge variant="outline" className={meta.className}>
        <Text className="text-xs">{meta.label}</Text>
      </Badge>
    )
  }

  const orderAmount = (order: PurchaseOrder) =>
    (order.lines || []).reduce((sum, line) => sum + Number(line.amount || 0), 0)

  if (loading) {
    return (
      <View className="flex items-center justify-center py-24">
        <Text className="text-sm text-muted-foreground">加载中...</Text>
      </View>
    )
  }

  return (
    <View className="flex flex-col">
      {/* 页头 */}
      <View className="flex items-center justify-between px-8 py-6 border-b border-border bg-background">
        <View>
          <Text className="block text-2xl font-semibold text-foreground">采购管理</Text>
          <Text className="block text-sm text-muted-foreground mt-1">
            导入供应商采购明细台账，跟踪下单、到货与入库
          </Text>
        </View>
        <View className="flex items-center gap-3">
          <Button variant="outline" onClick={loadOrders}>
            <RefreshCw size={16} color="#637089" />
            <Text className="text-sm">刷新</Text>
          </Button>
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload size={16} color="#374151" />
            <Text className="text-sm">导入 Excel</Text>
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={16} color="#FFFFFF" />
            <Text className="text-sm">新建采购单</Text>
          </Button>
        </View>
      </View>

      <View className="px-8 py-6 flex flex-col gap-6">
        {/* 概览 */}
        <View className="grid grid-cols-4 gap-4">
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <ShoppingCart size={16} color="#2F6BFF" />
              <Text className="text-xs text-muted-foreground">采购单</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{stats.orderCount}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">张采购单</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <FileSpreadsheet size={16} color="#8B5CF6" />
              <Text className="text-xs text-muted-foreground">采购明细</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{stats.lineCount}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">条物料明细</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <Clock size={16} color="#F59E0B" />
              <Text className="text-xs text-muted-foreground">待入库</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{stats.pendingReceipt}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">条明细待入库</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <Package size={16} color="#16A37B" />
              <Text className="text-xs text-muted-foreground">采购金额</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">
              ¥{stats.amount.toLocaleString('zh-CN')}
            </Text>
            <Text className="block text-xs text-muted-foreground mt-1">明细金额合计</Text>
          </View>
        </View>

        {/* 工具条 */}
        <View className="flex items-center justify-between gap-4">
          <View className="flex items-center gap-2">
            {STATUS_TABS.map((tab) => (
              <Button
                key={tab.key}
                variant={statusFilter === tab.key ? 'default' : 'outline'}
                size="sm"
                onClick={() => setStatusFilter(tab.key)}
              >
                <Text className="text-sm">{tab.label}</Text>
              </Button>
            ))}
          </View>
          <View className="flex items-center gap-3">
            <View className="w-80">
              <View className="flex items-center gap-2 rounded-lg border border-input bg-background px-3">
                <Search size={16} color="#8A93A6" />
                <Input
                  className="h-10 w-full border-0 bg-transparent px-0 text-sm"
                  placeholder="搜索采购单号 / 供应商 / 负责人"
                  value={searchKeyword}
                  onInput={(e) => setSearchKeyword(e.detail.value)}
                />
              </View>
            </View>
            <Button variant="ghost" size="sm" onClick={() => setBulkOpen(true)}>
              <Text className="text-sm">批量粘贴新增</Text>
            </Button>
          </View>
        </View>

        {/* 采购单表格 */}
        <View className="rounded-xl border border-border bg-card overflow-hidden">
          <Table minWidth={1100}>
            <TableHeader>
              <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
                <TableHead className="w-48">
                  <Text className="text-xs font-semibold text-muted-foreground">采购单号</Text>
                </TableHead>
                <TableHead>
                  <Text className="text-xs font-semibold text-muted-foreground">供应商</Text>
                </TableHead>
                <TableHead className="w-32">
                  <Text className="text-xs font-semibold text-muted-foreground">下单日期</Text>
                </TableHead>
                <TableHead className="w-24 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">明细</Text>
                </TableHead>
                <TableHead className="w-32 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">金额</Text>
                </TableHead>
                <TableHead className="w-28">
                  <Text className="text-xs font-semibold text-muted-foreground">状态</Text>
                </TableHead>
                <TableHead className="w-64 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">操作</Text>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredOrders.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7}>
                    <View className="flex flex-col items-center justify-center w-full py-16">
                      <ShoppingCart size={36} color="#C7CDDA" />
                      <Text className="block text-sm text-muted-foreground mt-3">暂无采购单</Text>
                      <Text className="block text-xs text-muted-foreground mt-1">
                        可以导入供应商明细台账，或手动新建
                      </Text>
                    </View>
                  </TableCell>
                </TableRow>
              ) : (
                filteredOrders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="w-48">
                      <Text className="block text-sm font-medium text-foreground">{order.po_no}</Text>
                      {order.remark ? (
                        <Text className="block text-xs text-muted-foreground mt-1">{order.remark}</Text>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Text className="text-sm text-foreground">{order.supplier_name || '-'}</Text>
                    </TableCell>
                    <TableCell className="w-32">
                      <Text className="text-sm text-muted-foreground">{order.order_date || '-'}</Text>
                    </TableCell>
                    <TableCell className="w-24 text-right">
                      <Text className="text-sm text-foreground">{(order.lines || []).length}</Text>
                    </TableCell>
                    <TableCell className="w-32 text-right">
                      <Text className="text-sm text-foreground">¥{orderAmount(order).toLocaleString('zh-CN')}</Text>
                    </TableCell>
                    <TableCell className="w-28">{renderStatus(order.status)}</TableCell>
                    <TableCell className="w-64 text-right">
                      <View className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="sm" className="px-2" onClick={() => openDetail(order)}>
                          <Text className="text-sm">查看明细</Text>
                        </Button>
                        {order.status === 'ordered' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="px-2"
                            onClick={() => handleStatusChange(order.id, 'received')}
                          >
                            <Text className="text-sm">标记到货</Text>
                          </Button>
                        ) : null}
                        {order.status === 'received' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="px-2"
                            onClick={() => handleStatusChange(order.id, 'stocked')}
                          >
                            <Text className="text-sm">标记入库</Text>
                          </Button>
                        ) : null}
                        <DropdownMenu>
                          <DropdownMenuTrigger>
                            <Button variant="ghost" size="sm" className="h-9 w-9 px-0">
                              <Ellipsis size={18} color="#4B5563" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => openEditOrder(order)}>
                              <Text className="text-sm">编辑采购单</Text>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleDeleteOrder(order)}>
                              <Text className="text-sm text-red-600">删除采购单</Text>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </View>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </View>
      </View>

      {/* 新建采购单 */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open) {
            setEditOrder(null)
            resetForm()
          }
        }}
      >
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">
                {editOrder ? '编辑采购单' : '新建采购单'}
              </Text>
            </DialogTitle>
          </DialogHeader>

          <View className="grid grid-cols-2 gap-4">
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">采购单号 *</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="如 PO-C1632427-1035303"
                value={form.po_no}
                onInput={(e) => setForm({ ...form, po_no: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">供应商 *</Text>
              </Label>
              <Select
                value={form.supplier_id}
                onValueChange={(value) => setForm({ ...form, supplier_id: value })}
              >
                <SelectTrigger className="h-10 w-full">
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
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">下单日期 *</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="如 2026-11-17"
                value={form.order_date}
                onInput={(e) => setForm({ ...form, order_date: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">负责人</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="填写负责人"
                value={form.assigned_to}
                onInput={(e) => setForm({ ...form, assigned_to: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2 col-span-2">
              <Label>
                <Text className="text-sm text-muted-foreground">备注</Text>
              </Label>
              <Textarea
                className="min-h-20"
                placeholder="填写采购说明，如交期要求、报价状态"
                value={form.remark}
                onInput={(e) => setForm({ ...form, remark: e.detail.value })}
              />
            </View>
          </View>

          <View className="flex flex-col gap-3 mt-2">
            <View className="flex items-center justify-between">
              <View>
                <Text className="block text-sm font-medium text-foreground">采购明细</Text>
                {editOrder ? (
                  <Text className="block text-xs text-muted-foreground mt-1">
                    编辑模式下明细请到「查看明细」弹窗里逐行修改
                  </Text>
                ) : null}
              </View>
              <Button
                variant="outline"
                size="sm"
                disabled={!!editOrder}
                onClick={() => setFormLines([...formLines, { ...EMPTY_LINE }])}
              >
                <Plus size={14} color="#374151" />
                <Text className="text-sm">添加一行</Text>
              </Button>
            </View>

            <View className="grid grid-cols-7 gap-2">
              <Text className="text-xs text-muted-foreground">零件号</Text>
              <Text className="text-xs text-muted-foreground">材料种类</Text>
              <Text className="text-xs text-muted-foreground">材料尺寸</Text>
              <Text className="text-xs text-muted-foreground">数量</Text>
              <Text className="text-xs text-muted-foreground">单价</Text>
              <Text className="text-xs text-muted-foreground">税率</Text>
              <Text className="text-xs text-muted-foreground">操作</Text>
            </View>

            {formLines.map((line, index) => (
              <View key={`line-${index}`} className="grid grid-cols-7 gap-2 items-center">
                <Input
                  className="h-9"
                  placeholder="981258"
                  value={line.part_no}
                  onInput={(e) => {
                    const next = [...formLines]
                    next[index] = { ...next[index], part_no: e.detail.value }
                    setFormLines(next)
                  }}
                />
                <Input
                  className="h-9"
                  placeholder="铝合金6061"
                  value={line.material}
                  onInput={(e) => {
                    const next = [...formLines]
                    next[index] = { ...next[index], material: e.detail.value }
                    setFormLines(next)
                  }}
                />
                <Input
                  className="h-9"
                  placeholder="15*30*51"
                  value={line.material_size}
                  onInput={(e) => {
                    const next = [...formLines]
                    next[index] = { ...next[index], material_size: e.detail.value }
                    setFormLines(next)
                  }}
                />
                <Input
                  className="h-9"
                  placeholder="10"
                  value={line.quantity}
                  onInput={(e) => {
                    const next = [...formLines]
                    next[index] = { ...next[index], quantity: e.detail.value }
                    setFormLines(next)
                  }}
                />
                <Input
                  className="h-9"
                  placeholder="93.64"
                  value={line.unit_price}
                  onInput={(e) => {
                    const next = [...formLines]
                    next[index] = { ...next[index], unit_price: e.detail.value }
                    setFormLines(next)
                  }}
                />
                <Input
                  className="h-9"
                  placeholder="13%"
                  value={line.tax_rate}
                  onInput={(e) => {
                    const next = [...formLines]
                    next[index] = { ...next[index], tax_rate: e.detail.value }
                    setFormLines(next)
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    if (formLines.length === 1) {
                      setFormLines([{ ...EMPTY_LINE }])
                      return
                    }
                    setFormLines(formLines.filter((_, i) => i !== index))
                  }}
                >
                  <Trash2 size={16} color="#8A93A6" />
                </Button>
              </View>
            ))}
          </View>

          <View className="flex items-center justify-end gap-3 mt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              <Text className="text-sm">取消</Text>
            </Button>
            <Button onClick={handleCreate} disabled={submitting}>
              <Text className="text-sm">{submitting ? '创建中...' : '创建采购单'}</Text>
            </Button>
          </View>
        </DialogContent>
      </Dialog>

      {/* 导入 Excel */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">导入采购明细台账</Text>
            </DialogTitle>
          </DialogHeader>

          <View className="rounded-lg bg-muted bg-opacity-60 p-4 flex flex-col gap-2">
            <Text className="block text-sm font-medium text-foreground">导入说明</Text>
            <Text className="block text-xs text-muted-foreground">
              1. 支持供应商「采购明细台账」原表直接导入，自动跳过标题行，按采购单号分组
            </Text>
            <Text className="block text-xs text-muted-foreground">
              2. 识别列：原料厂商、采购单号、下单日期、零件号、材料种类、材料尺寸、数量、单价、金额、税率、交期、备注
            </Text>
            <Text className="block text-xs text-muted-foreground">
              3. 同一采购单重复导入不会重复生成明细；支持 .xlsx / .xls
            </Text>
          </View>

          <View
            className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-input py-12 cursor-pointer hover:border-primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <FileSpreadsheet size={40} color="#8A93A6" />
            <Text className="block text-sm text-foreground mt-3">
              {importing ? '正在导入...' : '点击选择 Excel 文件'}
            </Text>
            <Text className="block text-xs text-muted-foreground mt-1">支持 .xlsx / .xls</Text>
          </View>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={handleExcelImport}
          />

          <View className="flex items-center justify-between">
            <Button variant="ghost" size="sm" onClick={downloadTemplate}>
              <Download size={16} color="#637089" />
              <Text className="text-sm">下载台账模板</Text>
            </Button>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              <Text className="text-sm">关闭</Text>
            </Button>
          </View>
        </DialogContent>
      </Dialog>

      {/* 采购单详情 */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">
                采购单详情 · {currentOrder?.po_no}
              </Text>
            </DialogTitle>
          </DialogHeader>

          {currentOrder ? (
            <View className="flex flex-col gap-4">
              <View className="grid grid-cols-4 gap-4">
                <View>
                  <Text className="block text-xs text-muted-foreground">供应商</Text>
                  <Text className="block text-sm text-foreground mt-1">{currentOrder.supplier_name || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-muted-foreground">下单日期</Text>
                  <Text className="block text-sm text-foreground mt-1">{currentOrder.order_date || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-muted-foreground">负责人</Text>
                  <Text className="block text-sm text-foreground mt-1">{currentOrder.assigned_to || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-muted-foreground">状态</Text>
                  <View className="mt-1">{renderStatus(currentOrder.status)}</View>
                </View>
              </View>

              {currentOrder.remark ? (
                <Text className="block text-xs text-muted-foreground">备注：{currentOrder.remark}</Text>
              ) : null}

              <View className="rounded-lg border border-border overflow-hidden">
                <Table minWidth={720}>
                  <TableHeader>
                    <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
                      <TableHead className="w-24">
                        <Text className="text-xs font-semibold text-muted-foreground">零件号</Text>
                      </TableHead>
                      <TableHead>
                        <Text className="text-xs font-semibold text-muted-foreground">材料</Text>
                      </TableHead>
                      <TableHead className="w-40">
                        <Text className="text-xs font-semibold text-muted-foreground">尺寸</Text>
                      </TableHead>
                      <TableHead className="w-20 text-right">
                        <Text className="text-xs font-semibold text-muted-foreground">数量</Text>
                      </TableHead>
                      <TableHead className="w-24 text-right">
                        <Text className="text-xs font-semibold text-muted-foreground">单价</Text>
                      </TableHead>
                      <TableHead className="w-28 text-right">
                        <Text className="text-xs font-semibold text-muted-foreground">金额</Text>
                      </TableHead>
                      <TableHead className="w-20">
                        <Text className="text-xs font-semibold text-muted-foreground">税率</Text>
                      </TableHead>
                      <TableHead className="w-56 text-right">
                        <Text className="text-xs font-semibold text-muted-foreground">操作</Text>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(currentOrder.lines || []).length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={8}>
                          <View className="flex items-center justify-center w-full py-10">
                            <Text className="text-sm text-muted-foreground">暂无明细</Text>
                          </View>
                        </TableCell>
                      </TableRow>
                    ) : (
                      (currentOrder.lines || []).map((line) => (
                        <TableRow key={line.id}>
                          <TableCell className="w-24">
                            <Text className="text-sm text-foreground">{line.part_no || '-'}</Text>
                          </TableCell>
                          <TableCell>
                            <Text className="text-sm text-muted-foreground">{line.material || '-'}</Text>
                          </TableCell>
                          <TableCell className="w-40">
                            <Text className="text-sm text-muted-foreground">{line.material_size || '-'}</Text>
                          </TableCell>
                          <TableCell className="w-20 text-right">
                            <Text className="text-sm text-foreground">
                              {line.quantity ?? 0}
                              {line.unit || ''}
                            </Text>
                          </TableCell>
                          <TableCell className="w-24 text-right">
                            <Text className="text-sm text-muted-foreground">¥{line.unit_price ?? 0}</Text>
                          </TableCell>
                          <TableCell className="w-28 text-right">
                            <Text className="text-sm text-foreground">¥{line.amount ?? 0}</Text>
                          </TableCell>
                          <TableCell className="w-20">
                            <Text className="text-sm text-muted-foreground">{line.tax_rate || '-'}</Text>
                          </TableCell>
                          <TableCell className="w-56 text-right">
                            <View className="flex items-center justify-end gap-2">
                              {line.receipt_status ? (
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-600 border-emerald-200">
                                  <CircleCheck size={12} color="#16A37B" />
                                  <Text className="text-xs">已入库</Text>
                                </Badge>
                              ) : (
                                <Button variant="outline" size="sm" onClick={() => handleReceipt(line.id)}>
                                  <Package size={12} color="#374151" />
                                  <Text className="text-xs">入库</Text>
                                </Button>
                              )}
                              <Button variant="ghost" size="sm" onClick={() => openLineDialog(currentOrder!, line)}>
                                <Text className="text-xs">编辑</Text>
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => handleDeleteLine(line.id)}>
                                <Text className="text-xs text-red-600">删除</Text>
                              </Button>
                            </View>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </View>
            </View>
          ) : null}

          <View className="flex items-center justify-between">
            <View className="flex items-center gap-2">
              <Button variant="outline" onClick={() => openLineDialog(currentOrder!)}>
                <Text className="text-sm">新增明细</Text>
              </Button>
              <Button variant="ghost" onClick={() => currentOrder && handleDeleteOrder(currentOrder)}>
                <Text className="text-sm text-red-600">删除采购单</Text>
              </Button>
            </View>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>
              <Text className="text-sm">关闭</Text>
            </Button>
          </View>
        </DialogContent>
      </Dialog>

      {/* 采购明细编辑 */}
      <Dialog open={lineDialogOpen} onOpenChange={setLineDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">
                {lineDraft.id ? '编辑采购明细' : '新增采购明细'}
              </Text>
            </DialogTitle>
          </DialogHeader>

          <View className="grid grid-cols-2 gap-4">
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">零件号</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="如 981258"
                value={lineDraft.part_no}
                onInput={(e) => setLineDraft({ ...lineDraft, part_no: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">材料种类</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="如 铝合金6061-T6"
                value={lineDraft.material}
                onInput={(e) => setLineDraft({ ...lineDraft, material: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">材料尺寸</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="如 15*30*51"
                value={lineDraft.material_size}
                onInput={(e) => setLineDraft({ ...lineDraft, material_size: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">税率</Text>
              </Label>
              <Input
                className="h-10"
                placeholder="如 13%"
                value={lineDraft.tax_rate}
                onInput={(e) => setLineDraft({ ...lineDraft, tax_rate: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">数量</Text>
              </Label>
              <Input
                className="h-10"
                type="number"
                value={lineDraft.quantity}
                onInput={(e) => setLineDraft({ ...lineDraft, quantity: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2">
              <Label>
                <Text className="text-sm text-muted-foreground">单价（元）</Text>
              </Label>
              <Input
                className="h-10"
                type="digit"
                value={lineDraft.unit_price}
                onInput={(e) => setLineDraft({ ...lineDraft, unit_price: e.detail.value })}
              />
            </View>
            <View className="flex flex-col gap-2 col-span-2">
              <Label>
                <Text className="text-sm text-muted-foreground">备注</Text>
              </Label>
              <Textarea
                className="min-h-20"
                placeholder="工艺要求 / 交期说明等"
                value={lineDraft.remark}
                onInput={(e) => setLineDraft({ ...lineDraft, remark: e.detail.value })}
              />
            </View>
          </View>

          <View className="flex items-center justify-between">
            <Text className="text-sm text-muted-foreground">
              金额合计：¥{(Number(lineDraft.quantity || 0) * Number(lineDraft.unit_price || 0)).toFixed(2)}
            </Text>
            <View className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setLineDialogOpen(false)}>
                <Text className="text-sm">取消</Text>
              </Button>
              <Button onClick={handleSaveLine} disabled={lineSaving}>
                <Text className="text-sm">{lineSaving ? '保存中...' : '保存'}</Text>
              </Button>
            </View>
          </View>
        </DialogContent>
      </Dialog>

      <BulkCreateDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        title="批量新增采购单"
        description="一行一条采购单，可从 Excel 直接复制粘贴（支持 Tab / 竖线 / 逗号分隔）"
        fields={[
          { key: 'po_no', label: '采购单号', required: true, placeholder: 'PO-2026-001' },
          { key: 'supplier_id', label: '供应商ID', required: true, placeholder: '1' },
          { key: 'order_date', label: '下单日期', required: true, placeholder: '2026-11-24' },
          { key: 'assigned_to', label: '负责人', placeholder: '张三' },
          { key: 'remark', label: '备注', placeholder: '材料采购' },
        ]}
        sample="PO-2026-001	1	2026-11-24	张三	铝合金采购"
        hint="列之间用 Tab 分隔，粘贴后自动拆行"
        onSubmit={handleBulkCreate}
      />
    </View>
  )
}

/** 表头别名映射：兼容不同供应商的采购台账列名 */
const HEADER_ALIASES: Record<string, string[]> = {
  supplier_name: ['原料厂商', '供应商', '供应商名称', '厂商'],
  po_no: ['采购单号', '采购订单号', 'PO单号', 'PO订单号'],
  order_date: ['下单日期', '接单日期', '采购日期', '订单日期'],
  part_no: ['零件号', '料号', '零件编号'],
  material: ['材料种类', '材料', '材质'],
  color: ['颜色', '材料颜色'],
  material_size: ['材料尺寸', '规格', '尺寸'],
  unit: ['单位'],
  quantity: ['数量'],
  unit_price: ['单价（元）', '单价(元)', '单价'],
  amount: ['金额（元）', '金额(元)', '金额', '总价'],
  tax_rate: ['税率'],
  delivery_date: ['交期', '交货日期'],
  remark: ['备注', '备注要求'],
}

interface ParsedLineGroup {
  po_no: string
  supplier_name: string
  order_date?: string
  remark: string
  lines: Array<Record<string, string | number | undefined>>
}

/** Excel 日期（序列号 / Date / 字符串）统一转 YYYY-MM-DD */
function normalizeExcelDate(value: any): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear()
    const m = `${value.getMonth() + 1}`.padStart(2, '0')
    const d = `${value.getDate()}`.padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (parsed) {
      return `${parsed.y}-${`${parsed.m}`.padStart(2, '0')}-${`${parsed.d}`.padStart(2, '0')}`
    }
  }
  const text = String(value).trim()
  const match = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  }
  return text || undefined
}

function toNumberValue(value: any): number {
  if (typeof value === 'number') return value
  const cleaned = String(value ?? '').replace(/[^\d.-]/g, '')
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : 0
}

/** 解析采购明细台账：自动跳过标题行、定位表头行，按采购单号分组 */
function parsePurchaseLedger(matrix: any[][]): ParsedLineGroup[] {
  if (!matrix.length) return []

  let headerIndex = -1
  for (let i = 0; i < Math.min(matrix.length, 10); i += 1) {
    const text = (matrix[i] || []).map((cell) => String(cell ?? '')).join('|')
    if (text.includes('采购单号') || text.includes('采购订单号')) {
      headerIndex = i
      break
    }
  }
  if (headerIndex === -1) return []

  const headerRow = matrix[headerIndex].map((cell) => String(cell ?? '').trim())
  const columnMap: Record<string, number> = {}
  Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
    const idx = headerRow.findIndex((head) => aliases.some((alias) => head === alias || head.includes(alias)))
    if (idx >= 0) columnMap[field] = idx
  })

  const pick = (row: any[], field: string) => {
    const idx = columnMap[field]
    if (idx === undefined) return ''
    return row[idx]
  }

  const groupMap = new Map<string, ParsedLineGroup>()
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const row = matrix[i] || []
    const poNo = String(pick(row, 'po_no') ?? '').trim()
    if (!poNo || poNo.includes('合计')) continue

    const quantity = toNumberValue(pick(row, 'quantity'))
    const unitPrice = toNumberValue(pick(row, 'unit_price'))
    const amountRaw = pick(row, 'amount')
    const amount =
      amountRaw === '' || amountRaw === null || amountRaw === undefined
        ? quantity * unitPrice
        : toNumberValue(amountRaw)

    const supplierName = String(pick(row, 'supplier_name') ?? '').trim()
    if (!groupMap.has(poNo)) {
      groupMap.set(poNo, {
        po_no: poNo,
        supplier_name: supplierName,
        order_date: normalizeExcelDate(pick(row, 'order_date')),
        remark: '',
        lines: [],
      })
    }
    const group = groupMap.get(poNo) as ParsedLineGroup
    if (!group.supplier_name) group.supplier_name = supplierName
    group.lines.push({
      part_no: String(pick(row, 'part_no') ?? '').trim(),
      material: String(pick(row, 'material') ?? '').trim(),
      material_size: String(pick(row, 'material_size') ?? '').trim(),
      color: String(pick(row, 'color') ?? '').trim(),
      unit: String(pick(row, 'unit') ?? '').trim() || '件',
      quantity,
      unit_price: unitPrice,
      amount,
      tax_rate: String(pick(row, 'tax_rate') ?? '').trim(),
      delivery_date: normalizeExcelDate(pick(row, 'delivery_date')),
      remark: String(pick(row, 'remark') ?? '').trim(),
    })
  }

  return Array.from(groupMap.values()).filter((group) => group.lines.length > 0)
}

// 默认导出：带 WebLayout 的完整页面
export default function WebPurchasePage() {
  return (
    <WebLayout>
      <WebPurchaseContent />
    </WebLayout>
  )
}
