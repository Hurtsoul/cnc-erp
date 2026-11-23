import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { Search, TrendingDown, Warehouse } from 'lucide-react-taro'
import { Network } from '@/network'
import { Input } from '@/components/ui/input'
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
        const totalQuantity = data.reduce((sum, item) => sum + (item.stocked_quantity || 0), 0)
        const totalAmount = data.reduce((sum, item) => sum + (item.total_amount || 0), 0)
        const totalWeight = data.reduce((sum, item) => sum + (item.total_weight_kg || 0), 0)
        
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
      item.material_size?.toLowerCase().includes(keyword) ||
      item.color?.toLowerCase().includes(keyword)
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
            <Text className="text-sm opacity-90 block">总价值</Text>
            <Text className="text-3xl font-bold block mt-2">¥{stats.totalAmount.toLocaleString()}</Text>
          </View>
          <View className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-lg p-4 text-white">
            <Text className="text-sm opacity-90 block">总重量</Text>
            <Text className="text-3xl font-bold block mt-2">{stats.totalWeight.toFixed(1)}kg</Text>
          </View>
        </View>

        {/* 搜索 */}
        <View className="relative">
          <Search size={16} color="#637089" className="absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg"
            placeholder="搜索材料、规格、颜色..."
            value={searchKeyword}
            onInput={(e) => setSearchKeyword(e.detail.value)}
          />
        </View>
      </View>

      {/* 库存列表 */}
      <ScrollView scrollY className="h-[calc(100vh-320px)] px-6 py-4">
        {filteredInventory.length === 0 ? (
          <View className="bg-white rounded-lg p-12 text-center">
            <Warehouse size={48} color="#9CA3AF" className="mx-auto mb-2" />
            <Text className="text-gray-500 block">暂无库存</Text>
          </View>
        ) : (
          <View className="bg-white rounded-lg overflow-hidden">
            <View className="bg-gray-50 px-4 py-3 grid grid-cols-7 gap-4 text-sm font-semibold text-gray-700 border-b border-gray-200">
              <Text>材料</Text>
              <Text>规格</Text>
              <Text>颜色</Text>
              <Text>库存数量</Text>
              <Text>单位</Text>
              <Text>总价值</Text>
              <Text>总重量</Text>
            </View>
            {filteredInventory.map((item, index) => (
              <View 
                key={index} 
                className="px-4 py-4 grid grid-cols-7 gap-4 text-sm border-b border-gray-100 hover:bg-gray-50"
              >
                <Text className="text-gray-900 font-medium">{item.material}</Text>
                <Text className="text-gray-600">{item.material_size}</Text>
                <Text className="text-gray-600">{item.color}</Text>
                <View className="flex items-center gap-2">
                  <Text className="text-gray-900 font-semibold">{item.stocked_quantity}</Text>
                  {item.pending_quantity > 0 && (
                    <View className="flex items-center gap-1 text-xs text-orange-600">
                      <TrendingDown size={12} color="#EA580C" />
                      <Text>{item.pending_quantity}待入库</Text>
                    </View>
                  )}
                </View>
                <Text className="text-gray-600">{item.unit}</Text>
                <Text className="text-gray-900 font-semibold">¥{item.total_amount.toLocaleString()}</Text>
                <Text className="text-gray-600">{item.total_weight_kg.toFixed(1)}kg</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}
