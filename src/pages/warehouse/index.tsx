import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { TrendingDown, Warehouse, ShoppingCart } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.css'

interface InventoryItem {
  material: string
  material_size: string
  color: string
  total_quantity: number
  unit: string
  total_amount: number
  total_weight_kg: number
  stocked_quantity: number
  pending_quantity: number
}

export default function WarehousePage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState({
    totalMaterials: 0,
    totalQuantity: 0,
    totalAmount: 0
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
        const totalQuantity = data.reduce((sum, item) => sum + (item.stocked_quantity || 0), 0)
        const totalAmount = data.reduce((sum, item) => sum + (item.total_amount || 0), 0)
        
        setStats({
          totalMaterials,
          totalQuantity,
          totalAmount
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
        <View className="grid grid-cols-3 gap-4 mt-6">
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">材料种类</Text>
            <Text className="text-2xl font-bold block mt-1">{stats.totalMaterials}</Text>
          </View>
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">总库存量</Text>
            <Text className="text-2xl font-bold block mt-1">{stats.totalQuantity}</Text>
          </View>
          <View className="bg-white bg-opacity-20 rounded-lg p-3">
            <Text className="text-xs opacity-90 block">总价值</Text>
            <Text className="text-2xl font-bold block mt-1">¥{stats.totalAmount.toLocaleString()}</Text>
          </View>
        </View>
      </View>

      {/* 库存列表 */}
      <ScrollView scrollY className="h-[calc(100vh-280px)] px-4 py-4">
        {inventory.length === 0 ? (
          <View className="bg-white rounded-lg p-12 text-center">
            <ShoppingCart size={48} color="#9CA3AF" className="mx-auto mb-2" />
            <Text className="text-gray-500 block">暂无库存</Text>
          </View>
        ) : (
          <View className="space-y-3">
            {inventory.map((item, index) => (
              <View key={index} className="bg-white rounded-lg p-4 shadow-sm">
                <View className="flex items-start justify-between mb-3">
                  <View className="flex-1">
                    <Text className="text-lg font-semibold text-gray-900 block">{item.material}</Text>
                    <Text className="text-sm text-gray-600 block mt-1">{item.material_size}</Text>
                    <Text className="text-sm text-gray-600 block">{item.color}</Text>
                  </View>
                  <View className="text-right">
                    <Text className="text-2xl font-bold text-blue-600 block">{item.stocked_quantity}</Text>
                    <Text className="text-xs text-gray-500 block">{item.unit}</Text>
                  </View>
                </View>
                <View className="flex items-center justify-between pt-3 border-t border-gray-100">
                  <View className="flex items-center gap-4">
                    <View>
                      <Text className="text-xs text-gray-500 block">价值</Text>
                      <Text className="text-sm font-semibold text-gray-900 block">¥{item.total_amount.toLocaleString()}</Text>
                    </View>
                    <View>
                      <Text className="text-xs text-gray-500 block">重量</Text>
                      <Text className="text-sm font-semibold text-gray-900 block">{item.total_weight_kg.toFixed(1)}kg</Text>
                    </View>
                  </View>
                  {item.pending_quantity > 0 && (
                    <View className="flex items-center gap-1 px-2 py-1 bg-orange-50 text-orange-600 rounded-full text-xs">
                      <TrendingDown size={12} color="#EA580C" />
                      <Text>{item.pending_quantity}待入库</Text>
                    </View>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}
