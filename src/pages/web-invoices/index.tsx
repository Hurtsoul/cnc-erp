import { WebLayout } from '@/web/layout'
import { View, Text } from '@tarojs/components'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Taro from '@tarojs/taro'
import {
  Search, Plus, Upload, FileSpreadsheet, Download, RefreshCw,
  ReceiptText, CircleDollarSign, CircleCheck, Clock,
  ArrowUp, ArrowDown, ArrowUpDown, RotateCcw,
  ChevronDown, ChevronRight, Ellipsis,
} from 'lucide-react-taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { todayBeijingDate } from '@/utils/date'
import * as XLSX from 'xlsx'
import './index.css'

interface OrderBrief {
  id: number
  order_no: string
  customer_name?: string
  product_name?: string
  part_number?: string
  quantity?: number
  completed_quantity?: number
  total_amount?: number
  order_date?: string
  delivery_date?: string
  arrival_date?: string
  ship_date?: string
  invoice_date?: string
  status?: string
}

interface Invoice {
  id: number
  order_id: number
  invoice_no: string
  invoice_amount: number
  invoice_date?: string
  status: string
  paid_date?: string
  assigned_to?: string
  remark?: string
  orders?: OrderBrief
}

interface BillingItem {
  id: number
  part_no: string
  material: string
  surface_treatment: string
  quantity: number
  unit_price: number
  total_price: number
  order_date: string | null
  delivery_date: string | null
  status: string
  progress: number
}

interface BillingSummary {
  count: number
  quantity: number
  amount: number
  part_nos: string[]
  order_date: string | null
  delivery_date: string | null
  items: BillingItem[]
}

interface InvoiceImportItem {
  part_no: string
  part_name?: string
  material?: string
  part_type?: string
  quantity: number
  unit_price: number
  total_price: number
}

interface InvoiceImportGroup {
  order_no: string
  order_type?: string
  status?: string
  total_amount: number
  order_date?: string
  ship_date?: string
  invoice_date?: string
  deadline?: string
  items: InvoiceImportItem[]
}

/** 有开票日期 = 已确认会回款，因此 unpaid 表示「已开票·待回款」 */
const STATUS_MAP: Record<string, { label: string; color: string }> = {
  unpaid: { label: '已开票·待回款', color: 'bg-amber-100 text-amber-700' },
  paid: { label: '已回款', color: 'bg-emerald-100 text-emerald-700' },
}

const SORT_LABEL: Record<SortKey, string> = {
  invoice_no: '发票号',
  order_no: '订单号',
  invoice_amount: '金额',
  invoice_date: '开票日期',
  paid_date: '回款日期',
  status: '状态',
}

const STATUS_TABS = [
  { key: 'all', label: '全部' },
  { key: 'unpaid', label: '待回款' },
  { key: 'paid', label: '已回款' },
]

type SortKey = 'invoice_no' | 'order_no' | 'invoice_amount' | 'invoice_date' | 'paid_date' | 'status'
type SortOrder = 'asc' | 'desc' | 'none'
type DateField = 'invoice' | 'paid'

const EMPTY_FORM = {
  order_no: '',
  invoice_no: '',
  invoice_amount: '',
  invoice_date: '',
  remark: '',
}

const formatMoney = (value: number) =>
  `¥${Number(value || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`

const EMPTY_SUMMARY: BillingSummary = {
  count: 0,
  quantity: 0,
  amount: 0,
  part_nos: [],
  order_date: null,
  delivery_date: null,
  items: [],
}

const shortDate = (value?: string | null) => (value ? String(value).slice(0, 10) : '')

/** 相差天数（to - from），用于账期 / 逾期计算 */
const daysDiff = (from?: string | null, to?: string | null) => {
  if (!from || !to) return null
  const start = new Date(`${String(from).slice(0, 10)}T00:00:00Z`).getTime()
  const end = new Date(`${String(to).slice(0, 10)}T00:00:00Z`).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  return Math.round((end - start) / 86400000)
}

const ITEM_STATUS_LABEL: Record<string, string> = {
  pending: '待跟进',
  drawing: '待出图',
  purchasing: '待采购',
  machining: '加工中',
  post_process: '后处理',
  qc: '待检验',
  shipped: '已发货',
  done: '已完成',
  hold: '暂停',
}

