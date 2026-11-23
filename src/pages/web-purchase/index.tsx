import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { Search, Plus, Package, CircleCheck, Clock, CircleX, ShoppingCart } from 'lucide-react-taro'
import { Network } from '@/network'
import { Input } from '@/components/ui/input'
import './index.css'

interface PurchaseLine {
  id: number
  material: string
  material_size: string
  color: string
  quantity: number
  unit: string
  amount: number
  weight_kg: number
  receipt_status: boolean
  receipt_time: string
  receipt_by: string
  delivery_date: string
}

interface PurchaseOrder {
  id: number
  po_no: string
  supplier_id: number
  supplier_name: string
  order_date: string
  status: string
  assigned_to: string
  remark: string
  created_at: string
  lines: PurchaseLine[]
}

export default function WebPurchasePage() {
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [currentOrder, setCurrentOrder] = useState<PurchaseOrder | null>(null)

  // 创建表单
  const [formData, setFormData] = useState({
    po_no: '',
    supplier_id: 0,
    order_date: '',
    assigned_to: '',
    remark: '',
    lines: []
  })

  useEffect(() => {
    loadOrders()
  }, [])

  const loadOrders = async () => {
    try {
      const res = await Network.request({
        url: '/api/purchase',
        method: 'GET'
      })
      if (res.data.code === 200) {
        setOrders(res.data.data || [])
      }
    } catch (error) {
      console.error('加载采购单失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async () => {
    if (!formData.po_no || !formData.supplier_id || !formData.order_date) {
      Taro.showToast({ title: '请填写必填项', icon: 'none' })
      return
    }

    try {
      const res = await Network.request({
        url: '/api/purchase',
        method: 'POST',
        data: formData
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: '创建成功', icon: 'success' })
        setShowCreateModal(false)
        setFormData({ po_no: '', supplier_id: 0, order_date: '', assigned_to: '', remark: '', lines: [] })
        loadOrders()
      } else {
        Taro.showToast({ title: res.data.msg || '创建失败', icon: 'none' })
      }
    } catch (error) {
      console.error('创建采购单失败:', error)
      Taro.showToast({ title: '创建失败', icon: 'none' })
    }
  }

  const handleViewDetail = (order: PurchaseOrder) => {
    setCurrentOrder(order)
    setShowDetailModal(true)
  }

  const handleReceipt = async (lineId: number) => {
    try {
      const res = await Network.request({
        url: `/api/purchase/lines/${lineId}/receipt`,
        method: 'POST',
        data: { receipt_by: '当前用户' }
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: '入库成功', icon: 'success' })
        loadOrders()
        if (currentOrder) {
          handleViewDetail(currentOrder)
        }
      }
    } catch (error) {
      console.error('入库失败:', error)
      Taro.showToast({ title: '入库失败', icon: 'none' })
    }
  }

  const handleStatusChange = async (orderId: number, status: string) => {
    try {
      const res = await Network.request({
        url: `/api/purchase/${orderId}/status`,
        method: 'PUT',
        data: { status }
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: '状态更新成功', icon: 'success' })
        loadOrders()
      }
    } catch (error) {
      console.error('状态更新失败:', error)
      Taro.showToast({ title: '状态更新失败', icon: 'none' })
    }
  }

  const getStatusBadge = (status: string) => {
    const statusMap: Record<string, { color: string; icon: any; label: string }> = {
      ordered: { color: 'bg-blue-100 text-blue-600', icon: Clock, label: '已下单' },
      received: { color: 'bg-yellow-100 text-yellow-600', icon: Package, label: '已到货' },
      stocked: { color: 'bg-green-100 text-green-600', icon: CircleCheck, label: '已入库' }
    }
    const config = statusMap[status] || statusMap.ordered
    const Icon = config.icon
    return (
      <View className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs ${config.color}`}>
        <Icon size={12} />
        <Text>{config.label}</Text>
      </View>
    )
  }

  const filteredOrders = orders.filter(order => {
    const matchKeyword = !searchKeyword || 
      order.po_no.toLowerCase().includes(searchKeyword.toLowerCase()) ||
      order.supplier_name?.toLowerCase().includes(searchKeyword.toLowerCase()) ||
      order.assigned_to?.toLowerCase().includes(searchKeyword.toLowerCase())
    const matchStatus = statusFilter === 'all' || order.status === statusFilter
    return matchKeyword && matchStatus
  })

  if (loading) {
    return (
      <View className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Text className="text-gray-500">加载中...</Text>
      </View>
    )
  }

  return (
    <View className="min-h-screen bg-gray-50">
      {/* 头部 */}
      <View className="bg-white border-b border-gray-200 px-6 py-4">
        <View className="flex items-center justify-between mb-4">
          <View>
            <Text className="text-2xl font-bold text-gray-900 block">采购管理</Text>
            <Text className="text-sm text-gray-500 block mt-1">管理采购订单和入库</Text>
          </View>
          <View 
            className="bg-blue-500 text-white px-4 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-blue-600"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus size={16} color="#FFFFFF" />
            <Text>新建采购单</Text>
          </View>
        </View>

        {/* 搜索和筛选 */}
        <View className="flex items-center gap-4">
          <View className="flex-1 relative">
            <Search size={16} color="#637089" className="absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg"
              placeholder="搜索采购单号、供应商、负责人..."
              value={searchKeyword}
              onInput={(e) => setSearchKeyword(e.detail.value)}
            />
          </View>
          <View className="flex gap-2">
            {['all', 'ordered', 'received', 'stocked'].map(status => (
              <View
                key={status}
                className={`px-4 py-2 rounded-lg cursor-pointer ${
                  statusFilter === status ? 'bg-blue-500 text-white' : 'bg-white text-gray-700 border border-gray-300'
                }`}
                onClick={() => setStatusFilter(status)}
              >
                <Text>{status === 'all' ? '全部' : status === 'ordered' ? '已下单' : status === 'received' ? '已到货' : '已入库'}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      {/* 采购单列表 */}
      <ScrollView scrollY className="h-[calc(100vh-200px)] px-6 py-4">
        {filteredOrders.length === 0 ? (
          <View className="bg-white rounded-lg p-12 text-center">
            <ShoppingCart size={48} color="#9CA3AF" className="mx-auto mb-2" />
            <Text className="text-gray-500 block">暂无采购单</Text>
          </View>
        ) : (
          <View className="space-y-3">
            {filteredOrders.map(order => (
              <View key={order.id} className="bg-white rounded-lg p-4 hover:shadow-md transition-shadow">
                <View className="flex items-start justify-between mb-3">
                  <View className="flex-1">
                    <View className="flex items-center gap-3 mb-2">
                      <Text className="text-lg font-semibold text-gray-900">{order.po_no}</Text>
                      {getStatusBadge(order.status)}
                    </View>
                    <Text className="text-sm text-gray-600 block">供应商：{order.supplier_name || '-'}</Text>
                    <Text className="text-sm text-gray-600 block">负责人：{order.assigned_to || '-'}</Text>
                    <Text className="text-sm text-gray-600 block">下单日期：{order.order_date || '-'}</Text>
                  </View>
                  <View className="flex gap-2">
                    <View 
                      className="px-3 py-1 bg-blue-50 text-blue-600 rounded cursor-pointer hover:bg-blue-100"
                      onClick={() => handleViewDetail(order)}
                    >
                      <Text className="text-sm">查看详情</Text>
                    </View>
                    {order.status === 'ordered' && (
                      <View 
                        className="px-3 py-1 bg-yellow-50 text-yellow-600 rounded cursor-pointer hover:bg-yellow-100"
                        onClick={() => handleStatusChange(order.id, 'received')}
                      >
                        <Text className="text-sm">标记到货</Text>
                      </View>
                    )}
                    {order.status === 'received' && (
                      <View 
                        className="px-3 py-1 bg-green-50 text-green-600 rounded cursor-pointer hover:bg-green-100"
                        onClick={() => handleStatusChange(order.id, 'stocked')}
                      >
                        <Text className="text-sm">标记入库</Text>
                      </View>
                    )}
                  </View>
                </View>
                {order.remark && (
                  <Text className="text-sm text-gray-500 block mt-2">备注：{order.remark}</Text>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* 创建采购单弹窗 */}
      {showCreateModal && (
        <View className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <View className="bg-white rounded-lg w-[600px] max-h-[80vh] overflow-y-auto">
            <View className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <Text className="text-xl font-semibold text-gray-900">新建采购单</Text>
              <View 
                className="text-gray-500 cursor-pointer hover:text-gray-700"
                onClick={() => setShowCreateModal(false)}
              >
                <CircleX size={24} color="#6B7280" />
              </View>
            </View>
            <View className="px-6 py-4 space-y-4">
              <View>
                <Text className="text-sm text-gray-700 block mb-2">采购单号 *</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="如：PO-2026-001"
                  value={formData.po_no}
                  onInput={(e) => setFormData({ ...formData, po_no: e.detail.value })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">供应商 ID *</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  type="number"
                  placeholder="输入供应商 ID"
                  value={formData.supplier_id.toString()}
                  onInput={(e) => setFormData({ ...formData, supplier_id: parseInt(e.detail.value) || 0 })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">下单日期 *</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="如：2026-11-23"
                  value={formData.order_date}
                  onInput={(e) => setFormData({ ...formData, order_date: e.detail.value })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">负责人</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="输入负责人姓名"
                  value={formData.assigned_to}
                  onInput={(e) => setFormData({ ...formData, assigned_to: e.detail.value })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">备注</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="输入备注信息"
                  value={formData.remark}
                  onInput={(e) => setFormData({ ...formData, remark: e.detail.value })}
                />
              </View>
            </View>
            <View className="px-6 py-4 border-t border-gray-200 flex justify-end gap-3">
              <View 
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg cursor-pointer hover:bg-gray-200"
                onClick={() => setShowCreateModal(false)}
              >
                <Text>取消</Text>
              </View>
              <View 
                className="px-4 py-2 bg-blue-500 text-white rounded-lg cursor-pointer hover:bg-blue-600"
                onClick={handleCreate}
              >
                <Text>创建</Text>
              </View>
            </View>
          </View>
        </View>
      )}

      {/* 详情弹窗 */}
      {showDetailModal && currentOrder && (
        <View className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <View className="bg-white rounded-lg w-[800px] max-h-[80vh] overflow-y-auto">
            <View className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <Text className="text-xl font-semibold text-gray-900">采购单详情 - {currentOrder.po_no}</Text>
              <View 
                className="text-gray-500 cursor-pointer hover:text-gray-700"
                onClick={() => setShowDetailModal(false)}
              >
                <CircleX size={24} color="#6B7280" />
              </View>
            </View>
            <View className="px-6 py-4">
              <View className="grid grid-cols-2 gap-4 mb-6">
                <View>
                  <Text className="text-sm text-gray-500 block">供应商</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.supplier_name || '-'}</Text>
                </View>
                <View>
                  <Text className="text-sm text-gray-500 block">负责人</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.assigned_to || '-'}</Text>
                </View>
                <View>
                  <Text className="text-sm text-gray-500 block">下单日期</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.order_date || '-'}</Text>
                </View>
                <View>
                  <Text className="text-sm text-gray-500 block">状态</Text>
                  <View className="mt-1">{getStatusBadge(currentOrder.status)}</View>
                </View>
              </View>
              {currentOrder.remark && (
                <View className="mb-6">
                  <Text className="text-sm text-gray-500 block mb-2">备注</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.remark}</Text>
                </View>
              )}
              <View>
                <Text className="text-lg font-semibold text-gray-900 block mb-3">采购明细</Text>
                {currentOrder.lines && currentOrder.lines.length > 0 ? (
                  <View className="border border-gray-200 rounded-lg overflow-hidden">
                    <View className="bg-gray-50 px-4 py-2 grid grid-cols-8 gap-2 text-sm font-semibold text-gray-700">
                      <Text>材料</Text>
                      <Text>规格</Text>
                      <Text>颜色</Text>
                      <Text>数量</Text>
                      <Text>单位</Text>
                      <Text>金额</Text>
                      <Text>重量(kg)</Text>
                      <Text>入库状态</Text>
                    </View>
                    {currentOrder.lines.map(line => (
                      <View key={line.id} className="px-4 py-3 grid grid-cols-8 gap-2 text-sm border-t border-gray-200 items-center">
                        <Text className="text-gray-900">{line.material}</Text>
                        <Text className="text-gray-600">{line.material_size}</Text>
                        <Text className="text-gray-600">{line.color}</Text>
                        <Text className="text-gray-900">{line.quantity}</Text>
                        <Text className="text-gray-600">{line.unit}</Text>
                        <Text className="text-gray-900">¥{line.amount}</Text>
                        <Text className="text-gray-600">{line.weight_kg}</Text>
                        <View>
                          {line.receipt_status ? (
                            <View className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-600 rounded-full text-xs">
                              <CircleCheck size={12} color="#16A34A" />
                              <Text>已入库</Text>
                            </View>
                          ) : (
                            <View 
                              className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-600 rounded-full text-xs cursor-pointer hover:bg-blue-200"
                              onClick={() => handleReceipt(line.id)}
                            >
                              <Package size={12} color="#2563EB" />
                              <Text>入库</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View className="bg-gray-50 rounded-lg p-8 text-center">
                    <Text className="text-gray-500">暂无明细</Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </View>
      )}
    </View>
  )
}
