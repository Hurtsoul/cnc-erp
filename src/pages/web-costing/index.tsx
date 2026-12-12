import { WebLayout } from '@/web/layout'
import { View, Text } from '@tarojs/components'
import { useEffect, useMemo, useState } from 'react'
import Taro from '@tarojs/taro'
import { Search, RefreshCw, Wallet, Factory, Coins, TrendingUp } from 'lucide-react-taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
import './index.css'

interface PurchaseLine {
  id?: number
  part_no?: string
  amount?: number
  quantity?: number
}

interface PurchaseOrder {
  id: number
  po_no: string
  supplier_name?: string
  suppliers?: { name?: string }
  order_date?: string
  status?: string
  purchase_lines?: PurchaseLine[]
  lines?: PurchaseLine[]
}

interface InvoiceRow {
  id: number
  invoice_amount?: number
  orders?: { id: number; order_no: string }
}

interface OutsourceRow {
  id: number
  order_id?: number | null
  part_id?: string | null
  total_price?: number | null
  status?: string
  orders?: { id: number; order_no: string } | null
}

interface PartCostRow {
  id: number
  part_id?: string | null
  total_cost?: number | null
  parts?: { part_id?: string; part_name?: string } | null
}

interface CostRow {
  poNo: string
  supplier: string
  orderDate: string
  status: string
  lineCount: number
  purchaseCost: number
  outsourceCost: number
  partCost: number
  totalCost: number
  revenue: number
  profit: number
  margin: number
}

const toNumber = (value: any) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const formatMoney = (value: number) =>
  `¥${Number(value || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`

