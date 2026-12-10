import { useEffect, useState } from 'react'
import { View, Text } from '@tarojs/components'
import { Network } from '@/network'
import { History, Loader } from 'lucide-react-taro'

export interface AuditLogItem {
  id: number
  entity_type: string
  entity_no?: string | null
  action: string
  summary?: string | null
  operator_name?: string | null
  operator_role?: string | null
  batch_id?: string | null
  created_at: string
}

interface AuditTimelineProps {
  entityType?: string
  entityNo?: string | null
  pageSize?: number
  emptyText?: string
}

const ACTION_COLOR: Record<string, string> = {
  create: '#16A37B',
  update: '#2F6BFF',
  delete: '#EF4444',
  claim: '#A855F7',
  release: '#637089',
  confirm: '#0EA5E9',
  reconcile: '#F59E0B',
  sync: '#0EA5E9',
  import: '#8B5CF6',
  export: '#637089',
}

function formatTime(value?: string | null) {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 通用操作留痕时间线：按对象或环节拉取 operation_logs */
export function AuditTimeline({ entityType, entityNo, pageSize = 30, emptyText }: AuditTimelineProps) {
  const [items, setItems] = useState<AuditLogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [actionLabels, setActionLabels] = useState<Record<string, string>>({})
  const [total, setTotal] = useState(0)

  useEffect(() => {
    const fetchLogs = async () => {
      setLoading(true)
      try {
        const params: string[] = [`page=1`, `pageSize=${pageSize}`]
        if (entityType) params.push(`entityType=${entityType}`)
        if (entityNo) params.push(`entityNo=${encodeURIComponent(entityNo)}`)
        const res = await Network.request({ url: `/api/operation-logs?${params.join('&')}`, method: 'GET' })
        console.log('[留痕时间线] 响应:', res.data)
        const data = res.data?.data || {}
        setItems(data.list || [])
        setTotal(data.total || 0)
        setActionLabels(data.actionLabels || {})
      } catch (err) {
        console.error('[留痕时间线] 加载失败:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchLogs()
  }, [entityType, entityNo, pageSize])

  if (loading) {
    return (
      <View className="flex flex-row items-center justify-center py-6 gap-2">
        <Loader size={14} color="#94a3b8" />
        <Text className="block text-xs text-slate-500">加载留痕…</Text>
      </View>
    )
  }

  if (!items.length) {
    return (
      <View className="py-8 items-center">
        <History size={26} color="#cbd5e1" />
        <Text className="block text-xs text-slate-500 mt-2 text-center">
          {emptyText || '暂无留痕记录，完成修改/领取/对账后会自动记录'}
        </Text>
      </View>
    )
  }

  return (
    <View className="flex flex-col gap-3">
      <Text className="block text-xs text-slate-400">共 {total} 条记录</Text>
      {items.map((item) => (
        <View key={item.id} className="flex flex-row gap-2">
          <View className="flex flex-col items-center" style={{ paddingTop: '5px' }}>
            <View
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '4px',
                backgroundColor: ACTION_COLOR[item.action] || '#637089',
              }}
            />
            <View style={{ width: '1px', flex: 1, backgroundColor: '#E6EAF2', marginTop: '4px' }} />
          </View>
          <View className="flex-1 pb-2">
            <View className="flex flex-row items-center gap-2">
              <Text
                className="block text-xs font-medium"
                style={{ color: ACTION_COLOR[item.action] || '#637089' }}
              >
                {actionLabels[item.action] || item.action}
              </Text>
              {item.entity_no ? (
                <Text className="block text-xs text-slate-400">{item.entity_no}</Text>
              ) : null}
            </View>
            <Text className="block text-sm text-slate-800 mt-1">{item.summary || '-'}</Text>
            <Text className="block text-xs text-slate-400 mt-1">
              {item.operator_name || '系统'} · {formatTime(item.created_at)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  )
}
