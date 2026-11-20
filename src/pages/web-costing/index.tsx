import { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Network } from '@/network'
import {
  Calculator,
  ChevronDown,
  ChevronUp,
  Coins,
  FileUp,
  ListChecks,
  Package,
  PiggyBank,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Trash2,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react-taro'

interface PurchaseRow {
  id?: number
  po_no?: string | null
  line_no?: string | null
  category?: string
  seq?: number | null
  supplier?: string | null
  purchase_no?: string | null
  order_date?: string | null
  material_type?: string | null
  color?: string | null
  spec?: string | null
  unit?: string | null
  quantity?: number
  unit_price?: number
  amount?: number
  tax_rate?: string | null
  delivery_date?: string | null
  remark?: string | null
}

interface CostLine {
  order_item_id: number
  order_id: number
  order_no?: string | null
  item_no?: string | null
  drawing_no?: string | null
  material?: string | null
  thumbnail?: string | null
  quantity: number
  unit_price: number
  revenue: number
  material_cost: number
  part_cost: number
  total_cost: number
  cost_per_unit: number
  gross_profit: number
  margin: number
  purchase_count: number
  purchases: PurchaseRow[]
}

interface CostSummary {
  line_count: number
  quantity: number
  revenue: number
  material_cost: number
  part_cost: number
  total_cost: number
  gross_profit: number
  gross_margin: number
  cost_per_unit: number
  unpriced_count: number
}

interface CostingResp {
  po_no: string | null
  summary: CostSummary
  lines: CostLine[]
  orphan_purchases: PurchaseRow[]
}

interface PoOption {
  po_no: string
  row_count: number
  line_count: number
  amount: number
  has_material: boolean
  has_part: boolean
}

interface ParseResult {
  po_no: string
  category: string
  title: string
  count: number
  total_amount: number
  priced_count: number
  items: PurchaseRow[]
  warnings: string[]
}

interface AddForm {
  po_no: string
  line_no: string
  category: string
  supplier: string
  purchase_no: string
  material_type: string
  spec: string
  unit: string
  quantity: string
  unit_price: string
  remark: string
}

const EMPTY_FORM: AddForm = {
  po_no: '',
  line_no: '',
  category: 'material',
  supplier: '',
  purchase_no: '',
  material_type: '',
  spec: '',
  unit: '',
  quantity: '1',
  unit_price: '',
  remark: '',
}

const COLUMNS = '44px 96px 120px 56px 84px 96px 100px 100px 100px 88px 96px 70px 64px'

function money(value: number | null | undefined): string {
  const num = Number(value || 0)
  return `¥${num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function percent(value: number | null | undefined): string {
  return `${Number(value || 0).toFixed(1)}%`
}

/** 单价是否尚未回签（0 或空都算未报价） */
function isUnpriced(row: PurchaseRow): boolean {
  return Number(row.unit_price || 0) <= 0
}

export default function WebCostingPage() {
  const [poOptions, setPoOptions] = useState<PoOption[]>([])
  const [activePo, setActivePo] = useState('')
  const [costing, setCosting] = useState<CostingResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [drafts, setDrafts] = useState<Record<number, { unit_price: string; amount: string }>>({})

  const [showImport, setShowImport] = useState(false)
  const [preview, setPreview] = useState<ParseResult | null>(null)
  const [importPo, setImportPo] = useState('')
  const [importCategory, setImportCategory] = useState('material')
  const [parsing, setParsing] = useState(false)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState<AddForm>(EMPTY_FORM)
  const [savingAdd, setSavingAdd] = useState(false)

  const [batchMode, setBatchMode] = useState(false)
  const [selected, setSelected] = useState<Record<number, boolean>>({})
  const [batchPrice, setBatchPrice] = useState('')
  const [batchSupplier, setBatchSupplier] = useState('')
  const [batching, setBatching] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  const loadPoOptions = useCallback(async () => {
    try {
      const res = await Network.request({ url: '/api/purchase/po-list', method: 'GET' })
      const list = ((res.data?.data as PoOption[]) || []).slice()
      setPoOptions(list)
      setActivePo((prev) => prev || list[0]?.po_no || '')
    } catch {
      Taro.showToast({ title: '采购单列表加载失败', icon: 'none' })
    }
  }, [])

  const loadCosting = useCallback(async (poNo: string) => {
    setLoading(true)
    try {
      const url = poNo ? `/api/purchase/costing?po_no=${encodeURIComponent(poNo)}` : '/api/purchase/costing'
      const res = await Network.request({ url, method: 'GET' })
      setCosting((res.data?.data as CostingResp) || null)
    } catch {
      Taro.showToast({ title: '成本数据加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadPoOptions()
  }, [loadPoOptions])

  useDidShow(() => {
    if (!Taro.getStorageSync('userInfo')?.id) {
      Taro.redirectTo({ url: '/pages/web-login/index' })
    }
  })

  useEffect(() => {
    if (activePo) void loadCosting(activePo)
  }, [activePo, loadCosting])

  const handlePickFile = () => {
    fileRef.current?.click()
  }

  const handleFileChange = async (event: { target: { files?: FileList | null; value: string } }) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setParsing(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await Network.request({
        url: '/api/purchase/parse',
        method: 'POST',
        data: formData,
      })
      const data = res.data?.data as ParseResult | undefined
      if (!data) {
        Taro.showToast({ title: '解析失败', icon: 'none' })
        return
      }
      setPreview(data)
      setImportPo(data.po_no || activePo || '')
      setImportCategory(data.category || 'material')
    } catch {
      Taro.showToast({ title: '解析失败，请确认表格格式', icon: 'none' })
    } finally {
      setParsing(false)
    }
  }

  const handleCommit = async () => {
    if (!preview) return
    if (!importPo.trim()) {
      Taro.showToast({ title: '请填写 PO 单号', icon: 'none' })
      return
    }
    setImporting(true)
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      await Network.request({
        url: '/api/purchase/import',
        method: 'POST',
        data: {
          po_no: importPo.trim(),
          category: importCategory,
          replace: true,
          items: preview.items,
          operator_id: userInfo?.id,
        },
      })
      Taro.showToast({ title: '导入成功', icon: 'success' })
      setShowImport(false)
      setPreview(null)
      setActivePo(importPo.trim())
      await loadPoOptions()
      await loadCosting(importPo.trim())
    } catch {
      Taro.showToast({ title: '导入失败', icon: 'none' })
    } finally {
      setImporting(false)
    }
  }

  /** 打开「新增成本」弹窗：默认带上当前 PO 与对应料号 */
  const openAddDialog = (line?: CostLine, category?: string) => {
    setAddForm({
      ...EMPTY_FORM,
      po_no: activePo,
      line_no: line?.item_no || '',
      category: category || 'material',
      material_type: line?.material || '',
      quantity: line ? String(line.quantity) : '1',
    })
    setShowAdd(true)
  }

  const handleAddSubmit = async () => {
    if (!addForm.po_no.trim()) {
      Taro.showToast({ title: '请填写 PO 单号', icon: 'none' })
      return
    }
    if (!addForm.line_no.trim()) {
      Taro.showToast({ title: '请填写料号', icon: 'none' })
      return
    }
    if (Number(addForm.quantity || 0) <= 0) {
      Taro.showToast({ title: '数量必须大于 0', icon: 'none' })
      return
    }
    setSavingAdd(true)
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      await Network.request({
        url: '/api/purchase/items',
        method: 'POST',
        data: {
          po_no: addForm.po_no.trim(),
          line_no: addForm.line_no.trim(),
          category: addForm.category,
          supplier: addForm.supplier.trim(),
          purchase_no: addForm.purchase_no.trim(),
          material_type: addForm.material_type.trim(),
          spec: addForm.spec.trim(),
          unit: addForm.unit.trim(),
          quantity: Number(addForm.quantity || 0),
          unit_price: Number(addForm.unit_price || 0),
          remark: addForm.remark.trim(),
          operator_id: userInfo?.id,
        },
      })
      Taro.showToast({ title: '已新增成本', icon: 'success' })
      setShowAdd(false)
      setAddForm(EMPTY_FORM)
      await loadPoOptions()
      await loadCosting(activePo)
    } catch {
      Taro.showToast({ title: '新增失败', icon: 'none' })
    } finally {
      setSavingAdd(false)
    }
  }

  const handleDraftChange = (row: PurchaseRow, field: 'unit_price' | 'amount', value: string) => {
    if (!row.id) return
    setDrafts((prev) => ({
      ...prev,
      [row.id as number]: {
        unit_price: prev[row.id as number]?.unit_price ?? String(row.unit_price || ''),
        amount: prev[row.id as number]?.amount ?? String(row.amount || ''),
        [field]: value,
      },
    }))
  }

  const handleSavePurchase = async (row: PurchaseRow) => {
    if (!row.id) return
    const draft = drafts[row.id]
    const userInfo = Taro.getStorageSync('userInfo')
    // 只有用户手动改过金额才提交金额，否则交给后端按「单价 × 数量」重算
    const amountChanged = !!draft && draft.amount !== String(row.amount ?? '')
    try {
      await Network.request({
        url: `/api/purchase/items/${row.id}`,
        method: 'PATCH',
        data: {
          unit_price: draft?.unit_price !== undefined ? Number(draft.unit_price || 0) : row.unit_price,
          amount: amountChanged ? Number(draft?.amount || 0) : undefined,
          operator_id: userInfo?.id,
        },
      })
      Taro.showToast({ title: '已保存', icon: 'success' })
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[row.id as number]
        return next
      })
      await loadCosting(activePo)
    } catch {
      Taro.showToast({ title: '保存失败', icon: 'none' })
    }
  }

  const toggleExpand = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const allPurchaseIds = (costing?.lines || [])
    .flatMap((line) => line.purchases.map((row) => row.id))
    .filter((id): id is number => typeof id === 'number')
  const selectedIds = Object.keys(selected)
    .map((key) => Number(key))
    .filter((id) => selected[id])

  const toggleSelect = (id?: number) => {
    if (!id) return
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const toggleSelectAll = () => {
    if (allPurchaseIds.length && selectedIds.length === allPurchaseIds.length) {
      setSelected({})
      return
    }
    setSelected(Object.fromEntries(allPurchaseIds.map((id) => [id, true])) as Record<number, boolean>)
  }

  /** 批量修改：同一个 patch 应用到所有勾选行（单价会按各自数量重算金额） */
  const applyBatch = async (patch: PurchaseRow) => {
    if (!selectedIds.length) {
      Taro.showToast({ title: '请先勾选采购行', icon: 'none' })
      return
    }
    setBatching(true)
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const res = await Network.request({
        url: '/api/purchase/items/batch',
        method: 'PATCH',
        data: { ids: selectedIds, patch, operator_id: userInfo?.id },
      })
      console.log('[purchase batch update]', res.data)
      Taro.showToast({ title: `已更新 ${selectedIds.length} 行`, icon: 'success' })
      setBatchPrice('')
      setBatchSupplier('')
      setSelected({})
      await loadCosting(activePo)
      await loadPoOptions()
    } catch {
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatching(false)
    }
  }

  const applyBatchDelete = async () => {
    if (!selectedIds.length) return
    setBatching(true)
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      await Network.request({
        url: '/api/purchase/items/batch-delete',
        method: 'POST',
        data: { ids: selectedIds, operator_id: userInfo?.id },
      })
      Taro.showToast({ title: `已删除 ${selectedIds.length} 行`, icon: 'success' })
      setShowDeleteConfirm(false)
      setSelected({})
      await loadCosting(activePo)
      await loadPoOptions()
    } catch {
      Taro.showToast({ title: '批量删除失败', icon: 'none' })
    } finally {
      setBatching(false)
    }
  }

  const summary = costing?.summary
  const noPurchase = (summary?.line_count || 0) > 0 && !costing?.lines.some((line) => line.purchase_count > 0)
  const summaryCards = [
    { label: '销售额', value: money(summary?.revenue), color: '#2F6BFF', icon: Coins, hint: '' },
    {
      label: '材料成本',
      value: money(summary?.material_cost),
      color: '#F59E0B',
      icon: Package,
      hint: (summary?.unpriced_count || 0) > 0 ? '含待报价行' : '',
    },
    {
      label: '配件成本',
      value: money(summary?.part_cost),
      color: '#8B5CF6',
      icon: Wrench,
      hint: '',
    },
    {
      label: '总成本',
      value: money(summary?.total_cost),
      color: '#0F766E',
      icon: Calculator,
      hint: (summary?.unpriced_count || 0) > 0 ? '未含待报价' : '',
    },
    {
      label: '毛利',
      value: money(summary?.gross_profit),
      color: '#10B981',
      icon: PiggyBank,
      hint: (summary?.unpriced_count || 0) > 0 ? '估算值' : '',
    },
    {
      label: '毛利率',
      value: percent(summary?.gross_margin),
      color: (summary?.unpriced_count || 0) > 0 ? '#B45309' : '#EF4444',
      icon: RotateCw,
      hint: (summary?.unpriced_count || 0) > 0 ? '待补价后重算' : '',
    },
  ]

  return (
    <WebLayout title="成本核算">
      <View style={{ padding: '20px', paddingBottom: batchMode ? '80px' : '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* 工具栏 */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <Calculator size={18} color="#2F6BFF" />
                <Text style={{ fontSize: '15px', fontWeight: 600, color: '#1B2437' }}>采购成本核算</Text>
              </View>
              <Select value={activePo} onValueChange={(value) => setActivePo(value)}>
                <SelectTrigger style={{ width: '300px', height: '36px' }}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {poOptions.length === 0 ? (
                    <SelectItem value="__empty__">暂无订单</SelectItem>
                  ) : (
                    poOptions.map((option) => (
                      <SelectItem key={option.po_no} value={option.po_no}>
                        {option.po_no}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <View style={{ flex: 1 }} />
              <Button variant="outline" onClick={() => void loadCosting(activePo)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <RefreshCw size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>刷新</Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => openAddDialog()} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Plus size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>新增成本</Text>
                </View>
              </Button>
              <Button
                variant={batchMode ? 'default' : 'outline'}
                onClick={() => {
                  const next = !batchMode
                  setBatchMode(next)
                  setSelected({})
                  setBatchPrice('')
                  setBatchSupplier('')
                  // 进入批量模式时展开所有料号，方便直接勾选采购行
                  setExpanded(
                    next && costing
                      ? (Object.fromEntries(
                          costing.lines.map((line) => [String(line.order_item_id), true]),
                        ) as Record<string, boolean>)
                      : {},
                  )
                }}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ListChecks size={14} color={batchMode ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '13px', color: batchMode ? '#FFFFFF' : '#1B2437' }}>
                    {batchMode ? '退出批量' : '批量修改'}
                  </Text>
                </View>
              </Button>
              <Button onClick={() => setShowImport(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <FileUp size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>导入采购表</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* 汇总 */}
        <View style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '12px' }}>
          {summaryCards.map((card) => {
            const Icon = card.icon
            return (
              <Card key={card.label}>
                <CardContent style={{ padding: '14px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Icon size={14} color={card.color} />
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{card.label}</Text>
                  </View>
                  <Text
                    className="block"
                    style={{ marginTop: '6px', fontSize: '19px', fontWeight: 700, color: card.color }}
                  >
                    {card.value}
                  </Text>
                  {!!card.hint && (
                    <Text className="block" style={{ marginTop: '2px', fontSize: '11px', color: '#B45309' }}>
                      {card.hint}
                    </Text>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </View>

        {summary && summary.unpriced_count > 0 && (
          <View
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: '#FFFBEB',
              border: '1px solid #FDE68A',
            }}
          >
            <TriangleAlert size={16} color="#F59E0B" />
            <Text style={{ fontSize: '13px', color: '#92400E' }}>
              有 {summary.unpriced_count} 行采购还没有单价（待供应商报价回签），这些行的成本暂按「待报价」显示、不计入合计；
              补录单价后毛利与毛利率会自动重算
            </Text>
          </View>
        )}

        {/* 明细 */}
        <Card>
          <CardContent style={{ padding: '0' }}>
            <View style={{ overflowX: 'auto' }}>
              <View style={{ minWidth: '1120px' }}>
                <View
                  style={{
                    display: 'grid',
                    gridTemplateColumns: COLUMNS,
                    gap: '8px',
                    padding: '12px 16px',
                    backgroundColor: '#F6F8FB',
                    borderBottom: '1px solid #E6EAF2',
                  }}
                >
                  {['图', '料号', '图纸号', '数量', '售价', '销售额', '材料成本', '配件成本', '总成本', '单件成本', '毛利', '毛利率', '采购'].map(
                    (header) => (
                      <Text key={header} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>
                        {header}
                      </Text>
                    ),
                  )}
                </View>

                {loading && (
                  <View style={{ padding: '40px', display: 'flex', justifyContent: 'center' }}>
                    <Text style={{ fontSize: '13px', color: '#8A94A6' }}>加载中…</Text>
                  </View>
                )}

                {!loading && (!costing || costing.lines.length === 0) && (
                  <View style={{ padding: '44px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <Calculator size={26} color="#C7D0DE" />
                    <Text style={{ fontSize: '13px', color: '#8A94A6' }}>
                      该 PO 还没有零件明细，先到「订单管理」导入零件明细后再核算成本
                    </Text>
                  </View>
                )}

                {!loading &&
                  costing?.lines.map((line) => {
                    const key = String(line.order_item_id)
                    const open = !!expanded[key]
                    const materialRows = line.purchases.filter((row) => (row.category || 'material') !== 'part')
                    const partRows = line.purchases.filter((row) => (row.category || 'material') === 'part')
                    const materialUnpriced = materialRows.some(isUnpriced)
                    const partUnpriced = partRows.some(isUnpriced)
                    const lineUnpriced = materialUnpriced || partUnpriced
                    return (
                      <View key={key} style={{ borderBottom: '1px solid #F1F4F9' }}>
                        <View
                          style={{
                            display: 'grid',
                            gridTemplateColumns: COLUMNS,
                            gap: '8px',
                            padding: '10px 16px',
                            alignItems: 'center',
                          }}
                        >
                          {line.thumbnail ? (
                            <Image
                              src={line.thumbnail}
                              mode="aspectFill"
                              style={{ width: '34px', height: '34px', borderRadius: '6px', border: '1px solid #E6EAF2' }}
                            />
                          ) : (
                            <View
                              style={{
                                width: '34px',
                                height: '34px',
                                borderRadius: '6px',
                                backgroundColor: '#F6F8FB',
                                border: '1px dashed #D6DEEA',
                              }}
                            />
                          )}
                          <Text style={{ fontSize: '13px', fontWeight: 600, color: '#1B2437' }}>{line.item_no || '-'}</Text>
                          <Text style={{ fontSize: '12px', color: '#637089' }}>
                            {(line.drawing_no || '-').slice(0, 14)}
                          </Text>
                          <Text style={{ fontSize: '12px', color: '#1B2437' }}>{line.quantity}</Text>
                          <Text style={{ fontSize: '12px', color: '#1B2437' }}>{money(line.unit_price)}</Text>
                          <Text style={{ fontSize: '12px', fontWeight: 600, color: '#2F6BFF' }}>{money(line.revenue)}</Text>

                          {/* 材料成本 */}
                          {materialUnpriced ? (
                            <Text style={{ fontSize: '12px', color: '#B45309' }}>
                              {line.material_cost > 0 ? `${money(line.material_cost)} +待报价` : '待报价'}
                            </Text>
                          ) : (
                            <Text style={{ fontSize: '12px', color: '#B45309' }}>{money(line.material_cost)}</Text>
                          )}

                          {/* 配件成本 */}
                          {partUnpriced ? (
                            <Text style={{ fontSize: '12px', color: '#7C3AED' }}>
                              {line.part_cost > 0 ? `${money(line.part_cost)} +待报价` : '待报价'}
                            </Text>
                          ) : (
                            <Text style={{ fontSize: '12px', color: '#7C3AED' }}>{money(line.part_cost)}</Text>
                          )}

                          <Text style={{ fontSize: '12px', color: '#0F766E' }}>
                            {lineUnpriced ? '估算中' : money(line.total_cost)}
                          </Text>
                          <Text style={{ fontSize: '12px', color: '#0F766E' }}>
                            {lineUnpriced ? '—' : money(line.cost_per_unit)}
                          </Text>
                          <Text
                            style={{
                              fontSize: '12px',
                              fontWeight: 600,
                              color: lineUnpriced ? '#8A94A6' : line.gross_profit >= 0 ? '#10B981' : '#EF4444',
                            }}
                          >
                            {lineUnpriced ? '—' : money(line.gross_profit)}
                          </Text>
                          <Badge
                            style={{
                              backgroundColor: line.margin >= 30 ? '#ECFDF5' : line.margin >= 10 ? '#FFFBEB' : '#FEF2F2',
                              color: line.margin >= 30 ? '#047857' : line.margin >= 10 ? '#B45309' : '#B91C1C',
                              fontSize: '11px',
                            }}
                          >
                            {percent(line.margin)}
                          </Badge>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => toggleExpand(key)}
                            style={{ height: '26px', padding: '0 6px' }}
                          >
                            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '2px' }}>
                              {open ? <ChevronUp size={12} color="#637089" /> : <ChevronDown size={12} color="#637089" />}
                              <Text style={{ fontSize: '11px', color: '#637089' }}>{line.purchase_count}</Text>
                            </View>
                          </Button>
                        </View>

                        {open && (
                          <View style={{ padding: '4px 16px 14px', backgroundColor: '#FAFBFD' }}>
                            {line.purchases.length === 0 ? (
                              <Text style={{ fontSize: '12px', color: '#8A94A6' }}>该料号还没有采购记录</Text>
                            ) : (
                              line.purchases.map((row) => {
                                const draft = row.id ? drafts[row.id] : undefined
                                const isPart = (row.category || 'material') === 'part'
                                const unpriced = isUnpriced(row)
                                return (
                                  <View
                                    key={String(row.id)}
                                    style={{
                                      display: 'grid',
                                      gridTemplateColumns: batchMode
                                        ? '24px 58px 1.2fr 1.4fr 1.6fr 56px 84px 92px 96px'
                                        : '58px 1.2fr 1.4fr 1.6fr 56px 84px 92px 96px',
                                      gap: '8px',
                                      alignItems: 'center',
                                      padding: '8px 0',
                                      borderTop: '1px dashed #E6EAF2',
                                    }}
                                  >
                                    {batchMode && (
                                      <Checkbox
                                        checked={!!selected[row.id as number]}
                                        onCheckedChange={() => toggleSelect(row.id)}
                                      />
                                    )}
                                    <Badge
                                      style={{
                                        backgroundColor: isPart ? '#F5F3FF' : '#FFFBEB',
                                        color: isPart ? '#7C3AED' : '#B45309',
                                        fontSize: '11px',
                                      }}
                                    >
                                      {isPart ? '配件' : '原料'}
                                    </Badge>
                                    <Text style={{ fontSize: '12px', color: '#1B2437' }}>
                                      {(row.supplier || '未填供应商').slice(0, 16)}
                                    </Text>
                                    <Text style={{ fontSize: '11px', color: '#8A94A6' }}>
                                      {row.purchase_no || '—'}
                                    </Text>
                                    <Text style={{ fontSize: '11px', color: '#637089' }}>
                                      {(row.material_type || row.spec || '—').slice(0, 22)}
                                    </Text>
                                    <Text style={{ fontSize: '12px', color: '#1B2437' }}>
                                      {row.quantity}
                                      {row.unit || ''}
                                    </Text>
                                    <View>
                                      <Input
                                        value={draft?.unit_price ?? (unpriced ? '' : String(row.unit_price ?? ''))}
                                        type="digit"
                                        placeholder="待报价"
                                        onInput={(event) => handleDraftChange(row, 'unit_price', event.detail.value)}
                                        style={{ height: '28px', fontSize: '12px' }}
                                      />
                                    </View>
                                    <View>
                                      <Input
                                        value={draft?.amount ?? (unpriced ? '' : String(row.amount ?? ''))}
                                        type="digit"
                                        placeholder="自动计算"
                                        onInput={(event) => handleDraftChange(row, 'amount', event.detail.value)}
                                        style={{ height: '28px', fontSize: '12px' }}
                                      />
                                    </View>
                                    <Button
                                      variant={draft ? 'default' : 'outline'}
                                      size="sm"
                                      onClick={() => void handleSavePurchase(row)}
                                      style={{ height: '28px' }}
                                    >
                                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px' }}>
                                        <Save size={11} color={draft ? '#FFFFFF' : '#637089'} />
                                        <Text style={{ fontSize: '11px', color: draft ? '#FFFFFF' : '#637089' }}>
                                          {unpriced ? '补价' : '保存'}
                                        </Text>
                                      </View>
                                    </Button>
                                  </View>
                                )
                              })
                            )}
                            <View style={{ display: 'flex', flexDirection: 'row', gap: '8px', paddingTop: '10px' }}>
                              <Button variant="outline" size="sm" onClick={() => openAddDialog(line, 'material')} style={{ height: '28px' }}>
                                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px' }}>
                                  <Plus size={11} color="#637089" />
                                  <Text style={{ fontSize: '11px', color: '#637089' }}>加原料成本</Text>
                                </View>
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => openAddDialog(line, 'part')} style={{ height: '28px' }}>
                                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px' }}>
                                  <Plus size={11} color="#637089" />
                                  <Text style={{ fontSize: '11px', color: '#637089' }}>加配件成本</Text>
                                </View>
                              </Button>
                            </View>
                          </View>
                        )}
                      </View>
                    )
                  })}
              </View>
            </View>
          </CardContent>
        </Card>

        {/* 批量操作条（勾选采购行后固定在底部） */}
        {batchMode && (
          <View
            style={{
              position: 'fixed',
              left: 220,
              right: 0,
              bottom: 0,
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 20px',
              backgroundColor: '#FFFFFF',
              borderTop: '1px solid #E6EAF2',
              boxShadow: '0 -4px 16px rgba(15, 36, 68, 0.06)',
              zIndex: 100,
            }}
          >
            <Text style={{ fontSize: '13px', fontWeight: 600, color: '#1B2437' }}>
              已选 {selectedIds.length} / {allPurchaseIds.length} 行
            </Text>
            <Button variant="outline" size="sm" onClick={toggleSelectAll} style={{ height: '28px' }}>
              <Text style={{ fontSize: '12px' }}>
                {allPurchaseIds.length > 0 && selectedIds.length === allPurchaseIds.length ? '清空选择' : '全选'}
              </Text>
            </Button>
            <View style={{ width: '110px' }}>
              <Input
                value={batchPrice}
                type="digit"
                placeholder="批量单价"
                onInput={(event) => setBatchPrice(event.detail.value)}
                style={{ height: '28px', fontSize: '12px' }}
              />
            </View>
            <Button
              size="sm"
              disabled={batching || !batchPrice}
              onClick={() => void applyBatch({ unit_price: Number(batchPrice || 0) })}
              style={{ height: '28px' }}
            >
              <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用单价</Text>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={batching}
              onClick={() => void applyBatch({ unit_price: 0 })}
              style={{ height: '28px' }}
            >
              <Text style={{ fontSize: '12px' }}>标记待报价</Text>
            </Button>
            <View style={{ width: '170px' }}>
              <Input
                value={batchSupplier}
                placeholder="批量供应商"
                onInput={(event) => setBatchSupplier(event.detail.value)}
                style={{ height: '28px', fontSize: '12px' }}
              />
            </View>
            <Button
              size="sm"
              disabled={batching || !batchSupplier.trim()}
              onClick={() => void applyBatch({ supplier: batchSupplier.trim() })}
              style={{ height: '28px' }}
            >
              <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用供应商</Text>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={batching}
              onClick={() => void applyBatch({ category: 'material' })}
              style={{ height: '28px' }}
            >
              <Text style={{ fontSize: '12px' }}>设为原料</Text>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={batching}
              onClick={() => void applyBatch({ category: 'part' })}
              style={{ height: '28px' }}
            >
              <Text style={{ fontSize: '12px' }}>设为配件</Text>
            </Button>
            <View style={{ flex: 1 }} />
            <Button
              variant="destructive"
              size="sm"
              disabled={batching || !selectedIds.length}
              onClick={() => setShowDeleteConfirm(true)}
              style={{ height: '28px' }}
            >
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '3px' }}>
                <Trash2 size={12} color="#FFFFFF" />
                <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>批量删除</Text>
              </View>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setBatchMode(false)
                setSelected({})
                setExpanded({})
              }}
              style={{ height: '28px', padding: '0 8px' }}
            >
              <X size={12} color="#637089" />
            </Button>
          </View>
        )}

        {noPurchase && (
          <View
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: '#F6F8FB',
              border: '1px solid #E6EAF2',
            }}
          >
            <TriangleAlert size={16} color="#637089" />
            <Text style={{ fontSize: '13px', color: '#637089' }}>
              这个 PO 还没有任何采购记录：可以点右上角「新增成本」逐条录入，或「导入采购表」用 Excel 批量导入
            </Text>
          </View>
        )}
      </View>

      {/* 新增成本弹窗 */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent style={{ maxWidth: '600px' }}>
          <DialogHeader>
            <DialogTitle>新增一条采购成本</DialogTitle>
            <DialogDescription>单价可以留空（待供应商报价），先记数量与料号，后面再补价</DialogDescription>
          </DialogHeader>

          <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  PO 单号
                </Text>
                <Input
                  value={addForm.po_no}
                  placeholder="如 PO-C1632405-1026573"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, po_no: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  料号
                </Text>
                <Input
                  value={addForm.line_no}
                  placeholder="如 981226"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, line_no: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
                {(costing?.lines || []).length > 0 && (
                  <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                    {(costing?.lines || []).slice(0, 8).map((line) => (
                      <Button
                        key={String(line.order_item_id)}
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setAddForm((prev) => ({
                            ...prev,
                            line_no: line.item_no || '',
                            material_type: prev.material_type || line.material || '',
                            quantity: prev.quantity === '1' ? String(line.quantity) : prev.quantity,
                          }))
                        }
                        style={{ height: '22px', padding: '0 6px' }}
                      >
                        <Text style={{ fontSize: '11px', color: '#637089' }}>{line.item_no}</Text>
                      </Button>
                    ))}
                  </View>
                )}
              </View>
            </View>

            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  成本类别
                </Text>
                <Select
                  value={addForm.category}
                  onValueChange={(value) => setAddForm((prev) => ({ ...prev, category: value }))}
                >
                  <SelectTrigger style={{ height: '34px' }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="material">原材料</SelectItem>
                    <SelectItem value="part">配件</SelectItem>
                  </SelectContent>
                </Select>
              </View>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  供应商
                </Text>
                <Input
                  value={addForm.supplier}
                  placeholder="如 东莞市仟凯金属科技有限公司"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, supplier: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
            </View>

            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  数量
                </Text>
                <Input
                  value={addForm.quantity}
                  type="digit"
                  placeholder="数量"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, quantity: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  单价（可留空）
                </Text>
                <Input
                  value={addForm.unit_price}
                  type="digit"
                  placeholder="待报价"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, unit_price: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  单位
                </Text>
                <Input
                  value={addForm.unit}
                  placeholder="件/个/张"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, unit: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
            </View>

            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  材料/名称
                </Text>
                <Input
                  value={addForm.material_type}
                  placeholder="如 铝合金6061-T6"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, material_type: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
              <View>
                <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                  规格
                </Text>
                <Input
                  value={addForm.spec}
                  placeholder="如 50×50×120"
                  onInput={(event) => setAddForm((prev) => ({ ...prev, spec: event.detail.value }))}
                  style={{ height: '34px', fontSize: '13px' }}
                />
              </View>
            </View>

            <View>
              <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                备注
              </Text>
              <Input
                value={addForm.remark}
                placeholder="如 淘宝采购、含运费"
                onInput={(event) => setAddForm((prev) => ({ ...prev, remark: event.detail.value }))}
                style={{ height: '34px', fontSize: '13px' }}
              />
            </View>

            <Text style={{ fontSize: '12px', color: '#8A94A6' }}>
              金额 = 数量 × 单价，留空即按数量自动计算
            </Text>

            <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="outline" onClick={() => setShowAdd(false)} style={{ height: '34px' }}>
                <Text style={{ fontSize: '13px' }}>取消</Text>
              </Button>
              <Button onClick={handleAddSubmit} disabled={savingAdd} style={{ height: '34px' }}>
                <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>{savingAdd ? '保存中…' : '确认新增'}</Text>
              </Button>
            </View>
          </View>
        </DialogContent>
      </Dialog>

      {/* 导入对话框 */}
      <Dialog open={showImport} onOpenChange={setShowImport}>
        <DialogContent style={{ maxWidth: '640px' }}>
          <DialogHeader>
            <DialogTitle>导入采购明细</DialogTitle>
            <DialogDescription>
              支持「原材料采购明细」与「配件采购明细」两种表，列名有「序号/原料厂商/采购单号/零件号/数量/单价/金额」即可
            </DialogDescription>
          </DialogHeader>

          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />

          <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Button variant="outline" onClick={handlePickFile} disabled={parsing} style={{ height: '40px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <FileUp size={15} color="#637089" />
                <Text style={{ fontSize: '13px' }}>{parsing ? '解析中…' : preview ? '重新选择文件' : '选择 Excel 文件'}</Text>
              </View>
            </Button>

            {preview && (
              <>
                <View style={{ display: 'flex', flexDirection: 'row', gap: '10px' }}>
                  <View style={{ flex: 1 }}>
                    <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                      PO 单号
                    </Text>
                    <Input
                      value={importPo}
                      placeholder="如 PO-C1632405-1026573"
                      onInput={(event) => setImportPo(event.detail.value)}
                      style={{ height: '34px', fontSize: '13px' }}
                    />
                  </View>
                  <View style={{ width: '160px' }}>
                    <Text className="block" style={{ fontSize: '12px', color: '#637089', marginBottom: '4px' }}>
                      采购类别
                    </Text>
                    <Select value={importCategory} onValueChange={(value) => setImportCategory(value)}>
                      <SelectTrigger style={{ height: '34px' }}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="material">原材料</SelectItem>
                        <SelectItem value="part">配件</SelectItem>
                      </SelectContent>
                    </Select>
                  </View>
                </View>

                <View
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    gap: '16px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#F6F8FB',
                  }}
                >
                  <Text style={{ fontSize: '12px', color: '#637089' }}>行数 {preview.count}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>
                    合计 {money(preview.total_amount)}
                  </Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>
                    已报价 {preview.priced_count} 行
                  </Text>
                </View>

                {preview.warnings.length > 0 && (
                  <View
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#FFFBEB',
                      border: '1px solid #FDE68A',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    {preview.warnings.slice(0, 4).map((warning) => (
                      <Text key={warning} style={{ fontSize: '12px', color: '#92400E' }}>
                        {warning}
                      </Text>
                    ))}
                  </View>
                )}

                <View style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid #E6EAF2', borderRadius: '8px' }}>
                  {preview.items.slice(0, 12).map((row, index) => (
                    <View
                      key={`${row.line_no}-${index}`}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '80px 1.4fr 1.2fr 50px 70px 80px',
                        gap: '8px',
                        padding: '7px 10px',
                        borderTop: index === 0 ? 'none' : '1px solid #F1F4F9',
                      }}
                    >
                      <Text style={{ fontSize: '12px', color: '#1B2437' }}>{row.line_no || '-'}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{(row.supplier || '-').slice(0, 14)}</Text>
                      <Text style={{ fontSize: '11px', color: '#637089' }}>{(row.material_type || '-').slice(0, 14)}</Text>
                      <Text style={{ fontSize: '11px', color: '#1B2437' }}>{row.quantity}</Text>
                      <Text style={{ fontSize: '11px', color: isUnpriced(row) ? '#B45309' : '#1B2437' }}>
                        {isUnpriced(row) ? '待报价' : money(row.unit_price)}
                      </Text>
                      <Text style={{ fontSize: '11px', color: isUnpriced(row) ? '#8A94A6' : '#2F6BFF' }}>
                        {isUnpriced(row) ? '—' : money(row.amount)}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: '8px' }}>
                  <Button variant="outline" onClick={() => setShowImport(false)} style={{ height: '34px' }}>
                    <Text style={{ fontSize: '13px' }}>取消</Text>
                  </Button>
                  <Button onClick={handleCommit} disabled={importing} style={{ height: '34px' }}>
                    <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>
                      {importing ? '导入中…' : `确认导入 ${preview.count} 行`}
                    </Text>
                  </Button>
                </View>
              </>
            )}
          </View>
        </DialogContent>
      </Dialog>
      {/* 批量删除确认 */}
      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent style={{ maxWidth: '420px' }}>
          <DialogHeader>
            <DialogTitle>确认删除 {selectedIds.length} 条采购记录？</DialogTitle>
            <DialogDescription>删除后这些成本不再计入该 PO 的核算，操作不可撤销</DialogDescription>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', gap: '8px' }}>
            <Button variant="outline" onClick={() => setShowDeleteConfirm(false)} style={{ height: '34px' }}>
              <Text style={{ fontSize: '13px' }}>取消</Text>
            </Button>
            <Button variant="destructive" onClick={applyBatchDelete} disabled={batching} style={{ height: '34px' }}>
              <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>{batching ? '删除中…' : '确认删除'}</Text>
            </Button>
          </View>
        </DialogContent>
      </Dialog>
    </WebLayout>
  )
}
