import { useEffect, useRef, useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { postFormFile, extractApiMessage } from '@/utils/api-base'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ImagePlus, ChevronDown, ChevronUp } from 'lucide-react-taro'

export const ITEM_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: '待跟进', color: '#F59E0B' },
  drawing: { label: '待出图', color: '#8B5CF6' },
  purchasing: { label: '待采购', color: '#2F6BFF' },
  machining: { label: '加工中', color: '#3B82F6' },
  post_process: { label: '后处理', color: '#0EA5E9' },
  qc: { label: '待检验', color: '#F97316' },
  shipped: { label: '已发货', color: '#16A37B' },
  done: { label: '已完成', color: '#16A37B' },
  hold: { label: '暂停', color: '#EF4444' },
}

export interface OrderItem {
  id: number
  order_id: number
  item_no?: string | null
  supplier?: string | null
  drawing_no?: string | null
  part_id_internal?: string | null
  material?: string | null
  material_color?: string | null
  surface_treatment?: string | null
  roughness?: string | null
  engraving_requirement?: string | null
  remark_requirement?: string | null
  quantity?: number | null
  unit_price?: number | null
  total_price?: number | null
  order_date?: string | null
  delivery_date?: string | null
  thumbnail_key?: string | null
  thumbnail_url?: string | null
  status?: string | null
  progress?: number | null
  notes?: string | null
  followed_by?: string | null
  last_follow_up_at?: string | null
}

const GRID = '56px 92px 104px 108px 92px 56px 72px 84px 88px 104px 84px 1fr'

