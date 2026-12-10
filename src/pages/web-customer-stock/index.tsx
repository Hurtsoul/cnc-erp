import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState, useEffect, useCallback } from 'react'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { RefreshCw, Search, CircleAlert, CloudDownload, Coins, Package, Pencil, History, PackagePlus } from 'lucide-react-taro'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { AuditTimeline } from '@/components/business/audit-timeline'

interface StockRow {
  id: number
  part_number: string
  part_spec: string | null
  tw_no: string
  tw_date: string | null
  balance_qty: number
  can_ship_qty: number
  shipped_qty: number
  shipped_pending: number
  extra_process: string | null
  unit_price: number | null
  price_source: string | null
  balance_amount: number | null
  reconcile_qty: number | null
  reconcile_status: string
  remark: string | null
  diff_qty: number | null
  linked_order_no?: string | null
  linked_order_status?: string | null
}

interface DraftRow {
  unit_price?: string
  reconcile_qty?: string
  remark?: string
  reconcile_status?: string
}

interface StockSummary {
  rowCount: number
  partCount: number
  twCount: number
  totalBalance: number
  totalCanShip: number
  totalBalanceAmount: number
  totalCanShipAmount: number
  shippedPendingQty: number
  unpricedParts: number
  reconciledRows: number
  pendingRows: number
  reconcileDiffQty: number
  snapshotDate: string
}

interface SyncLog {
  snapshot_date: string
  row_count: number
  part_count: number
  total_balance: number
  total_can_ship: number
  total_amount: number
  message: string
  created_at: string
}

interface DiffItem {
  type: string
  severity: 'error' | 'warning' | 'info'
  part_number: string
  tw_no: string
  tw_date: string | null
  balance_qty: number
  can_ship_qty: number
  message: string
}

interface DiffGroup {
  type: string
  label: string
  count: number
}

interface PriceItem {
  id: number
  part_number: string
  unit_price: number | null
  price_source: string | null
}

const EMPTY_SUMMARY: StockSummary = {
  rowCount: 0,
  partCount: 0,
  twCount: 0,
  totalBalance: 0,
  totalCanShip: 0,
  totalBalanceAmount: 0,
  totalCanShipAmount: 0,
  shippedPendingQty: 0,
  unpricedParts: 0,
  reconciledRows: 0,
  pendingRows: 0,
  reconcileDiffQty: 0,
  snapshotDate: '',
}

function formatQty(value: number | null | undefined): string {
  const num = Number(value) || 0
  return Number.isInteger(num) ? String(num) : num.toFixed(2)
}

