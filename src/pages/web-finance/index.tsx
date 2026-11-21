import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import {
  Calculator, Check, ChevronDown, ChevronUp, FileUp, RefreshCw,
  TriangleAlert, Trash2, TrendingUp, UsersRound, Wallet,
} from 'lucide-react-taro'
import { Network } from '@/network'
import { WebLayout } from '@/web/layout'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { runBulkDelete } from '@/web/bulk-actions'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

interface StatementItem {
  order_no: string
  inner_order_no?: string | null
  order_type?: string | null
  order_status?: string | null
  order_total?: number
  order_date?: string | null
  ship_date?: string | null
  invoice_date?: string | null
  delivery_date?: string | null
  part_no?: string | null
  part_name?: string | null
  material?: string | null
  quantity?: number
  unit_price?: number
  amount?: number
}

interface ParseResult {
  sheet_name: string
  period: string | null
  row_count: number
  order_count: number
  total_amount: number
  items: StatementItem[]
  warnings: string[]
}

interface ReconcileRow {
  id: number
  order_no: string
  part_no: string | null
  part_name: string | null
  material: string | null
  quantity: number
  unit_price: number
  amount: number
  sys_quantity: number | null
  sys_unit_price: number | null
  sys_amount: number | null
  check_status: string
  check_note: string | null
  order_status: string | null
  order_date: string | null
  ship_date: string | null
  invoice_date: string | null
  delivery_date: string | null
}

interface ReconcileResp {
  period: string | null
  summary: {
    row_count: number
    order_count: number
    statement_total: number
    system_total: number
    matched_count: number
    mismatch_count: number
    missing_in_statement_count: number
  }
  rows: ReconcileRow[]
  missing_in_statement: Array<{ order_no: string; item_no: string; quantity: number; amount: number }>
}

interface OrderFinance {
  order_no: string
  part_count: number
  quantity: number
  revenue: number
  material_cost: number
  part_cost: number
  total_cost: number
  gross_profit: number
  margin: number
  unpriced_parts: number
  status: string | null
  order_date: string | null
  ship_date: string | null
  invoice_date: string | null
  delivery_date: string | null
  parts: Array<{
    part_no: string | null
    part_name: string | null
    material: string | null
    quantity: number
    unit_price: number
    amount: number
    material_cost: number
    part_cost: number
    priced: boolean
  }>
}

interface SummaryResp {
  period: string | null
  summary: {
    order_count: number
    part_count: number
    quantity: number
    revenue: number
    material_cost: number
    part_cost: number
    total_cost: number
    gross_profit: number
    gross_margin: number
    unpriced_parts: number
  }
  orders: OrderFinance[]
}

interface Contribution {
  employee_id: number | null
  name: string
  employee_no: string | null
  position: string | null
  team: string | null
  process_count: number
  completed_count: number
  exception_count: number
  output_quantity: number
  order_count: number
  hours: number
}

const STATUS_LABEL: Record<string, { text: string; bg: string; color: string }> = {
  matched: { text: '一致', bg: '#ECFDF5', color: '#047857' },
  qty_diff: { text: '数量差异', bg: '#FFFBEB', color: '#B45309' },
  amount_diff: { text: '金额差异', bg: '#FEF2F2', color: '#B91C1C' },
  missing_in_system: { text: '系统无此项', bg: '#F1F5F9', color: '#475569' },
  unchecked: { text: '未核对', bg: '#F1F5F9', color: '#475569' },
}

