import { WebLayout } from '@/web/layout'
import { useState, useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { apiUrl } from '@/utils/api-base'
import { History, Search, RefreshCw, Download } from 'lucide-react-taro'

interface LogRow {
  id: number
  entity_type: string
  entity_id?: string | null
  entity_no?: string | null
  action: string
  summary?: string | null
  operator_id?: number | null
  operator_name?: string | null
  operator_role?: string | null
  source?: string | null
  batch_id?: string | null
  created_at: string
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

const SOURCE_LABEL: Record<string, string> = {
  token: '登录账号',
  header: '登录账号',
  legacy: '历史数据',
  system: '系统',
}

const PAGE_SIZE = 20

function formatDateTime(value?: string | null) {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function WebAuditLogsPage() {
  const [rows, setRows] = useState<LogRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState({ total: 0, today: 0 })
  const [entityLabels, setEntityLabels] = useState<Record<string, string>>({})
  const [actionLabels, setActionLabels] = useState<Record<string, string>>({})
  const [operators, setOperators] = useState<Array<{ id: number; name: string }>>([])

  const [keyword, setKeyword] = useState('')
  const [entityType, setEntityType] = useState('all')
  const [action, setAction] = useState('all')
  const [operatorId, setOperatorId] = useState('all')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')

  const buildQuery = (targetPage: number) => {
    const params: string[] = [`page=${targetPage}`, `pageSize=${PAGE_SIZE}`]
    if (keyword) params.push(`keyword=${encodeURIComponent(keyword)}`)
    if (entityType !== 'all') params.push(`entityType=${entityType}`)
    if (action !== 'all') params.push(`action=${action}`)
    if (operatorId !== 'all') params.push(`operatorId=${operatorId}`)
    if (startTime) params.push(`startTime=${encodeURIComponent(`${startTime}T00:00:00+08:00`)}`)
    if (endTime) params.push(`endTime=${encodeURIComponent(`${endTime}T23:59:59+08:00`)}`)
    return params.join('&')
  }

  const fetchLogs = async (targetPage = page) => {
    setLoading(true)
    try {
      const res = await Network.request({ url: `/api/operation-logs?${buildQuery(targetPage)}`, method: 'GET' })
      console.log('[操作留痕] 响应:', res.data)
      const data = res.data?.data || {}
      setRows(data.list || [])
      setTotal(data.total || 0)
      setEntityLabels(data.entityLabels || {})
      setActionLabels(data.actionLabels || {})
      setPage(targetPage)
    } catch (err) {
      console.error('[操作留痕] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const fetchStats = async () => {
    try {
      const res = await Network.request({ url: '/api/operation-logs/stats', method: 'GET' })
      setStats(res.data?.data || { total: 0, today: 0 })
    } catch (err) {
      console.error('[操作留痕] 统计失败:', err)
    }
  }

  const fetchOperators = async () => {
    try {
      const res = await Network.request({ url: '/api/operation-logs/operators', method: 'GET' })
      setOperators(res.data?.data || [])
    } catch (err) {
      console.error('[操作留痕] 操作人加载失败:', err)
    }
  }

  useEffect(() => {
    fetchLogs(1)
    fetchStats()
    fetchOperators()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleReset = () => {
    setKeyword('')
    setEntityType('all')
    setAction('all')
    setOperatorId('all')
    setStartTime('')
    setEndTime('')
    setTimeout(() => fetchLogs(1), 0)
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const statCards = [
    { label: '留痕总数', value: stats.total, color: '#152033' },
    { label: '今日新增', value: stats.today, color: '#2F6BFF' },
    { label: '当前筛选', value: total, color: '#16A37B' },
    { label: '操作人数', value: operators.length, color: '#8B5CF6' },
  ]

  return (
    <WebLayout title="操作留痕">
      <View style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <View>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
            <History size={20} color="#2F6BFF" />
            <Text style={{ fontSize: '20px', fontWeight: 700, color: '#152033' }}>操作留痕</Text>
          </View>
          <Text style={{ fontSize: '13px', color: '#637089', marginTop: '4px' }}>
            每个环节的修改、领取、对账都会记录到登录账号，可随时追溯
          </Text>
        </View>

        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
          {statCards.map((item) => (
            <Card key={item.label}>
              <CardContent style={{ padding: '16px' }}>
                <Text style={{ fontSize: '12px', color: '#637089' }}>{item.label}</Text>
                <Text style={{ fontSize: '22px', fontWeight: 700, color: item.color, display: 'block', marginTop: '4px' }}>
                  {item.value}
                </Text>
              </CardContent>
            </Card>
          ))}
        </View>

        <Card>
          <CardContent style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <View style={{ width: '220px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 10px' }}>
                <Input
                  value={keyword}
                  onInput={(e) => setKeyword(e.detail.value)}
                  placeholder="搜索单号 / 摘要 / 操作人"
                  style={{ width: '100%', height: '34px', fontSize: '13px', backgroundColor: 'transparent' }}
                />
              </View>

              <Select value={entityType} onValueChange={setEntityType}>
                <SelectTrigger style={{ width: '130px', height: '34px' }}>
                  <SelectValue placeholder="全部环节" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部环节</SelectItem>
                  {Object.entries(entityLabels).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={action} onValueChange={setAction}>
                <SelectTrigger style={{ width: '120px', height: '34px' }}>
                  <SelectValue placeholder="全部动作" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部动作</SelectItem>
                  {Object.entries(actionLabels).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={operatorId} onValueChange={setOperatorId}>
                <SelectTrigger style={{ width: '140px', height: '34px' }}>
                  <SelectValue placeholder="全部人员" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部人员</SelectItem>
                  {operators.map((op) => (
                    <SelectItem key={op.id} value={String(op.id)}>
                      {op.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <View style={{ width: '140px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 10px' }}>
                <Input
                  value={startTime}
                  onInput={(e) => setStartTime(e.detail.value)}
                  placeholder="开始 2026-01-01"
                  style={{ width: '100%', height: '34px', fontSize: '13px', backgroundColor: 'transparent' }}
                />
              </View>
              <View style={{ width: '140px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 10px' }}>
                <Input
                  value={endTime}
                  onInput={(e) => setEndTime(e.detail.value)}
                  placeholder="结束 2026-01-31"
                  style={{ width: '100%', height: '34px', fontSize: '13px', backgroundColor: 'transparent' }}
                />
              </View>

              <Button onClick={() => fetchLogs(1)} style={{ height: '34px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Search size={14} color="#FFFFFF" />
                  <Text style={{ fontSize: '13px', color: '#FFFFFF' }}>查询</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={handleReset} style={{ height: '34px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <RefreshCw size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>重置</Text>
                </View>
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  if (Taro.getEnv() === Taro.ENV_TYPE.WEB && typeof document !== 'undefined') {
                    const link = document.createElement('a')
                    link.href = apiUrl('/api/export/data/operation-logs')
                    link.setAttribute('download', '')
                    document.body.appendChild(link)
                    link.click()
                    document.body.removeChild(link)
                  }
                }}
                style={{ height: '34px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Download size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>导出</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        <Card>
          <CardContent style={{ padding: '0' }}>
            <View
              style={{
                display: 'grid',
                gridTemplateColumns: '150px 90px 180px 90px 1fr 110px 100px',
                padding: '12px 16px',
                backgroundColor: '#F6F8FB',
                borderBottom: '1px solid #E6EAF2',
                gap: '8px',
                alignItems: 'center',
              }}
            >
              {['时间', '环节', '对象', '动作', '摘要', '操作人', '来源'].map((h) => (
                <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>
                  {h}
                </Text>
              ))}
            </View>

            {loading ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
              </View>
            ) : rows.length === 0 ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>暂无留痕记录</Text>
                <Text style={{ fontSize: '12px', color: '#9AA7BC', display: 'block', marginTop: '6px' }}>
                  在订单、排程、工艺、出货、对账等环节做修改后会自动记录
                </Text>
              </View>
            ) : (
              rows.map((row) => (
                <View
                  key={row.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '150px 90px 180px 90px 1fr 110px 100px',
                    padding: '12px 16px',
                    borderBottom: '1px solid #F0F3F7',
                    gap: '8px',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: '12px', color: '#637089' }}>{formatDateTime(row.created_at)}</Text>
                  <Text style={{ fontSize: '12px', color: '#152033' }}>
                    {entityLabels[row.entity_type] || row.entity_type}
                  </Text>
                  <Text style={{ fontSize: '12px', color: '#2F6BFF' }} numberOfLines={1}>
                    {row.entity_no || (row.entity_id ? `#${row.entity_id}` : '-')}
                  </Text>
                  <Badge style={{ backgroundColor: `${ACTION_COLOR[row.action] || '#637089'}1A` }}>
                    <Text style={{ fontSize: '11px', color: ACTION_COLOR[row.action] || '#637089' }}>
                      {actionLabels[row.action] || row.action}
                    </Text>
                  </Badge>
                  <Text style={{ fontSize: '12px', color: '#152033' }} numberOfLines={2}>
                    {row.summary || '-'}
                  </Text>
                  <View>
                    <Text style={{ fontSize: '12px', color: '#152033' }}>{row.operator_name || '-'}</Text>
                    <Text style={{ fontSize: '11px', color: '#9AA7BC' }}>{row.operator_role || ''}</Text>
                  </View>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>
                    {SOURCE_LABEL[row.source || ''] || row.source || '-'}
                  </Text>
                </View>
              ))
            )}
          </CardContent>
        </Card>

        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: '12px', color: '#637089' }}>
            共 {total} 条，第 {page} / {totalPages} 页
          </Text>
          <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
            <Button variant="outline" disabled={page <= 1} onClick={() => fetchLogs(page - 1)} style={{ height: '32px' }}>
              <Text style={{ fontSize: '12px' }}>上一页</Text>
            </Button>
            <Button
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => fetchLogs(page + 1)}
              style={{ height: '32px' }}
            >
              <Text style={{ fontSize: '12px' }}>下一页</Text>
            </Button>
          </View>
        </View>
      </View>
    </WebLayout>
  )
}