export function WebCostingContent() {
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([])
  const [invoices, setInvoices] = useState<InvoiceRow[]>([])
  const [outsourceRows, setOutsourceRows] = useState<OutsourceRow[]>([])
  const [partCosts, setPartCosts] = useState<PartCostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')

  useEffect(() => {
    loadAll()
  }, [])

  const loadAll = async () => {
    setLoading(true)
    try {
      const [purchaseRes, invoiceRes, outsourceRes, partCostRes] = await Promise.all([
        Network.request({ url: '/api/purchase' }),
        Network.request({ url: '/api/invoices' }),
        Network.request({ url: '/api/outsource-orders' }),
        Network.request({ url: '/api/part-costs' }),
      ])
      setPurchaseOrders(purchaseRes.data?.data || [])
      setInvoices(invoiceRes.data?.data || [])
      setOutsourceRows(outsourceRes.data?.data || [])
      setPartCosts(partCostRes.data?.data || [])
    } catch (error) {
      console.error('[采购核算] 数据加载失败:', error)
      Taro.showToast({ title: '核算数据加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const costRows = useMemo<CostRow[]>(() => {
    // 收入：按开票回款记录汇总到订单号
    const revenueByOrderNo = new Map<string, number>()
    invoices.forEach((invoice) => {
      const orderNo = invoice.orders?.order_no
      if (!orderNo) return
      revenueByOrderNo.set(orderNo, (revenueByOrderNo.get(orderNo) || 0) + toNumber(invoice.invoice_amount))
    })

    return purchaseOrders.map((order) => {
      const lines = order.purchase_lines || order.lines || []
      const partNos = new Set(
        lines.map((line) => String(line.part_no || '').trim()).filter(Boolean),
      )

      const purchaseCost = lines.reduce((sum, line) => sum + toNumber(line.amount), 0)
      const outsourceCost = outsourceRows
        .filter(
          (row) =>
            (row.orders?.order_no && row.orders.order_no === order.po_no) ||
            (row.part_id ? partNos.has(String(row.part_id)) : false),
        )
        .reduce((sum, row) => sum + toNumber(row.total_price), 0)
      const partCost = partCosts
        .filter((row) => (row.part_id ? partNos.has(String(row.part_id)) : false))
        .reduce((sum, row) => sum + toNumber(row.total_cost), 0)

      const totalCost = purchaseCost + outsourceCost + partCost
      const revenue = revenueByOrderNo.get(order.po_no) || 0
      const profit = revenue - totalCost

      return {
        poNo: order.po_no,
        supplier: order.supplier_name || order.suppliers?.name || '-',
        orderDate: order.order_date || '-',
        status: order.status || '-',
        lineCount: lines.length,
        purchaseCost,
        outsourceCost,
        partCost,
        totalCost,
        revenue,
        profit,
        margin: revenue > 0 ? (profit / revenue) * 100 : 0,
      }
    })
  }, [purchaseOrders, invoices, outsourceRows, partCosts])

  const stats = useMemo(() => {
    return costRows.reduce(
      (acc, row) => ({
        count: acc.count + 1,
        purchaseCost: acc.purchaseCost + row.purchaseCost,
        otherCost: acc.otherCost + row.outsourceCost + row.partCost,
        revenue: acc.revenue + row.revenue,
        profit: acc.profit + row.profit,
      }),
      { count: 0, purchaseCost: 0, otherCost: 0, revenue: 0, profit: 0 },
    )
  }, [costRows])

  const filteredRows = useMemo(() => {
    const keyword = searchKeyword.trim().toLowerCase()
    const list = keyword
      ? costRows.filter((row) =>
          [row.poNo, row.supplier].filter(Boolean).some((field) =>
            String(field).toLowerCase().includes(keyword),
          ),
        )
      : costRows
    return [...list].sort((a, b) => b.totalCost - a.totalCost)
  }, [costRows, searchKeyword])

  if (loading) {
    return (
      <View className="flex items-center justify-center py-24">
        <Text className="text-sm text-muted-foreground">加载中...</Text>
      </View>
    )
  }

  return (
    <View className="flex flex-col">
      <View className="flex items-center justify-between px-8 py-6 border-b border-border bg-background">
        <View>
          <Text className="block text-2xl font-semibold text-foreground">采购核算</Text>
          <Text className="block text-sm text-muted-foreground mt-1">
            按采购单汇总采购成本、外发成本、零件成本与开票收入，自动计算毛利
          </Text>
        </View>
        <View className="flex items-center gap-3">
          <Button variant="outline" onClick={loadAll}>
            <RefreshCw size={16} color="#637089" />
            <Text className="text-sm">刷新</Text>
          </Button>
          <Button
            variant="outline"
            onClick={() => Taro.redirectTo({ url: '/pages/web-purchase/index' })}
          >
            <Text className="text-sm">去采购管理</Text>
          </Button>
        </View>
      </View>

      <View className="px-8 py-6 flex flex-col gap-6">
        <View className="grid grid-cols-4 gap-4">
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <Wallet size={16} color="#2F6BFF" />
              <Text className="text-xs text-muted-foreground">核算采购单</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">{stats.count}</Text>
            <Text className="block text-xs text-muted-foreground mt-1">张采购单</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <Coins size={16} color="#8B5CF6" />
              <Text className="text-xs text-muted-foreground">采购成本</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">
              {formatMoney(stats.purchaseCost)}
            </Text>
            <Text className="block text-xs text-muted-foreground mt-1">明细金额合计</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <Factory size={16} color="#F59E0B" />
              <Text className="text-xs text-muted-foreground">外发 + 零件成本</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">
              {formatMoney(stats.otherCost)}
            </Text>
            <Text className="block text-xs text-muted-foreground mt-1">加工与归集成本</Text>
          </View>
          <View className="rounded-xl border border-border bg-card p-5">
            <View className="flex items-center gap-2 mb-2">
              <TrendingUp size={16} color="#16A37B" />
              <Text className="text-xs text-muted-foreground">毛利</Text>
            </View>
            <Text className="block text-2xl font-semibold text-foreground">
              {formatMoney(stats.profit)}
            </Text>
            <Text className="block text-xs text-muted-foreground mt-1">
              收入 {formatMoney(stats.revenue)}
            </Text>
          </View>
        </View>

        <View className="flex items-center justify-between gap-4">
          <Text className="text-sm text-muted-foreground">
            毛利 = 开票收入 −（采购成本 + 外发成本 + 零件成本）
          </Text>
          <View className="w-80">
            <View className="flex items-center gap-2 rounded-lg border border-input bg-background px-3">
              <Search size={16} color="#8A93A6" />
              <Input
                className="h-10 w-full border-0 bg-transparent px-0 text-sm"
                placeholder="搜索采购单号 / 供应商"
                value={searchKeyword}
                onInput={(e) => setSearchKeyword(e.detail.value)}
              />
            </View>
          </View>
        </View>

        <View className="rounded-xl border border-border bg-card overflow-hidden">
          <Table minWidth={1140}>
            <TableHeader>
              <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
                <TableHead className="w-48">
                  <Text className="text-xs font-semibold text-muted-foreground">采购单号</Text>
                </TableHead>
                <TableHead>
                  <Text className="text-xs font-semibold text-muted-foreground">供应商</Text>
                </TableHead>
                <TableHead className="w-24 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">明细</Text>
                </TableHead>
                <TableHead className="w-32 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">采购成本</Text>
                </TableHead>
                <TableHead className="w-32 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">外发成本</Text>
                </TableHead>
                <TableHead className="w-32 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">零件成本</Text>
                </TableHead>
                <TableHead className="w-32 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">开票收入</Text>
                </TableHead>
                <TableHead className="w-32 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">毛利</Text>
                </TableHead>
                <TableHead className="w-24 text-right">
                  <Text className="text-xs font-semibold text-muted-foreground">毛利率</Text>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={9}>
                    <View className="flex flex-col items-center justify-center w-full py-16">
                      <Wallet size={36} color="#C7CDDA" />
                      <Text className="block text-sm text-muted-foreground mt-3">暂无核算数据</Text>
                      <Text className="block text-xs text-muted-foreground mt-1">
                        先在采购管理导入采购明细，或到成本归集录入零件成本
                      </Text>
                    </View>
                  </TableCell>
                </TableRow>
              ) : (
                filteredRows.map((row) => (
                  <TableRow key={row.poNo}>
                    <TableCell className="w-48">
                      <Text className="block text-sm font-medium text-foreground">{row.poNo}</Text>
                      <Text className="block text-xs text-muted-foreground mt-1">
                        {row.orderDate}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text className="text-sm text-foreground">{row.supplier}</Text>
                    </TableCell>
                    <TableCell className="w-24 text-right">
                      <Text className="text-sm text-muted-foreground">{row.lineCount}</Text>
                    </TableCell>
                    <TableCell className="w-32 text-right">
                      <Text className="text-sm text-foreground">{formatMoney(row.purchaseCost)}</Text>
                    </TableCell>
                    <TableCell className="w-32 text-right">
                      <Text className="text-sm text-foreground">{formatMoney(row.outsourceCost)}</Text>
                    </TableCell>
                    <TableCell className="w-32 text-right">
                      <Text className="text-sm text-foreground">{formatMoney(row.partCost)}</Text>
                    </TableCell>
                    <TableCell className="w-32 text-right">
                      <Text className="text-sm text-foreground">{formatMoney(row.revenue)}</Text>
                    </TableCell>
                    <TableCell className="w-32 text-right">
                      <Text
                        className="text-sm font-medium"
                        style={{ color: row.profit >= 0 ? '#16A37B' : '#EF4444' }}
                      >
                        {formatMoney(row.profit)}
                      </Text>
                    </TableCell>
                    <TableCell className="w-24 text-right">
                      {row.revenue > 0 ? (
                        <Badge
                          className={
                            row.margin >= 0
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-red-100 text-red-700'
                          }
                        >
                          <Text className="text-xs">{row.margin.toFixed(1)}%</Text>
                        </Badge>
                      ) : (
                        <Text className="text-xs text-muted-foreground">未开票</Text>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </View>
      </View>
    </View>
  )
}

export default function WebCosting() {
  return (
    <WebLayout title="采购核算">
      <WebCostingContent />
    </WebLayout>
  )
}
