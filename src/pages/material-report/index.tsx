import { useState, useEffect } from 'react'
import { View, Text, Picker } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, ChevronDown, Download, TrendingDown, TriangleAlert, Box, Layers, Truck, Archive } from 'lucide-react-taro'
import { Network } from '@/network'
import './index.scss'

interface MaterialStats {
  rawMaterial: {
    stock: number
    consumption: number
    consumptionRate: number
  }
  semiFinished: {
    inStock: number
    outStock: number
    inProgress: number
  }
  finished: {
    completed: number
    shipped: number
    pending: number
  }
  supplies: {
    usage: number
    cost: number
  }
  stagnant: number
}

export default function MaterialReportPage() {
  const router = useRouter()
  const { date } = router.params
  const [selectedDate, setSelectedDate] = useState(date || new Date().toISOString().split('T')[0])
  const [selectedCategory, setSelectedCategory] = useState('')
  const [stats, setStats] = useState<MaterialStats | null>(null)
  const [loading, setLoading] = useState(true)

  const categoryOptions = ['全部类型', '原材料', '半成品', '成品', '辅料耗材']

  useEffect(() => {
    fetchMaterialData()
  }, [selectedDate, selectedCategory])

  const fetchMaterialData = async () => {
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/material',
        method: 'POST',
        data: { date: selectedDate, category: selectedCategory }
      })
      console.log('物料报表响应:', res.data)
      if (res.data) {
        const data = res.data as any
        setStats(data.stats || {
          rawMaterial: { stock: 0, consumption: 0, consumptionRate: 0 },
          semiFinished: { inStock: 0, outStock: 0, inProgress: 0 },
          finished: { completed: 0, shipped: 0, pending: 0 },
          supplies: { usage: 0, cost: 0 },
          stagnant: 0
        })
      }
    } catch (error) {
      console.error('获取物料报表失败:', error)
      setStats({
        rawMaterial: { stock: 0, consumption: 0, consumptionRate: 0 },
        semiFinished: { inStock: 0, outStock: 0, inProgress: 0 },
        finished: { completed: 0, shipped: 0, pending: 0 },
        supplies: { usage: 0, cost: 0 },
        stagnant: 0
      })
    }
    setLoading(false)
  }

  const formatDateDisplay = (dateStr: string) => {
    const d = new Date(dateStr)
    return `${d.getMonth() + 1}月${d.getDate()}日`
  }

  // 生成最近30天的日期列表
  const getDateList = () => {
    const dates: string[] = []
    for (let i = 0; i < 30; i++) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      dates.push(d.toISOString().split('T')[0])
    }
    return dates
  }

  const dateList = getDateList()

  const handleDateChange = (e) => {
    setSelectedDate(dateList[e.detail.value])
  }

  const handleCategoryChange = (e) => {
    const cat = categoryOptions[e.detail.value]
    setSelectedCategory(cat === '全部类型' ? '' : cat)
  }

  const handleExport = async () => {
    if (!stats || Object.keys(stats).length === 0) {
      Taro.showToast({ title: '暂无数据可导出', icon: 'none' })
      return
    }
    
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB
    
    if (isH5) {
      // H5端直接使用window.open下载
      window.open(`${PROJECT_DOMAIN}/api/reports/export/material?date=${selectedDate}&category=${selectedCategory}`, '_blank')
      return
    }
    
    Taro.showLoading({ title: '导出中...' })
    try {
      const params = new URLSearchParams({ date: selectedDate, category: selectedCategory })
      const result = await Network.downloadFile({
        url: `/api/reports/export/material?${params.toString()}`
      })
      
      if (result.statusCode === 200) {
        await Taro.openDocument({
          filePath: result.filePath,
          fileType: 'xlsx',
          showMenu: true
        })
        Taro.showToast({ title: '导出成功', icon: 'success' })
      } else {
        throw new Error('下载失败')
      }
      Taro.hideLoading()
    } catch (error) {
      Taro.hideLoading()
      Taro.showToast({ title: '导出失败', icon: 'error' })
    }
  }

  return (
    <View className="min-h-screen bg-background">
      {/* 顶部导航 */}
      <View className="sticky top-0 z-50 bg-card border-b border-border px-4 py-3">
        <View className="flex items-center justify-between">
          <Text className="block text-lg font-semibold text-foreground">物料进销存报表</Text>
          <View className="flex items-center gap-2">
            <View className="p-2 rounded-lg bg-muted" onClick={handleExport}>
              <Download size={18} color="#637089" />
            </View>
          </View>
        </View>
      </View>

      {/* 筛选器 */}
      <View className="px-4 py-4">
        <View className="flex gap-3 mb-4">
          {/* 日期选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">选择日期</Text>
            <Picker mode="selector" range={dateList.map(d => formatDateDisplay(d))} onChange={handleDateChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{formatDateDisplay(selectedDate)}</Text>
                <CalendarDays size={14} color="#637089" />
              </View>
            </Picker>
          </View>
          
          {/* 类型选择 */}
          <View className="flex-1">
            <Text className="block text-xs text-muted-foreground mb-2">物料类型</Text>
            <Picker mode="selector" range={categoryOptions} onChange={handleCategoryChange}>
              <View className="flex items-center justify-between bg-muted rounded-xl px-3 py-2">
                <Text className="block text-sm text-foreground">{selectedCategory || '全部类型'}</Text>
                <ChevronDown size={14} color="#637089" />
              </View>
            </Picker>
          </View>
        </View>

        {/* 加载状态 */}
        {loading && (
          <View className="flex items-center justify-center py-8">
            <Text className="block text-muted-foreground">加载中...</Text>
          </View>
        )}

        {/* 原材料统计 */}
        {!loading && stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <Box size={16} color="#2F6BFF" />
                <Text className="block text-base font-semibold text-foreground">原材料</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">剩余库存</Text>
                <Text className="block text-sm font-semibold text-foreground">{stats.rawMaterial.stock} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">损耗量</Text>
                <View className="flex items-center gap-1">
                  <TrendingDown size={14} color="#DC2626" />
                  <Text className="block text-sm font-semibold text-destructive">{stats.rawMaterial.consumption} 件</Text>
                </View>
              </View>
              <View className="flex items-center justify-between py-2">
                <Text className="block text-sm text-muted-foreground">损耗率</Text>
                <Text className="block text-sm font-semibold text-warning">{stats.rawMaterial.consumptionRate}%</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 半成品统计 */}
        {!loading && stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <Layers size={16} color="#16A37B" />
                <Text className="block text-base font-semibold text-foreground">半成品</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">入库</Text>
                <Text className="block text-sm font-semibold text-success">{stats.semiFinished.inStock} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">转出</Text>
                <Text className="block text-sm font-semibold text-foreground">{stats.semiFinished.outStock} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2">
                <Text className="block text-sm text-muted-foreground">在制数量</Text>
                <Text className="block text-sm font-semibold text-primary">{stats.semiFinished.inProgress} 件</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 成品统计 */}
        {!loading && stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <Truck size={16} color="#F59E0B" />
                <Text className="block text-base font-semibold text-foreground">成品</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">完工入库</Text>
                <Text className="block text-sm font-semibold text-success">{stats.finished.completed} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">出库</Text>
                <Text className="block text-sm font-semibold text-foreground">{stats.finished.shipped} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2">
                <Text className="block text-sm text-muted-foreground">待发货库存</Text>
                <Text className="block text-sm font-semibold text-warning">{stats.finished.pending} 件</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 辅料/耗材统计 */}
        {!loading && stats && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-3">
                <Archive size={16} color="#8B5CF6" />
                <Text className="block text-base font-semibold text-foreground">辅料/耗材</Text>
              </View>
              <View className="flex items-center justify-between py-2 border-b border-border">
                <Text className="block text-sm text-muted-foreground">领用数量</Text>
                <Text className="block text-sm font-semibold text-foreground">{stats.supplies.usage} 件</Text>
              </View>
              <View className="flex items-center justify-between py-2">
                <Text className="block text-sm text-muted-foreground">消耗金额</Text>
                <Text className="block text-sm font-semibold text-foreground">¥{(stats.supplies.cost || 0).toFixed(2)}</Text>
              </View>
            </CardContent>
          </Card>
        )}

        {/* 呆滞物料 */}
        {!loading && stats && stats.stagnant > 0 && (
          <Card className="mb-4 border-warning border-opacity-20">
            <CardContent className="p-4">
              <View className="flex items-center gap-2 mb-2">
                <TriangleAlert size={16} color="#F59E0B" />
                <Text className="block text-base font-semibold text-foreground">呆滞物料预警</Text>
              </View>
              <View className="flex items-center justify-between py-2">
                <Text className="block text-sm text-muted-foreground">呆滞物料数量</Text>
                <Badge className="bg-warning bg-opacity-15 text-warning">{stats.stagnant} 项</Badge>
              </View>
            </CardContent>
          </Card>
        )}
      </View>
    </View>
  )
}
