import { useState, useEffect, useCallback, useRef } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Search, X, History, PackageOpen } from 'lucide-react-taro'
import { Network } from '@/network'
import { withPageBoundary } from '@/components/common/with-page-boundary'

interface OrderLog {
  id: number
  order_id: number | null
  order_no: string | null
  action: string
  detail: string | null
  operator_id: number | null
  operator_name: string | null
  created_at: string
}

const ACTION_TABS = [
  { key: 'all', label: '全部' },
  { key: 'create', label: '创建' },
  { key: 'update', label: '编辑' },
  { key: 'status', label: '状态' },
  { key: 'delete', label: '删除' },
  { key: 'import', label: '导入' },
] as const

const ACTION_META: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; color: string }> = {
  create: { label: '创建', variant: 'default', color: '#1E40AF' },
  update: { label: '编辑', variant: 'secondary', color: '#B45309' },
  status: { label: '状态变更', variant: 'outline', color: '#047857' },
  delete: { label: '删除', variant: 'destructive', color: '#DC2626' },
  import: { label: '导入', variant: 'secondary', color: '#6D28D9' },
}

const PAGE_SIZE = 20

function formatTime(iso: string): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function OrderLogsPage() {
  const [logs, setLogs] = useState<OrderLog[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [total, setTotal] = useState(0)
  const [action, setAction] = useState<string>('all')
  const [keyword, setKeyword] = useState('')

  const pageRef = useRef(1)
  const reqSeq = useRef(0)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchLogs = useCallback(async (reset: boolean, actionFilter: string, kw: string) => {
    const seq = ++reqSeq.current
    if (reset) {
      setLoading(true)
      pageRef.current = 1
    } else {
      setLoadingMore(true)
    }
    try {
      const params: string[] = [`page=${pageRef.current}`, `pageSize=${PAGE_SIZE}`]
      if (actionFilter !== 'all') params.push(`action=${actionFilter}`)
      if (kw.trim()) params.push(`orderNo=${encodeURIComponent(kw.trim())}`)
      const res = await Network.request({
        url: `/api/orders/operation-logs?${params.join('&')}`,
      })
      // 防止旧请求覆盖新请求
      if (seq !== reqSeq.current) return
      const payload = res?.data?.data
      const list: OrderLog[] = Array.isArray(payload?.list) ? payload.list : []
      setLogs((prev) => (reset ? list : [...prev, ...list]))
      setTotal(Number(payload?.total) || 0)
      setHasMore(list.length >= PAGE_SIZE)
      setLoaded(true)
    } catch (e) {
      if (seq !== reqSeq.current) return
      Taro.showToast({ title: '加载失败', icon: 'none' })
      setLoaded(true)
    } finally {
      if (seq === reqSeq.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [])

  // 初次加载
  useEffect(() => {
    fetchLogs(true, 'all', '')
  }, [fetchLogs])

  const handleTabChange = (key: string) => {
    setAction(key)
    setHasMore(true)
    fetchLogs(true, key, keyword)
  }

  const handleSearch = (val: string) => {
    setKeyword(val)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setHasMore(true)
      fetchLogs(true, action, val)
    }, 300)
  }

  const doSearch = () => {
    setHasMore(true)
    fetchLogs(true, action, keyword)
  }

  const handleLoadMore = () => {
    if (loading || loadingMore || !hasMore) return
    pageRef.current += 1
    fetchLogs(false, action, keyword)
  }

  return (
    <View className="flex flex-col h-screen bg-background">
      {/* 搜索栏 */}
      <View className="flex-shrink-0 px-4 pt-3 pb-2 bg-background border-b border-border">
        <View className="flex items-center gap-2 px-3 py-2 bg-surface-container rounded-lg">
          <Search size={16} color="#9CA3AF" />
          <Input
            className="flex-1 text-sm bg-transparent"
            placeholder="按订单号搜索操作记录"
            value={keyword}
            confirmType="search"
            onInput={(e) => handleSearch(e.detail.value)}
            onConfirm={doSearch}
          />
          {keyword ? (
            <View onClick={() => { setKeyword(''); setHasMore(true); fetchLogs(true, action, '') }}>
              <X size={14} color="#9CA3AF" />
            </View>
          ) : null}
        </View>
      </View>

      {/* 类型筛选 */}
      <View className="flex-shrink-0 px-2 pt-2 pb-1 bg-background">
        <Tabs value={action} onValueChange={handleTabChange}>
          <TabsList className="flex w-full h-auto bg-transparent gap-1 flex-wrap">
            {ACTION_TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="flex-1 text-xs px-2 py-2 whitespace-nowrap">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </View>

      {/* 记录列表 */}
      <ScrollView
        scrollY
        className="flex-1"
        style={{ minHeight: 0 }}
        onScrollToLower={handleLoadMore}
        lowerThreshold={80}
      >
        <View className="px-3 py-2">
          {loading ? (
            <View className="flex flex-col gap-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-20 w-full rounded-xl" />
              ))}
            </View>
          ) : logs.length === 0 ? (
            <View className="flex flex-col items-center justify-center pt-24">
              <PackageOpen size={48} color="#D1D5DB" />
              <Text className="block text-sm text-muted-foreground mt-3">暂无操作记录</Text>
            </View>
          ) : (
            <>
              {logs.map((log) => {
                const meta = ACTION_META[log.action] || { label: log.action, variant: 'outline' as const, color: '#6B7280' }
                const isDelete = log.action === 'delete'
                return (
                  <Card key={log.id} className="mb-2">
                    <CardContent className="p-3">
                      <View className="flex items-center justify-between mb-2">
                        <View className="flex items-center gap-2 flex-1 pr-2">
                          <Badge variant={meta.variant} style={isDelete ? undefined : { color: meta.color, borderColor: `${meta.color}33`, backgroundColor: `${meta.color}14` }}>
                            {meta.label}
                          </Badge>
                          <Text className={`text-sm font-semibold ${isDelete ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                            {log.order_no || '（无订单号）'}
                          </Text>
                        </View>
                        {isDelete && (
                          <Badge variant="outline" style={{ color: '#DC2626', borderColor: '#DC262633', backgroundColor: '#DC262614' }}>
                            已删除
                          </Badge>
                        )}
                      </View>
                      {log.detail ? (
                        <Text className="block text-xs text-on-surface-variant leading-5 mb-2">{log.detail}</Text>
                      ) : null}
                      <View className="flex items-center justify-between">
                        <Text className="block text-xs text-muted-foreground">操作人：{log.operator_name || '未知'}</Text>
                        <Text className="block text-xs text-muted-foreground">{formatTime(log.created_at)}</Text>
                      </View>
                    </CardContent>
                  </Card>
                )
              })}

              <View className="py-4 flex items-center justify-center">
                {loadingMore ? (
                  <Text className="block text-xs text-muted-foreground">加载中...</Text>
                ) : hasMore ? (
                  <Text className="block text-xs text-muted-foreground">上拉加载更多</Text>
                ) : (
                  <Text className="block text-xs text-muted-foreground">共 {total} 条，已全部加载</Text>
                )}
              </View>
            </>
          )}
        </View>
      </ScrollView>

      {/* 底部说明 */}
      {loaded && !loading && logs.length > 0 && (
        <View className="flex-shrink-0 px-4 py-2 bg-surface-container border-t border-border flex items-center justify-center gap-2">
          <History size={12} color="#9CA3AF" />
          <Text className="block text-xs text-muted-foreground">操作记录独立留存，订单删除后仍可追溯</Text>
        </View>
      )}
    </View>
  )
}

export default withPageBoundary(OrderLogsPage, '操作记录页面渲染出错')
