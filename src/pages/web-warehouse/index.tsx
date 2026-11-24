import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { Search, Warehouse, Package } from 'lucide-react-taro'
import { Network } from '@/network'
import { Input } from '@/components/ui/input'
import './index.css'

interface InventoryRecord {
  id: number
  po_id: number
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
  purchase_orders?: {
    po_no: string
    order_date: string
    supplier_id: number
  }
  supplier_name?: string
}

interface InventoryItem {
  material: string
  total_quantity: number
  total_weight: number
  total_amount: number
  records: InventoryRecord[]
}

export default function WebWarehousePage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [stats, setStats] = useState({
    totalMaterials: 0,
    totalQuantity: 0,
    totalAmount: 0,
    totalWeight: 0
  })

  useEffect(() => {
    loadInventory()
  }, [])

  const loadInventory = async () => {
    try {
      const res = await Network.request({
        url: '/api/purchase/inventory',
        method: 'GET'
      })
      if (res.data.code === 200) {
        const data = res.data.data || []
        setInventory(data)
        
        // 计算统计
        const totalMaterials = data.length
        const totalQuantity = data.reduce((sum, item) => sum + (item.total_quantity || 0), 0)
        const totalAmount = data.reduce((sum, item) => sum + (item.total_amount || 0), 0)
        const totalWeight = data.reduce((sum, item) => sum + (item.total_weight || 0), 0)
        
        setStats({
          totalMaterials,
          totalQuantity,
          totalAmount,
          totalWeight
        })
      }
    } catch (error) {
      console.error('加载库存失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const filteredInventory = inventory.filter(item => {
    if (!searchKeyword) return true
    const keyword = searchKeyword.toLowerCase()
    return (
      item.material?.toLowerCase().includes(keyword) ||
      item.records?.some(r => 
        r.material_size?.toLowerCase().includes(keyword) ||
        r.color?.toLowerCase().includes(keyword) ||
        r.supplier_name?.toLowerCase().includes(keyword)
      )
    )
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
            <Text className="text-2xl font-bold text-gray-900 block">仓库管理</Text>
            <Text className="text-sm text-gray-500 block mt-1">查看库存台账和统计</Text>
          </View>
        </View>

        {/* 统计卡片 */}
        <View className="grid grid-cols-4 gap-4 mb-4">
          <View className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg p-4 text-white">
            <Text className="text-sm opacity-90 block">材料种类</Text>
            <Text className="text-3xl font-bold block mt-2">{stats.totalMaterials}</Text>
          </View>
          <View className="bg-gradient-to-br from-green-500 to-green-600 rounded-lg p-4 text-white">
            <Text className="text-sm opacity-90 block">总库存量</Text>
            <Text className="text-3xl font-bold block mt-2">{stats.totalQuantity}</Text>
          </View>
          <View className="bg-gradient-to-br from-purple-500 to-purple-600 rounded-lg p-4 text-white">
            <Text className="text-sm opacity-90 block">总重量</Text>
            <Text className="text-3xl font-bold block mt-2">{(stats.totalWeight || 0).toFixed(0)}kg</Text>
          </View>
          <View className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-lg p-4 text-white">
            <Text className="text-sm opacity-90 block">总价值</Text>
            <Text className="text-3xl font-bold block mt-2">¥{(stats.totalAmount || 0).toLocaleString()}</Text>
          </View>
        </View>

        {/* 搜索框 */}
        <View className="flex items-center gap-2 bg-gray-100 rounded-lg px-4 py-2">
          <Search size={16} color="#637089" />
          <Input
            placeholder="搜索材料名称、规格、颜色、供应商..."
            value={searchKeyword}
            onInput={(e) => setSearchKeyword(e.detail.value)}
            className="flex-1 bg-transparent"
          />
        </View>
      </View>

      {/* 库存列表 */}
      <ScrollView scrollY className="h-[calc(100vh-280px)] px-6 py-4">
        {filteredInventory.length === 0 ? (
          <View className="bg-white rounded-lg p-12 text-center">
            <Warehouse size={48} color="#9CA3AF" className="mx-auto mb-2" />
            <Text className="text-gray-500 block">
              {searchKeyword ? '未找到匹配的材料' : '暂无库存'}
            </Text>
          </View>
        ) : (
          <View className="space-y-4">
            {filteredInventory.map((item, index) => (
              <View key={index} className="bg-white rounded-lg shadow-sm overflow-hidden">
                {/* 材料汇总信息 */}
                <View className="bg-gray-50 px-6 py-4 border-b border-gray-100">
                  <View className="flex items-center justify-between">
                    <View className="flex items-center gap-3">
                      <Package size={24} color="#2F6BFF" />
                      <Text className="text-xl font-semibold text-gray-900 block">{item.material}</Text>
                    </View>
                    <View className="flex items-center gap-6">
                      <View className="text-center">
                        <Text className="text-2xl font-bold text-blue-600 block">{item.total_quantity}</Text>
                        <Text className="text-xs text-gray-500 block">总数量</Text>
                      </View>
                      <View className="text-center">
                        <Text className="text-lg font-semibold text-gray-900 block">{(item.total_weight || 0).toFixed(1)}kg</Text>
                        <Text className="text-xs text-gray-500 block">总重量</Text>
                      </View>
                      <View className="text-center">
                        <Text className="text-lg font-semibold text-gray-900 block">¥{(item.total_amount || 0).toLocaleString()}</Text>
                        <Text className="text-xs text-gray-500 block">总价值</Text>
                      </View>
                    </View>
                  </View>
                </View>

                {/* 详细记录 */}
                <View className="divide-y divide-gray-100">
                  {item.records.map((record) => (
                    <View key={record.id} className="px-6 py-4 hover:bg-gray-50">
                      <View className="flex items-start justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-3 mb-2">
                            <Text className="text-base font-medium text-gray-900 block">
                              {record.material_size} {record.color}
                            </Text>
                            <Text className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded">
                              已入库
                            </Text>
                          </View>
                          <View className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-600">
                            <Text>供应商: {record.supplier_name || '未知'}</Text>
                            <Text>采购单号: {record.purchase_orders?.po_no || '-'}</Text>
                            <Text>入库时间: {record.receipt_time ? new Date(record.receipt_time).toLocaleDateString() : '-'}</Text>
                            <Text>操作人: {record.receipt_by || '-'}</Text>
                          </View>
                        </View>
                        <View className="text-right ml-6">
                          <Text className="text-xl font-semibold text-gray-900 block">
                            {record.quantity} {record.unit}
                          </Text>
                          <Text className="text-sm text-gray-600 block">
                            ¥{(record.amount || 0).toLocaleString()}
                          </Text>
                          <Text className="text-xs text-gray-400 block">
                            {(record.weight_kg || 0).toFixed(1)}kg
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}
