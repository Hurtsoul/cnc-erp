import { useState, useEffect, useCallback } from 'react'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Network } from '@/network'
import { TraceLabelsDialog } from '@/web/trace-labels-dialog'
import { Search, Printer, QrCode, Package, CircleCheck } from 'lucide-react-taro'

/**
 * 全链路追踪卡
 * - 输入追踪码 / 订单号 / PO号 都能定位（扫码枪扫入等价于键盘输入）
 * - 展示订单与料号、物料状态、工序进度、累计合格/不良/入库、操作留痕
 * - 第 3 步只做展示与标签打印，动作联动留到第 4 步
 */

interface TraceBrief {
  code: string
  seq: number
  status: string
  stage: string | null
  quantity: number
  deliveryDate: string | null
  printedCount: number
}

interface TraceCardData {
  trace: TraceBrief
  order: Record<string, any>
  item: Record<string, any> | null
  processes: Array<Record<string, any>>
  metrics: Record<string, any>
  shipments: Array<Record<string, any>>
  logs: Array<Record<string, any>>
  statusLogs: Array<Record<string, any>>
  qrDataUrl: string
}

const STATUS_TEXT: Record<string, string> = {
  created: '已接单',
  arrived: '物料已到',
  in_process: '加工中',
  outsource: '外协中',
  qc: '待检验',
  done: '已完工',
  stocked: '已入库',
}

const PROCESS_STATUS_TEXT: Record<string, string> = {
  pending: '待开工',
  in_progress: '加工中',
  completed: '已完成',
  done: '已完成',
  finished: '已完成',
  paused: '暂停',
}

function fmtDate(value: any): string {
  if (!value) return '-'
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}

function fmtTime(value: any): string {
  if (!value) return '-'
  const text = String(value)
  return text.replace('T', ' ').slice(0, 16)
}

export interface TraceCardProps {
  /** 外部传入的关键字（订单号 / 追踪码 / PO号），变化时自动查询 */
  keyword?: string
  /** 无关键字时展示空态搜索框；有值则自动查询 */
  autoSearch?: boolean
  compact?: boolean
}