export function WebInvoicesContent() {
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [summaries, setSummaries] = useState<Record<string, BillingSummary>>({})
  const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [orderKeyword, setOrderKeyword] = useState('')
  const [dateField, setDateField] = useState<DateField>('invoice')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('invoice_date')
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc')
  const [importOpen, setImportOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  const [submitting, setSubmitting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // 规则：订单只要有开票日期，即视为已确认回款 → 先做一次全量对齐再加载
  const syncInvoicedOrders = async () => {
    try {
      const res = await Network.request({ url: '/api/invoices/sync', method: 'POST' })
      const data = res.data?.data
      if (data && (data.status_updated > 0 || data.invoices_created > 0)) {
        Taro.showToast({
          title: `已按开票日期同步 ${data.status_updated + data.invoices_created} 张订单为已开票`,
          icon: 'none',
          duration: 2500,
        })
      }
    } catch (error) {
      console.error('[开票回款] 已开票订单同步失败:', error)
    }
  }

  useEffect(() => {
    syncInvoicedOrders().then(() => loadInvoices())
  }, [])

  const loadInvoices = async () => {
    try {
      setLoading(true)
      const res = await Network.request({ url: '/api/invoices' })
      const rows: Invoice[] = res.data?.code === 200 ? res.data.data || [] : []
      setInvoices(rows)
      // 汇总订单零件号 / 数量 / 接单与交期，补齐表格信息密度
      const orderIds = Array.from(
        new Set(rows.map((row) => Number(row.order_id)).filter((id) => Number.isFinite(id) && id > 0)),
      )
      if (orderIds.length) {
        const summaryRes = await Network.request({
          url: `/api/order-items/billing-summary?order_ids=${orderIds.join(',')}`,
        })
        if (summaryRes.data?.code === 200) setSummaries(summaryRes.data.data || {})
      } else {
        setSummaries({})
      }
    } catch (error) {
      console.error('[开票回款] 加载失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const stats = useMemo(() => {
    const total = invoices.reduce((sum, item) => sum + Number(item.invoice_amount || 0), 0)
    const paid = invoices
      .filter((item) => item.status === 'paid')
      .reduce((sum, item) => sum + Number(item.invoice_amount || 0), 0)
    const unpaidRows = invoices.filter((item) => item.status !== 'paid')
    return {
      count: invoices.length,
      total,
      paid,
      unpaid: total - paid,
      unpaidCount: unpaidRows.length,
      overdueCount: unpaidRows.filter((item) => {
        const days = daysDiff(item.invoice_date, todayBeijingDate())
        return days !== null && days > 30
      }).length,
      partCount: Object.values(summaries).reduce((sum, item) => sum + (item?.part_nos?.length || 0), 0),
    }
  }, [invoices, summaries])

  const getSummary = (invoice: Invoice) => summaries[String(invoice.order_id)] || EMPTY_SUMMARY

  const toggleRow = (id: number) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const filteredInvoices = useMemo(() => {
    const keyword = searchKeyword.trim().toLowerCase()
    const orderKw = orderKeyword.trim().toLowerCase()
    const from = dateFrom.trim()
    const to = dateTo.trim()

    const list = invoices.filter((invoice) => {
      if (statusFilter !== 'all' && invoice.status !== statusFilter) return false
      if (orderKw && !(invoice.orders?.order_no || '').toLowerCase().includes(orderKw)) return false

      const dateValue = (
        dateField === 'invoice' ? invoice.invoice_date || '' : invoice.paid_date || ''
      ).slice(0, 10)
      if (from || to) {
        if (!dateValue) return false
        if (from && dateValue < from) return false
        if (to && dateValue > to) return false
      }

      if (!keyword) return true
      const summary = summaries[String(invoice.order_id)]
      return [
        invoice.invoice_no,
        invoice.orders?.order_no,
        invoice.orders?.customer_name,
        invoice.remark,
        ...(summary?.part_nos || []),
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(keyword))
    })

    if (sortOrder === 'none') return list

    const readValue = (invoice: Invoice): number | string => {
      switch (sortKey) {
        case 'invoice_amount':
          return Number(invoice.invoice_amount || 0)
        case 'order_no':
          return invoice.orders?.order_no || ''
        case 'invoice_date':
          return (invoice.invoice_date || '').slice(0, 10)
        case 'paid_date':
          return (invoice.paid_date || '').slice(0, 10)
        case 'status':
          return STATUS_MAP[invoice.status]?.label || invoice.status || ''
        case 'invoice_no':
        default:
          return invoice.invoice_no || `#${invoice.id}`
      }
    }

    const sorted = [...list].sort((a, b) => {
      const left = readValue(a)
      const right = readValue(b)
      if (typeof left === 'number' && typeof right === 'number') return left - right
      return String(left).localeCompare(String(right), 'zh-CN')
    })

    return sortOrder === 'asc' ? sorted : sorted.reverse()
  }, [invoices, summaries, searchKeyword, statusFilter, orderKeyword, dateField, dateFrom, dateTo, sortKey, sortOrder])

  const toggleSort = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key)
      setSortOrder('asc')
      return
    }
    setSortOrder(sortOrder === 'asc' ? 'desc' : sortOrder === 'desc' ? 'none' : 'asc')
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key || sortOrder === 'none') {
      return <ArrowUpDown size={12} color="#B4BCCC" />
    }
    return sortOrder === 'asc' ? <ArrowUp size={12} color="#2F6BFF" /> : <ArrowDown size={12} color="#2F6BFF" />
  }

  const resetFilters = () => {
    setStatusFilter('all')
    setSearchKeyword('')
    setOrderKeyword('')
    setDateFrom('')
    setDateTo('')
    setDateField('invoice')
    setSortKey('invoice_date')
    setSortOrder('desc')
  }

  const hasFilters =
    statusFilter !== 'all' ||
    Boolean(searchKeyword.trim()) ||
    Boolean(orderKeyword.trim()) ||
    Boolean(dateFrom.trim()) ||
    Boolean(dateTo.trim())

  const openCreate = () => {
    setEditingInvoice(null)
    setForm({ ...EMPTY_FORM })
    setFormOpen(true)
  }

  const openEdit = (invoice: Invoice) => {
    setEditingInvoice(invoice)
    setForm({
      order_no: invoice.orders?.order_no || '',
      invoice_no: invoice.invoice_no || '',
      invoice_amount: String(invoice.invoice_amount ?? ''),
      invoice_date: (invoice.invoice_date || '').slice(0, 10),
      remark: invoice.remark || '',
    })
    setFormOpen(true)
  }

  const handleSubmit = async () => {
    if (!form.order_no.trim()) {
      Taro.showToast({ title: '请填写订单号', icon: 'none' })
      return
    }
    setSubmitting(true)
    try {
      const payload: Record<string, any> = {
        order_no: form.order_no.trim(),
        invoice_no: form.invoice_no.trim() || undefined,
        invoice_amount: Number(form.invoice_amount || 0),
        invoice_date: form.invoice_date || undefined,
        remark: form.remark || undefined,
      }
      if (editingInvoice) {
        await Network.request({ url: `/api/invoices/${editingInvoice.id}`, method: 'PUT', data: payload })
        Taro.showToast({ title: '已保存', icon: 'success' })
      } else {
        const res = await Network.request({ url: '/api/invoices', method: 'POST', data: payload })
        if (res.data?.code !== 200) {
          Taro.showToast({ title: res.data?.msg || '创建失败', icon: 'none' })
          return
        }
        Taro.showToast({ title: '创建成功', icon: 'success' })
      }
      setFormOpen(false)
      loadInvoices()
    } catch (error) {
      console.error('[开票回款] 保存失败:', error)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleStatusChange = async (invoice: Invoice, status: string) => {
    try {
      await Network.request({
        url: `/api/invoices/${invoice.id}/status`,
        method: 'POST',
        data: { status },
      })
      Taro.showToast({ title: status === 'paid' ? '已标记回款' : '已更新', icon: 'success' })
      loadInvoices()
    } catch (error) {
      console.error('[开票回款] 状态更新失败:', error)
      Taro.showToast({ title: '状态更新失败', icon: 'none' })
    }
  }

  const handleDelete = (invoice: Invoice) => {
    Taro.showModal({
      title: '删除开票记录',
      content: `确认删除 ${invoice.invoice_no || `#${invoice.id}`}？`,
      success: async (result) => {
        if (!result.confirm) return
        try {
          await Network.request({ url: `/api/invoices/${invoice.id}`, method: 'DELETE' })
          Taro.showToast({ title: '已删除', icon: 'success' })
          loadInvoices()
        } catch (error) {
          console.error('[开票回款] 删除失败:', error)
          Taro.showToast({ title: '删除失败', icon: 'none' })
        }
      },
    })
  }

  // Excel 导入：支持「订单/零件开票明细」原表
  const handleExcelImport = async (e: any) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImporting(true)
    try {
      const data = await file.arrayBuffer()
      const workbook = XLSX.read(data, { cellDates: true })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, blankrows: false, defval: '' })
      const groups = parseInvoiceSheet(matrix)
      if (groups.length === 0) {
        Taro.showToast({ title: '未识别到订单号/零件行，请检查表头', icon: 'none' })
        return
      }

      const res = await Network.request({
        url: '/api/invoices/import',
        method: 'POST',
        data: { groups },
      })
      if (res.data?.code === 200) {
        const itemCount = groups.reduce((sum, group) => sum + group.items.length, 0)
        const failed = res.data.data?.failed?.length || 0
        Taro.showModal({
          title: '导入完成',
          content: `订单 ${groups.length} 张 / 零件 ${itemCount} 行\n新建订单 ${res.data.data?.orders_created ?? 0}，更新 ${res.data.data?.orders_updated ?? 0}\n明细新增 ${res.data.data?.items_created ?? 0}，替换 ${res.data.data?.items_replaced ?? 0}，文件内去重 ${res.data.data?.items_deduped ?? 0}\n开票新增 ${res.data.data?.invoices_created ?? 0}，更新 ${res.data.data?.invoices_updated ?? 0}${failed ? `\n失败 ${failed} 条，请查看明细` : ''}`,
          showCancel: false,
        })
        setImportOpen(false)
        loadInvoices()
      } else {
        Taro.showToast({ title: res.data?.msg || '导入失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[开票回款] 导入失败:', error)
      Taro.showToast({ title: '导入失败，请检查文件格式', icon: 'none' })
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const downloadTemplate = () => {
    const templateData = [
      {
        订单号: 'PO-C1088626-564626',
        内部订单号: '',
        订单类型: '内销',
        订单状态: 'shipped',
        订单总净额: 3200,
        订单下达日期: '2026-02-24',
        订单发货日期: '2026-04-10',
        订单开票日期: '2026-04-22',
        零件ID: '642772',
        零件名称: '25-CBT-88_4.00.stp',
        材料: '铝合金 - 6061',
        零件类型: 'part',
        零件数量: 1,
        零件单价: 486.34,
        零件总价: 486.34,
        订单交期: '2026-04-23',
      },
    ]
    const ws = XLSX.utils.json_to_sheet(templateData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '开票明细')
    XLSX.writeFile(wb, '开票回款导入模板.xlsx')
  }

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
          <Text className="block text-2xl font-semibold text-foreground">开票回款</Text>
          <Text className="block text-sm text-muted-foreground mt-1">
            订单填写开票日期即视为已确认回款，自动标记为「已开票·待回款」；支持表格导入、筛选与列排序
          </Text>
        </View>
        <View className="flex items-center gap-3">
          <Button variant="outline" onClick={loadInvoices}>
            <RefreshCw size={16} color="#637089" />
            <Text className="text-sm">刷新</Text>
          </Button>
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload size={16} color="#374151" />
            <Text className="text-sm">导入表格</Text>
          </Button>
          <Button onClick={openCreate}>
            <Plus size={16} color="#FFFFFF" />
            <Text className="text-sm">新增开票</Text>
          </Button>
        </View>
      </View>

      <View className="px-8 py-6 flex flex-col gap-6">
        {/* 概览 */}
        <View className="grid grid-cols-4 gap-4">
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <ReceiptText size={16} color="#2F6BFF" />
              <Text className="text-xs text-muted-foreground">开票单</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{stats.count}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">覆盖 {stats.partCount} 个零件号</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <CircleDollarSign size={16} color="#8B5CF6" />
              <Text className="text-xs text-muted-foreground">开票总额</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{formatMoney(stats.total)}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">累计开票金额</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <CircleCheck size={16} color="#16A37B" />
              <Text className="text-xs text-muted-foreground">已回款</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{formatMoney(stats.paid)}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">已收款金额</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <Clock size={16} color="#F59E0B" />
              <Text className="text-xs text-muted-foreground">待回款</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{formatMoney(stats.unpaid)}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">
              {stats.unpaidCount} 笔待回款 · 账龄超 30 天 {stats.overdueCount} 笔
            </Text>
          </View>
        </View>

        {/* 筛选工具条 */}
        <View className="flex flex-col gap-3">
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
              <View className="w-64">
                <View className="flex items-center gap-2 rounded-lg border border-input bg-background px-3">
                  <Search size={16} color="#8A93A6" />
                  <Input
                    className="h-10 w-full border-0 bg-transparent px-0 text-sm"
                    placeholder="搜索发票号 / 订单号 / 备注"
                    value={searchKeyword}
                    onInput={(e) => setSearchKeyword(e.detail.value)}
                  />
                </View>
              </View>
              <Button variant="ghost" size="sm" onClick={resetFilters} disabled={!hasFilters && sortOrder === 'desc'}>
                <RotateCcw size={14} color="#637089" />
                <Text className="text-sm">重置</Text>
              </Button>
            </View>
          </View>

          <View className="flex items-center gap-3 flex-wrap">
            <View className="w-56">
              <View className="flex items-center gap-2 rounded-lg border border-input bg-background px-3">
                <ReceiptText size={16} color="#8A93A6" />
                <Input
                  className="h-10 w-full border-0 bg-transparent px-0 text-sm"
                  placeholder="按订单号筛选"
                  value={orderKeyword}
                  onInput={(e) => setOrderKeyword(e.detail.value)}
                />
              </View>
            </View>

            <View className="w-36">
              <Select value={dateField} onValueChange={(value) => setDateField(value as DateField)}>
                <SelectTrigger className="h-10 w-full">
                  <SelectValue placeholder="时间类型" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="invoice">按开票日期</SelectItem>
                  <SelectItem value="paid">按回款日期</SelectItem>
                </SelectContent>
              </Select>
            </View>

            <View className="w-40">
              <Input
                className="h-10"
                placeholder="开始 YYYY-MM-DD"
                value={dateFrom}
                onInput={(e) => setDateFrom(e.detail.value)}
              />
            </View>
            <Text className="text-sm text-muted-foreground">至</Text>
            <View className="w-40">
              <Input
                className="h-10"
                placeholder="结束 YYYY-MM-DD"
                value={dateTo}
                onInput={(e) => setDateTo(e.detail.value)}
              />
            </View>

            <View className="flex items-center gap-2 ml-auto">
              <Text className="text-xs text-muted-foreground">
                共 {filteredInvoices.length} / {invoices.length} 条
              </Text>
              {sortOrder !== 'none' ? (
                <Badge className="bg-muted text-muted-foreground">
                  <Text className="text-xs">
                    {SORT_LABEL[sortKey]}·{sortOrder === 'asc' ? '升序' : '降序'}
                  </Text>
                </Badge>
              ) : null}
            </View>
          </View>
        </View>

        {/* 开票记录表格 */}
        <View className="rounded-xl border border-border bg-card overflow-hidden">
          <Table minWidth={1140}>
            <TableHeader>
              <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
                <TableHead className="w-36" onClick={() => toggleSort('invoice_no')}>
                  <View className="flex items-center gap-1">
                    <Text className="text-xs font-semibold text-muted-foreground">发票号</Text>
                    {renderSortIcon('invoice_no')}
                  </View>
                </TableHead>
                <TableHead className="w-48" onClick={() => toggleSort('order_no')}>
                  <View className="flex items-center gap-1">
                    <Text className="text-xs font-semibold text-muted-foreground">订单号 / 客户</Text>
                    {renderSortIcon('order_no')}
                  </View>
                </TableHead>
                <TableHead>
                  <Text className="text-xs font-semibold text-muted-foreground">零件号 / 数量</Text>
                </TableHead>
                <TableHead className="w-32 text-right" onClick={() => toggleSort('invoice_amount')}>
                  <View className="flex items-center gap-1 justify-end">
                    <Text className="text-xs font-semibold text-muted-foreground">开票金额</Text>
                    {renderSortIcon('invoice_amount')}
                  </View>
                </TableHead>
                <TableHead className="w-32">
                  <Text className="text-xs font-semibold text-muted-foreground">接单 / 交期</Text>
                </TableHead>
                <TableHead className="w-32" onClick={() => toggleSort('invoice_date')}>
                  <View className="flex items-center gap-1">
                    <Text className="text-xs font-semibold text-muted-foreground">开票 / 回款</Text>
                    {renderSortIcon('invoice_date')}
                  </View>
                </TableHead>
                <TableHead className="w-28" onClick={() => toggleSort('status')}>
                  <View className="flex items-center gap-1">
                    <Text className="text-xs font-semibold text-muted-foreground">状态</Text>
                    {renderSortIcon('status')}
                  </View>
                </TableHead>
                <TableHead className="w-44 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">操作</Text>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredInvoices.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8}>
                    <View className="flex flex-col items-center justify-center w-full py-16">
                      <ReceiptText size={36} color="#C7CDDA" />
                      <Text className="block text-sm text-muted-foreground mt-3">暂无开票记录</Text>
                      <Text className="block text-xs text-muted-foreground mt-1">
                        可以导入订单开票明细表，或手动新增
                      </Text>
                    </View>
                  </TableCell>
                </TableRow>
              ) : (
                filteredInvoices.map((invoice) => {
                  const order = invoice.orders
                  const summary = getSummary(invoice)
                  const open = Boolean(expandedRows[invoice.id])
                  const orderDate = summary.order_date || shortDate(order?.order_date)
                  const deliveryDate = summary.delivery_date || shortDate(order?.delivery_date)
                  const overdueDays =
                    invoice.status !== 'paid' ? daysDiff(invoice.invoice_date, todayBeijingDate()) : null
                  const paidCycle = daysDiff(invoice.invoice_date, invoice.paid_date)
                  return (
                    <Fragment key={invoice.id}>
                      <TableRow>
                        <TableCell className="w-36">
                          <View
                            className="flex items-start gap-1 cursor-pointer"
                            onClick={() => toggleRow(invoice.id)}
                          >
                            {open ? (
                              <ChevronDown size={14} color="#637089" />
                            ) : (
                              <ChevronRight size={14} color="#9AA4B8" />
                            )}
                            <View className="flex flex-col">
                              <Text className="block text-sm font-medium text-foreground">
                                {invoice.invoice_no || `#${invoice.id}`}
                              </Text>
                              <Text className="block text-xs text-muted-foreground mt-1">
                                {invoice.remark || `开票 #${invoice.id}`}
                              </Text>
                            </View>
                          </View>
                        </TableCell>
                        <TableCell className="w-48">
                          <Text className="block text-sm text-foreground">
                            {order?.order_no || `订单 #${invoice.order_id}`}
                          </Text>
                          <Text className="block text-xs text-muted-foreground mt-1">
                            {order?.customer_name || '未填写客户'}
                          </Text>
                        </TableCell>
                        <TableCell>
                          <View className="flex flex-wrap items-center gap-1">
                            {summary.part_nos.length === 0 ? (
                              <Text className="text-xs text-muted-foreground">-</Text>
                            ) : (
                              summary.part_nos.slice(0, 3).map((partNo) => (
                                <Badge key={partNo} className="bg-muted text-foreground">
                                  <Text className="text-xs">{partNo}</Text>
                                </Badge>
                              ))
                            )}
                            {summary.part_nos.length > 3 ? (
                              <Badge className="bg-primary bg-opacity-10 text-primary">
                                <Text className="text-xs">+{summary.part_nos.length - 3}</Text>
                              </Badge>
                            ) : null}
                          </View>
                          <Text className="block text-xs text-muted-foreground mt-1">
                            {summary.count > 0
                              ? `${summary.count} 项 · 数量 ${summary.quantity}`
                              : order?.part_number || '无零件明细'}
                          </Text>
                        </TableCell>
                        <TableCell className="w-32 text-right">
                          <Text className="block text-sm font-medium text-foreground">
                            {formatMoney(invoice.invoice_amount)}
                          </Text>
                          <Text className="block text-xs text-muted-foreground mt-1">
                            订单 {formatMoney(Number(order?.total_amount || summary.amount || 0))}
                          </Text>
                        </TableCell>
                        <TableCell className="w-32">
                          <Text className="block text-xs text-muted-foreground">
                            接单 {orderDate || '-'}
                          </Text>
                          <Text className="block text-xs text-muted-foreground mt-1">
                            交期 {deliveryDate || '-'}
                          </Text>
                          {order?.arrival_date ? (
                            <Text className="block text-xs text-muted-foreground mt-1">
                              到料 {shortDate(order.arrival_date)}
                            </Text>
                          ) : null}
                          {order?.ship_date ? (
                            <Text className="block text-xs text-muted-foreground mt-1">
                              出货 {shortDate(order.ship_date)}
                            </Text>
                          ) : null}
                        </TableCell>
                        <TableCell className="w-32">
                          <Text className="block text-xs text-muted-foreground">
                            开票 {shortDate(invoice.invoice_date) || '-'}
                          </Text>
                          <Text className="block text-xs text-muted-foreground mt-1">
                            {invoice.paid_date
                              ? `回款 ${shortDate(invoice.paid_date)}${paidCycle !== null ? ` · ${paidCycle}天` : ''}`
                              : '待回款'}
                          </Text>
                        </TableCell>
                        <TableCell className="w-28">
                          <Badge className={STATUS_MAP[invoice.status]?.color || 'bg-muted text-muted-foreground'}>
                            <Text className="text-xs">{STATUS_MAP[invoice.status]?.label || invoice.status}</Text>
                          </Badge>
                          {invoice.status !== 'paid' && overdueDays !== null && overdueDays > 0 ? (
                            <Text className="block text-xs text-red-600 mt-1">账龄 {overdueDays} 天</Text>
                          ) : null}
                        </TableCell>
                        <TableCell className="w-44 text-right">
                          <View className="flex items-center justify-end gap-1">
                            {invoice.status !== 'paid' ? (
                              <Button size="sm" onClick={() => handleStatusChange(invoice, 'paid')}>
                                <Text className="text-xs">标记回款</Text>
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleStatusChange(invoice, 'unpaid')}
                              >
                                <Text className="text-xs">撤销回款</Text>
                              </Button>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger>
                                <Button variant="ghost" size="sm" className="h-9 w-9 px-0">
                                  <Ellipsis size={18} color="#4B5563" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => openEdit(invoice)}>
                                  <Text className="text-sm">编辑开票</Text>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => toggleRow(invoice.id)}>
                                  <Text className="text-sm">查看零件明细</Text>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleDelete(invoice)}>
                                  <Text className="text-sm text-red-600">删除记录</Text>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </View>
                        </TableCell>
                      </TableRow>
                      {open ? (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={8}>
                            <View className="flex flex-col gap-2">
                              <View className="flex items-center gap-2">
                                <Text className="text-xs font-semibold text-foreground">
                                  零件明细（{summary.count} 项）
                                </Text>
                                <Text className="text-xs text-muted-foreground">
                                  金额合计 {formatMoney(summary.amount)}
                                </Text>
                              </View>
                              <View className="rounded-lg border border-border overflow-hidden">
                                <View className="flex items-center gap-3 px-3 py-2 bg-muted bg-opacity-60">
                                  <View className="w-32">
                                    <Text className="text-xs font-semibold text-muted-foreground">零件号</Text>
                                  </View>
                                  <View className="flex-1">
                                    <Text className="text-xs font-semibold text-muted-foreground">材质 / 表处</Text>
                                  </View>
                                  <View className="w-20 text-right">
                                    <Text className="text-xs font-semibold text-muted-foreground">数量</Text>
                                  </View>
                                  <View className="w-24 text-right">
                                    <Text className="text-xs font-semibold text-muted-foreground">单价</Text>
                                  </View>
                                  <View className="w-28 text-right">
                                    <Text className="text-xs font-semibold text-muted-foreground">金额</Text>
                                  </View>
                                  <View className="w-28">
                                    <Text className="text-xs font-semibold text-muted-foreground">接单日期</Text>
                                  </View>
                                  <View className="w-28">
                                    <Text className="text-xs font-semibold text-muted-foreground">交货日期</Text>
                                  </View>
                                  <View className="w-24">
                                    <Text className="text-xs font-semibold text-muted-foreground">进度</Text>
                                  </View>
                                </View>
                                {summary.items.length === 0 ? (
                                  <View className="px-3 py-4">
                                    <Text className="text-xs text-muted-foreground">该订单暂无零件明细</Text>
                                  </View>
                                ) : (
                                  summary.items.map((item) => (
                                    <View
                                      key={item.id}
                                      className="flex items-center gap-3 px-3 py-2 border-t border-border"
                                    >
                                      <View className="w-32">
                                        <Text className="block text-xs text-foreground">
                                          {item.part_no || '-'}
                                        </Text>
                                      </View>
                                      <View className="flex-1">
                                        <Text className="block text-xs text-muted-foreground">
                                          {[item.material, item.surface_treatment].filter(Boolean).join(' / ') || '-'}
                                        </Text>
                                      </View>
                                      <View className="w-20 text-right">
                                        <Text className="block text-xs text-foreground">{item.quantity}</Text>
                                      </View>
                                      <View className="w-24 text-right">
                                        <Text className="block text-xs text-muted-foreground">
                                          {formatMoney(item.unit_price)}
                                        </Text>
                                      </View>
                                      <View className="w-28 text-right">
                                        <Text className="block text-xs text-foreground">
                                          {formatMoney(item.total_price)}
                                        </Text>
                                      </View>
                                      <View className="w-28">
                                        <Text className="block text-xs text-muted-foreground">
                                          {item.order_date || '-'}
                                        </Text>
                                      </View>
                                      <View className="w-28">
                                        <Text className="block text-xs text-muted-foreground">
                                          {item.delivery_date || '-'}
                                        </Text>
                                      </View>
                                      <View className="w-24">
                                        <Text className="block text-xs text-muted-foreground">
                                          {ITEM_STATUS_LABEL[item.status] || item.status || '-'} {item.progress}%
                                        </Text>
                                      </View>
                                    </View>
                                  ))
                                )}
                              </View>
                            </View>
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  )
                })
              )}
            </TableBody>
          </Table>
        </View>
      </View>

      {/* 导入表格 */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">导入开票回款表格</Text>
            </DialogTitle>
          </DialogHeader>
          <View className="flex flex-col gap-4">
            <View className="rounded-lg bg-muted p-4">
              <Text className="block text-sm font-medium text-foreground">导入说明</Text>
              <Text className="block text-xs text-muted-foreground mt-2 leading-relaxed">
                1. 支持平台「订单/零件明细」原表直接导入，自动跳过标题行并定位表头（订单号、订单开票日期、订单总净额、零件ID、零件名称、材料、零件数量、零件单价、零件总价、订单交期等）
              </Text>
              <Text className="block text-xs text-muted-foreground mt-1 leading-relaxed">
                2. 同一订单下重复出现的零件号自动替换为最后一行的数据，不会重复生成；已存在的订单 + 零件号按新数据覆盖
              </Text>
              <Text className="block text-xs text-muted-foreground mt-1 leading-relaxed">
                3. 订单不存在时自动建档，金额取「订单总净额」，开票日期有值时自动生成开票记录；支持 .xlsx / .xls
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
                <Text className="text-sm">下载导入模板</Text>
              </Button>
              <Button variant="outline" onClick={() => setImportOpen(false)}>
                <Text className="text-sm">取消</Text>
              </Button>
            </View>
          </View>
        </DialogContent>
      </Dialog>

      {/* 新增 / 编辑开票 */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">
                {editingInvoice ? '编辑开票记录' : '新增开票记录'}
              </Text>
            </DialogTitle>
          </DialogHeader>
          <View className="flex flex-col gap-4">
            <View>
              <Label>
                <Text className="text-sm">订单号</Text>
              </Label>
              <Input
                className="mt-2"
                placeholder="如 PO-C1088626-564626"
                value={form.order_no}
                onInput={(e) => setForm({ ...form, order_no: e.detail.value })}
              />
            </View>
            <View className="grid grid-cols-2 gap-4">
              <View>
                <Label>
                  <Text className="text-sm">发票号</Text>
                </Label>
                <Input
                  className="mt-2"
                  placeholder="选填"
                  value={form.invoice_no}
                  onInput={(e) => setForm({ ...form, invoice_no: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">开票金额</Text>
                </Label>
                <Input
                  className="mt-2"
                  type="digit"
                  placeholder="0.00"
                  value={form.invoice_amount}
                  onInput={(e) => setForm({ ...form, invoice_amount: e.detail.value })}
                />
              </View>
            </View>
            <View>
              <Label>
                <Text className="text-sm">开票日期</Text>
              </Label>
              <Input
                className="mt-2"
                placeholder="YYYY-MM-DD"
                value={form.invoice_date}
                onInput={(e) => setForm({ ...form, invoice_date: e.detail.value })}
              />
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
            <View className="flex items-center justify-end gap-3 mt-2">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                <Text className="text-sm">取消</Text>
              </Button>
              <Button onClick={handleSubmit} disabled={submitting}>
                <Text className="text-sm">{submitting ? '保存中...' : '保存'}</Text>
              </Button>
            </View>
          </View>
        </DialogContent>
      </Dialog>
    </View>
  )
}

const HEADER_ALIASES: Record<string, string[]> = {
  order_no: ['订单号', '订单编号', 'po单号', 'po'],
  order_type: ['订单类型', '内外销', '类型'],
  status: ['订单状态', '状态'],
  total_amount: ['订单总净额', '订单净额', '订单金额', '订单总额'],
  order_date: ['订单下达日期', '下单日期', '订单日期', '接单日期'],
  ship_date: ['订单发货日期', '发货日期'],
  invoice_date: ['订单开票日期', '开票日期'],
  deadline: ['订单交期', '交期', '交货日期'],
  part_no: ['零件id', '零件号', '零件编号', '料号'],
  part_name: ['零件名称', '零件描述', '产品名称'],
  material: ['材料', '材质', '材料种类'],
  part_type: ['零件类型', '类型'],
  quantity: ['零件数量', '数量'],
  unit_price: ['零件单价', '单价'],
  total_price: ['零件总价', '总价', '金额'],
}

const normalizeHeader = (value: any) => String(value ?? '').replace(/\s+/g, '').toLowerCase()

function toNumberValue(value: any): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const cleaned = String(value ?? '').replace(/[¥￥,，\s]/g, '').replace(/%/g, '')
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

function normalizeExcelDate(value: any): string | undefined {
  if (value === null || value === undefined || value === '') return undefined
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  if (typeof value === 'number' && value > 1000 && value < 60000) {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (parsed) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
    }
  }
  const text = String(value).trim()
  if (!text) return undefined
  const matched = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
  if (matched) {
    return `${matched[1]}-${matched[2].padStart(2, '0')}-${matched[3].padStart(2, '0')}`
  }
  const numeric = Number(text)
  if (Number.isFinite(numeric) && numeric > 1000 && numeric < 60000) {
    const parsed = XLSX.SSF.parse_date_code(numeric)
    if (parsed) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
    }
  }
  return undefined
}

/** 解析「订单/零件开票明细」原表，按订单号分组；重复零件号在分组内自动替换 */
function parseInvoiceSheet(matrix: any[][]): InvoiceImportGroup[] {
  if (!Array.isArray(matrix) || matrix.length === 0) return []

  let headerIndex = -1
  let header: string[] = []
  for (let i = 0; i < Math.min(matrix.length, 20); i += 1) {
    const row = matrix[i] || []
    const normalized = row.map(normalizeHeader)
    const hasOrderNo = normalized.some((cell) =>
      ['订单号', '订单编号', 'po单号', 'po'].includes(cell),
    )
    const hasPart = normalized.some((cell) =>
      ['零件id', '零件号', '零件编号', '料号', '零件名称'].includes(cell),
    )
    if (hasOrderNo && hasPart) {
      headerIndex = i
      header = normalized
      break
    }
  }
  if (headerIndex < 0) return []

  const columnIndex: Record<string, number> = {}
  Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
    const exact = header.findIndex((cell) => aliases.includes(cell))
    if (exact >= 0) {
      columnIndex[field] = exact
      return
    }
    const fuzzy = header.findIndex((cell) => aliases.some((alias) => cell.includes(alias)))
    if (fuzzy >= 0) columnIndex[field] = fuzzy
  })

  if (columnIndex.order_no === undefined) return []

  const pick = (row: any[], field: string) => {
    const index = columnIndex[field]
    return index === undefined ? '' : row[index]
  }

  const groupMap = new Map<string, InvoiceImportGroup>()

  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const row = matrix[i] || []
    const orderNo = String(pick(row, 'order_no') || '').trim()
    if (!orderNo) continue
    const partNo = String(pick(row, 'part_no') || '').trim()
    if (!partNo) continue

    const quantity = toNumberValue(pick(row, 'quantity'))
    const unitPrice = toNumberValue(pick(row, 'unit_price'))
    const rawTotal = pick(row, 'total_price')
    const totalPrice = toNumberValue(rawTotal) || Number((quantity * unitPrice).toFixed(2))

    const group = groupMap.get(orderNo) || {
      order_no: orderNo,
      order_type: String(pick(row, 'order_type') || '').trim() || undefined,
      status: String(pick(row, 'status') || '').trim() || undefined,
      total_amount: toNumberValue(pick(row, 'total_amount')),
      order_date: normalizeExcelDate(pick(row, 'order_date')),
      ship_date: normalizeExcelDate(pick(row, 'ship_date')),
      invoice_date: normalizeExcelDate(pick(row, 'invoice_date')),
      deadline: normalizeExcelDate(pick(row, 'deadline')),
      items: [],
    }

    // 同一订单下重复零件号：以最后一行为准（自动替换）
    const existIndex = group.items.findIndex((item) => item.part_no === partNo)
    const nextItem: InvoiceImportItem = {
      part_no: partNo,
      part_name: String(pick(row, 'part_name') || '').trim() || undefined,
      material: String(pick(row, 'material') || '').trim() || undefined,
      part_type: String(pick(row, 'part_type') || '').trim() || undefined,
      quantity,
      unit_price: unitPrice,
      total_price: totalPrice,
    }
    if (existIndex >= 0) group.items[existIndex] = nextItem
    else group.items.push(nextItem)

    groupMap.set(orderNo, group)
  }

  return [...groupMap.values()].filter((group) => group.items.length > 0)
}

// 默认导出：带 WebLayout 的完整页面
export default function WebInvoices() {
  return (
    <WebLayout>
      <WebInvoicesContent />
    </WebLayout>
  )
}
