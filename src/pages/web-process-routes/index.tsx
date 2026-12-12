import { WebLayout } from '@/web/layout'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Search, RefreshCw, Upload, Route, Ellipsis } from 'lucide-react-taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BulkImportDialog } from '@/web/bulk-import-dialog'
import './index.css'

interface ProcessRoute {
  id: number
  part_id: string
  process_name: string
  process_type?: string
  sequence_order?: number
  is_required?: boolean
  estimated_hours?: number
  supplier_id?: number | null
  remark?: string
  parts?: { part_id: string; part_no?: string; part_name?: string }
  suppliers?: { id: number; name: string }
}

interface Supplier {
  id: number
  name: string
}

const TYPE_META: Record<string, { label: string; className: string }> = {
  internal: { label: '内部', className: 'bg-slate-100 text-slate-600 border-slate-200' },
  outsource: { label: '外发（表处）', className: 'bg-violet-50 text-violet-600 border-violet-200' },
}

const IMPORT_COLUMNS = [
  { key: 'part_no', label: '零件号', required: true, aliases: ['零件', '零件ID', '零件编号', 'part_id'] },
  { key: 'part_name', label: '零件名称', aliases: ['名称', '品名'] },
  { key: 'process_name', label: '工序名称', required: true, aliases: ['工序', '工艺', '工序名'] },
  { key: 'process_type', label: '工序类型', aliases: ['类型', '内外', '外发/内部'] },
  { key: 'sequence_order', label: '顺序', aliases: ['序号', '工序顺序'] },
  { key: 'is_required', label: '是否必选', aliases: ['必选', '必选工序'] },
  { key: 'estimated_hours', label: '预计工时', aliases: ['工时', '预计工时(h)'] },
  { key: 'supplier_name', label: '供应商', aliases: ['外发供应商', '厂家'] },
  { key: 'remark', label: '备注', aliases: ['说明'] },
]

const EMPTY_FORM = {
  part_no: '',
  process_name: '',
  process_type: 'internal',
  sequence_order: '',
  is_required: 'true',
  estimated_hours: '',
  supplier_id: '',
  remark: '',
}

