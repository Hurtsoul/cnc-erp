import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components'
import { useState, useEffect, useRef } from 'react'
import Taro from '@tarojs/taro'
import { Search, Plus, Package, CircleCheck, Clock, CircleX, ShoppingCart, Upload, FileSpreadsheet, Download } from 'lucide-react-taro'
import { Network } from '@/network'
import { Input } from '@/components/ui/input'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import * as XLSX from 'xlsx'
import './index.css'

interface PurchaseLine {
  id: number
  part_no?: string
  unit_price?: number
  tax_rate?: string
  remark?: string
  material: string
  material_size: string
  color: string
  quantity: number
  unit: string
  amount: number
  weight_kg: number
  receipt_status: boolean
  receipt_time: string
  receipt_by: string
  delivery_date: string
}

interface PurchaseOrder {
  id: number
  po_no: string
  supplier_id: number
  supplier_name: string
  order_date: string
  status: string
  assigned_to: string
  remark: string
  created_at: string
  lines: PurchaseLine[]
}

export function WebPurchaseContent() {
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [showBulkCreate, setShowBulkCreate] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [currentOrder, setCurrentOrder] = useState<PurchaseOrder | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // 创建表单
  const [formData, setFormData] = useState({
    po_no: '',
    supplier_id: 0,
    order_date: '',
    assigned_to: '',
    remark: '',
    lines: []
  })

  useEffect(() => {
    loadOrders()
  }, [])

  const loadOrders = async () => {
    try {
      const res = await Network.request({
        url: '/api/purchase',
        method: 'GET'
      })
      if (res.data.code === 200) {
        const list = (res.data.data || []).map((item: any) => ({
          ...item,
          supplier_name: item.supplier_name || item.suppliers?.name || '',
        }))
        setOrders(list)
      }
    } catch (error) {
      console.error('加载采购单失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async () => {
    if (!formData.po_no || !formData.supplier_id || !formData.order_date) {
      Taro.showToast({ title: '请填写必填项', icon: 'none' })
      return
    }

    try {
      const res = await Network.request({
        url: '/api/purchase',
        method: 'POST',
        data: formData
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: '创建成功', icon: 'success' })
        setShowCreateModal(false)
        setFormData({ po_no: '', supplier_id: 0, order_date: '', assigned_to: '', remark: '', lines: [] })
        loadOrders()
      } else {
        Taro.showToast({ title: res.data.msg || '创建失败', icon: 'none' })
      }
    } catch (error) {
      console.error('创建采购单失败:', error)
      Taro.showToast({ title: '创建失败', icon: 'none' })
    }
  }

  // 批量创建处理
  const handleBulkCreate = async (rows: Record<string, string>[]) => {
    try {
      const res = await Network.request({
        url: '/api/purchase/batch',
        method: 'POST',
        data: { orders: rows }
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: `成功创建 ${rows.length} 条采购单`, icon: 'success' })
        loadOrders()
      } else {
        Taro.showToast({ title: res.data.msg || '批量创建失败', icon: 'none' })
      }
    } catch (error) {
      console.error('批量创建失败:', error)
      Taro.showToast({ title: '批量创建失败', icon: 'none' })
    }
  }

  // Excel 导入处理：支持「采购明细台账」与「采购单列表」两种表
  const handleExcelImport = async (e: any) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      const data = await file.arrayBuffer()
      const workbook = XLSX.read(data, { cellDates: true })
      const sheetName = workbook.SheetNames[0]
      const sheet = workbook.Sheets[sheetName]
      const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, blankrows: false, defval: '' })

      const groups = parsePurchaseLedger(matrix)
      if (groups.length === 0) {
        Taro.showToast({ title: '未识别到有效采购数据', icon: 'none' })
        return
      }

      const totalLines = groups.reduce((sum, g) => sum + (g.lines?.length || 0), 0)
      const res = await Network.request({
        url: '/api/purchase/import',
        method: 'POST',
        data: { groups },
      })

      if (res.data?.code === 200) {
        Taro.showToast({
          title: `已导入 ${groups.length} 张采购单 / ${totalLines} 条明细`,
          icon: 'success',
        })
        setShowImportModal(false)
        loadOrders()
      } else {
        Taro.showToast({ title: res.data?.msg || '导入失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[采购导入] 失败:', error)
      Taro.showToast({ title: '导入失败，请检查文件格式', icon: 'none' })
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  // 下载 Excel 模板（与供应商台账一致）
  const downloadTemplate = () => {
    const templateData = [
      {
        序号: 1,
        原料厂商: '东莞市仟凯金属科技有限公司',
        采购单号: 'PO-C1632427-1035303',
        下单日期: '2026-11-17',
        零件号: '981258',
        材料种类: '铝合金6061-T6/T651',
        颜色: '',
        材料尺寸: '15*30*51',
        单位: '件',
        数量: 10,
        '单价（元）': 93.64,
        '金额（元）': 936.4,
        税率: '13%',
        交期: '2026-12-08',
        备注: '待供应商报价回签',
      },
    ]

    const ws = XLSX.utils.json_to_sheet(templateData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '物料明细台账')
    XLSX.writeFile(wb, '采购明细台账模板.xlsx')
  }

  const handleViewDetail = async (order: PurchaseOrder) => {
    setCurrentOrder(order)
    setShowDetailModal(true)
    // 列表接口不带明细，详情需单独拉取
    try {
      const res = await Network.request({ url: `/api/purchase/${order.id}`, method: 'GET' })
      const detail = res.data?.data
      if (detail) {
        setCurrentOrder({
          ...detail,
          supplier_name: detail.supplier_name || detail.suppliers?.name || '',
          lines: detail.purchase_lines || detail.lines || [],
        })
      }
    } catch (error) {
      console.error('[采购详情] 加载失败:', error)
    }
  }

  const handleReceipt = async (lineId: number) => {
    try {
      const res = await Network.request({
        url: `/api/purchase/lines/${lineId}/receipt`,
        method: 'POST',
        data: { receipt_by: '当前用户' }
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: '入库成功', icon: 'success' })
        loadOrders()
        if (currentOrder) {
          handleViewDetail(currentOrder)
        }
      }
    } catch (error) {
      console.error('入库失败:', error)
      Taro.showToast({ title: '入库失败', icon: 'none' })
    }
  }

  const handleStatusChange = async (orderId: number, status: string) => {
    try {
      const res = await Network.request({
        url: `/api/purchase/${orderId}/status`,
        method: 'PUT',
        data: { status }
      })
      if (res.data.code === 200) {
        Taro.showToast({ title: '状态更新成功', icon: 'success' })
        loadOrders()
      }
    } catch (error) {
      console.error('状态更新失败:', error)
      Taro.showToast({ title: '状态更新失败', icon: 'none' })
    }
  }

  const getStatusBadge = (status: string) => {
    const statusMap: Record<string, { color: string; icon: any; label: string }> = {
      ordered: { color: 'bg-blue-100 text-blue-600', icon: Clock, label: '已下单' },
      received: { color: 'bg-yellow-100 text-yellow-600', icon: Package, label: '已到货' },
      stocked: { color: 'bg-green-100 text-green-600', icon: CircleCheck, label: '已入库' }
    }
    const config = statusMap[status] || statusMap.ordered
    const Icon = config.icon
    return (
      <View className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs ${config.color}`}>
        <Icon size={12} />
        <Text>{config.label}</Text>
      </View>
    )
  }

  const filteredOrders = orders.filter(order => {
    const matchKeyword = !searchKeyword || 
      order.po_no.toLowerCase().includes(searchKeyword.toLowerCase()) ||
      order.supplier_name?.toLowerCase().includes(searchKeyword.toLowerCase()) ||
      order.assigned_to?.toLowerCase().includes(searchKeyword.toLowerCase())
    const matchStatus = statusFilter === 'all' || order.status === statusFilter
    return matchKeyword && matchStatus
  })

  if (loading) {
    return (
      <View className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Text className="text-gray-500">加载中...</Text>
      </View>
    )
  }

  return (
    <View className="min-h-screen bg-gray-50">
      {/* 头部 */}
      <View className="bg-white border-b border-gray-200 px-6 py-4">
        <View className="flex items-center justify-between mb-4">
          <View>
            <Text className="text-2xl font-bold text-gray-900 block">采购管理</Text>
            <Text className="text-sm text-gray-500 block mt-1">管理采购订单和入库</Text>
          </View>
          <View className="flex gap-2">
            <View 
              className="bg-green-500 text-white px-4 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-green-600"
              onClick={() => setShowImportModal(true)}
            >
              <Upload size={16} color="#FFFFFF" />
              <Text>导入 Excel</Text>
            </View>
            <View 
              className="bg-purple-500 text-white px-4 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-purple-600"
              onClick={() => setShowBulkCreate(true)}
            >
              <Plus size={16} color="#FFFFFF" />
              <Text>批量新增</Text>
            </View>
            <View 
              className="bg-blue-500 text-white px-4 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-blue-600"
              onClick={() => setShowCreateModal(true)}
            >
              <Plus size={16} color="#FFFFFF" />
              <Text>新建采购单</Text>
            </View>
          </View>
        </View>

        {/* 搜索和筛选 */}
        <View className="flex items-center gap-4">
          <View className="flex-1 relative">
            <Search size={16} color="#637089" className="absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg"
              placeholder="搜索采购单号、供应商、负责人..."
              value={searchKeyword}
              onInput={(e) => setSearchKeyword(e.detail.value)}
            />
          </View>
          <View className="flex gap-2">
            {['all', 'ordered', 'received', 'stocked'].map(status => (
              <View
                key={status}
                className={`px-4 py-2 rounded-lg cursor-pointer ${
                  statusFilter === status ? 'bg-blue-500 text-white' : 'bg-white text-gray-700 border border-gray-300'
                }`}
                onClick={() => setStatusFilter(status)}
              >
                <Text>{status === 'all' ? '全部' : status === 'ordered' ? '已下单' : status === 'received' ? '已到货' : '已入库'}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      {/* 采购单列表 */}
      <ScrollView scrollY className="h-[calc(100vh-200px)] px-6 py-4">
        {filteredOrders.length === 0 ? (
          <View className="bg-white rounded-lg p-12 text-center">
            <ShoppingCart size={48} color="#9CA3AF" className="mx-auto mb-2" />
            <Text className="text-gray-500 block">暂无采购单</Text>
          </View>
        ) : (
          <View className="space-y-3">
            {filteredOrders.map(order => (
              <View key={order.id} className="bg-white rounded-lg p-4 hover:shadow-md transition-shadow">
                <View className="flex items-start justify-between mb-3">
                  <View className="flex-1">
                    <View className="flex items-center gap-3 mb-2">
                      <Text className="text-lg font-semibold text-gray-900">{order.po_no}</Text>
                      {getStatusBadge(order.status)}
                    </View>
                    <Text className="text-sm text-gray-600 block">供应商：{order.supplier_name || '-'}</Text>
                    <Text className="text-sm text-gray-600 block">负责人：{order.assigned_to || '-'}</Text>
                    <Text className="text-sm text-gray-600 block">下单日期：{order.order_date || '-'}</Text>
                  </View>
                  <View className="flex gap-2">
                    <View 
                      className="px-3 py-1 bg-blue-50 text-blue-600 rounded cursor-pointer hover:bg-blue-100"
                      onClick={() => handleViewDetail(order)}
                    >
                      <Text className="text-sm">查看详情</Text>
                    </View>
                    {order.status === 'ordered' && (
                      <View 
                        className="px-3 py-1 bg-yellow-50 text-yellow-600 rounded cursor-pointer hover:bg-yellow-100"
                        onClick={() => handleStatusChange(order.id, 'received')}
                      >
                        <Text className="text-sm">标记到货</Text>
                      </View>
                    )}
                    {order.status === 'received' && (
                      <View 
                        className="px-3 py-1 bg-green-50 text-green-600 rounded cursor-pointer hover:bg-green-100"
                        onClick={() => handleStatusChange(order.id, 'stocked')}
                      >
                        <Text className="text-sm">标记入库</Text>
                      </View>
                    )}
                  </View>
                </View>
                {order.remark && (
                  <Text className="text-sm text-gray-500 block mt-2">备注：{order.remark}</Text>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* 创建采购单弹窗 */}
      {showCreateModal && (
        <View className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <View className="bg-white rounded-lg w-[600px] max-h-[80vh] overflow-y-auto">
            <View className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <Text className="text-xl font-semibold text-gray-900">新建采购单</Text>
              <View 
                className="text-gray-500 cursor-pointer hover:text-gray-700"
                onClick={() => setShowCreateModal(false)}
              >
                <CircleX size={24} color="#6B7280" />
              </View>
            </View>
            <View className="px-6 py-4 space-y-4">
              <View>
                <Text className="text-sm text-gray-700 block mb-2">采购单号 *</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="如：PO-2026-001"
                  value={formData.po_no}
                  onInput={(e) => setFormData({ ...formData, po_no: e.detail.value })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">供应商 ID *</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  type="number"
                  placeholder="输入供应商 ID"
                  value={formData.supplier_id.toString()}
                  onInput={(e) => setFormData({ ...formData, supplier_id: parseInt(e.detail.value) || 0 })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">下单日期 *</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="如：2026-11-23"
                  value={formData.order_date}
                  onInput={(e) => setFormData({ ...formData, order_date: e.detail.value })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">负责人</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="输入负责人姓名"
                  value={formData.assigned_to}
                  onInput={(e) => setFormData({ ...formData, assigned_to: e.detail.value })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 block mb-2">备注</Text>
                <Input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="输入备注信息"
                  value={formData.remark}
                  onInput={(e) => setFormData({ ...formData, remark: e.detail.value })}
                />
              </View>
            </View>
            <View className="px-6 py-4 border-t border-gray-200 flex justify-end gap-3">
              <View 
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg cursor-pointer hover:bg-gray-200"
                onClick={() => setShowCreateModal(false)}
              >
                <Text>取消</Text>
              </View>
              <View 
                className="px-4 py-2 bg-blue-500 text-white rounded-lg cursor-pointer hover:bg-blue-600"
                onClick={handleCreate}
              >
                <Text>创建</Text>
              </View>
            </View>
          </View>
        </View>
      )}

      {/* 批量创建弹窗 */}
      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title="批量新增采购单"
        description="一行一条采购单，从 Excel 复制粘贴即可（支持 Tab/竖线/逗号分隔）"
        fields={[
          { key: 'po_no', label: '采购单号', required: true, placeholder: 'PO-2026-001' },
          { key: 'supplier_id', label: '供应商ID', required: true, placeholder: '1' },
          { key: 'order_date', label: '下单日期', required: true, placeholder: '2026-11-24' },
          { key: 'assigned_to', label: '负责人', placeholder: '张三' },
          { key: 'remark', label: '备注', placeholder: '材料采购' },
        ]}
        sample="PO-2026-001	1	2026-11-24	张三	铝合金采购"
        hint="支持从 Excel 直接复制粘贴，列之间用 Tab 分隔"
        onSubmit={handleBulkCreate}
      />

      {/* 导入 Excel 弹窗 */}
      {showImportModal && (
        <View className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <View className="bg-white rounded-lg w-[500px]">
            <View className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <Text className="text-xl font-semibold text-gray-900">导入 Excel</Text>
              <View 
                className="text-gray-500 cursor-pointer hover:text-gray-700"
                onClick={() => setShowImportModal(false)}
              >
                <CircleX size={24} color="#6B7280" />
              </View>
            </View>
            <View className="px-6 py-6 space-y-4">
              <View className="bg-blue-50 rounded-lg p-4">
                <Text className="text-sm text-blue-700 block mb-2">导入说明：</Text>
                <Text className="text-sm text-blue-600 block">1. 支持供应商「采购明细台账」原表直接导入（原料厂商、采购单号、零件号、材料种类、材料尺寸、数量、单价、金额、税率、交期），系统自动按采购单号分组</Text>
                <Text className="text-sm text-blue-600 block">2. 必填字段：采购单号、供应商ID、下单日期</Text>
                <Text className="text-sm text-blue-600 block">3. 支持 .xlsx 和 .xls 格式；同一采购单重复导入不会重复生成明细</Text>
              </View>
              
              <View 
                className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center cursor-pointer hover:border-blue-400 hover:bg-blue-50"
                onClick={() => fileInputRef.current?.click()}
              >
                <FileSpreadsheet size={48} color="#9CA3AF" className="mx-auto mb-3" />
                <Text className="text-gray-600 block mb-2">点击选择 Excel 文件</Text>
                <Text className="text-sm text-gray-400 block">或将文件拖拽到此处</Text>
              </View>
              
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={handleExcelImport}
              />

              <View className="flex justify-center">
                <View 
                  className="flex items-center gap-2 text-blue-500 cursor-pointer hover:text-blue-600"
                  onClick={downloadTemplate}
                >
                  <Download size={16} color="#3B82F6" />
                  <Text className="text-sm">下载导入模板</Text>
                </View>
              </View>
            </View>
            <View className="px-6 py-4 border-t border-gray-200 flex justify-end">
              <View 
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg cursor-pointer hover:bg-gray-200"
                onClick={() => setShowImportModal(false)}
              >
                <Text>关闭</Text>
              </View>
            </View>
          </View>
        </View>
      )}

      {/* 详情弹窗 */}
      {showDetailModal && currentOrder && (
        <View className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <View className="bg-white rounded-lg w-[800px] max-h-[80vh] overflow-y-auto">
            <View className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <Text className="text-xl font-semibold text-gray-900">采购单详情 - {currentOrder.po_no}</Text>
              <View 
                className="text-gray-500 cursor-pointer hover:text-gray-700"
                onClick={() => setShowDetailModal(false)}
              >
                <CircleX size={24} color="#6B7280" />
              </View>
            </View>
            <View className="px-6 py-4">
              <View className="grid grid-cols-2 gap-4 mb-6">
                <View>
                  <Text className="text-sm text-gray-500 block">供应商</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.supplier_name || '-'}</Text>
                </View>
                <View>
                  <Text className="text-sm text-gray-500 block">负责人</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.assigned_to || '-'}</Text>
                </View>
                <View>
                  <Text className="text-sm text-gray-500 block">下单日期</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.order_date || '-'}</Text>
                </View>
                <View>
                  <Text className="text-sm text-gray-500 block">状态</Text>
                  <View className="mt-1">{getStatusBadge(currentOrder.status)}</View>
                </View>
              </View>
              {currentOrder.remark && (
                <View className="mb-6">
                  <Text className="text-sm text-gray-500 block mb-2">备注</Text>
                  <Text className="text-base text-gray-900 block">{currentOrder.remark}</Text>
                </View>
              )}
              <View>
                <Text className="text-lg font-semibold text-gray-900 block mb-3">采购明细</Text>
                {currentOrder.lines && currentOrder.lines.length > 0 ? (
                  <View className="border border-gray-200 rounded-lg overflow-hidden">
                    <View className="bg-gray-50 px-4 py-2 grid grid-cols-9 gap-2 text-xs font-semibold text-gray-700">
                      <Text>零件号</Text>
                      <Text>材料</Text>
                      <Text>尺寸</Text>
                      <Text>颜色</Text>
                      <Text>数量</Text>
                      <Text>单价</Text>
                      <Text>金额</Text>
                      <Text>税率</Text>
                      <Text>入库状态</Text>
                    </View>
                    {currentOrder.lines.map(line => (
                      <View key={line.id} className="px-4 py-3 grid grid-cols-9 gap-2 text-xs border-t border-gray-200 items-center">
                        <Text className="text-gray-900 font-medium">{line.part_no || '-'}</Text>
                        <Text className="text-gray-600">{line.material || '-'}</Text>
                        <Text className="text-gray-600">{line.material_size || '-'}</Text>
                        <Text className="text-gray-600">{line.color || '-'}</Text>
                        <Text className="text-gray-900">{line.quantity}{line.unit || ''}</Text>
                        <Text className="text-gray-600">¥{line.unit_price ?? 0}</Text>
                        <Text className="text-gray-900">¥{line.amount ?? 0}</Text>
                        <Text className="text-gray-600">{line.tax_rate || '-'}</Text>
                        <View>
                          {line.receipt_status ? (
                            <View className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-600 rounded-full text-xs">
                              <CircleCheck size={12} color="#16A34A" />
                              <Text>已入库</Text>
                            </View>
                          ) : (
                            <View 
                              className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-600 rounded-full text-xs cursor-pointer hover:bg-blue-200"
                              onClick={() => handleReceipt(line.id)}
                            >
                              <Package size={12} color="#2563EB" />
                              <Text>入库</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View className="bg-gray-50 rounded-lg p-8 text-center">
                    <Text className="text-gray-500">暂无明细</Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </View>
      )}
    </View>
  )
}


/** 表头别名映射：兼容不同供应商的采购台账列名 */
const HEADER_ALIASES: Record<string, string[]> = {
  supplier_name: ['原料厂商', '供应商', '供应商名称', '厂商'],
  po_no: ['采购单号', '采购订单号', 'PO单号', 'PO订单号', '订单号'],
  order_date: ['下单日期', '接单日期', '采购日期', '订单日期'],
  part_no: ['零件号', '零件号(行项号)', '料号', '零件编号'],
  material: ['材料种类', '材料', '材质'],
  color: ['颜色', '材料颜色'],
  material_size: ['材料尺寸', '规格', '尺寸'],
  unit: ['单位'],
  quantity: ['数量'],
  unit_price: ['单价（元）', '单价(元)', '单价'],
  amount: ['金额（元）', '金额(元)', '金额', '总价'],
  tax_rate: ['税率'],
  delivery_date: ['交期', '交货日期'],
  remark: ['备注', '备注要求'],
}

/** Excel 日期（序列号 / Date / 字符串）统一转 YYYY-MM-DD */
function normalizeExcelDate(value: any): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear()
    const m = `${value.getMonth() + 1}`.padStart(2, '0')
    const d = `${value.getDate()}`.padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (parsed) {
      return `${parsed.y}-${`${parsed.m}`.padStart(2, '0')}-${`${parsed.d}`.padStart(2, '0')}`
    }
  }
  const text = String(value).trim()
  const match = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  }
  return text || undefined
}

function toNumberValue(value: any): number {
  if (typeof value === 'number') return value
  const cleaned = String(value ?? '').replace(/[^\d.-]/g, '')
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : 0
}

/**
 * 解析采购明细台账：自动跳过标题行、定位表头行，按采购单号分组
 */
function parsePurchaseLedger(matrix: any[][]) {
  if (!matrix.length) return []

  // 找到包含「采购单号」的表头行
  let headerIndex = -1
  for (let i = 0; i < Math.min(matrix.length, 10); i += 1) {
    const row = matrix[i] || []
    const text = row.map((cell) => String(cell ?? '')).join('|')
    if (text.includes('采购单号') || text.includes('采购订单号')) {
      headerIndex = i
      break
    }
  }
  if (headerIndex === -1) return []

  const headerRow = matrix[headerIndex].map((cell) => String(cell ?? '').trim())
  const columnMap: Record<string, number> = {}
  Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
    const idx = headerRow.findIndex((head) => aliases.some((alias) => head === alias || head.includes(alias)))
    if (idx >= 0) columnMap[field] = idx
  })

  const pick = (row: any[], field: string) => {
    const idx = columnMap[field]
    if (idx === undefined) return ''
    return row[idx]
  }

  const groupMap = new Map<string, any>()
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const row = matrix[i] || []
    const poNo = String(pick(row, 'po_no') ?? '').trim()
    if (!poNo) continue
    // 跳过合计行
    if (poNo.includes('合计') || String(pick(row, 'part_no') ?? '').includes('合计')) continue

    const quantity = toNumberValue(pick(row, 'quantity'))
    const unitPrice = toNumberValue(pick(row, 'unit_price'))
    const amountRaw = pick(row, 'amount')
    const amount = amountRaw === '' || amountRaw === null || amountRaw === undefined
      ? quantity * unitPrice
      : toNumberValue(amountRaw)

    if (!groupMap.has(poNo)) {
      groupMap.set(poNo, {
        po_no: poNo,
        supplier_name: String(pick(row, 'supplier_name') ?? '').trim(),
        order_date: normalizeExcelDate(pick(row, 'order_date')),
        remark: '',
        lines: [],
      })
    }
    const group = groupMap.get(poNo)
    if (!group.supplier_name) {
      group.supplier_name = String(pick(row, 'supplier_name') ?? '').trim()
    }
    group.lines.push({
      part_no: String(pick(row, 'part_no') ?? '').trim(),
      material: String(pick(row, 'material') ?? '').trim(),
      material_size: String(pick(row, 'material_size') ?? '').trim(),
      color: String(pick(row, 'color') ?? '').trim(),
      unit: String(pick(row, 'unit') ?? '').trim() || '件',
      quantity,
      unit_price: unitPrice,
      amount,
      tax_rate: String(pick(row, 'tax_rate') ?? '').trim(),
      delivery_date: normalizeExcelDate(pick(row, 'delivery_date')),
      remark: String(pick(row, 'remark') ?? '').trim(),
    })
  }

  return Array.from(groupMap.values()).filter((group) => group.lines.length > 0)
}

// 默认导出：带 WebLayout 的完整页面
export default function WebPurchasePage() {
  return (
    <WebLayout>
      <WebPurchaseContent />
    </WebLayout>
  )
}
