import { useEffect, useMemo, useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { extractApiMessage } from '@/utils/api-base'
import { getSessionUser } from '@/utils/session'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Plus, Trash2, Wand } from 'lucide-react-taro'
import type { Order } from '@/components/orders/types'

interface ProcessTemplateRow {
  id: number
  process_name: string
  sequence: number
  is_default?: boolean
}

interface DraftIssue {
  target: 'header' | 'item'
  index?: number
  field: string
  message: string
}

interface DraftItem {
  key: string
  id?: number | null
  item_no: string
  drawing_no: string
  material: string
  material_color: string
  surface_treatment: string
  roughness: string
  engraving_requirement: string
  remark_requirement: string
  quantity: string
  unit_price: string
  total_price: string
  order_date: string
  delivery_date: string
  supplier: string
}

interface OrderEditorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: Order | null
  onSaved: () => void
}

const PRIORITY_OPTIONS = [
  { value: '1', label: '加急' },
  { value: '2', label: '高' },
  { value: '3', label: '普通' },
  { value: '4', label: '低' },
]

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function todayText(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 统一交期口径：内部只用 delivery_date（YYYY-MM-DD），deadline 由它派生 */
function toDateOnly(value?: string | null): string {
  if (!value) return ''
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
  const d = new Date(text)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function createItemRow(): DraftItem {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  return {
    key: stamp,
    id: null,
    item_no: '',
    drawing_no: '',
    material: '',
    material_color: '',
    surface_treatment: '',
    roughness: '',
    engraving_requirement: '',
    remark_requirement: '',
    quantity: '',
    unit_price: '',
    total_price: '',
    order_date: '',
    delivery_date: '',
    supplier: '',
  }
}

export function OrderEditorDialog({ open, onOpenChange, order, onSaved }: OrderEditorDialogProps) {
  const isEdit = Boolean(order?.id)
  const sessionUser = useMemo(() => getSessionUser(), [])
  const [orderNo, setOrderNo] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [productName, setProductName] = useState('')
  const [priority, setPriority] = useState('3')
  const [orderDate, setOrderDate] = useState(todayText())
  const [deliveryDate, setDeliveryDate] = useState('')
  const [description, setDescription] = useState('')
  const [items, setItems] = useState<DraftItem[]>([createItemRow()])
  const [templates, setTemplates] = useState<ProcessTemplateRow[]>([])
  const [templateId, setTemplateId] = useState('')
  const [templateMode, setTemplateMode] = useState<'append' | 'replace'>('append')
  const [applying, setApplying] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [issues, setIssues] = useState<DraftIssue[]>([])

  const resetForm = () => {
    setOrderNo('')
    setCustomerName('')
    setProductName('')
    setPriority('3')
    setOrderDate(todayText())
    setDeliveryDate('')
    setDescription('')
    setItems([createItemRow()])
    setErrorMsg('')
    setIssues([])
    setTemplateId('')
  }

  useEffect(() => {
    if (!open) return
    setErrorMsg('')
    setIssues([])
    if (!order?.id) {
      resetForm()
      return
    }
    const raw = order as any
    setOrderNo(order.order_no || '')
    setCustomerName(order.customer_name || '')
    setProductName(order.product_name || '')
    setPriority(String(order.priority ?? 3))
    setOrderDate(toDateOnly(raw.order_date) || todayText())
    setDeliveryDate(toDateOnly(raw.delivery_date) || toDateOnly(order.deadline))
    setDescription(order.description || '')

    const loadItems = async () => {
      try {
        const res = await Network.request({ url: `/api/order-items?order_id=${order.id}` })
        const data = (res.data as any)?.data
        const list = Array.isArray(data) ? data : []
        if (list.length > 0) {
          setItems(
            list.map((item: any) => ({
              key: `row-${item.id}`,
              id: item.id,
              item_no: item.item_no || '',
              drawing_no: item.drawing_no || '',
              material: item.material || '',
              material_color: item.material_color || '',
              surface_treatment: item.surface_treatment || '',
              roughness: item.roughness || '',
              engraving_requirement: item.engraving_requirement || '',
              remark_requirement: item.remark_requirement || '',
              quantity: item.quantity === null || item.quantity === undefined ? '' : String(item.quantity),
              unit_price: item.unit_price === null || item.unit_price === undefined ? '' : String(item.unit_price),
              total_price: item.total_price === null || item.total_price === undefined ? '' : String(item.total_price),
              order_date: toDateOnly(item.order_date),
              delivery_date: toDateOnly(item.delivery_date),
              supplier: item.supplier || '',
            })),
          )
        } else {
          setItems([
            {
              ...createItemRow(),
              item_no: order.part_number || '',
              quantity: order.quantity ? String(order.quantity) : '',
              delivery_date: toDateOnly(raw.delivery_date) || toDateOnly(order.deadline),
            },
          ])
        }
      } catch (err) {
        console.error('[订单编辑] 读取明细失败:', err)
      }
    }
    void loadItems()
  }, [open, order])

  useEffect(() => {
    if (!open) return
    const loadTemplates = async () => {
      try {
        const res = await Network.request({ url: '/api/import/process-templates' })
        const data = (res.data as any)?.data
        setTemplates(Array.isArray(data?.defaults) ? data.defaults : Array.isArray(data) ? data : [])
      } catch (err) {
        console.error('[订单编辑] 读取工序模板失败:', err)
      }
    }
    void loadTemplates()
  }, [open])

  const updateItem = (key: string, field: keyof DraftItem, value: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item
        const next = { ...item, [field]: value }
        if (field === 'quantity' || field === 'unit_price') {
          const qty = Number(field === 'quantity' ? value : next.quantity)
          const price = Number(field === 'unit_price' ? value : next.unit_price)
          if (Number.isFinite(qty) && Number.isFinite(price) && qty > 0 && price > 0) {
            next.total_price = (Math.round(qty * price * 100) / 100).toFixed(2)
          }
        }
        return next
      }),
    )
  }

  const totalQuantity = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)
  const totalAmount = items.reduce((sum, item) => sum + (Number(item.total_price) || 0), 0)

  const localIssues = useMemo(() => {
    const list: DraftIssue[] = []
    if (!orderNo.trim()) list.push({ target: 'header', field: 'order_no', message: '订单号 / PO号要填写' })
    if (!customerName.trim()) list.push({ target: 'header', field: 'customer_name', message: '客户名称要填写' })
    if (!deliveryDate) list.push({ target: 'header', field: 'delivery_date', message: '请填写要求交期' })
    if (deliveryDate && orderDate && deliveryDate < orderDate) {
      list.push({ target: 'header', field: 'delivery_date', message: '交期不能早于下单日期' })
    }
    const codes = new Set<string>()
    items.forEach((item, index) => {
      if (!item.item_no.trim()) {
        list.push({ target: 'item', index, field: 'item_no', message: `第 ${index + 1} 行：料号要填写` })
      } else if (codes.has(item.item_no.trim())) {
        list.push({ target: 'item', index, field: 'item_no', message: `第 ${index + 1} 行：料号重复` })
      } else {
        codes.add(item.item_no.trim())
      }
      const qty = Number(item.quantity)
      if (!Number.isFinite(qty) || qty <= 0) {
        list.push({ target: 'item', index, field: 'quantity', message: `第 ${index + 1} 行：数量要大于 0` })
      }
    })
    return list
  }, [orderNo, customerName, deliveryDate, orderDate, items])

  const itemIssue = (index: number, field: string): string => {
    const found = [...issues, ...localIssues].find((i) => i.target === 'item' && i.index === index && i.field === field)
    return found?.message || ''
  }

  const headerIssue = (field: string): string => {
    const found = [...issues, ...localIssues].find((i) => i.target === 'header' && i.field === field)
    return found?.message || ''
  }

  const handleApplyTemplate = async () => {
    if (!order?.id) return
    if (!templateId) {
      Taro.showToast({ title: '请先选择工序模板', icon: 'none' })
      return
    }
    setApplying(true)
    try {
      const res = await Network.request({
        url: `/api/orders/${order.id}/apply-process-template`,
        method: 'POST',
        data: { mode: templateMode, templateIds: [Number(templateId)] },
      })
      const body = res.data as any
      if (body?.code === 200) {
        Taro.showToast({ title: body.msg || '工序已套用', icon: 'none' })
        onSaved()
      } else {
        Taro.showToast({ title: body?.msg || '套用失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[订单编辑] 套用工序模板失败:', err)
      Taro.showToast({ title: '套用失败，请重试', icon: 'none' })
    } finally {
      setApplying(false)
    }
  }

  const handleSave = async () => {
    setErrorMsg('')
    setIssues([])
    if (localIssues.length > 0) {
      setIssues(localIssues)
      setErrorMsg(`还有 ${localIssues.length} 处需要修正：${localIssues[0].message}`)
      return
    }
    setSaving(true)
    try {
      const headerPayload = {
        order_no: orderNo.trim(),
        customer_name: customerName.trim(),
        product_name: productName.trim() || null,
        part_number: items[0]?.item_no?.trim() || null,
        quantity: Number(items[0]?.quantity) || null,
        priority: Number(priority) || 3,
        order_date: orderDate || todayText(),
        delivery_date: deliveryDate || null,
        deadline: deliveryDate ? `${deliveryDate}T00:00:00` : null,
        description: description.trim() || null,
      }
      const itemsPayload = items.map((item) => ({
        id: item.id || null,
        item_no: item.item_no.trim(),
        drawing_no: item.drawing_no.trim() || null,
        material: item.material.trim() || null,
        material_color: item.material_color.trim() || null,
        surface_treatment: item.surface_treatment.trim() || null,
        roughness: item.roughness.trim() || null,
        engraving_requirement: item.engraving_requirement.trim() || null,
        remark_requirement: item.remark_requirement.trim() || null,
        quantity: Number(item.quantity) || null,
        unit_price: item.unit_price === '' ? null : Number(item.unit_price),
        total_price: item.total_price === '' ? null : Number(item.total_price),
        order_date: item.order_date || orderDate || null,
        delivery_date: item.delivery_date || deliveryDate || null,
        supplier: item.supplier.trim() || null,
      }))

      const res = await Network.request({
        url: isEdit ? `/api/orders/${order?.id}/full` : '/api/orders/full',
        method: isEdit ? 'PUT' : 'POST',
        data: {
          header: headerPayload,
          items: itemsPayload,
          operator_id: sessionUser?.id,
          removeMissing: false,
        },
      })
      const body = res.data as any
      if (body?.code === 200) {
        // 新建时若选了工序模板，创建成功后自动套用到新订单（编辑模式走"立即套用"按钮）
        const newOrderId = (body?.data as any)?.id as number | undefined
        if (!isEdit && templateId && newOrderId) {
          try {
            const tplRes = await Network.request({
              url: `/api/orders/${newOrderId}/apply-process-template`,
              method: 'POST',
              data: { mode: templateMode, templateIds: [Number(templateId)] },
            })
            const tplBody = tplRes.data as any
            if (tplBody?.code !== 200) console.error('[订单编辑] 新建后套用工序模板失败:', tplBody?.msg)
          } catch (err) {
            console.error('[订单编辑] 新建后套用工序模板失败:', err)
          }
        }
        Taro.showToast({
          title: isEdit ? '订单已更新' : templateId ? '订单已创建，已套用工序模板' : '订单已创建',
          icon: 'none',
        })
        onSaved()
        onOpenChange(false)
      } else {
        const remoteIssues = Array.isArray(body?.data?.issues) ? (body.data.issues as DraftIssue[]) : []
        setIssues(remoteIssues)
        setErrorMsg(extractApiMessage(body, '保存失败'))
      }
    } catch (err) {
      console.error('[订单编辑] 保存失败:', err)
      setErrorMsg('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  const gridTemplate = '40px 1.1fr 1fr 1fr 0.8fr 0.9fr 0.8fr 0.9fr 0.9fr 96px'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={{ maxWidth: '1080px', width: '96vw' }}>
        <DialogHeader>
          <DialogTitle>
            <Text style={{ fontSize: '16px', fontWeight: 600 }}>{isEdit ? '编辑订单（订单头 + 零件明细）' : '新建订单（订单头 + 零件明细）'}</Text>
          </DialogTitle>
        </DialogHeader>

        <View style={{ maxHeight: '62vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* 订单头 */}
          <View style={{ border: '1px solid #E6EAF2', borderRadius: '10px', padding: '12px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033' }}>订单头（管商务与总交付）</Text>
              {isEdit ? (
                <Badge variant="outline">
                  <Text style={{ fontSize: '10px', color: '#637089' }}>当前状态只读，改动请走「高级操作」</Text>
                </Badge>
              ) : null}
            </View>

            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>订单号 / PO号 *</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  value={orderNo}
                  disabled={isEdit}
                  placeholder="例如 PO-1001"
                  onInput={(e) => setOrderNo(e.detail.value)}
                />
                {headerIssue('order_no') ? <Text style={{ fontSize: '10px', color: '#DC2626' }}>{headerIssue('order_no')}</Text> : null}
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>客户名称 *</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  value={customerName}
                  placeholder="例如 东莞XX精密"
                  onInput={(e) => setCustomerName(e.detail.value)}
                />
                {headerIssue('customer_name') ? <Text style={{ fontSize: '10px', color: '#DC2626' }}>{headerIssue('customer_name')}</Text> : null}
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>产品 / 项目名称</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  value={productName}
                  placeholder="可不填"
                  onInput={(e) => setProductName(e.detail.value)}
                />
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>下单日期</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  value={orderDate}
                  placeholder="2026-01-01"
                  onInput={(e) => setOrderDate(toDateOnly(e.detail.value) || e.detail.value)}
                />
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>要求交期 *（统一口径）</Text>
                <Input
                  className="w-full"
                  style={{ fontSize: '13px' }}
                  value={deliveryDate}
                  placeholder="2026-12-19"
                  onInput={(e) => setDeliveryDate(toDateOnly(e.detail.value) || e.detail.value)}
                />
                {headerIssue('delivery_date') ? <Text style={{ fontSize: '10px', color: '#DC2626' }}>{headerIssue('delivery_date')}</Text> : null}
              </View>

              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '11px', color: '#637089' }}>优先级</Text>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>
            </View>

            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '10px' }}>
              <Text style={{ fontSize: '11px', color: '#637089' }}>订单备注</Text>
              <Input
                className="w-full"
                style={{ fontSize: '13px' }}
                value={description}
                placeholder="特殊要求、包装方式等"
                onInput={(e) => setDescription(e.detail.value)}
              />
            </View>
          </View>

          {/* 零件明细 */}
          <View style={{ border: '1px solid #E6EAF2', borderRadius: '10px', padding: '12px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033' }}>零件明细（管生产与追踪）</Text>
                <Text style={{ fontSize: '11px', color: '#637089' }}>
                  {items.length} 行 · 合计数量 {totalQuantity} · 合计金额 ¥{totalAmount.toLocaleString('zh-CN')}
                </Text>
              </View>
              <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                <Button variant="outline" onClick={() => setItems((prev) => [...prev, createItemRow()])} style={{ height: '30px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                    <Plus size={13} color="#637089" />
                    <Text style={{ fontSize: '12px' }}>加一行</Text>
                  </View>
                </Button>
              </View>
            </View>

            <View style={{ overflowX: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
              <View style={{ minWidth: '980px' }}>
                <View style={{ display: 'grid', gridTemplateColumns: gridTemplate, gap: '6px', padding: '8px 10px', backgroundColor: '#F6F8FB' }}>
                  {['', '料号 *', '图号', '材质/规格', '颜色', '后处理', '数量 *', '单价', '总价', '交期'].map((h, i) => (
                    <Text key={`${h}-${i}`} style={{ fontSize: '11px', fontWeight: 600, color: '#637089' }}>{h}</Text>
                  ))}
                </View>

                {items.map((item, index) => (
                  <View key={item.key} style={{ borderTop: '1px solid #F0F3F7' }}>
                    <View style={{ display: 'grid', gridTemplateColumns: gridTemplate, gap: '6px', padding: '6px 10px', alignItems: 'center' }}>
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '2px' }}>
                        <Text style={{ fontSize: '11px', color: '#98A2B3' }}>{index + 1}</Text>
                        <View onClick={() => setItems((prev) => (prev.length > 1 ? prev.filter((row) => row.key !== item.key) : prev))}>
                          <Trash2 size={13} color={items.length > 1 ? '#DC2626' : '#D6DBE3'} />
                        </View>
                      </View>
                      {(['item_no', 'drawing_no', 'material', 'material_color', 'surface_treatment', 'quantity', 'unit_price', 'total_price'] as Array<keyof DraftItem>).map((field) => (
                        <View key={field} style={{ width: '100%' }}>
                          <Input
                            className="w-full"
                            style={{ fontSize: '12px' }}
                            value={String(item[field] ?? '')}
                            placeholder={field === 'total_price' ? '自动算' : ''}
                            onInput={(e) => updateItem(item.key, field, e.detail.value)}
                          />
                        </View>
                      ))}
                      <View style={{ width: '100%' }}>
                        <Input
                          className="w-full"
                          style={{ fontSize: '12px' }}
                          value={item.delivery_date}
                          placeholder="默认同订单交期"
                          onInput={(e) => updateItem(item.key, 'delivery_date', toDateOnly(e.detail.value) || e.detail.value)}
                        />
                      </View>
                    </View>

                    <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', padding: '0 10px 8px' }}>
                      <View style={{ width: '100%' }}>
                        <Input
                          className="w-full"
                          style={{ fontSize: '12px' }}
                          value={item.supplier}
                          placeholder="供应商 / 外协厂（可选）"
                          onInput={(e) => updateItem(item.key, 'supplier', e.detail.value)}
                        />
                      </View>
                      <View style={{ width: '100%' }}>
                        <Input
                          className="w-full"
                          style={{ fontSize: '12px' }}
                          value={item.remark_requirement}
                          placeholder="备注要求（可选）"
                          onInput={(e) => updateItem(item.key, 'remark_requirement', e.detail.value)}
                        />
                      </View>
                    </View>

                    {itemIssue(index, 'item_no') || itemIssue(index, 'quantity') ? (
                      <Text style={{ fontSize: '10px', color: '#DC2626', padding: '0 10px 6px', display: 'block' }}>
                        {[itemIssue(index, 'item_no'), itemIssue(index, 'quantity')].filter(Boolean).join('；')}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>

            {/* 套用工序模板 */}
            <View style={{ marginTop: '10px', padding: '10px', backgroundColor: '#F6F8FB', borderRadius: '8px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <Wand size={14} color="#2F6BFF" />
                <Text style={{ fontSize: '12px', color: '#152033' }}>一键套用常用工序模板</Text>
                <Select value={templateId} onValueChange={setTemplateId}>
                  <SelectTrigger style={{ minWidth: '180px' }}>
                    <SelectValue placeholder="选择工序模板" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((tpl) => (
                      <SelectItem key={tpl.id} value={String(tpl.id)}>{tpl.process_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={templateMode} onValueChange={(value) => setTemplateMode(value as 'append' | 'replace')}>
                  <SelectTrigger style={{ minWidth: '130px' }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="append">补齐（保留已有）</SelectItem>
                    <SelectItem value="replace">替换全部工序</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="outline" onClick={handleApplyTemplate} disabled={applying || !isEdit} style={{ height: '30px' }}>
                  <Text style={{ fontSize: '12px' }}>{applying ? '套用中...' : isEdit ? '立即套用' : '保存时自动套用'}</Text>
                </Button>
              </View>
              <Text style={{ fontSize: '10px', color: '#637089', display: 'block', marginTop: '6px' }}>
                工序只决定生产走哪几道（CNC / 外协 / 检验等），不影响订单头与明细数据。
              </Text>
            </View>
          </View>

          {errorMsg ? (
            <View style={{ padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px' }}>
              <Text style={{ fontSize: '12px', color: '#DC2626' }}>{errorMsg}</Text>
            </View>
          ) : null}
        </View>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            <Text>取消</Text>
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            <Text style={{ color: '#FFFFFF' }}>{saving ? '保存中...' : isEdit ? '保存修改' : '创建订单'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
