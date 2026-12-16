import { useState } from 'react'
import { useDidShow } from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { TraceCard } from '@/web/trace-card'
import { Network } from '@/network'

/**
 * 物料跟踪页（第 3 步升级）
 * - 支持扫码枪扫入 / 手输 trace_code、订单号、PO号
 * - 展示全链路追踪卡（物料状态、工序进度、合格/不良/入库、操作留痕）
 */
export default function WebTrackingPage() {
  const [keyword, setKeyword] = useState('')
  const [recentOrders, setRecentOrders] = useState<Record<string, any>[]>([])

  useDidShow(() => {
    Network.request({ url: '/api/orders?limit=8' })
      .then((res) => {
        const raw = res.data?.data ?? []
        const rows: Record<string, any>[] = Array.isArray(raw) ? raw : raw?.list || raw?.orders || []
        setRecentOrders(rows)
      })
      .catch((err) => console.error('[物料跟踪] 最近订单加载失败:', err))
  })

  return (
    <WebLayout title="物料跟踪">
      <View style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <TraceCard keyword={keyword} autoSearch={Boolean(keyword)} />

        {recentOrders.length > 0 ? (
          <Card>
            <CardContent style={{ padding: '14px' }}>
              <Text style={{ display: 'block', fontSize: '12px', color: '#637089', marginBottom: '8px' }}>
                最近订单（点击直接查看追踪卡）
              </Text>
              <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '8px' }}>
                {recentOrders.map((order) => (
                  <Button
                    key={String(order.id || order.order_no)}
                    variant="outline"
                    onClick={() => setKeyword(String(order.order_no || ''))}
                    style={{ height: '30px' }}
                  >
                    <Text style={{ fontSize: '12px' }}>{order.order_no}</Text>
                  </Button>
                ))}
              </View>
            </CardContent>
          </Card>
        ) : null}
      </View>
    </WebLayout>
  )
}
