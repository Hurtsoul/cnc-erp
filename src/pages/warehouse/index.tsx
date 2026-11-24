import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { Package, DollarSign, Weight, Box } from 'lucide-react-taro'
import { Network } from '@/network'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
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
  const [selectedMaterial, setSelectedMaterial] = useState<string | null>(null)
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
      {/* 顶部统计区 */}
      <View className="bg-white px-4 py-4 border-b border-gray-200">
        <View className="mb-4">
          <Text className="text-xl font-bold text-gray-900 block">仓库管理</Text>
          <Text className="text-xs text-gray-500 block mt-1">实时库存台账</Text>
        </View>

        {/* 统计卡片 */}
        <View className="grid grid-cols-2 gap-3">
          <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white border-0">
            <CardContent className="p-3">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-xs opacity-90 block">材料种类</Text>
                  <Text className="text-2xl font-bold block mt-1">{stats.totalMaterials}</Text>
                  <Text className="text-xs opacity-75 block">种</Text>
                </View>
                <Package size={32} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-green-500 to-green-600 text-white border-0">
            <CardContent className="p-3">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-xs opacity-90 block">总库存量</Text>
                  <Text className="text-2xl font-bold block mt-1">{stats.totalQuantity}</Text>
                  <Text className="text-xs opacity-75 block">件</Text>
                </View>
                <Box size={32} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-purple-500 to-purple-600 text-white border-0">
            <CardContent className="p-3">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-xs opacity-90 block">总重量</Text>
                  <Text className="text-2xl font-bold block mt-1">{(stats.totalWeight || 0).toFixed(0)}</Text>
                  <Text className="text-xs opacity-75 block">千克</Text>
                </View>
                <Weight size={32} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-orange-500 to-orange-600 text-white border-0">
            <CardContent className="p-3">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-xs opacity-90 block">总价值</Text>
                  <Text className="text-2xl font-bold block mt-1">¥{(stats.totalAmount || 0).toLocaleString()}</Text>
                  <Text className="text-xs opacity-75 block">元</Text>
                </View>
                <DollarSign size={32} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>
        </View>
      </View>

      {/* 主内容区 */}
      <ScrollView scrollY className="h-[calc(100vh-240px)] px-4 py-4">
        <View className="space-y-3">
          {inventory.map((item, index) => (
            <Card key={index} className="overflow-hidden">
              <View 
                className="px-4 py-3 bg-gray-50 border-b border-gray-200"
                onClick={() => setSelectedMaterial(
                  selectedMaterial === item.material ? null : item.material
                )}
              >
                <View className="flex items-center justify-between mb-2">
                  <View className="flex items-center gap-2">
                    <Package size={20} color="#2F6BFF" />
                    <Text className="text-base font-semibold text-gray-900 block">{item.material}</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <Badge variant="secondary">{item.records?.length || 0} 条记录</Badge>
                  </View>
                </View>
                <View className="flex items-center gap-4 text-xs text-gray-600">
                  <Text className="block">数量: <Text className="font-semibold text-blue-600">{item.total_quantity}</Text></Text>
                  <Text className="block">重量: <Text className="font-semibold">{(item.total_weight || 0).toFixed(1)}kg</Text></Text>
                  <Text className="block">价值: <Text className="font-semibold text-orange-600">¥{(item.total_amount || 0).toLocaleString()}</Text></Text>
                </View>
              </View>

              {selectedMaterial === item.material && (
                <View className="divide-y divide-gray-100">
                  {item.records?.map((record) => (
                    <View key={record.id} className="px-4 py-3 bg-white">
                      <View className="flex items-start justify-between mb-2">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-1">
                            <Text className="text-sm font-medium text-gray-900 block">
                              {record.material_size}
                            </Text>
                            <Badge variant="outline" className="text-xs">{record.color}</Badge>
                            {record.receipt_status && (
                              <Badge className="bg-green-100 text-green-700 border-green-300 text-xs">已入库</Badge>
                            )}
                          </View>
                          <View className="space-y-1 text-xs text-gray-500">
                            <Text className="block">供应商: {record.supplier_name || '未知'}</Text>
                            <Text className="block">采购单: {record.purchase_orders?.po_no || '-'}</Text>
                            <Text className="block">
                              入库: {record.receipt_time ? new Date(record.receipt_time).toLocaleDateString('zh-CN') : '-'} | 操作人: {record.receipt_by || '-'}
                            </Text>
                          </View>
                        </View>
                        <View className="text-right ml-3">
                          <Text className="text-lg font-bold text-gray-900 block">
                            {record.quantity}
                          </Text>
                          <Text className="text-xs text-gray-500 block">{record.unit}</Text>
                          <Text className="text-sm font-semibold text-orange-600 block mt-1">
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
              )}
            </Card>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