export function WebProcessRoutesContent() {
  const [routes, setRoutes] = useState<ProcessRoute[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'internal' | 'outsource'>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editingRoute, setEditingRoute] = useState<ProcessRoute | null>(null)
  const [form, setForm] = useState({ ...EMPTY_FORM })

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [routeRes, supplierRes] = await Promise.all([
        Network.request({ url: '/api/process-routes' }),
        Network.request({ url: '/api/suppliers' }),
      ])
      console.log('[工艺路线] 列表:', routeRes.data?.data?.length, routeRes.data?.data?.slice?.(0, 3))
      setRoutes((routeRes.data?.data || []) as ProcessRoute[])
      setSuppliers((supplierRes.data?.data || []) as Supplier[])
    } catch (error) {
      console.error('[工艺路线] 加载失败:', error)
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const filteredRoutes = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase()
    return routes.filter((route) => {
      if (typeFilter !== 'all' && (route.process_type || 'internal') !== typeFilter) return false
      if (!keyword) return true
      return [route.process_name, route.parts?.part_name, route.parts?.part_no, route.part_id]
        .some((value) => String(value || '').toLowerCase().includes(keyword))
    })
  }, [routes, searchTerm, typeFilter])

  const stats = useMemo(() => {
    const outsourceCount = routes.filter((route) => (route.process_type || 'internal') === 'outsource').length
    const partCount = new Set(routes.map((route) => route.part_id)).size
    return { total: routes.length, outsourceCount, partCount }
  }, [routes])

  const openCreate = () => {
    setEditingRoute(null)
    setForm({ ...EMPTY_FORM })
    setFormOpen(true)
  }

  const openEdit = (route: ProcessRoute) => {
    setEditingRoute(route)
    setForm({
      part_no: route.parts?.part_no || route.part_id,
      process_name: route.process_name,
      process_type: route.process_type || 'internal',
      sequence_order: String(route.sequence_order ?? ''),
      is_required: route.is_required === false ? 'false' : 'true',
      estimated_hours: String(route.estimated_hours ?? ''),
      supplier_id: route.supplier_id ? String(route.supplier_id) : '',
      remark: route.remark || '',
    })
    setFormOpen(true)
  }

  const handleSubmit = async () => {
    if (!form.part_no.trim() || !form.process_name.trim()) {
      Taro.showToast({ title: '请填写零件号和工序名称', icon: 'none' })
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        part_no: form.part_no.trim(),
        process_name: form.process_name.trim(),
        process_type: form.process_type,
        sequence_order: Number(form.sequence_order) || 0,
        is_required: form.is_required === 'true',
        estimated_hours: Number(form.estimated_hours) || 0,
        supplier_id: form.supplier_id ? Number(form.supplier_id) : undefined,
        remark: form.remark,
      }
      console.log('[工艺路线] 提交:', payload)
      const res = editingRoute
        ? await Network.request({ url: `/api/process-routes/${editingRoute.id}`, method: 'PUT', data: payload })
        : await Network.request({ url: '/api/process-routes', method: 'POST', data: payload })
      console.log('[工艺路线] 提交结果:', res.data)
      if (res.data?.code !== 200) {
        Taro.showToast({ title: res.data?.msg || res.data?.message || '保存失败', icon: 'none' })
        return
      }
      Taro.showToast({ title: editingRoute ? '更新成功' : '创建成功', icon: 'success' })
      setFormOpen(false)
      setEditingRoute(null)
      void loadAll()
    } catch (error) {
      console.error('[工艺路线] 提交失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (route: ProcessRoute) => {
    try {
      await Network.request({ url: `/api/process-routes/${route.id}`, method: 'DELETE' })
      Taro.showToast({ title: '已删除', icon: 'success' })
      void loadAll()
    } catch (error) {
      console.error('[工艺路线] 删除失败:', error)
      Taro.showToast({ title: '删除失败', icon: 'none' })
    }
  }

  const handleImport = async (importRows: Record<string, string>[]) => {
    console.log('[工艺路线] 批量导入行数:', importRows.length, importRows.slice(0, 3))
    const res = await Network.request({
      url: '/api/process-routes/batch',
      method: 'POST',
      data: { rows: importRows },
    })
    console.log('[工艺路线] 批量导入结果:', res.data)
    void loadAll()
    return res.data?.data || {}
  }

  const renderType = (route: ProcessRoute) => {
    const meta = TYPE_META[route.process_type || 'internal'] || TYPE_META.internal
    return (
      <Badge variant="outline" className={meta.className}>
        <Text className="text-xs">{meta.label}</Text>
      </Badge>
    )
  }

  return (
    <View className="flex flex-col gap-5 px-8 py-6">
      <View className="flex items-center justify-between">
        <View>
          <Text className="block text-xl font-semibold text-foreground">工艺路线</Text>
          <Text className="block text-sm text-muted-foreground mt-1">
            按零件维护加工工序，标记为「外发」的工序（如阳极氧化、电镀、热处理）会作为外发需求来源
          </Text>
        </View>
        <View className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void loadAll()}>
            <RefreshCw size={14} color="#637089" />
            <Text className="text-sm">刷新</Text>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload size={14} color="#2F6BFF" />
            <Text className="text-sm">批量导入</Text>
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus size={14} color="#FFFFFF" />
            <Text className="text-sm">新增工序</Text>
          </Button>
        </View>
      </View>

      <View className="grid grid-cols-3 gap-3">
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">工序总数</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">{stats.total}</Text>
        </View>
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">外发（表处）工序</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">{stats.outsourceCount}</Text>
        </View>
        <View className="rounded-xl border border-border bg-card p-4">
          <Text className="block text-xs text-muted-foreground">覆盖零件数</Text>
          <Text className="block text-2xl font-semibold text-foreground mt-1">{stats.partCount}</Text>
        </View>
      </View>

      <View className="flex items-center gap-3">
        <View className="w-80">
          <View className="flex items-center gap-2 rounded-lg border border-input bg-background px-3">
            <Search size={16} color="#8A93A6" />
            <Input
              className="h-10 w-full border-0 bg-transparent px-0 text-sm"
              placeholder="搜索工序名称 / 零件号 / 零件名称"
              value={searchTerm}
              onInput={(e) => setSearchTerm(e.detail.value)}
            />
          </View>
        </View>
        <View className="flex items-center gap-1">
          {([
            { key: 'all', label: '全部' },
            { key: 'internal', label: '内部' },
            { key: 'outsource', label: '外发' },
          ] as const).map((item) => (
            <Button
              key={item.key}
              variant={typeFilter === item.key ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setTypeFilter(item.key)}
            >
              <Text className="text-sm">{item.label}</Text>
            </Button>
          ))}
        </View>
      </View>

      <View className="rounded-xl border border-border bg-card overflow-hidden">
        <Table minWidth={980}>
          <TableHeader>
            <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
              <TableHead className="w-32">
                <Text className="text-xs font-semibold text-muted-foreground">零件号</Text>
              </TableHead>
              <TableHead>
                <Text className="text-xs font-semibold text-muted-foreground">工序名称</Text>
              </TableHead>
              <TableHead className="w-28">
                <Text className="text-xs font-semibold text-muted-foreground">类型</Text>
              </TableHead>
              <TableHead className="w-20 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">顺序</Text>
              </TableHead>
              <TableHead className="w-20">
                <Text className="text-xs font-semibold text-muted-foreground">必选</Text>
              </TableHead>
              <TableHead className="w-24 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">工时</Text>
              </TableHead>
              <TableHead className="w-40">
                <Text className="text-xs font-semibold text-muted-foreground">供应商</Text>
              </TableHead>
              <TableHead className="w-40 text-right">
                <Text className="text-xs font-semibold text-muted-foreground">操作</Text>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8}>
                  <View className="flex items-center justify-center w-full py-12">
                    <Text className="text-sm text-muted-foreground">加载中...</Text>
                  </View>
                </TableCell>
              </TableRow>
            ) : filteredRoutes.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8}>
                  <View className="flex flex-col items-center justify-center w-full py-16">
                    <Route size={36} color="#C7CDDA" />
                    <Text className="block text-sm text-muted-foreground mt-3">暂无工艺路线</Text>
                    <Text className="block text-xs text-muted-foreground mt-1">
                      可以批量导入 Excel，或手动新增零件工序
                    </Text>
                  </View>
                </TableCell>
              </TableRow>
            ) : (
              filteredRoutes.map((route) => (
                <TableRow key={route.id}>
                  <TableCell className="w-32">
                    <Text className="block text-sm font-medium text-foreground">
                      {route.parts?.part_no || route.part_id}
                    </Text>
                    {route.parts?.part_name ? (
                      <Text className="block text-xs text-muted-foreground mt-1">{route.parts.part_name}</Text>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <Text className="block text-sm text-foreground">{route.process_name}</Text>
                    {route.remark ? (
                      <Text className="block text-xs text-muted-foreground mt-1">{route.remark}</Text>
                    ) : null}
                  </TableCell>
                  <TableCell className="w-28">{renderType(route)}</TableCell>
                  <TableCell className="w-20 text-right">
                    <Text className="text-sm text-foreground">{route.sequence_order ?? 0}</Text>
                  </TableCell>
                  <TableCell className="w-20">
                    <Text className="text-sm text-muted-foreground">{route.is_required === false ? '可选' : '必选'}</Text>
                  </TableCell>
                  <TableCell className="w-24 text-right">
                    <Text className="text-sm text-muted-foreground">
                      {route.estimated_hours ? `${route.estimated_hours}h` : '-'}
                    </Text>
                  </TableCell>
                  <TableCell className="w-40">
                    <Text className="text-sm text-muted-foreground">{route.suppliers?.name || '-'}</Text>
                  </TableCell>
                  <TableCell className="w-40 text-right">
                    <View className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" className="px-2" onClick={() => openEdit(route)}>
                        <Text className="text-sm">编辑</Text>
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger>
                          <Button variant="ghost" size="sm" className="h-9 w-9 px-0">
                            <Ellipsis size={18} color="#4B5563" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleDelete(route)}>
                            <Text className="text-sm text-red-600">删除工序</Text>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </View>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </View>

      <BulkImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title="批量导入工艺路线"
        description="一行一个工序，零件号不存在时自动建档；相同「零件 + 工序名称」的记录按新数据覆盖。"
        columns={IMPORT_COLUMNS}
        sample="4B59B76	支架	CNC 加工	内部	1	是	1.5		"
        hint="工序类型可填 内部 / 外发（也支持 表处、表面处理、热处理、外协）；是否必选填 是 / 否。"
        templateName="工艺路线导入"
        onSubmit={handleImport}
      />

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              <Text className="block text-lg font-semibold text-foreground">
                {editingRoute ? '编辑工序' : '新增工序'}
              </Text>
            </DialogTitle>
          </DialogHeader>
          <View className="flex flex-col gap-3">
            <View className="grid grid-cols-2 gap-3">
              <View>
                <Label>
                  <Text className="text-sm">零件号 *</Text>
                </Label>
                <Input
                  className="mt-2"
                  placeholder="如 4B59B76"
                  value={form.part_no}
                  onInput={(e) => setForm({ ...form, part_no: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">工序名称 *</Text>
                </Label>
                <Input
                  className="mt-2"
                  placeholder="如 阳极氧化"
                  value={form.process_name}
                  onInput={(e) => setForm({ ...form, process_name: e.detail.value })}
                />
              </View>
            </View>

            <View className="grid grid-cols-3 gap-3">
              <View>
                <Label>
                  <Text className="text-sm">工序类型</Text>
                </Label>
                <Select value={form.process_type} onValueChange={(value: string) => setForm({ ...form, process_type: value })}>
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder="选择类型" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="internal">内部</SelectItem>
                    <SelectItem value="outsource">外发（表处）</SelectItem>
                  </SelectContent>
                </Select>
              </View>
              <View>
                <Label>
                  <Text className="text-sm">顺序</Text>
                </Label>
                <Input
                  className="mt-2"
                  type="number"
                  placeholder="1"
                  value={form.sequence_order}
                  onInput={(e) => setForm({ ...form, sequence_order: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">是否必选</Text>
                </Label>
                <Select value={form.is_required} onValueChange={(value: string) => setForm({ ...form, is_required: value })}>
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder="必选" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">必选</SelectItem>
                    <SelectItem value="false">可选</SelectItem>
                  </SelectContent>
                </Select>
              </View>
            </View>

            <View className="grid grid-cols-2 gap-3">
              <View>
                <Label>
                  <Text className="text-sm">预计工时（h）</Text>
                </Label>
                <Input
                  className="mt-2"
                  type="digit"
                  placeholder="0"
                  value={form.estimated_hours}
                  onInput={(e) => setForm({ ...form, estimated_hours: e.detail.value })}
                />
              </View>
              <View>
                <Label>
                  <Text className="text-sm">外发供应商</Text>
                </Label>
                <Select value={form.supplier_id} onValueChange={(value: string) => setForm({ ...form, supplier_id: value })}>
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder="仅外发工序需要" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((supplier) => (
                      <SelectItem key={supplier.id} value={String(supplier.id)}>
                        {supplier.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </View>
            </View>

            <View>
              <Label>
                <Text className="text-sm">备注</Text>
              </Label>
              <Textarea
                className="mt-2"
                placeholder="选填"
                value={form.remark}
                onInput={(e) => setForm({ ...form, remark: e.detail.value })}
              />
            </View>
          </View>
          <DialogFooter>
            <View className="flex items-center justify-end gap-2 w-full">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                <Text className="text-sm">取消</Text>
              </Button>
              <Button onClick={() => void handleSubmit()} disabled={submitting}>
                <Text className="text-sm">{submitting ? '保存中...' : '保存'}</Text>
              </Button>
            </View>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  )
}

export default function WebProcessRoutes() {
  return (
    <WebLayout>
      <WebProcessRoutesContent />
    </WebLayout>
  )
}
