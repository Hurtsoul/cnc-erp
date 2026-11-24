import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { Warehouse, ShoppingCart, Package } from 'lucide-react-taro'
import { Network } from '@/network'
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

export default function WarehousePage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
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

  if (loading) {
    return (
      <View className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Text className="text-gray-500">加载中...</Text>
      </View>
    )
  }

  return (
    <View className="min-h-screen bg-gray-50">
      {/* 统计卡片 */}
      <View className="bg-gradient-to-br from-blue-500 to-blue-600 px-6 py-8 text-white">
        <View className="flex items-center justify-between mb-4">
          <View>
            <Text className="text-2xl font-bold block">仓库管理</Text>
            <Text className="text-sm opacity-90 block mt-1">库存台账</Text>
          </View>
          <Warehouse size={48} color="#FFFFFF" className="opacity-50" />
        </View>
        <View className="grid grid-cols-4 gap-3 mt-6">
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">材料种类</Text>
            <Text className="text-xl font-bold block mt-1">{stats.totalMaterials}</Text>
          </View>
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">总库存量</Text>
            <Text className="text-xl font-bold block mt-1">{stats.totalQuantity}</Text>
          </View>
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">总重量</Text>
            <Text className="text-xl font-bold block mt-1">{(stats.totalWeight || 0).toFixed(0)}kg</Text>
          </View>
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">总价值</Text>
            <Text className="text-xl font-bold block mt-1">¥{(stats.totalAmount || 0).toLocaleString()}</Text>
          </View>
        </View>
      </View>

      {/* 库存列表 */}
      <ScrollView scrollY className="h-[calc(100vh-320px)] px-4 py-4">
        {inventory.length === 0 ? (
          <View className="bg-white rounded-lg p-12 text-center">
            <ShoppingCart size={48} color="#9CA3AF" className="mx-auto mb-2" />
            <Text className="text-gray-500 block">暂无库存</Text>
          </View>
        ) : (
          <View className="space-y-4">
            {inventory.map((item, index) => (
              <View key={index} className="bg-white rounded-lg shadow-sm overflow-hidden">
                {/* 材料汇总信息 */}
                <View className="bg-gray-50 px-4 py-3 border-b border-gray-100">
                  <View className="flex items-center justify-between">
                    <View className="flex items-center gap-2">
                      <Package size={20} color="#2F6BFF" />
                      <Text className="text-lg font-semibold text-gray-900 block">{item.material}</Text>
                    </View>
                    <View className="text-right">
                      <Text className="text-xl font-bold text-blue-600 block">{item.total_quantity}</Text>
                      <Text className="text-xs text-gray-500 block">总数量</Text>
                    </View>
                  </View>
                  <View className="flex items-center gap-4 mt-2 text-sm text-gray-600">
                    <Text>总重量: {(item.total_weight || 0).toFixed(1)}kg</Text>
                    <Text>总价值: ¥{(item.total_amount || 0).toLocaleString()}</Text>
                  </View>
                </View>

                {/* 详细记录 */}
                <View className="divide-y divide-gray-100">
                  {item.records.map((record) => (
                    <View key={record.id} className="px-4 py-3">
                      <View className="flex items-start justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-1">
                            <Text className="text-sm font-medium text-gray-900 block">
                              {record.material_size} {record.color}
                            </Text>
                            <Text className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded">
                              已入库
                            </Text>
                          </View>
                          <Text className="text-xs text-gray-500 block">
                            供应商: {record.supplier_name || '未知'} | PO: {record.purchase_orders?.po_no || '-'}
                          </Text>
                          <Text className="text-xs text-gray-500 block">
                            入库时间: {record.receipt_time ? new Date(record.receipt_time).toLocaleDateString() : '-'} | 操作人: {record.receipt_by || '-'}
                          </Text>
                        </View>
                        <View className="text-right ml-4">
                          <Text className="text-lg font-semibold text-gray-900 block">
                            {record.quantity} {record.unit}
                          </Text>
                          <Text className="text-xs text-gray-500 block">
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
