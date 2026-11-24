import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { Search, Package, DollarSign, Weight, Box } from 'lucide-react-taro'
import { Network } from '@/network'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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

export function WebWarehouseContent() {
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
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

  const selectedInventory = selectedMaterial 
    ? inventory.find(item => item.material === selectedMaterial)
    : null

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
      <View className="bg-white border-b border-gray-200 px-6 py-6">
        <View className="mb-6">
          <Text className="text-2xl font-bold text-gray-900 block">仓库管理</Text>
          <Text className="text-sm text-gray-500 block mt-1">实时库存台账管理</Text>
        </View>

        {/* 统计卡片 */}
        <View className="grid grid-cols-4 gap-4">
          <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white border-0">
            <CardContent className="p-4">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-sm opacity-90 block">材料种类</Text>
                  <Text className="text-3xl font-bold block mt-2">{stats.totalMaterials}</Text>
                  <Text className="text-xs opacity-75 block mt-1">种</Text>
                </View>
                <Package size={40} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-green-500 to-green-600 text-white border-0">
            <CardContent className="p-4">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-sm opacity-90 block">总库存量</Text>
                  <Text className="text-3xl font-bold block mt-2">{stats.totalQuantity}</Text>
                  <Text className="text-xs opacity-75 block mt-1">件</Text>
                </View>
                <Box size={40} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-purple-500 to-purple-600 text-white border-0">
            <CardContent className="p-4">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-sm opacity-90 block">总重量</Text>
                  <Text className="text-3xl font-bold block mt-2">{(stats.totalWeight || 0).toFixed(0)}</Text>
                  <Text className="text-xs opacity-75 block mt-1">千克</Text>
                </View>
                <Weight size={40} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>

          <Card className="bg-gradient-to-br from-orange-500 to-orange-600 text-white border-0">
            <CardContent className="p-4">
              <View className="flex items-center justify-between">
                <View>
                  <Text className="text-sm opacity-90 block">总价值</Text>
                  <Text className="text-3xl font-bold block mt-2">¥{(stats.totalAmount || 0).toLocaleString()}</Text>
                  <Text className="text-xs opacity-75 block mt-1">元</Text>
                </View>
                <DollarSign size={40} color="#FFFFFF" className="opacity-50" />
              </View>
            </CardContent>
          </Card>
        </View>
      </View>

      {/* 主内容区 */}
      <View className="px-6 py-6">
        <View className="grid grid-cols-3 gap-6">
          {/* 左侧：材料列表 */}
          <View className="col-span-1">
            <Card>
              <CardHeader className="pb-3">
                <View className="flex items-center justify-between">
                  <CardTitle className="text-base">材料清单</CardTitle>
                  <Badge variant="secondary">{filteredInventory.length} 种</Badge>
                </View>
                <View className="flex items-center gap-2 mt-3">
                  <Search size={16} color="#637089" />
                  <Input
                    placeholder="搜索材料..."
                    value={searchKeyword}
                    onInput={(e) => setSearchKeyword(e.detail.value)}
                    className="flex-1"
                  />
                </View>
              </CardHeader>
              <CardContent className="p-0">
                <ScrollView scrollY className="h-[500px]">
                  <View className="divide-y divide-gray-100">
                    {filteredInventory.map((item, index) => (
                      <View 
                        key={index} 
                        className={`px-4 py-3 cursor-pointer hover:bg-gray-50 ${
                          selectedMaterial === item.material ? 'bg-blue-50 border-l-4 border-blue-500' : ''
                        }`}
                        onClick={() => setSelectedMaterial(item.material)}
                      >
                        <View className="flex items-center justify-between mb-2">
                          <Text className="text-sm font-medium text-gray-900 block">{item.material}</Text>
                          <Text className="text-lg font-bold text-blue-600 block">{item.total_quantity}</Text>
                        </View>
                        <View className="flex items-center gap-3 text-xs text-gray-500">
                          <Text>{(item.total_weight || 0).toFixed(0)}kg</Text>
                          <Text>¥{(item.total_amount || 0).toLocaleString()}</Text>
                          <Text>{item.records?.length || 0} 条记录</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </ScrollView>
              </CardContent>
            </Card>
          </View>

          {/* 右侧：详情 */}
          <View className="col-span-2">
            {selectedInventory ? (
              <Card>
                <CardHeader>
                  <View className="flex items-center justify-between">
                    <View>
                      <CardTitle className="text-lg">{selectedInventory.material}</CardTitle>
                      <Text className="text-sm text-gray-500 block mt-1">
                        共 {selectedInventory.records?.length || 0} 条入库记录
                      </Text>
                    </View>
                    <View className="flex items-center gap-4">
                      <View className="text-right">
                        <Text className="text-xs text-gray-500 block">总数量</Text>
                        <Text className="text-xl font-bold text-blue-600 block">{selectedInventory.total_quantity}</Text>
                      </View>
                      <View className="text-right">
                        <Text className="text-xs text-gray-500 block">总重量</Text>
                        <Text className="text-xl font-bold text-gray-900 block">{(selectedInventory.total_weight || 0).toFixed(1)}kg</Text>
                      </View>
                      <View className="text-right">
                        <Text className="text-xs text-gray-500 block">总价值</Text>
                        <Text className="text-xl font-bold text-orange-600 block">¥{(selectedInventory.total_amount || 0).toLocaleString()}</Text>
                      </View>
                    </View>
                  </View>
                </CardHeader>
                <CardContent className="p-0">
                  <ScrollView scrollY className="h-[450px]">
                    <View className="divide-y divide-gray-100">
                      {selectedInventory.records?.map((record) => (
                        <View key={record.id} className="px-6 py-4 hover:bg-gray-50">
                          <View className="flex items-start justify-between mb-3">
                            <View className="flex-1">
                              <View className="flex items-center gap-2 mb-2">
                                <Text className="text-base font-semibold text-gray-900 block">
                                  {record.material_size}
                                </Text>
                                <Badge variant="outline">{record.color}</Badge>
                                {record.receipt_status && (
                                  <Badge className="bg-green-100 text-green-700 border-green-300">已入库</Badge>
                                )}
                              </View>
                              <View className="grid grid-cols-2 gap-2 text-sm text-gray-600">
                                <Text className="block">供应商: {record.supplier_name || '未知'}</Text>
                                <Text className="block">采购单: {record.purchase_orders?.po_no || '-'}</Text>
                                <Text className="block">入库时间: {record.receipt_time ? new Date(record.receipt_time).toLocaleDateString('zh-CN') : '-'}</Text>
                                <Text className="block">操作人: {record.receipt_by || '-'}</Text>
                              </View>
                            </View>
                            <View className="text-right ml-4">
                              <Text className="text-2xl font-bold text-gray-900 block">
                                {record.quantity}
                              </Text>
                              <Text className="text-xs text-gray-500 block">{record.unit}</Text>
                              <Text className="text-sm font-semibold text-orange-600 block mt-2">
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
                  </ScrollView>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="p-12">
                  <View className="flex flex-col items-center justify-center">
                    <Package size={64} color="#D1D5DB" className="mb-4" />
                    <Text className="text-gray-500 text-center block">
                      请从左侧选择一种材料查看详情
                    </Text>
                  </View>
                </CardContent>
              </Card>
            )}
          </View>
        </View>
      </View>
    </View>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebWarehousePage() {
  return (
    <WebLayout>
      <WebWarehouseContent />
    </WebLayout>
  )
}