function money(value: number | null | undefined): string {
  const num = Number(value || 0)
  return `¥${num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const DETAIL_COLUMNS = '1.2fr 82px 1fr 46px 76px 88px 88px 88px 88px 88px 74px 78px 1fr'
const ORDER_COLUMNS = '1.3fr 58px 88px 88px 96px 96px 88px 96px 72px'
const STAFF_COLUMNS = '1fr 84px 1.2fr 70px 70px 76px 66px'

export default function WebFinancePage() {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [period, setPeriod] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [dateField, setDateField] = useState('invoice_date')
  const [tab, setTab] = useState('reconcile')
  const [loading, setLoading] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [preview, setPreview] = useState<ParseResult | null>(null)
  const [reconcile, setReconcile] = useState<ReconcileResp | null>(null)
  const [summary, setSummary] = useState<SummaryResp | null>(null)
  const [contributions, setContributions] = useState<Contribution[]>([])
  const [statements, setStatements] = useState<Array<{ id: number; statement_no: string; period: string; row_count: number; total_amount: number; matched_count: number; mismatch_count: number }>>([])
  const [onlyDiff, setOnlyDiff] = useState(true)
  const [statementSelected, setStatementSelected] = useState<Record<string, boolean>>({})
  const [statementBusy, setStatementBusy] = useState(false)
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null)
  const userInfo = Taro.getStorageSync('userInfo')
  const DATE_FIELD_LABELS: Record<string, string> = {
    invoice_date: '开票日期',
    invoice_date_fallback: '开票日期(无则下单)',
    order_date: '下单日期',
    ship_date: '发货日期',
    delivery_date: '交货日期',
  }

  const loadStatements = useCallback(async () => {
    try {
      const res = await Network.request({ url: '/api/finance/statements', method: 'GET' })
      setStatements((res.data?.data as typeof statements) || [])
    } catch {
      setStatements([])
    }
  }, [])

  const loadAll = useCallback(
    async (options?: { period?: string; start?: string; end?: string; dateField?: string }) => {
    setLoading(true)
    try {
      const field = options?.dateField || dateField
      const params: string[] = []
      if (options?.start || options?.end) {
        if (options.start) params.push(`start_date=${encodeURIComponent(options.start)}`)
        if (options.end) params.push(`end_date=${encodeURIComponent(options.end)}`)
        params.push(`date_field=${encodeURIComponent(field)}`)
      } else if (options?.period) {
        params.push(`period=${encodeURIComponent(options.period)}`)
      }
      const query = params.length ? `?${params.join('&')}` : ''
      const [reconcileRes, summaryRes, contributionRes] = await Promise.all([
        Network.request({ url: `/api/finance/reconcile${query}`, method: 'GET' }),
        Network.request({ url: `/api/finance/summary${query}`, method: 'GET' }),
        Network.request({ url: `/api/finance/employee-contribution${query}`, method: 'GET' }),
      ])
      setReconcile((reconcileRes.data?.data as ReconcileResp) || null)
      setSummary((summaryRes.data?.data as SummaryResp) || null)
      setContributions((contributionRes.data?.data as { list: Contribution[] })?.list || [])
    } catch (err) {
      console.error('[finance] 加载失败', err)
      Taro.showToast({ title: '财务数据加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
    },
    [dateField],
  )

  useEffect(() => {
    void loadStatements()
    void loadAll()
  }, [loadAll, loadStatements])

  useDidShow(() => {
    if (!Taro.getStorageSync('userInfo')?.id) {
      Taro.redirectTo({ url: '/pages/web-login/index' })
    }
  })

  /** 快捷时间段 */
  const applyRange = (preset: 'thisMonth' | 'lastMonth' | 'last30' | 'all') => {
    if (preset === 'all') {
      setStartDate('')
      setEndDate('')
      void loadAll()
      return
    }
    const today = new Date()
    const fmt = (date: Date) => {
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    }
    if (preset === 'thisMonth') {
      const start = new Date(today.getFullYear(), today.getMonth(), 1)
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0)
      setStartDate(fmt(start))
      setEndDate(fmt(end))
      void loadAll({ start: fmt(start), end: fmt(end) })
      return
    }
    if (preset === 'lastMonth') {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1)
      const end = new Date(today.getFullYear(), today.getMonth(), 0)
      setStartDate(fmt(start))
      setEndDate(fmt(end))
      void loadAll({ start: fmt(start), end: fmt(end) })
      return
    }
    const start = new Date(today.getTime() - 29 * 24 * 3600 * 1000)
    setStartDate(fmt(start))
    setEndDate(fmt(today))
    void loadAll({ start: fmt(start), end: fmt(today) })
  }

  const handlePickFile = () => {
    fileRef.current?.click()
  }

  const handleFileChange = async (event: { target: { files?: FileList | null; value: string } }) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setParsing(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await Network.request({ url: '/api/finance/statements/parse', method: 'POST', data: formData })
      console.log('[finance parse]', res.data)
      const data = res.data?.data as ParseResult | undefined
      if (!data) {
        Taro.showToast({ title: '解析失败', icon: 'none' })
        return
      }
      setPreview(data)
      setPeriod(data.period || '')
      setShowImport(true)
    } catch {
      Taro.showToast({ title: '解析失败，请确认表格格式', icon: 'none' })
    } finally {
      setParsing(false)
    }
  }

  const handleImport = async () => {
    if (!preview) return
    setImporting(true)
    try {
      const res = await Network.request({
        url: '/api/finance/statements/import',
        method: 'POST',
        data: {
          file_name: preview.sheet_name,
          statement_no: period ? `对账单 ${period}` : undefined,
          period: period || preview.period,
          items: preview.items,
          operator_id: userInfo?.id,
        },
      })
      console.log('[finance import]', res.data)
      const data = res.data?.data as { row_count: number; matched_count: number; mismatch_count: number; created?: number; updated?: number } | undefined
      Taro.showToast({
        title: data
          ? `新增 ${data.created ?? data.row_count} 行 / 更新 ${data.updated ?? 0} 行，重复料号以本次为准`
          : '导入成功',
        icon: 'success',
      })
      setShowImport(false)
      setPreview(null)
      await loadStatements()
      await loadAll({ period: startDate || endDate ? undefined : period || preview.period || undefined, start: startDate || undefined, end: endDate || undefined, dateField })
    } catch (err) {
      console.error('[finance import] 失败', err)
      Taro.showToast({ title: '导入失败', icon: 'none' })
    } finally {
      setImporting(false)
    }
  }

  const statementIdList = Object.keys(statementSelected)
    .filter((key) => statementSelected[key])
    .map((key) => Number(key))

  const toggleStatement = (id: number) => {
    setStatementSelected((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const handleBulkDeleteStatements = async () => {
    setStatementBusy(true)
    try {
      const ok = await runBulkDelete('/api/finance/statements/batch-delete', statementIdList, '对账单', {
        operator_id: userInfo?.id,
      })
      if (ok) {
        setStatementSelected({})
        await loadStatements()
        await loadAll({ start: startDate || undefined, end: endDate || undefined, dateField })
      }
    } finally {
      setStatementBusy(false)
    }
  }

  const handleDeleteStatement = async (id: number) => {
    try {
      await Network.request({ url: `/api/finance/statements/${id}?operator_id=${userInfo?.id || ''}`, method: 'DELETE' })
      Taro.showToast({ title: '已删除', icon: 'success' })
      await loadStatements()
      await loadAll({ start: startDate || undefined, end: endDate || undefined })
    } catch {
      Taro.showToast({ title: '删除失败', icon: 'none' })
    }
  }

  const summaryData = summary?.summary
  const reconcileSummary = reconcile?.summary
  const cards = [
    { label: '对账销售额', value: money(reconcileSummary?.statement_total), color: '#2F6BFF', icon: Wallet, hint: `${reconcileSummary?.order_count || 0} 张订单` },
    { label: '采购成本', value: money(summaryData?.total_cost), color: '#F59E0B', icon: Calculator, hint: `材料 ${money(summaryData?.material_cost)}` },
    { label: '毛利', value: money(summaryData?.gross_profit), color: '#10B981', icon: TrendingUp, hint: '销售额 - 采购成本' },
    { label: '毛利率', value: `${summaryData?.gross_margin ?? 0}%`, color: (summaryData?.gross_margin || 0) >= 30 ? '#047857' : '#B45309', icon: TrendingUp, hint: '按对账金额计算' },
    { label: '对账差异', value: String(reconcileSummary?.mismatch_count || 0), color: (reconcileSummary?.mismatch_count || 0) > 0 ? '#B91C1C' : '#047857', icon: TriangleAlert, hint: `一致 ${reconcileSummary?.matched_count || 0} 行` },
    { label: '待报价料号', value: String(summaryData?.unpriced_parts || 0), color: (summaryData?.unpriced_parts || 0) > 0 ? '#B45309' : '#10B981', icon: UsersRound, hint: '未录采购单价' },
  ]

  return (
    <WebLayout title="财务管理">
      <View style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* 工具栏 */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <Wallet size={18} color="#2F6BFF" />
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#1B2437' }}>财务核对与统计</Text>
              </View>
              <Select
                value={dateField}
                onValueChange={(value: string) => {
                  setDateField(value)
                  void loadAll({ start: startDate || undefined, end: endDate || undefined, dateField: value })
                }}
              >
                <SelectTrigger style={{ width: '132px', height: '34px' }}>
                  <SelectValue placeholder="日期类型" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="invoice_date">开票日期</SelectItem>
                  <SelectItem value="invoice_date_fallback">开票(无则下单)</SelectItem>
                  <SelectItem value="order_date">下单日期</SelectItem>
                  <SelectItem value="ship_date">发货日期</SelectItem>
                  <SelectItem value="delivery_date">交货日期</SelectItem>
                </SelectContent>
              </Select>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <View style={{ width: '126px' }}>
                  <Input
                    value={startDate}
                    placeholder="开始 2026-11-01"
                    onInput={(event) => setStartDate(event.detail.value)}
                    style={{ height: '34px', fontSize: '12px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 8px' }}
                  />
                </View>
                <Text style={{ fontSize: '12px', color: '#8A94A6' }}>至</Text>
                <View style={{ width: '126px' }}>
                  <Input
                    value={endDate}
                    placeholder="结束 2026-11-30"
                    onInput={(event) => setEndDate(event.detail.value)}
                    style={{ height: '34px', fontSize: '12px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 8px' }}
                  />
                </View>
              </View>
              <Button variant="outline" size="sm" onClick={() => applyRange('thisMonth')} style={{ height: '32px' }}>
                <Text style={{ fontSize: '12px' }}>本月</Text>
              </Button>
              <Button variant="outline" size="sm" onClick={() => applyRange('lastMonth')} style={{ height: '32px' }}>
                <Text style={{ fontSize: '12px' }}>上月</Text>
              </Button>
              <Button variant="outline" size="sm" onClick={() => applyRange('last30')} style={{ height: '32px' }}>
                <Text style={{ fontSize: '12px' }}>近30天</Text>
              </Button>
              <Button variant="outline" size="sm" onClick={() => applyRange('all')} style={{ height: '32px' }}>
                <Text style={{ fontSize: '12px' }}>全部</Text>
              </Button>
              <Button
                variant="outline"
                onClick={() => void loadAll({ start: startDate || undefined, end: endDate || undefined, dateField, period: startDate || endDate ? undefined : period || undefined })}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <RefreshCw size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>查询</Text>
                </View>
              </Button>
              <View style={{ flex: 1 }} />
              <Button onClick={() => setShowImport(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <FileUp size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>导入对账单</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* 汇总 */}
        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '12px' }}>
          {cards.map((card) => {
            const Icon = card.icon
            return (
              <Card key={card.label}>
                <CardContent style={{ padding: '14px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Icon size={14} color={card.color} />
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{card.label}</Text>
                  </View>
                  <Text className="block" style={{ marginTop: '6px', fontSize: '18px', fontWeight: 700, color: card.color }}>
                    {card.value}
                  </Text>
                  <Text className="block" style={{ marginTop: '2px', fontSize: '11px', color: '#8A94A6' }}>
                    {card.hint}
                  </Text>
                </CardContent>
              </Card>
            )
          })}
        </View>

        {/* Tabs */}
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="reconcile">
              <Text style={{ fontSize: '13px' }}>对账明细</Text>
            </TabsTrigger>
            <TabsTrigger value="orders">
              <Text style={{ fontSize: '13px' }}>按订单统计</Text>
            </TabsTrigger>
            <TabsTrigger value="staff">
              <Text style={{ fontSize: '13px' }}>员工贡献</Text>
            </TabsTrigger>
            <TabsTrigger value="files">
              <Text style={{ fontSize: '13px' }}>已导入对账单</Text>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* 对账明细 */}
        {tab === 'reconcile' && (
          <Card>
            <CardContent style={{ padding: '0' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '10px', padding: '12px 16px', borderBottom: '1px solid #E6EAF2' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#1B2437' }}>
                  {loading ? '加载中…' : `共 ${reconcile?.rows.length || 0} 行`}
                </Text>
                <Button variant={onlyDiff ? 'default' : 'outline'} size="sm" onClick={() => setOnlyDiff((prev) => !prev)} style={{ height: '26px' }}>
                  <Text style={{ fontSize: '12px', color: onlyDiff ? '#FFFFFF' : '#637089' }}>
                    {onlyDiff ? '只看差异' : '全部行'}
                  </Text>
                </Button>
                {(reconcileSummary?.missing_in_statement_count || 0) > 0 && (
                  <Badge style={{ backgroundColor: '#FFFBEB', color: '#B45309', fontSize: '11px' }}>
                    系统有 {reconcileSummary?.missing_in_statement_count} 项未出现在对账单
                  </Badge>
                )}
              </View>
              <View style={{ overflowX: 'auto' }}>
                <View style={{ minWidth: '1380px' }}>
                  <View style={{ display: 'grid', gridTemplateColumns: DETAIL_COLUMNS, gap: '8px', padding: '10px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2' }}>
                    {['订单号', '料号', '零件名称', '数量', '单价', '对账金额', '系统金额', '下达日期', '发货日期', '开票日期', '交期', '状态', '核对说明'].map((header) => (
                      <Text key={header} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{header}</Text>
                    ))}
                  </View>
                  {(reconcile?.rows || [])
                    .filter((row) => (onlyDiff ? row.check_status !== 'matched' : true))
                    .map((row) => {
                      const status = STATUS_LABEL[row.check_status] || STATUS_LABEL.unchecked
                      return (
                        <View key={row.id} style={{ display: 'grid', gridTemplateColumns: DETAIL_COLUMNS, gap: '8px', padding: '10px 16px', borderBottom: '1px solid #F1F4F9', alignItems: 'center' }}>
                          <Text style={{ fontSize: '12px', color: '#1B2437' }}>{row.order_no}</Text>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>{row.part_no || '—'}</Text>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>{(row.part_name || '—').slice(0, 12)}</Text>
                          <Text style={{ fontSize: '12px', color: '#1B2437' }}>{row.quantity}</Text>
                          <Text style={{ fontSize: '12px', color: '#1B2437' }}>{money(row.unit_price)}</Text>
                          <Text style={{ fontSize: '12px', fontWeight: 600, color: '#2F6BFF' }}>{money(row.amount)}</Text>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>{row.sys_amount === null ? '—' : money(row.sys_amount)}</Text>
                          <Text style={{ fontSize: '11px', color: '#1B2437' }}>{row.order_date || '—'}</Text>
                          <Text style={{ fontSize: '11px', color: '#1B2437' }}>{row.ship_date || '—'}</Text>
                          <Text style={{ fontSize: '11px', color: '#1B2437' }}>{row.invoice_date || '—'}</Text>
                          <Text style={{ fontSize: '11px', color: '#8A94A6' }}>{row.delivery_date || '—'}</Text>
                          <Badge style={{ backgroundColor: status.bg, color: status.color, fontSize: '11px' }}>{status.text}</Badge>
                          <Text style={{ fontSize: '11px', color: '#8A94A6' }}>{row.check_note || '—'}</Text>
                        </View>
                      )
                    })}
                  {!loading && (reconcile?.rows || []).length === 0 && (
                    <View style={{ padding: '40px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                      <Wallet size={24} color="#C7D0DE" />
                      <Text style={{ fontSize: '13px', color: '#8A94A6' }}>还没有导入对账单，点右上角「导入对账单」开始核对</Text>
                    </View>
                  )}
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 按订单统计 */}
        {tab === 'orders' && (
          <Card>
            <CardContent style={{ padding: '0' }}>
              <View style={{ overflowX: 'auto' }}>
                <View style={{ minWidth: '1040px' }}>
                  <View style={{ display: 'grid', gridTemplateColumns: ORDER_COLUMNS, gap: '8px', padding: '10px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2' }}>
                    {['订单号', '零件数', '下达日期', '开票日期', '销售额', '材料成本', '配件成本', '毛利', '毛利率'].map((header) => (
                      <Text key={header} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{header}</Text>
                    ))}
                  </View>
                  {(summary?.orders || []).map((order) => {
                    const open = expandedOrder === order.order_no
                    return (
                      <View key={order.order_no} style={{ borderBottom: '1px solid #F1F4F9' }}>
                        <View
                          style={{ display: 'grid', gridTemplateColumns: ORDER_COLUMNS, gap: '8px', padding: '10px 16px', alignItems: 'center' }}
                          onClick={() => setExpandedOrder(open ? null : order.order_no)}
                        >
                          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                            {open ? <ChevronUp size={12} color="#637089" /> : <ChevronDown size={12} color="#637089" />}
                            <Text style={{ fontSize: '12px', color: '#1B2437' }}>{order.order_no}</Text>
                          </View>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>{order.part_count}</Text>
                          <Text style={{ fontSize: '11px', color: '#1B2437' }}>{order.order_date || '—'}</Text>
                          <Text style={{ fontSize: '11px', color: '#1B2437' }}>{order.invoice_date || '—'}</Text>
                          <Text style={{ fontSize: '12px', fontWeight: 600, color: '#2F6BFF' }}>{money(order.revenue)}</Text>
                          <Text style={{ fontSize: '12px', color: '#B45309' }}>{money(order.material_cost)}</Text>
                          <Text style={{ fontSize: '12px', color: '#7C3AED' }}>{money(order.part_cost)}</Text>
                          <Text style={{ fontSize: '12px', fontWeight: 600, color: order.gross_profit >= 0 ? '#10B981' : '#EF4444' }}>
                            {money(order.gross_profit)}
                          </Text>
                          <Badge style={{ backgroundColor: order.margin >= 30 ? '#ECFDF5' : order.margin >= 10 ? '#FFFBEB' : '#FEF2F2', color: order.margin >= 30 ? '#047857' : order.margin >= 10 ? '#B45309' : '#B91C1C', fontSize: '11px' }}>
                            {order.margin}%
                          </Badge>
                        </View>
                        {open && (
                          <View style={{ padding: '4px 16px 12px', backgroundColor: '#FAFBFD' }}>
                            {(order.parts || []).map((part) => (
                              <View key={`${order.order_no}-${part.part_no}`} style={{ display: 'grid', gridTemplateColumns: '1.4fr 60px 110px 110px 90px', gap: '8px', padding: '6px 0', borderTop: '1px dashed #E6EAF2' }}>
                                <Text style={{ fontSize: '11px', color: '#637089' }}>{part.part_no} {part.part_name || ''}</Text>
                                <Text style={{ fontSize: '11px', color: '#1B2437' }}>{part.quantity}</Text>
                                <Text style={{ fontSize: '11px', color: '#2F6BFF' }}>{money(part.amount)}</Text>
                                <Text style={{ fontSize: '11px', color: '#B45309' }}>{part.priced ? money(part.material_cost + part.part_cost) : '待报价'}</Text>
                                <Text style={{ fontSize: '11px', color: '#8A94A6' }}>{part.material || '—'}</Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    )
                  })}
                  {!loading && (summary?.orders || []).length === 0 && (
                    <View style={{ padding: '40px', display: 'flex', justifyContent: 'center' }}>
                      <Text style={{ fontSize: '13px', color: '#8A94A6' }}>暂无统计数据，请先导入对账单</Text>
                    </View>
                  )}
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 员工贡献 */}
        {tab === 'staff' && (
          <Card>
            <CardContent style={{ padding: '0' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', padding: '12px 16px', borderBottom: '1px solid #E6EAF2' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#1B2437' }}>员工产出与贡献（按工序记录汇总）</Text>
                <Text style={{ fontSize: '11px', color: '#8A94A6' }}>
                  {startDate || endDate ? `${startDate || '不限'} 至 ${endDate || '不限'}（按${DATE_FIELD_LABELS[dateField] || '开票日期'}）` : '全部时间'} · 可作为计件工资参考
                </Text>
              </View>
              <View style={{ overflowX: 'auto' }}>
                <View style={{ minWidth: '860px' }}>
                  <View style={{ display: 'grid', gridTemplateColumns: STAFF_COLUMNS, gap: '8px', padding: '10px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2' }}>
                    {['员工', '工号', '职位/班组', '工序数', '完成', '产出件数', '工时'].map((header) => (
                      <Text key={header} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{header}</Text>
                    ))}
                  </View>
                  {contributions.map((row) => (
                    <View key={`${row.employee_id || 'none'}-${row.name}`} style={{ display: 'grid', gridTemplateColumns: STAFF_COLUMNS, gap: '8px', padding: '10px 16px', borderBottom: '1px solid #F1F4F9', alignItems: 'center' }}>
                      <Text style={{ fontSize: '12px', fontWeight: 600, color: '#1B2437' }}>{row.name}</Text>
                      <Text style={{ fontSize: '12px', color: '#637089' }}>{row.employee_no || '—'}</Text>
                      <Text style={{ fontSize: '12px', color: '#637089' }}>{[row.position, row.team].filter(Boolean).join(' / ') || '—'}</Text>
                      <Text style={{ fontSize: '12px', color: '#1B2437' }}>{row.process_count}</Text>
                      <Text style={{ fontSize: '12px', color: '#10B981' }}>{row.completed_count}</Text>
                      <Text style={{ fontSize: '12px', fontWeight: 600, color: '#2F6BFF' }}>{row.output_quantity}</Text>
                      <Text style={{ fontSize: '12px', color: '#637089' }}>{row.hours}h</Text>
                    </View>
                  ))}
                  {!loading && contributions.length === 0 && (
                    <View style={{ padding: '40px', display: 'flex', justifyContent: 'center' }}>
                      <Text style={{ fontSize: '13px', color: '#8A94A6' }}>该账期还没有工序记录</Text>
                    </View>
                  )}
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 已导入对账单 */}
        {tab === 'files' && (
          <Card>
            <CardContent style={{ padding: '0' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px', padding: '10px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2' }}>
                <Checkbox
                  checked={statements.length > 0 && statementIdList.length === statements.length}
                  onCheckedChange={() => {
                    if (statements.length > 0 && statementIdList.length === statements.length) {
                      setStatementSelected({})
                      return
                    }
                    const next: Record<string, boolean> = {}
                    statements.forEach((statement) => { next[String(statement.id)] = true })
                    setStatementSelected(next)
                  }}
                />
                <Text style={{ fontSize: '12px', fontWeight: 600, color: '#637089', flex: 1 }}>对账单</Text>
                <Text style={{ fontSize: '12px', fontWeight: 600, color: '#637089', width: '100px' }}>账期</Text>
                <Text style={{ fontSize: '12px', fontWeight: 600, color: '#637089', width: '90px' }}>行数</Text>
                <Text style={{ fontSize: '12px', fontWeight: 600, color: '#637089', width: '120px' }}>合计金额</Text>
                <Text style={{ fontSize: '12px', fontWeight: 600, color: '#637089', width: '110px' }}>差异</Text>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={statementBusy || !statementIdList.length}
                  onClick={() => void handleBulkDeleteStatements()}
                  style={{ height: '26px', borderColor: '#FCA5A5' }}
                >
                  <Text style={{ fontSize: '11px', color: '#DC2626' }}>
                    批量删除{statementIdList.length ? ` (${statementIdList.length})` : ''}
                  </Text>
                </Button>
              </View>
              {statements.map((statement) => (
                <View key={statement.id} style={{ display: 'flex', flexDirection: 'row', gap: '12px', padding: '10px 16px', borderBottom: '1px solid #F1F4F9', alignItems: 'center' }}>
                  <Checkbox
                    checked={!!statementSelected[String(statement.id)]}
                    onCheckedChange={() => toggleStatement(statement.id)}
                  />
                  <Text style={{ fontSize: '12px', color: '#1B2437', flex: 1 }}>{statement.statement_no}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089', width: '100px' }}>{statement.period || '—'}</Text>
                  <Text style={{ fontSize: '12px', color: '#1B2437', width: '90px' }}>{statement.row_count}</Text>
                  <Text style={{ fontSize: '12px', fontWeight: 600, color: '#2F6BFF', width: '120px' }}>{money(statement.total_amount)}</Text>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px', width: '110px' }}>
                    <Check size={12} color="#10B981" />
                    <Text style={{ fontSize: '11px', color: '#637089' }}>{statement.matched_count}</Text>
                    <TriangleAlert size={12} color="#F59E0B" />
                    <Text style={{ fontSize: '11px', color: '#637089' }}>{statement.mismatch_count}</Text>
                  </View>
                  <View onClick={() => void handleDeleteStatement(statement.id)} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px', cursor: 'pointer' }}>
                    <Trash2 size={12} color="#EF4444" />
                    <Text style={{ fontSize: '11px', color: '#EF4444' }}>删除</Text>
                  </View>
                </View>
              ))}
              {statements.length === 0 && (
                <View style={{ padding: '40px', display: 'flex', justifyContent: 'center' }}>
                  <Text style={{ fontSize: '13px', color: '#8A94A6' }}>还没有导入过对账单</Text>
                </View>
              )}
            </CardContent>
          </Card>
        )}
      </View>

      {/* 导入弹窗（H5 用原生 file input）*/}
      <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={handleFileChange} />

      {showImport && (
        <View style={{ position: 'fixed', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,36,68,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }}>
          <View style={{ width: '520px', maxHeight: '80vh', overflowY: 'auto', backgroundColor: '#FFFFFF', borderRadius: '14px', padding: '20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: '15px', fontWeight: 600, color: '#1B2437' }}>导入供应商对账单</Text>
              <Button variant="outline" size="sm" onClick={() => { setShowImport(false); setPreview(null) }} style={{ height: '26px' }}>
                <Text style={{ fontSize: '12px' }}>关闭</Text>
              </Button>
            </View>

            {!preview ? (
              <View style={{ padding: '24px 0', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
                <FileUp size={28} color="#2F6BFF" />
                <Text style={{ fontSize: '13px', color: '#637089' }}>选择对账单 Excel（订单号 / 零件ID / 数量 / 单价 / 金额）</Text>
                <Button variant="outline" onClick={handlePickFile} disabled={parsing} style={{ height: '38px' }}>
                  <Text style={{ fontSize: '13px' }}>{parsing ? '解析中…' : '选择 Excel 文件'}</Text>
                </Button>
              </View>
            ) : (
              <View style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '14px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', gap: '10px' }}>
                  <View style={{ flex: 1, backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '10px' }}>
                    <Text className="block" style={{ fontSize: '11px', color: '#8A94A6' }}>数据行数</Text>
                    <Text className="block" style={{ fontSize: '16px', fontWeight: 700, color: '#1B2437' }}>{preview.row_count}</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '10px' }}>
                    <Text className="block" style={{ fontSize: '11px', color: '#8A94A6' }}>订单数</Text>
                    <Text className="block" style={{ fontSize: '16px', fontWeight: 700, color: '#1B2437' }}>{preview.order_count}</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '10px' }}>
                    <Text className="block" style={{ fontSize: '11px', color: '#8A94A6' }}>合计金额</Text>
                    <Text className="block" style={{ fontSize: '16px', fontWeight: 700, color: '#2F6BFF' }}>{money(preview.total_amount)}</Text>
                  </View>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>账期</Text>
                  <View style={{ width: '140px' }}>
                    <Input
                      value={period}
                      placeholder="2026-11"
                      onInput={(event) => setPeriod(event.detail.value)}
                      style={{ height: '32px', fontSize: '12px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 10px' }}
                    />
                  </View>
                  <Button variant="outline" size="sm" onClick={handlePickFile} disabled={parsing} style={{ height: '30px' }}>
                    <Text style={{ fontSize: '12px' }}>重新选择</Text>
                  </Button>
                </View>
                {preview.warnings.length > 0 && (
                  <View style={{ backgroundColor: '#FFFBEB', borderRadius: '8px', padding: '8px 10px' }}>
                    {preview.warnings.slice(0, 4).map((warning) => (
                      <Text key={warning} className="block" style={{ fontSize: '11px', color: '#92400E' }}>{warning}</Text>
                    ))}
                  </View>
                )}
                <View style={{ maxHeight: '180px', overflowY: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
                  {preview.items.slice(0, 30).map((item, index) => (
                    <View key={`${item.order_no}-${item.part_no}-${index}`} style={{ display: 'grid', gridTemplateColumns: '1.3fr 80px 50px 70px 80px', gap: '6px', padding: '6px 10px', borderBottom: '1px solid #F1F4F9' }}>
                      <Text style={{ fontSize: '11px', color: '#1B2437' }}>{item.order_no}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{item.part_no}</Text>
                      <Text style={{ fontSize: '11px', color: '#1B2437' }}>{item.quantity}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{money(item.unit_price)}</Text>
                      <Text style={{ fontSize: '11px', color: '#2F6BFF' }}>{money(item.amount)}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: '8px' }}>
                  <Button variant="outline" onClick={() => { setShowImport(false); setPreview(null) }} style={{ height: '34px' }}>
                    <Text style={{ fontSize: '13px' }}>取消</Text>
                  </Button>
                  <Button onClick={() => void handleImport()} disabled={importing} style={{ height: '34px' }}>
                    <Text style={{ fontSize: '13px', color: '#FFFFFF' }}>{importing ? '导入中…' : '确认导入并核对'}</Text>
                  </Button>
                </View>
              </View>
            )}
          </View>
        </View>
      )}
    </WebLayout>
  )
}
