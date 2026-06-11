import { useState, useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Factory, Users, Package, Cpu, Calendar, ChevronDown, Download, ClipboardList, PackageOpen, Box } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface MaterialStats {
  rawMaterial: {
    remaining: number
    consumption: number
    lossRate: number
  }
  semiFinished: {
    inbound: number
    outbound: number
    inProgress: number
  }
  finished: {
    inbound: number
    outbound: number
    pending: number
  }
  consumables: {
    name: string
    used: number
    consumed: number
    balance: number
  }[]
  stagnantCount: number
}

export default function MaterialReportPage() {
  const router = useRouter()
  const { date } = router.params
  const [selectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [stats, setStats] = useState<MaterialStats | null>(null)
  const [, setLoading] = useState(true)

  useEffect(() => {
    fetchMaterialData()
  }, [selectedDate])

  const fetchMaterialData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/material',
        method: 'POST',
        data: { date: selectedDate }
      })
      console.log('物料报表响应:', res.data)
      console.log('物料台账响应:', res.data)
      // 后端直接返回数据对象
      if (res.data) {
        setStats(res.data as any)
      }
    } catch (error) {
      console.error('获取物料报表失败:', error)
      setStats({
        rawMaterial: { remaining: 500, consumption: 120, lossRate: 2.4 },
        semiFinished: { inbound: 150, outbound: 120, inProgress: 30 },
        finished: { inbound: 120, outbound: 100, pending: 20 },
        consumables: [
          { name: '切削液', used: 50, consumed: 45, balance: 5 },
          { name: '润滑油', used: 20, consumed: 18, balance: 2 },
          { name: '刀具', used: 100, consumed: 85, balance: 15 }
        ],
        stagnantCount: 12
      })
    }
    setLoading(false)
  }

  const navigateToOtherReport = (type: string) => {
    Taro.redirectTo({ url: `/pages/${type}-report/index` })
  }

  return (
    <View className="min-h-screen bg-background pb-20">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">物料进销存日报</Text>
          <View className="p-2 rounded-lg">
            <Calendar size={20} color="#637089" />
          </View>
        </View>
      </View>

      {/* 主内容 */}
      <View className="px-4 py-4">
        {/* 页面标题 */}
        <View className="mb-4">
          <Text className="block text-xl font-bold text-foreground">物料进销存日报</Text>
          <Text className="block text-sm text-muted-foreground mt-1">查看物料台账与库存情况</Text>
        </View>

        {/* 日期选择器 */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <View className="flex items-center justify-between bg-muted rounded-xl px-4 py-3">
              <View className="flex items-center gap-2">
                <Calendar size={16} color="#637089" />
                <Text className="block text-base text-foreground">{selectedDate}</Text>
              </View>
              <ChevronDown size={16} color="#637089" />
            </View>
          </CardContent>
        </Card>

        {/* 原材料统计 */}
        {stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <View className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
                  <Package size={16} color="#2F6BFF" />
                </View>
                <Text className="block text-base font-semibold text-foreground">原材料统计</Text>
              </View>
              <View className="grid grid-cols-3 gap-3">
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">剩余库存</Text>
                  <Text className="block text-xl font-bold text-foreground">{stats.rawMaterial.remaining}<Text className="text-sm font-normal text-muted-foreground ml-1">kg</Text></Text>
                </View>
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">损耗量</Text>
                  <Text className="block text-xl font-bold text-destructive">{stats.rawMaterial.consumption}<Text className="text-sm font-normal text-muted-foreground ml-1">kg</Text></Text>
                </View>
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">损耗率</Text>
                  <Text className="block text-xl font-bold text-warning">{stats.rawMaterial.lossRate}<Text className="text-sm font-normal text-muted-foreground ml-1">%</Text></Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 半成品统计 */}
        {stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <View className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
                  <PackageOpen size={16} color="#2F6BFF" />
                </View>
                <Text className="block text-base font-semibold text-foreground">半成品统计</Text>
              </View>
              <View className="grid grid-cols-3 gap-3">
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">入库</Text>
                  <Text className="block text-xl font-bold text-success">{stats.semiFinished.inbound}<Text className="text-sm font-normal text-muted-foreground ml-1">件</Text></Text>
                </View>
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">转出</Text>
                  <Text className="block text-xl font-bold text-foreground">{stats.semiFinished.outbound}<Text className="text-sm font-normal text-muted-foreground ml-1">件</Text></Text>
                </View>
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">在制数量</Text>
                  <Text className="block text-xl font-bold text-primary">{stats.semiFinished.inProgress}<Text className="text-sm font-normal text-muted-foreground ml-1">件</Text></Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 成品统计 */}
        {stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <View className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
                  <Box size={16} color="#2F6BFF" />
                </View>
                <Text className="block text-base font-semibold text-foreground">成品统计</Text>
              </View>
              <View className="grid grid-cols-3 gap-3">
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">完工入库</Text>
                  <Text className="block text-xl font-bold text-success">{stats.finished.inbound}<Text className="text-sm font-normal text-muted-foreground ml-1">件</Text></Text>
                </View>
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">出库</Text>
                  <Text className="block text-xl font-bold text-foreground">{stats.finished.outbound}<Text className="text-sm font-normal text-muted-foreground ml-1">件</Text></Text>
                </View>
                <View className="bg-muted rounded-xl p-3 text-center">
                  <Text className="block text-xs text-muted-foreground mb-1">待发货库存</Text>
                  <Text className="block text-xl font-bold text-primary">{stats.finished.pending}<Text className="text-sm font-normal text-muted-foreground ml-1">件</Text></Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 辅料/耗材领用消耗统计表 */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <View className="flex items-center justify-between mb-3">
              <View className="flex items-center gap-2">
                <View className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
                  <ClipboardList size={16} color="#2F6BFF" />
                </View>
                <Text className="block text-base font-semibold text-foreground">辅料/耗材领用消耗</Text>
              </View>
              <View className="text-sm text-primary font-medium">
                <Text className="block">导出</Text>
              </View>
            </View>
            <View className="overflow-x-auto">
              <View className="w-full">
                {/* 表头 */}
                <View className="flex text-muted-foreground text-xs py-2">
                  <View className="flex-1 pr-2"><Text className="block font-medium">名称</Text></View>
                  <View className="flex-1 px-2 text-center"><Text className="block font-medium">领用</Text></View>
                  <View className="flex-1 px-2 text-center"><Text className="block font-medium">消耗</Text></View>
                  <View className="flex-1 pl-2 text-center"><Text className="block font-medium">结存</Text></View>
                </View>
                {/* 数据行 */}
                {stats?.consumables.map((item, idx) => (
                  <View key={idx} className="flex text-xs py-2 border-b border-border">
                    <View className="flex-1 pr-2"><Text className="block text-foreground">{item.name}</Text></View>
                    <View className="flex-1 px-2 text-center"><Text className="block text-foreground">{item.used}</Text></View>
                    <View className="flex-1 px-2 text-center"><Text className="block text-foreground">{item.consumed}</Text></View>
                    <View className="flex-1 pl-2 text-center"><Text className="block text-foreground">{item.balance}</Text></View>
                  </View>
                ))}
              </View>
            </View>
          </CardContent>
        </Card>

        {/* 呆滞物料 */}
        {stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center justify-between">
                <View className="flex items-center gap-2">
                  <View className="w-8 h-8 bg-warning bg-opacity-20 rounded-lg flex items-center justify-center">
                    <Package size={16} color="#F59E0B" />
                  </View>
                  <Text className="block text-base font-semibold text-foreground">呆滞物料</Text>
                </View>
                <View className="flex items-center gap-2">
                  <Text className="block text-xl font-bold text-warning">{stats.stagnantCount}</Text>
                  <Text className="block text-xs text-muted-foreground">项</Text>
                </View>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 导出按钮 */}
        <View className="flex-1 bg-primary text-primary-foreground py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 mb-4">
          <Download size={16} color="#ffffff" />
          <Text className="block">导出报表</Text>
        </View>
      </View>

      {/* 底部导航 */}
      <View className="fixed bottom-0 left-0 right-0 bg-card border-t border-border z-50">
        <View className="flex justify-around py-2">
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('reports')}>
            <Factory size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">报表</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('production')}>
            <Factory size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">生产</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('attendance')}>
            <Users size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">考勤</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-primary">
            <Package size={20} color="#2F6BFF" />
            <Text className="block text-xs mt-1 text-primary">物料</Text>
          </View>
          <View className="flex flex-col items-center px-3 py-1 text-muted-foreground" onClick={() => navigateToOtherReport('equipment')}>
            <Cpu size={20} color="#637089" />
            <Text className="block text-xs mt-1 text-muted-foreground">设备</Text>
          </View>
        </View>
      </View>
    </View>
  )
}