export function TraceCard({ keyword, autoSearch = true, compact = false }: TraceCardProps) {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [codes, setCodes] = useState<TraceBrief[]>([])
  const [activeCode, setActiveCode] = useState('')
  const [card, setCard] = useState<TraceCardData | null>(null)
  const [labelsOpen, setLabelsOpen] = useState(false)

  const loadCard = useCallback(async (code: string) => {
    if (!code) return
    setLoading(true)
    try {
      const res = await Network.request({ url: `/api/trace/card?code=${encodeURIComponent(code)}`, method: 'GET' })
      const body = res.data as any
      if (body?.code === 200 && body.data) {
        setCard(body.data)
        setActiveCode(code)
        setError('')
      } else {
        setError(body?.msg || '追踪码不存在')
        setCard(null)
      }
    } catch (err: any) {
      console.error('[追踪卡] 详情加载失败:', err)
      setError(err?.data?.msg || '加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  const handleSearch = useCallback(
    async (raw?: string) => {
      const value = String(raw ?? input).trim()
      if (!value) {
        Taro.showToast({ title: '请输入追踪码 / 订单号 / PO号', icon: 'none' })
        return
      }
      setInput(value)
      setLoading(true)
      setError('')
      setCard(null)
      setCodes([])
      try {
        const res = await Network.request({ url: `/api/trace/search?keyword=${encodeURIComponent(value)}`, method: 'GET' })
        const body = res.data as any
        if (body?.code === 200 && body.data?.codes?.length) {
          const list = body.data.codes as TraceBrief[]
          setCodes(list)
          await loadCard(list[0].code)
        } else {
          setError(body?.msg || '没找到对应的追踪码 / 订单号 / PO号')
        }
      } catch (err: any) {
        console.error('[追踪卡] 定位失败:', err)
        setError(err?.data?.msg || '查询失败，请检查输入')
      } finally {
        setLoading(false)
      }
    },
    [input, loadCard],
  )

  useEffect(() => {
    if (keyword && autoSearch) {
      void handleSearch(keyword)
    }
    // keyword 变化才重新查询
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword])

  const metrics = card?.metrics || {}
  const statusText = card ? STATUS_TEXT[String(card.trace.status)] || String(card.trace.status) : ''

  return (
    <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* 搜索/扫码入口 */}
      <Card>
        <CardContent style={{ padding: compact ? '12px' : '16px' }}>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <View
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#F6F8FB',
                border: '1px solid #E6EAF2',
                borderRadius: '8px',
                padding: '0 12px',
                flex: 1,
                minWidth: '240px',
                maxWidth: '460px',
              }}
            >
              <Search size={16} color="#637089" />
              <Input
                className="w-full bg-transparent border-none"
                style={{ width: '100%', fontSize: '14px' }}
                placeholder="扫码枪扫入 / 手输：TRC-… / 订单号 / PO号"
                value={input}
                onInput={(e) => setInput(e.detail.value)}
                onConfirm={() => handleSearch()}
              />
            </View>
            <Button onClick={() => handleSearch()} disabled={loading}>
              <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>{loading ? '查询中…' : '查追踪卡'}</Text>
            </Button>
          </View>
          <Text style={{ display: 'block', marginTop: '8px', fontSize: '12px', color: '#8A94A6' }}>
            支持三种输入：追踪码（TRC-…）、订单号（如 PO-xxx-料号）、PO号（查整张 PO 的所有零件）
          </Text>
          {error ? (
            <Text style={{ display: 'block', marginTop: '8px', fontSize: '12px', color: '#DC2626' }}>{error}</Text>
          ) : null}
        </CardContent>
      </Card>

      {/* 一个 PO 多个零件时切换 */}
      {codes.length > 1 ? (
        <Card>
          <CardContent style={{ padding: '12px' }}>
            <Text style={{ display: 'block', fontSize: '12px', color: '#637089', marginBottom: '8px' }}>
              该 PO 下有 {codes.length} 个零件批次，点击切换：
            </Text>
            <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '8px' }}>
              {codes.map((c) => (
                <Button
                  key={c.code}
                  variant={c.code === activeCode ? 'default' : 'outline'}
                  onClick={() => loadCard(c.code)}
                  style={{ height: '30px' }}
                >
                  <Text style={{ fontSize: '12px', color: c.code === activeCode ? '#FFFFFF' : undefined }}>
                    {c.code}
                  </Text>
                </Button>
              ))}
            </View>
          </CardContent>
        </Card>
      ) : null}

      {/* 追踪卡主体 */}
      {card ? (
        <Card>
          <CardContent style={{ padding: compact ? '14px' : '20px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <QrCode size={18} color="#2F6BFF" />
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#1F2937' }}>{card.trace.code}</Text>
                <Badge>{statusText}</Badge>
                <Badge variant="outline">{String(metrics.currentProcess || '-')}</Badge>
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                <Button variant="outline" onClick={() => setLabelsOpen(true)} style={{ height: '32px' }}>
                  <Printer size={14} color="#2F6BFF" />
                  <Text style={{ fontSize: '12px', marginLeft: '4px' }}>打印标签</Text>
                </Button>
              </View>
            </View>

            {/* 订单 / 料号信息 */}
            <View style={{ marginTop: '16px', display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '12px' }}>
              <View style={{ flex: 1, minWidth: '260px', backgroundColor: '#F8FAFC', borderRadius: '10px', padding: '12px' }}>
                <Text style={{ display: 'block', fontSize: '12px', color: '#8A94A6', marginBottom: '6px' }}>订单信息</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>PO号：{card.trace.code.split('-').slice(1, -2).join('-') || '-'}</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>订单号：{card.order?.orderNo || '-'}</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>客户：{card.order?.customerName || '-'}</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>
                  交期：{fmtDate(card.order?.deliveryDate)} ｜ 优先级：{card.order?.priority ?? '-'}
                </Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>
                  物料状态：{String(card.order?.materialStatus || '') === 'arrived' ? '物料已到' : '待料'}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: '260px', backgroundColor: '#F8FAFC', borderRadius: '10px', padding: '12px' }}>
                <Text style={{ display: 'block', fontSize: '12px', color: '#8A94A6', marginBottom: '6px' }}>零件信息</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>料号：{card.item?.itemNo || '-'}</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>品名：{card.item?.drawingNo || card.order?.productName || '-'}</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>材质：{card.item?.material || '-'}</Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>
                  数量：{card.item?.quantity ?? card.trace.quantity} ｜ 交期：{fmtDate(card.trace.deliveryDate)}
                </Text>
                <Text style={{ display: 'block', fontSize: '13px', color: '#1F2937' }}>
                  追踪码打印次数：{card.trace.printedCount}
                </Text>
              </View>
            </View>

            {/* 指标 */}
            <View style={{ marginTop: '14px', display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '10px' }}>
              {[
                { label: '累计合格', value: card.metrics?.reportedOk ?? 0, color: '#16A34A' },
                { label: '累计不良', value: card.metrics?.reportedNg ?? 0, color: '#DC2626' },
                { label: '已入库', value: card.metrics?.stockedQty ?? 0, color: '#2F6BFF' },
                { label: '工序完成', value: `${card.metrics?.doneProcessCount ?? 0}/${card.metrics?.processCount ?? 0}`, color: '#7C3AED' },
              ].map((m) => (
                <View key={m.label} style={{ flex: 1, minWidth: '110px', border: '1px solid #EEF1F6', borderRadius: '10px', padding: '10px 12px' }}>
                  <Text style={{ display: 'block', fontSize: '11px', color: '#8A94A6' }}>{m.label}</Text>
                  <Text style={{ display: 'block', fontSize: '18px', fontWeight: 600, color: m.color }}>{String(m.value)}</Text>
                </View>
              ))}
            </View>

            <View style={{ marginTop: '14px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', marginBottom: '6px' }}>
                <Text style={{ fontSize: '12px', color: '#637089' }}>工序进度</Text>
                <Text style={{ fontSize: '12px', color: '#637089' }}>{card.metrics?.progressPercent ?? 0}%</Text>
              </View>
              <Progress value={Number(card.metrics?.progressPercent ?? 0)} />
            </View>

            {/* 工序列表 */}
            <View style={{ marginTop: '16px' }}>
              <Text style={{ display: 'block', fontSize: '12px', color: '#8A94A6', marginBottom: '8px' }}>工序明细</Text>
              {(card.processes || []).length === 0 ? (
                <Text style={{ fontSize: '12px', color: '#8A94A6' }}>还没有排工序</Text>
              ) : (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {(card.processes || []).map((p) => (
                    <View
                      key={String(p.id)}
                      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: '8px', backgroundColor: '#FBFCFE', border: '1px solid #EEF1F6' }}
                    >
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                        <Text style={{ fontSize: '12px', color: '#8A94A6', width: '20px' }}>{String(p.sequence ?? '')}</Text>
                        <Text style={{ fontSize: '13px', color: '#1F2937' }}>{String(p.name || '-')}</Text>
                        {p.operatorName ? <Text style={{ fontSize: '11px', color: '#8A94A6' }}>{String(p.operatorName)}</Text> : null}
                      </View>
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                        <Text style={{ fontSize: '11px', color: '#637089' }}>
                          产出 {String(p.outputQuantity ?? 0)} / 异常 {String(p.exceptionQuantity ?? 0)}
                        </Text>
                        <Badge variant="outline">{PROCESS_STATUS_TEXT[String(p.status)] || String(p.status || '-')}</Badge>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* 发货/入库记录 */}
            {(card.shipments || []).length > 0 ? (
              <View style={{ marginTop: '16px' }}>
                <Text style={{ display: 'block', fontSize: '12px', color: '#8A94A6', marginBottom: '8px' }}>入库 / 发货记录</Text>
                {(card.shipments || []).map((s, index) => (
                  <View key={`${s.shipmentNo || index}`} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', padding: '6px 0' }}>
                    <CircleCheck size={14} color="#16A34A" />
                    <Text style={{ fontSize: '12px', color: '#1F2937' }}>
                      {String(s.shipmentNo || '发货单')} ｜ 数量 {String(s.quantity ?? 0)} ｜ {fmtDate(s.date)} ｜ {String(s.status || '')}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* 操作留痕 */}
            <View style={{ marginTop: '16px' }}>
              <Text style={{ display: 'block', fontSize: '12px', color: '#8A94A6', marginBottom: '8px' }}>操作留痕（最近 20 条）</Text>
              {(card.logs || []).length === 0 ? (
                <Text style={{ fontSize: '12px', color: '#8A94A6' }}>暂无操作记录</Text>
              ) : (
                <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {(card.logs || []).map((log, index) => (
                    <View key={index} style={{ display: 'flex', flexDirection: 'row', gap: '8px', alignItems: 'flex-start' }}>
                      <Package size={13} color="#8A94A6" />
                      <Text style={{ fontSize: '12px', color: '#4B5563', flex: 1 }}>
                        {fmtTime(log.createdAt)} ｜ {String(log.operatorName || '系统')} ｜ {String(log.summary || log.action || '')}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            <Text style={{ display: 'block', marginTop: '14px', fontSize: '11px', color: '#A0A8B8' }}>
              提示：确认到料 / 首件确认 / 工序报工 / 外协收发 / 完工入库等快捷动作将在第 4 步接入，本轮只做查看与标签打印。
            </Text>
          </CardContent>
        </Card>
      ) : null}

      <TraceLabelsDialog
        open={labelsOpen}
        onOpenChange={setLabelsOpen}
        code={card?.trace.code}
        title={card ? `追踪标签 · ${card.trace.code}` : '追踪标签'}
      />
    </View>
  )
}