function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined) return '未定价'
  return (Number(value) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

const SEVERITY_STYLE: Record<string, string> = {
  error: 'bg-red-50 border-red-200',
  warning: 'bg-amber-50 border-amber-200',
  info: 'bg-slate-50 border-slate-200',
}

const SEVERITY_TEXT: Record<string, string> = {
  error: 'text-red-700',
  warning: 'text-amber-700',
  info: 'text-slate-600',
}

export function WebCustomerStockContent() {
  const [rows, setRows] = useState<StockRow[]>([])
  const [summary, setSummary] = useState<StockSummary>(EMPTY_SUMMARY)
  const [lastSync, setLastSync] = useState<SyncLog | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [activeTab, setActiveTab] = useState('detail')

  const [diffItems, setDiffItems] = useState<DiffItem[]>([])
  const [diffGroups, setDiffGroups] = useState<DiffGroup[]>([])
  const [diffStats, setDiffStats] = useState<{ totalItems: number; errorCount: number; warningCount: number; infoCount: number } | null>(null)
  const [diffFilter, setDiffFilter] = useState('all')

  const [prices, setPrices] = useState<PriceItem[]>([])
  const [priceText, setPriceText] = useState('')
  const [savingPrice, setSavingPrice] = useState(false)

  const [auditRow, setAuditRow] = useState<StockRow | null>(null)
  const [creatingParts, setCreatingParts] = useState(false)
  const [editing, setEditing] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({})
  const [submitting, setSubmitting] = useState(false)

  const rowKey = (row: StockRow) => `${row.tw_no}||${row.part_number}`
  const draftOf = (row: StockRow): DraftRow => drafts[rowKey(row)] || {}
  const dirtyCount = Object.keys(drafts).length

  const missingPartNumbers = Array.from(
    new Set(diffItems.filter((item) => item.type === 'missing_part').map((item) => item.part_number)),
  ).filter(Boolean)

  const handleCreateParts = async () => {
    if (!missingPartNumbers.length) {
      Taro.showToast({ title: '没有缺失料号', icon: 'none' })
      return
    }
    try {
      setCreatingParts(true)
      const res = await Network.request({
        url: '/api/parts/from-stock',
        method: 'POST',
        data: { part_numbers: missingPartNumbers },
      })
      console.log('[料号建档] 响应:', res.data)
      const body = res.data || {}
      if (body.code !== 200) {
        Taro.showToast({ title: body.msg || '建档失败', icon: 'none' })
        return
      }
      Taro.showToast({ title: body.msg || '建档完成', icon: 'success' })
      loadDiff()
    } catch (err) {
      console.error('[料号建档] 失败:', err)
      Taro.showToast({ title: '建档失败', icon: 'none' })
    } finally {
      setCreatingParts(false)
    }
  }

  const handleStartEdit = () => {
    setDrafts({})
    setEditing(true)
  }

  const handleCancelEdit = () => {
    setDrafts({})
    setEditing(false)
  }

  const setDraftField = (row: StockRow, patch: DraftRow) => {
    const key = rowKey(row)
    setDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), ...patch } }))
  }

  // 单价按料号生效：改一行即同步到该料号的所有托工单行
  const setDraftPrice = (row: StockRow, value: string) => {
    setDrafts((prev) => {
      const next = { ...prev }
      rows
        .filter((item) => item.part_number === row.part_number)
        .forEach((item) => {
          const key = rowKey(item)
          next[key] = { ...(next[key] || {}), unit_price: value }
        })
      return next
    })
  }

  const markVisibleConfirmed = () => {
    setDrafts((prev) => {
      const next = { ...prev }
      rows.forEach((item) => {
        const key = rowKey(item)
        next[key] = { ...(next[key] || {}), reconcile_status: 'confirmed' }
      })
      return next
    })
    Taro.showToast({ title: '已标记为已对账，请点击提交', icon: 'none' })
  }

  const handleSubmitDrafts = async () => {
    const items = Object.entries(drafts).map(([key, draft]) => {
      const [twNo, partNumber] = key.split('||')
      const item: Record<string, unknown> = { tw_no: twNo, part_number: partNumber }
      if (draft.reconcile_qty !== undefined) item.reconcile_qty = draft.reconcile_qty
      if (draft.remark !== undefined) item.remark = draft.remark
      if (draft.reconcile_status !== undefined) item.reconcile_status = draft.reconcile_status
      if (draft.unit_price !== undefined) item.unit_price = draft.unit_price
      return item
    })
    if (items.length === 0) {
      Taro.showToast({ title: '没有需要提交的修改', icon: 'none' })
      return
    }
    setSubmitting(true)
    Taro.showLoading({ title: '正在提交对账修改…', mask: true })
    try {
      const res = await Network.request({
        url: '/api/customer-stock/batch-update',
        method: 'POST',
        data: { items },
      })
      console.log('[客户在库] 批量提交响应', res.data)
      Taro.hideLoading()
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data?.msg || '提交成功', icon: 'success' })
        setDrafts({})
        setEditing(false)
        await Promise.all([loadRows(keyword), loadDiff(), loadPrices()])
      } else {
        Taro.showToast({ title: res.data?.msg || '提交失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[客户在库] 批量提交失败', err)
      Taro.hideLoading()
      Taro.showToast({ title: '提交失败', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const loadRows = useCallback(async (kw?: string) => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/customer-stock/rows',
        data: kw ? { keyword: kw } : {},
      })
      console.log('[客户在库] rows 响应', res.data)
      const payload = res.data?.data
      setRows(payload?.rows || [])
      setSummary(payload?.summary || EMPTY_SUMMARY)
      setLastSync(payload?.lastSync || null)
    } catch (err) {
      console.error('[客户在库] 查询明细失败', err)
      Taro.showToast({ title: '查询在库明细失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDiff = useCallback(async () => {
    try {
      const res = await Network.request({ url: '/api/customer-stock/diff' })
      console.log('[客户在库] diff 响应', res.data)
      const payload = res.data?.data
      setDiffItems(payload?.items || [])
      setDiffGroups(payload?.groups || [])
      setDiffStats(payload?.stats || null)
    } catch (err) {
      console.error('[客户在库] 差异核对失败', err)
      Taro.showToast({ title: '差异核对失败', icon: 'none' })
    }
  }, [])

  const loadPrices = useCallback(async () => {
    try {
      const res = await Network.request({ url: '/api/customer-stock/prices' })
      console.log('[客户在库] prices 响应', res.data)
      setPrices(res.data?.data || [])
    } catch (err) {
      console.error('[客户在库] 查询单价失败', err)
    }
  }, [])

  useEffect(() => {
    loadRows()
    loadDiff()
    loadPrices()
  }, [loadRows, loadDiff, loadPrices])

  const handleSync = async () => {
    if (syncing) return
    setSyncing(true)
    Taro.showLoading({ title: '正在读取恩耐尔 ERP…', mask: true })
    try {
      const res = await Network.request({
        url: '/api/customer-stock/sync',
        method: 'POST',
      })
      console.log('[客户在库] sync 响应', res.data)
      const data = res.data?.data
      Taro.hideLoading()
      if (res.data?.code === 200) {
        Taro.showToast({ title: `同步成功 ${data?.rowCount || 0} 行`, icon: 'success' })
        await Promise.all([loadRows(keyword), loadDiff()])
      } else {
        Taro.showToast({ title: res.data?.msg || '同步失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[客户在库] 同步失败', err)
      Taro.hideLoading()
      Taro.showToast({ title: '同步失败，请检查 ERP 连接', icon: 'none' })
    } finally {
      setSyncing(false)
    }
  }

  const handleSearch = () => {
    loadRows(keyword.trim())
  }

  const handleImportPrices = async () => {
    const lines = priceText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const items = lines
      .map((line) => {
        const cells = line.split(/[\t,，;；\s]+/).filter(Boolean)
        if (cells.length < 1) return null
        const partNumber = cells[0]
        const priceCell = cells.find((cell, index) => index > 0 && /^[\d.]+$/.test(cell))
        return {
          part_number: partNumber,
          unit_price: priceCell === undefined ? null : Number(priceCell),
          price_source: priceCell === undefined ? '未定价' : '确定价',
        }
      })
      .filter(Boolean) as Array<{ part_number: string; unit_price: number | null; price_source: string }>

    if (items.length === 0) {
      Taro.showToast({ title: '请粘贴「料号 单价」数据', icon: 'none' })
      return
    }
    setSavingPrice(true)
    try {
      const res = await Network.request({
        url: '/api/customer-stock/prices',
        method: 'POST',
        data: { items },
      })
      console.log('[客户在库] 保存单价响应', res.data)
      if (res.data?.code === 200) {
        Taro.showToast({ title: `已保存 ${items.length} 条`, icon: 'success' })
        setPriceText('')
        await Promise.all([loadPrices(), loadRows(keyword), loadDiff()])
      } else {
        Taro.showToast({ title: res.data?.msg || '保存失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[客户在库] 保存单价失败', err)
      Taro.showToast({ title: '保存单价失败', icon: 'none' })
    } finally {
      setSavingPrice(false)
    }
  }

  const visibleDiff =
    diffFilter === 'all' ? diffItems : diffItems.filter((item) => item.type === diffFilter)

  return (
    <WebLayout>
      <ScrollView scrollY className="h-full bg-slate-50">
        <View className="p-4">
          {/* 顶部操作区 */}
          <View className="flex flex-row items-start justify-between mb-4">
            <View>
              <Text className="block text-xl font-semibold text-slate-800">恩耐尔客户在库对账</Text>
              <Text className="block text-xs text-slate-500 mt-1">
                {lastSync
                  ? `上次同步 ${new Date(lastSync.created_at).toLocaleString('zh-CN')} · ${lastSync.message}`
                  : '尚未同步，点击右侧按钮从恩耐尔 ERP 直接读取'}
              </Text>
            </View>
            <Button onClick={handleSync} disabled={syncing}>
              <CloudDownload size={16} color="#fff" />
              <Text className="block text-sm text-white ml-1">
                {syncing ? '同步中…' : '从 ERP 同步'}
              </Text>
            </Button>
          </View>

          {/* 汇总卡片 */}
          <View className="flex flex-row flex-wrap gap-3 mb-4">
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">在库料号</Text>
                <Text className="block text-lg font-semibold text-slate-800 mt-1">{summary.partCount}</Text>
              </CardContent>
            </Card>
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">托工单数</Text>
                <Text className="block text-lg font-semibold text-slate-800 mt-1">{summary.twCount}</Text>
              </CardContent>
            </Card>
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">在库结存</Text>
                <Text className="block text-lg font-semibold text-slate-800 mt-1">{formatQty(summary.totalBalance)}</Text>
              </CardContent>
            </Card>
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">可缴数量</Text>
                <Text className="block text-lg font-semibold text-emerald-600 mt-1">{formatQty(summary.totalCanShip)}</Text>
              </CardContent>
            </Card>
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">结存金额（元）</Text>
                <Text className="block text-lg font-semibold text-blue-600 mt-1">{formatMoney(summary.totalBalanceAmount)}</Text>
                {summary.unpricedParts > 0 && (
                  <Text className="block text-xs text-amber-600 mt-1">{summary.unpricedParts} 个料号未定价</Text>
                )}
              </CardContent>
            </Card>
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">可缴金额（元）</Text>
                <Text className="block text-lg font-semibold text-blue-600 mt-1">{formatMoney(summary.totalCanShipAmount)}</Text>
              </CardContent>
            </Card>
            <Card className="flex-1">
              <CardContent className="p-3">
                <Text className="block text-xs text-slate-500">对账进度</Text>
                <Text className="block text-lg font-semibold text-slate-800 mt-1">
                  {summary.reconciledRows}/{summary.rowCount}
                </Text>
                <Text className="block text-xs text-slate-400 mt-1">
                  待对账 {summary.pendingRows} · 差异量 {formatQty(summary.reconcileDiffQty)}
                </Text>
              </CardContent>
            </Card>
          </View>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="detail">
                <Text className="block text-sm">在库明细</Text>
              </TabsTrigger>
              <TabsTrigger value="diff">
                <Text className="block text-sm">差异核对{diffStats?.totalItems ? `（${diffStats.totalItems}）` : ''}</Text>
              </TabsTrigger>
              <TabsTrigger value="price">
                <Text className="block text-sm">单价维护</Text>
              </TabsTrigger>
            </TabsList>

            {/* 在库明细 */}
            <TabsContent value="detail">
              <Card>
                <CardContent className="p-3">
                  <View className="flex flex-row items-center gap-2 mb-3">
                    <View className="flex-1">
                      <Input
                        value={keyword}
                        onInput={(event) => setKeyword(event.detail.value)}
                        placeholder="搜索料号 / 规格 / 托工单号"
                      />
                    </View>
                    <Button onClick={handleSearch}>
                      <Search size={14} color="#fff" />
                      <Text className="block text-sm text-white ml-1">查询</Text>
                    </Button>
                    <Button onClick={() => { setKeyword(''); loadRows() }}>
                      <RefreshCw size={14} color="#fff" />
                      <Text className="block text-sm text-white ml-1">重置</Text>
                    </Button>
                    {editing ? (
                      <Button onClick={handleCancelEdit}>
                        <Text className="block text-sm text-white">退出编辑</Text>
                      </Button>
                    ) : (
                      <Button onClick={handleStartEdit}>
                        <Pencil size={14} color="#fff" />
                        <Text className="block text-sm text-white ml-1">表格对账</Text>
                      </Button>
                    )}
                  </View>

                  {editing && (
                    <View className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 mb-3">
                      <View className="flex flex-row items-center justify-between">
                        <Text className="block text-xs text-blue-700">
                          已修改 {dirtyCount} 行 · 改一行单价会同步该料号全部托工单
                        </Text>
                        <View className="flex flex-row items-center gap-2">
                          <Button onClick={markVisibleConfirmed}>
                            <Text className="block text-xs text-white">全选标记已对账</Text>
                          </Button>
                          <Button onClick={handleSubmitDrafts} disabled={submitting || dirtyCount === 0}>
                            <Text className="block text-xs text-white">
                              {submitting ? '提交中…' : `批量提交（${dirtyCount}）`}
                            </Text>
                          </Button>
                        </View>
                      </View>
                    </View>
                  )}

                  {loading ? (
                    <Text className="block text-sm text-slate-500 py-6 text-center">加载中…</Text>
                  ) : rows.length === 0 ? (
                    <View className="py-10 items-center">
                      <Package size={32} color="#94a3b8" />
                      <Text className="block text-sm text-slate-500 mt-2">
                        暂无在库数据，点击右上角「从 ERP 同步」直接读取
                      </Text>
                    </View>
                  ) : (
                    <ScrollView scrollX>
                      <Table className="min-w-max">
                        <TableHeader>
                          <TableRow>
                            <TableHead><Text className="block text-xs">料号</Text></TableHead>
                            {editing ? null : <TableHead><Text className="block text-xs">名称规格</Text></TableHead>}
                            <TableHead><Text className="block text-xs">托工单号</Text></TableHead>
                            {editing ? null : <TableHead><Text className="block text-xs">关联订单</Text></TableHead>}
                            {editing ? null : <TableHead><Text className="block text-xs">托工日期</Text></TableHead>}
                            <TableHead><Text className="block text-xs">结存</Text></TableHead>
                            <TableHead><Text className="block text-xs">可缴</Text></TableHead>
                            {editing ? null : <TableHead><Text className="block text-xs">已缴</Text></TableHead>}
                            {editing ? null : <TableHead><Text className="block text-xs">缴库未审</Text></TableHead>}
                            <TableHead><Text className="block text-xs">单价</Text></TableHead>
                            {editing ? null : <TableHead><Text className="block text-xs">结存金额</Text></TableHead>}
                            {editing ? <TableHead><Text className="block text-xs">对账数量</Text></TableHead> : null}
                            {editing ? null : <TableHead><Text className="block text-xs">对账差异</Text></TableHead>}
                            <TableHead><Text className="block text-xs">对账状态</Text></TableHead>
                            <TableHead><Text className="block text-xs">对账备注</Text></TableHead>
                            {editing ? null : <TableHead><Text className="block text-xs">附加工艺</Text></TableHead>}
                            {editing ? null : <TableHead><Text className="block text-xs">留痕</Text></TableHead>}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.map((row) => {
                            const draft = draftOf(row)
                            const priceValue =
                              draft.unit_price !== undefined
                                ? draft.unit_price
                                : row.unit_price === null
                                  ? ''
                                  : String(row.unit_price)
                            const qtyValue =
                              draft.reconcile_qty !== undefined
                                ? draft.reconcile_qty
                                : row.reconcile_qty === null
                                  ? ''
                                  : String(row.reconcile_qty)
                            const remarkValue = draft.remark !== undefined ? draft.remark : row.remark || ''
                            const status = draft.reconcile_status || row.reconcile_status
                            const diffQty = row.diff_qty
                            return (
                              <TableRow key={rowKey(row)}>
                                <TableCell><Text className="block text-xs font-medium text-slate-800">{row.part_number}</Text></TableCell>
                                {editing ? null : <TableCell><Text className="block text-xs text-slate-600">{row.part_spec || '-'}</Text></TableCell>}
                                <TableCell><Text className="block text-xs text-slate-600">{row.tw_no}</Text></TableCell>
                                {editing ? null : (
                                  <TableCell>
                                    <Text
                                      className={`block text-xs ${row.linked_order_no ? 'text-blue-600' : 'text-red-500'}`}
                                      onClick={() => {
                                        if (!row.linked_order_no) return
                                        Taro.redirectTo({ url: '/pages/web-orders/index' })
                                      }}
                                    >
                                      {row.linked_order_no || '未建单'}
                                    </Text>
                                  </TableCell>
                                )}
                                {editing ? null : <TableCell><Text className="block text-xs text-slate-600">{row.tw_date || '-'}</Text></TableCell>}
                                <TableCell><Text className="block text-xs text-slate-800">{formatQty(row.balance_qty)}</Text></TableCell>
                                <TableCell><Text className="block text-xs text-emerald-600">{formatQty(row.can_ship_qty)}</Text></TableCell>
                                {editing ? null : <TableCell><Text className="block text-xs text-slate-600">{formatQty(row.shipped_qty)}</Text></TableCell>}
                                {editing ? null : (
                                  <TableCell>
                                    <Text className={`block text-xs ${Number(row.shipped_pending) > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                      {formatQty(row.shipped_pending)}
                                    </Text>
                                  </TableCell>
                                )}
                                <TableCell>
                                  {editing ? (
                                    <View className="w-20">
                                      <Input
                                        value={priceValue}
                                        onInput={(event) => setDraftPrice(row, event.detail.value)}
                                        placeholder="未定价"
                                      />
                                    </View>
                                  ) : (
                                    <Text className={`block text-xs ${row.unit_price === null ? 'text-amber-600' : 'text-slate-800'}`}>
                                      {row.unit_price === null ? '未定价' : formatMoney(row.unit_price)}
                                    </Text>
                                  )}
                                </TableCell>
                                {editing ? null : (
                                  <TableCell><Text className="block text-xs text-slate-800">{formatMoney(row.balance_amount)}</Text></TableCell>
                                )}
                                {editing ? (
                                  <TableCell>
                                    <View className="w-20">
                                      <Input
                                        value={qtyValue}
                                        onInput={(event) => setDraftField(row, { reconcile_qty: event.detail.value })}
                                        placeholder={formatQty(row.balance_qty)}
                                      />
                                    </View>
                                  </TableCell>
                                ) : null}
                                {editing ? null : (
                                  <TableCell>
                                    <Text
                                      className={`block text-xs ${
                                        diffQty === null || diffQty === undefined
                                          ? 'text-slate-400'
                                          : Math.abs(diffQty) > 0.001
                                            ? 'text-red-600 font-medium'
                                            : 'text-emerald-600'
                                      }`}
                                    >
                                      {diffQty === null || diffQty === undefined ? '-' : formatQty(diffQty)}
                                    </Text>
                                  </TableCell>
                                )}
                                <TableCell>
                                  <View
                                    onClick={() =>
                                      setDraftField(row, {
                                        reconcile_status: status === 'confirmed' ? 'pending' : 'confirmed',
                                      })
                                    }
                                  >
                                    <Badge>{status === 'confirmed' ? '已对账' : '待对账'}</Badge>
                                  </View>
                                </TableCell>
                                <TableCell>
                                  {editing ? (
                                    <View className="w-32">
                                      <Input
                                        value={remarkValue}
                                        onInput={(event) => setDraftField(row, { remark: event.detail.value })}
                                        placeholder="备注"
                                      />
                                    </View>
                                  ) : (
                                    <Text className="block text-xs text-slate-500">{row.remark || '-'}</Text>
                                  )}
                                </TableCell>
                                {editing ? null : <TableCell><Text className="block text-xs text-slate-500">{row.extra_process || '-'}</Text></TableCell>}
                                {editing ? null : (
                                  <TableCell>
                                    <View onClick={() => setAuditRow(row)}>
                                      <History size={14} color="#2F6BFF" />
                                    </View>
                                  </TableCell>
                                )}
                              </TableRow>
                            )
                          })}
                        </TableBody>
                      </Table>
                    </ScrollView>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 差异核对 */}
            <TabsContent value="diff">
              <Card>
                <CardContent className="p-3">
                  <View className="flex flex-row flex-wrap gap-2 mb-3">
                    <Button onClick={() => setDiffFilter('all')}>
                      <Text className="block text-xs text-white">全部 {diffStats?.totalItems || 0}</Text>
                    </Button>
                    {diffGroups.map((group) => (
                      <Button key={group.type} onClick={() => setDiffFilter(group.type)}>
                        <Text className="block text-xs text-white">{group.label} {group.count}</Text>
                      </Button>
                    ))}
                    {missingPartNumbers.length > 0 && (
                      <Button onClick={handleCreateParts} disabled={creatingParts}>
                        <PackagePlus size={14} color="#fff" />
                        <Text className="block text-xs text-white ml-1">
                          {creatingParts ? '建档中…' : `料号缺失一键建档（${missingPartNumbers.length}）`}
                        </Text>
                      </Button>
                    )}
                  </View>

                  {visibleDiff.length === 0 ? (
                    <View className="py-10 items-center">
                      <CircleAlert size={32} color="#10b981" />
                      <Text className="block text-sm text-slate-500 mt-2">
                        {diffItems.length === 0 ? '暂未发现差异，数据一致' : '该分类下暂无差异项'}
                      </Text>
                    </View>
                  ) : (
                    <View className="flex flex-col gap-2">
                      {visibleDiff.map((item, index) => (
                        <View
                          key={`${item.type}-${item.tw_no}-${item.part_number}-${index}`}
                          className={`rounded-lg border px-3 py-2 ${SEVERITY_STYLE[item.severity]}`}
                        >
                          <View className="flex flex-row items-center justify-between">
                            <Text className={`block text-sm font-medium ${SEVERITY_TEXT[item.severity]}`}>{item.part_number}</Text>
                            <Badge>{diffGroups.find((group) => group.type === item.type)?.label || item.type}</Badge>
                          </View>
                          <Text className="block text-xs text-slate-600 mt-1">{item.message}</Text>
                          <Text className="block text-xs text-slate-400 mt-1">
                            托工单 {item.tw_no} · 结存 {formatQty(item.balance_qty)} · 可缴 {formatQty(item.can_ship_qty)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 单价维护 */}
            <TabsContent value="price">
              <Card>
                <CardContent className="p-3">
                  <View className="flex flex-row items-center mb-2">
                    <Coins size={16} color="#0f172a" />
                    <Text className="block text-sm font-medium text-slate-800 ml-2">批量导入报价单价</Text>
                  </View>
                  <Text className="block text-xs text-slate-500 mb-2">
                    每行一条「料号 单价」，支持从 Excel 直接复制两列粘贴。未给单价的料号会标记为未定价。
                  </Text>
                  <View className="mb-3">
                    <Textarea
                      value={priceText}
                      onInput={(event) => setPriceText(event.detail.value)}
                      placeholder={'C011267-M3101 125.5\nC011343-M3101 88'}
                    />
                  </View>
                  <View className="flex flex-row items-center gap-2 mb-4">
                    <Button onClick={handleImportPrices} disabled={savingPrice}>
                      <Text className="block text-sm text-white">{savingPrice ? '保存中…' : '保存单价'}</Text>
                    </Button>
                    <Text className="block text-xs text-slate-500">已维护 {prices.length} 个料号</Text>
                  </View>

                  <ScrollView scrollY className="max-h-96">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead><Text className="block text-xs">料号</Text></TableHead>
                          <TableHead><Text className="block text-xs">单价（元）</Text></TableHead>
                          <TableHead><Text className="block text-xs">价格来源</Text></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {prices.map((price) => (
                          <TableRow key={price.id}>
                            <TableCell><Text className="block text-xs text-slate-800">{price.part_number}</Text></TableCell>
                            <TableCell>
                              <Text className={`block text-xs ${price.unit_price === null ? 'text-amber-600' : 'text-slate-800'}`}>
                                {price.unit_price === null ? '未定价' : formatMoney(price.unit_price)}
                              </Text>
                            </TableCell>
                            <TableCell><Text className="block text-xs text-slate-500">{price.price_source || '-'}</Text></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollView>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </View>
      </ScrollView>

      <Sheet open={!!auditRow} onOpenChange={(open) => !open && setAuditRow(null)}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>操作留痕 - {auditRow?.part_number || ''}</SheetTitle>
          </SheetHeader>
          <ScrollView scrollY className="max-h-96 mt-2">
            <AuditTimeline
              entityType="customer-stock"
              entityNo={auditRow?.tw_no || auditRow?.part_number || null}
              emptyText="该托工单暂无对账留痕"
            />
          </ScrollView>
        </SheetContent>
      </Sheet>
    </WebLayout>
  )
}

export default function WebCustomerStockPage() {
  return <WebCustomerStockContent />
}
