import { useState, useCallback, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import Taro, { useDidShow } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { Network } from '@/network'
import { WebLayout } from '@/web/layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Truck, Plus, Search, PackageCheck, ClipboardList, ListChecks } from 'lucide-react-taro'
import { Checkbox } from '@/components/ui/checkbox'
import { BatchBar } from '@/web/batch-bar'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import { runBulkCreate, runBulkDelete } from '@/web/bulk-actions'

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: '待发货', color: 'bg-gray-100 text-gray-700' },
  shipped: { label: '已发货', color: 'bg-blue-100 text-blue-700' },
  delivered: { label: '已送达', color: 'bg-amber-100 text-amber-700' },
  signed: { label: '已签收', color: 'bg-green-100 text-green-700' },
}

interface Shipment {
  id: number
  order_id: number
  shipment_no: string
  shipment_date: string
  quantity: number
  logistics_company: string | null
  tracking_number: string | null
  recipient: string | null
  recipient_phone: string | null
  shipping_address: string | null
  status: string
  remark: string | null
  created_at: string
  order: { id: number; order_no: string; product_name: string | null; customer_name: string } | null
}

export default function WebShipments() {
  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新
  const silentRef = useRef(false)
  useLiveSync(['shipments', 'orders'], () => fetchData(), { silentRef })

  const [list, setList] = useState<Shipment[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showCreate, setShowCreate] = useState(false)
  const [detailItem, setDetailItem] = useState<Shipment | null>(null)
  const [showDetail, setShowDetail] = useState(false)

  const [orderId, setOrderId] = useState('')
  const [orderOptions, setOrderOptions] = useState<Record<string, any>[]>([])
  const [shipmentDate, setShipmentDate] = useState(new Date().toISOString().slice(0, 10))
  const [quantity, setQuantity] = useState('')
  const [logisticsCompany, setLogisticsCompany] = useState('')
  const [trackingNo, setTrackingNo] = useState('')
  const [recipient, setRecipient] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [remark, setRemark] = useState('')

  // 批量修改出货单
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [showBulkCreate, setShowBulkCreate] = useState(false)

  const fetchData = useCallback(async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const params: Record<string, string> = {}
      if (statusFilter !== 'all') params.status = statusFilter
      if (keyword) params.keyword = keyword
      const query = Object.entries(params)
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join('&')
      const res = await Network.request({ url: `/api/shipments${query ? '?' + query : ''}` })
      setList(res.data?.data || [])
    } catch (err) {
      console.error('fetch shipments failed:', err)
    } finally {
      setLoading(false)
    }
  }, [keyword, statusFilter])

  const handleSearch = () => fetchData()

  // 加载可关联的订单（新建出货单时下拉选择，避免手填订单 ID）
  const loadOrderOptions = async () => {
    try {
      const res = await Network.request({ url: '/api/orders?limit=50' })
      const raw = res.data?.data ?? []
      const rows: Record<string, any>[] = Array.isArray(raw) ? raw : (raw?.list || raw?.orders || [])
      setOrderOptions(rows)
    } catch (err) { console.error('load orders failed:', err) }
  }

  // 首次进入（PC 端直接打开/刷新）立即加载出货单列表
  useDidShow(() => {
    void fetchData()
    void loadOrderOptions()
  })

  const handleCreate = async () => {
    if (!orderId || !shipmentDate) {
      Taro.showToast({ title: '请填写订单号和出货日期', icon: 'none' })
      return
    }
    try {
      await Network.request({
        url: '/api/shipments',
        method: 'POST',
        data: {
          order_id: Number(orderId),
          shipment_date: shipmentDate,
          quantity: quantity ? Number(quantity) : 0,
          logistics_company: logisticsCompany,
          tracking_number: trackingNo,
          recipient,
          recipient_phone: recipientPhone,
          shipping_address: shippingAddress,
          remark,
        },
      })
      Taro.showToast({ title: '出货单已创建', icon: 'success' })
      setShowCreate(false)
      setOrderId('')
      setQuantity('')
      setLogisticsCompany('')
      setTrackingNo('')
      setRecipient('')
      setRecipientPhone('')
      setShippingAddress('')
      setRemark('')
      fetchData()
    } catch (err) {
      console.error('create shipment failed:', err)
      Taro.showToast({ title: '创建失败', icon: 'none' })
    }
  }

  const handleShip = async (id: number) => {
    try {
      await Network.request({
        url: `/api/shipments/${id}/ship`,
        method: 'POST',
        data: { operator_name: '管理员' },
      })
      Taro.showToast({ title: '已确认发货', icon: 'success' })
      setShowDetail(false)
      fetchData()
    } catch (err) {
      console.error('ship failed:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const handleSign = async (id: number) => {
    try {
      await Network.request({
        url: `/api/shipments/${id}/sign`,
        method: 'POST',
      })
      Taro.showToast({ title: '已确认签收', icon: 'success' })
      setShowDetail(false)
      fetchData()
    } catch (err) {
      console.error('sign failed:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const handleViewDetail = (item: Shipment) => {
    setDetailItem(item)
    setShowDetail(true)
  }

  const stats = {
    total: list.length,
    pending: list.filter((s) => s.status === 'pending').length,
    shipped: list.filter((s) => s.status === 'shipped').length,
    signed: list.filter((s) => s.status === 'signed').length,
  }

  // ===== 批量修改出货单 =====
  const selectedIdList = Object.keys(selectedIds)
    .filter((key) => selectedIds[key])
    .map((key) => Number(key))
  const selectedCount = selectedIdList.length

  const handleBulkCreate = async (rows: Array<Record<string, string>>) => {
    const data = await runBulkCreate('/api/shipments/bulk', rows)
    if (data) fetchData()
  }

  const handleBulkDelete = async () => {
    const ok = await runBulkDelete('/api/shipments/batch-delete', selectedIdList, '出货单')
    if (ok) {
      setSelectedIds({})
      fetchData()
    }
  }

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const toggleSelectAll = () => {
    if (list.length > 0 && selectedCount === list.length) {
      setSelectedIds({})
      return
    }
    const next: Record<string, boolean> = {}
    list.forEach((item) => {
      next[String(item.id)] = true
    })
    setSelectedIds(next)
  }

  const toggleBatchMode = () => {
    setBatchMode((prev) => !prev)
    setSelectedIds({})
  }

  const handleBatchApply = async (patch: Record<string, unknown>) => {
    if (!selectedIdList.length) {
      Taro.showToast({ title: '请先选择出货单', icon: 'none' })
      return
    }
    setBatchBusy(true)
    try {
      const res = await Network.request({
        url: '/api/shipments/batch-update',
        method: 'POST',
        data: { ids: selectedIdList, patch },
      })
      const count = res.data?.data?.count ?? selectedIdList.length
      Taro.showToast({ title: `已更新 ${count} 张出货单`, icon: 'success' })
      setSelectedIds({})
      fetchData()
    } catch (err) {
      console.error('[批量修改出货单] 失败:', err)
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatchBusy(false)
    }
  }

  return (
    <WebLayout title="出货管理">
        <View className="mb-6">
          <Text className="block text-2xl font-bold text-gray-800 mb-2">出货管理</Text>
          <Text className="block text-sm text-gray-500">管理出货单，关联订单全流程，从发货到签收全程追踪</Text>
        </View>

        {/* Stats Cards */}
        <View className="grid grid-cols-4 gap-4 mb-6">
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-gray-500 mb-1">出货单总数</Text>
              <Text className="block text-2xl font-bold text-gray-800">{stats.total}</Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-gray-500 mb-1">待发货</Text>
              <Text className="block text-2xl font-bold text-gray-600">{stats.pending}</Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-gray-500 mb-1">运输中</Text>
              <Text className="block text-2xl font-bold text-blue-600">{stats.shipped}</Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-gray-500 mb-1">已签收</Text>
              <Text className="block text-2xl font-bold text-green-600">{stats.signed}</Text>
            </CardContent>
          </Card>
        </View>

        {/* Toolbar */}
        <View className="flex items-center gap-3 mb-4">
          <View className="flex items-center gap-2 flex-1">
            <View className="relative flex-1 max-w-md">
              <View className="absolute left-3 top-1/2 -translate-y-1/2">
                <Search size={16} color="#9ca3af" />
              </View>
              <Input
                className="pl-10"
                placeholder="搜索出货单号 / 物流单号 / 收货人"
                value={keyword}
                onInput={(e) => setKeyword(e.detail.value)}
              />
            </View>
            <Button variant="outline" size="sm" onClick={handleSearch}>
              <Text>搜索</Text>
            </Button>
          </View>
          <View className="flex items-center gap-2">
            {['all', 'pending', 'shipped', 'signed'].map((s) => (
              <Button
                key={s}
                size="sm"
                variant={statusFilter === s ? 'default' : 'outline'}
                onClick={() => {
                  setStatusFilter(s)
                  setTimeout(() => fetchData(), 0)
                }}
              >
                <Text>{s === 'all' ? '全部' : STATUS_MAP[s]?.label}</Text>
              </Button>
            ))}
          </View>
          <Button size="sm" variant={batchMode ? 'default' : 'outline'} onClick={toggleBatchMode}>
            <ListChecks size={16} color={batchMode ? '#fff' : '#637089'} className="mr-1" />
            <Text>{batchMode ? '退出批量' : '批量修改'}</Text>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setShowBulkCreate(true)}>
            <Plus size={16} color="#637089" className="mr-1" />
            <Text>批量新增</Text>
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus size={16} color="#fff" className="mr-1" />
            <Text>新建出货单</Text>
          </Button>
        </View>

        {/* Table */}
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <View className="p-8 text-center">
                <Text className="text-gray-400">加载中...</Text>
              </View>
            ) : list.length === 0 ? (
              <View className="p-8 text-center">
                <PackageCheck size={48} color="#d1d5db" className="mx-auto mb-2" />
                <Text className="block text-gray-400">暂无出货单</Text>
              </View>
            ) : (
              <View className="overflow-x-auto">
                <View className={batchMode ? 'grid grid-cols-8 gap-2 px-4 py-3 border-b bg-gray-50 items-center' : 'grid grid-cols-7 gap-2 px-4 py-3 border-b bg-gray-50'}>
                  {batchMode && (
                    <Checkbox
                      checked={list.length > 0 && selectedCount === list.length}
                      onCheckedChange={toggleSelectAll}
                    />
                  )}
                  <Text className="text-xs font-semibold text-gray-500">出货单号</Text>
                  <Text className="text-xs font-semibold text-gray-500">订单号</Text>
                  <Text className="text-xs font-semibold text-gray-500">出货日期</Text>
                  <Text className="text-xs font-semibold text-gray-500">数量</Text>
                  <Text className="text-xs font-semibold text-gray-500">物流</Text>
                  <Text className="text-xs font-semibold text-gray-500">状态</Text>
                  <Text className="text-xs font-semibold text-gray-500 text-right">操作</Text>
                </View>
                {list.map((item) => (
                  <View
                    key={item.id}
                    className={batchMode ? 'grid grid-cols-8 gap-2 px-4 py-3 border-b last:border-0 hover:bg-gray-50 cursor-pointer items-center' : 'grid grid-cols-7 gap-2 px-4 py-3 border-b last:border-0 hover:bg-gray-50 cursor-pointer items-center'}
                    onClick={() => (batchMode ? toggleSelect(item.id) : handleViewDetail(item))}
                  >
                    {batchMode && (
                      <Checkbox checked={!!selectedIds[String(item.id)]} onCheckedChange={() => toggleSelect(item.id)} />
                    )}
                    <Text className="text-sm font-medium text-gray-800">{item.shipment_no}</Text>
                    <Text className="text-sm text-gray-600">{item.order?.order_no || '-'}</Text>
                    <Text className="text-sm text-gray-600">{item.shipment_date}</Text>
                    <Text className="text-sm text-gray-600">{item.quantity}</Text>
                    <Text className="text-sm text-gray-600 truncate">{item.logistics_company || '-'}</Text>
                    <View>
                      <Badge variant="secondary" className={STATUS_MAP[item.status]?.color}>
                        {STATUS_MAP[item.status]?.label || item.status}
                      </Badge>
                    </View>
                    <View className="text-right" onClick={(e) => e.stopPropagation()}>
                      {item.status === 'pending' && (
                        <Button size="sm" variant="default" onClick={() => handleShip(item.id)}>
                          <Text>发货</Text>
                        </Button>
                      )}
                      {item.status === 'shipped' && (
                        <Button size="sm" variant="outline" onClick={() => handleSign(item.id)}>
                          <Text>签收</Text>
                        </Button>
                      )}
                      {(item.status === 'signed' || item.status === 'delivered') && (
                        <Text className="text-xs text-gray-400">已完成</Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </CardContent>
        </Card>

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>新建出货单</DialogTitle>
          </DialogHeader>
          <View className="space-y-3 max-h-[60vh] overflow-y-auto">
            <View>
              <Label>关联订单</Label>
              <Select value={orderId} onValueChange={setOrderId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择要出货的订单" />
                </SelectTrigger>
                <SelectContent>
                  {orderOptions.length === 0 ? (
                    <SelectItem value="__empty__">暂无可关联订单</SelectItem>
                  ) : (
                    orderOptions.map((o) => (
                      <SelectItem key={String(o.id)} value={String(o.id)}>
                        {`${o.order_no} · ${o.customer_name || '未知客户'}`}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </View>
            <View>
              <Label>出货日期</Label>
              <Input
                placeholder="2025-08-31"
                value={shipmentDate}
                onInput={(e) => setShipmentDate(e.detail.value)}
              />
            </View>
            <View>
              <Label>出货数量</Label>
              <Input
                placeholder="数量"
                value={quantity}
                onInput={(e) => setQuantity(e.detail.value)}
                type="number"
              />
            </View>
            <View>
              <Label>物流公司</Label>
              <Input
                placeholder="如：顺丰快递"
                value={logisticsCompany}
                onInput={(e) => setLogisticsCompany(e.detail.value)}
              />
            </View>
            <View>
              <Label>物流单号</Label>
              <Input
                placeholder="物流跟踪号"
                value={trackingNo}
                onInput={(e) => setTrackingNo(e.detail.value)}
              />
            </View>
            <View>
              <Label>收货人</Label>
              <Input
                placeholder="收货人姓名"
                value={recipient}
                onInput={(e) => setRecipient(e.detail.value)}
              />
            </View>
            <View>
              <Label>收货电话</Label>
              <Input
                placeholder="收货人电话"
                value={recipientPhone}
                onInput={(e) => setRecipientPhone(e.detail.value)}
              />
            </View>
            <View>
              <Label>收货地址</Label>
              <Textarea
                style={{ width: '100%', minHeight: '60px', backgroundColor: 'transparent' }}
                placeholder="详细收货地址"
                value={shippingAddress}
                onInput={(e) => setShippingAddress(e.detail.value)}
              />
            </View>
            <View>
              <Label>备注</Label>
              <Input
                placeholder="备注信息"
                value={remark}
                onInput={(e) => setRemark(e.detail.value)}
              />
            </View>
          </View>
          <View className="flex gap-3 pt-2">
            <Button className="flex-1" onClick={handleCreate}>
              <Text>创建出货单</Text>
            </Button>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              <Text>取消</Text>
            </Button>
          </View>
        </DialogContent>
      </Dialog>

      {/* Detail Sheet */}
      <Sheet open={showDetail} onOpenChange={setShowDetail}>
        <SheetContent className="max-w-lg">
          <SheetHeader>
            <SheetTitle>出货单详情</SheetTitle>
          </SheetHeader>
          {detailItem && (
            <View className="space-y-3">
              <View className="flex items-center justify-between">
                <Text className="text-lg font-bold text-gray-800">{detailItem.shipment_no}</Text>
                <Badge variant="secondary" className={STATUS_MAP[detailItem.status]?.color}>
                  {STATUS_MAP[detailItem.status]?.label}
                </Badge>
              </View>
              <View className="grid grid-cols-2 gap-3">
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">关联订单</Text>
                  <Text className="text-sm text-gray-700">{detailItem.order?.order_no || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">产品名称</Text>
                  <Text className="text-sm text-gray-700">{detailItem.order?.product_name || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">客户</Text>
                  <Text className="text-sm text-gray-700">{detailItem.order?.customer_name || detailItem.recipient || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">出货日期</Text>
                  <Text className="text-sm text-gray-700">{detailItem.shipment_date}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">出货数量</Text>
                  <Text className="text-sm text-gray-700">{detailItem.quantity}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">物流公司</Text>
                  <Text className="text-sm text-gray-700">{detailItem.logistics_company || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">物流单号</Text>
                  <Text className="text-sm text-gray-700">{detailItem.tracking_number || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">收货人</Text>
                  <Text className="text-sm text-gray-700">{detailItem.recipient || '-'}</Text>
                </View>
                <View>
                  <Text className="block text-xs text-gray-400 mb-1">收货电话</Text>
                  <Text className="text-sm text-gray-700">{detailItem.recipient_phone || '-'}</Text>
                </View>
                <View className="col-span-2">
                  <Text className="block text-xs text-gray-400 mb-1">收货地址</Text>
                  <Text className="text-sm text-gray-700">{detailItem.shipping_address || '-'}</Text>
                </View>
                <View className="col-span-2">
                  <Text className="block text-xs text-gray-400 mb-1">备注</Text>
                  <Text className="text-sm text-gray-700">{detailItem.remark || '-'}</Text>
                </View>
              </View>
              <View className="flex gap-3 pt-2">
                {detailItem.status === 'pending' && (
                  <Button className="flex-1" onClick={() => handleShip(detailItem.id)}>
                    <Truck size={16} color="#fff" className="mr-1" />
                    <Text>确认发货</Text>
                  </Button>
                )}
                {detailItem.status === 'shipped' && (
                  <Button className="flex-1" onClick={() => handleSign(detailItem.id)}>
                    <ClipboardList size={16} color="#fff" className="mr-1" />
                    <Text>确认签收</Text>
                  </Button>
                )}
                {(detailItem.status === 'signed' || detailItem.status === 'delivered') && (
                  <View className="flex-1 text-center py-2">
                    <PackageCheck size={24} color="#22c55e" className="mx-auto mb-1" />
                    <Text className="text-sm text-gray-500">该出货单已完成签收</Text>
                  </View>
                )}
              </View>
            </View>
          )}
        </SheetContent>
      </Sheet>
      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title="批量新增出货单"
        fields={[
          { key: 'order_no', label: '订单号', required: true },
          { key: 'quantity', label: '数量' },
          { key: 'shipment_date', label: '发货日期' },
          { key: 'logistics_company', label: '物流公司' },
          { key: 'tracking_number', label: '运单号' },
          { key: 'recipient', label: '收件人' },
        ]}
        sample={'PO-C123456-1000001\t20\t2026-11-21\t顺丰\tSF1234567890\t李工'}
        hint="订单号需已存在于系统；发货日期留空默认今天；数量留空则按整单。"
        onSubmit={handleBulkCreate}
      />

      {batchMode && (
        <BatchBar
          selectedCount={selectedCount}
          total={list.length}
          busy={batchBusy}
          onSelectAll={toggleSelectAll}
          onExit={toggleBatchMode}
        >
          <Button
            size="sm"
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ status: 'shipped' })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>标记已发货</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ status: 'signed' })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px' }}>标记已签收</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ status: 'pending' })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px' }}>改回待发货</Text>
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

    </WebLayout>
  )
}