function money(value?: number | null) {
  const num = Number(value || 0)
  if (!num) return '-'
  return `¥${num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function OrderItemsPanel({ orderId, onChanged }: { orderId: number; onChanged?: () => void }) {
  const [items, setItems] = useState<OrderItem[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [noteDraft, setNoteDraft] = useState<Record<number, string>>({})
  const fileRef = useRef<HTMLInputElement | null>(null)
  const uploadTargetRef = useRef<number | null>(null)

  const fetchItems = async () => {
    setLoading(true)
    try {
      const res = await Network.request({ url: `/api/order-items?order_id=${orderId}`, method: 'GET' })
      const list = res.data?.data || []
      setItems(Array.isArray(list) ? list : [])
    } catch (err) {
      console.error('[零件明细] 加载失败:', err)
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (orderId) fetchItems()
  }, [orderId])

  const patchItem = async (id: number, patch: Partial<OrderItem>) => {
    const userInfo = Taro.getStorageSync('userInfo')
    try {
      const res = await Network.request({
        url: `/api/order-items/${id}`,
        method: 'PATCH',
        data: { ...patch, followed_by: userInfo?.name || '' },
      })
      const updated = res.data?.data
      if (updated) {
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...updated } : item)))
        onChanged?.()
        Taro.showToast({ title: '已保存', icon: 'none' })
      } else {
        Taro.showToast({ title: res.data?.msg || '保存失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[零件明细] 更新失败:', err)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    }
  }

  const pickThumbnail = (itemId: number) => {
    uploadTargetRef.current = itemId
    fileRef.current?.click()
  }

  const handleThumbnailChange = async (file: File) => {
    const itemId = uploadTargetRef.current
    if (!itemId) return
    try {
      const { statusCode, payload } = await postFormFile(`/api/order-items/${itemId}/thumbnail`, file)
      const data = (payload || {}) as any
      console.log('[零件明细] 缩略图上传', statusCode, data)
      if (data?.code === 200) {
        setItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, ...data.data } : item)))
        Taro.showToast({ title: '缩略图已更新', icon: 'none' })
      } else {
        Taro.showToast({ title: extractApiMessage(data, `上传失败（HTTP ${statusCode}）`), icon: 'none' })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '上传失败'
      console.error('[零件明细] 缩略图上传失败:', err)
      Taro.showToast({ title: message, icon: 'none' })
    } finally {
      uploadTargetRef.current = null
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const doneCount = items.filter((item) => item.status === 'done').length
  const avgProgress = items.length
    ? Math.round(items.reduce((sum, item) => sum + Number(item.progress || 0), 0) / items.length)
    : 0

  return (
    <View style={{ borderTop: '1px solid #E6EAF2', paddingTop: '16px' }}>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) handleThumbnailChange(file)
        }}
      />
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
          <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>零件明细跟进</Text>
          <Text style={{ fontSize: '11px', color: '#637089' }}>
            共 {items.length} 项 · 已完成 {doneCount} 项 · 平均进度 {avgProgress}%
          </Text>
        </View>
        <Text style={{ fontSize: '11px', color: '#2F6BFF', cursor: 'pointer' }} onClick={fetchItems}>
          刷新
        </Text>
      </View>

      {loading ? (
        <Text style={{ fontSize: '13px', color: '#637089', display: 'block', padding: '16px 0' }}>加载中...</Text>
      ) : items.length === 0 ? (
        <View style={{ padding: '16px', backgroundColor: '#F6F8FB', borderRadius: '8px' }}>
          <Text style={{ fontSize: '12px', color: '#637089', display: 'block' }}>
            暂无零件明细。可在「订单管理 → 导入 → 零件明细表」上传 Excel 后自动生成。
          </Text>
        </View>
      ) : (
        <View style={{ border: '1px solid #E6EAF2', borderRadius: '8px', overflow: 'hidden' }}>
          <View style={{ display: 'grid', gridTemplateColumns: GRID, gap: '6px', padding: '8px 10px', backgroundColor: '#F6F8FB' }}>
            {['缩略图', '零件号', '图纸号', '材料', '后处理', '数量', '单价', '总价', '交期', '跟进状态', '进度', '备注'].map((h) => (
              <Text key={h} style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>{h}</Text>
            ))}
          </View>

          {items.map((item) => {
            const statusInfo = ITEM_STATUS[item.status || 'pending'] || ITEM_STATUS.pending
            const isOpen = expanded === item.id
            const progress = Number(item.progress || 0)
            return (
              <View key={item.id} style={{ borderTop: '1px solid #F0F3F7' }}>
                <View
                  style={{
                    display: 'grid', gridTemplateColumns: GRID, gap: '6px', padding: '8px 10px',
                    alignItems: 'center', backgroundColor: isOpen ? '#FAFBFD' : '#FFFFFF',
                  }}
                >
                  {/* 缩略图 */}
                  <View
                    onClick={() => pickThumbnail(item.id)}
                    style={{
                      width: '44px', height: '44px', borderRadius: '6px', overflow: 'hidden',
                      backgroundColor: '#F6F8FB', border: '1px dashed #D6DBE3',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                    }}
                  >
                    {item.thumbnail_url ? (
                      <Image src={item.thumbnail_url} style={{ width: '44px', height: '44px' }} mode="aspectFill" />
                    ) : (
                      <ImagePlus size={16} color="#98A2B3" />
                    )}
                  </View>

                  <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }} numberOfLines={1}>
                    {item.item_no || '-'}
                  </Text>
                  <Text style={{ fontSize: '12px', color: '#152033' }} numberOfLines={1}>{item.drawing_no || '-'}</Text>
                  <View>
                    <Text style={{ fontSize: '12px', color: '#152033', display: 'block' }} numberOfLines={1}>
                      {item.material || '-'}
                    </Text>
                    {item.material_color ? (
                      <Text style={{ fontSize: '10px', color: '#98A2B3', display: 'block' }} numberOfLines={1}>
                        {item.material_color}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={{ fontSize: '12px', color: '#152033' }} numberOfLines={1}>{item.surface_treatment || '-'}</Text>
                  <Text style={{ fontSize: '12px', color: '#152033' }}>{item.quantity ?? 0}</Text>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>{money(item.unit_price)}</Text>
                  <Text style={{ fontSize: '11px', color: '#152033', fontWeight: 500 }}>{money(item.total_price)}</Text>
                  <Text style={{ fontSize: '11px', color: '#637089' }}>{item.delivery_date || '-'}</Text>

                  <Select
                    value={item.status || 'pending'}
                    onValueChange={(v) => patchItem(item.id, { status: v, progress: v === 'done' ? 100 : progress })}
                  >
                    <SelectTrigger style={{ height: '28px', borderColor: statusInfo.color }}>
                      <SelectValue placeholder="状态" />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.keys(ITEM_STATUS).map((key) => (
                        <SelectItem key={key} value={key}>{ITEM_STATUS[key].label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                    <View style={{ flex: 1, height: '4px', backgroundColor: '#F0F3F7', borderRadius: '2px', overflow: 'hidden' }}>
                      <View style={{ width: `${progress}%`, height: '100%', backgroundColor: statusInfo.color, borderRadius: '2px' }} />
                    </View>
                    <Text style={{ fontSize: '10px', color: '#637089' }}>{progress}%</Text>
                  </View>

                  <View
                    onClick={() => {
                      setExpanded(isOpen ? null : item.id)
                      setNoteDraft((prev) => ({ ...prev, [item.id]: item.notes || '' }))
                    }}
                    style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <Text style={{ fontSize: '11px', color: '#637089' }} numberOfLines={1}>
                      {item.notes || '展开跟进'}
                    </Text>
                    {isOpen ? <ChevronUp size={12} color="#637089" /> : <ChevronDown size={12} color="#637089" />}
                  </View>
                </View>

                {isOpen && (
                  <View style={{ padding: '10px 12px 14px', backgroundColor: '#FAFBFD', borderTop: '1px dashed #E6EAF2' }}>
                    <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                      {[
                        { label: '供应商', value: item.supplier },
                        { label: '零件ID(内部)', value: item.part_id_internal },
                        { label: '粗糙度', value: item.roughness },
                        { label: '雕刻要求', value: item.engraving_requirement },
                        { label: '备注要求', value: item.remark_requirement },
                        { label: '接单日期', value: item.order_date },
                        { label: '最后跟进', value: item.last_follow_up_at ? `${item.followed_by || '系统'} · ${new Date(item.last_follow_up_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '-' },
                      ].map((field) => (
                        <View key={field.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <Text style={{ fontSize: '10px', color: '#98A2B3' }}>{field.label}</Text>
                          <Text style={{ fontSize: '12px', color: '#152033' }}>{field.value || '-'}</Text>
                        </View>
                      ))}
                    </View>

                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                      <View style={{ width: '90px', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                        <Text style={{ fontSize: '11px', color: '#637089' }}>进度</Text>
                        <View style={{ flex: 1, border: '1px solid #E4E9F0', borderRadius: '6px', padding: '2px 6px', backgroundColor: '#FFFFFF' }}>
                          <Input
                            className="w-full bg-transparent"
                            style={{ width: '100%', fontSize: '12px' }}
                            type="number"
                            value={String(progress)}
                            onBlur={(e) => {
                              const next = Math.max(0, Math.min(100, Number(e.detail.value) || 0))
                              if (next !== progress) patchItem(item.id, { progress: next })
                            }}
                          />
                        </View>
                      </View>
                      <View style={{ flex: 1, border: '1px solid #E4E9F0', borderRadius: '6px', padding: '4px 8px', backgroundColor: '#FFFFFF' }}>
                        <Input
                          className="w-full bg-transparent"
                          style={{ width: '100%', fontSize: '12px' }}
                          placeholder="填写跟进备注，如：已下料、待热处理..."
                          value={noteDraft[item.id] ?? item.notes ?? ''}
                          onInput={(e) => setNoteDraft((prev) => ({ ...prev, [item.id]: e.detail.value }))}
                        />
                      </View>
                      <Button
                        style={{ height: '30px' }}
                        onClick={() => patchItem(item.id, { notes: noteDraft[item.id] ?? '' })}
                      >
                        <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>保存备注</Text>
                      </Button>
                    </View>
                  </View>
                )}
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
}
