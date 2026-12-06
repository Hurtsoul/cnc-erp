import { WebLayout } from '@/web/layout'
import { useMemo, useRef, useState } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { BulkImportDialog, type ImportColumn, type ImportResult } from '@/web/bulk-import-dialog'
import { Network } from '@/network'
import { Plus, Search, Pencil, Trash2, Package, Upload, ListChecks } from 'lucide-react-taro'

interface Part {
  id: number
  part_id: string
  part_no?: string
  drawing_no?: string
  part_name?: string
  material?: string
  material_color?: string
  raw_size?: string
  finished_size?: string
  weight_g?: number
  remark?: string
  created_at: string
}

export function WebPartsContent() {
  const [parts, setParts] = useState<Part[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')

  const [showFormDialog, setShowFormDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [currentPart, setCurrentPart] = useState<Part | null>(null)
  const [isEditMode, setIsEditMode] = useState(false)

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showBatchDeleteDialog, setShowBatchDeleteDialog] = useState(false)
  const [batchDeleting, setBatchDeleting] = useState(false)

  const [formData, setFormData] = useState({
    part_id: '',
    part_no: '',
    drawing_no: '',
    part_name: '',
    material: '',
    material_color: '',
    raw_size: '',
    finished_size: '',
    weight_g: '',
    remark: '',
  })

  const silentRef = useRef(false)

  useLiveSync(['parts'], () => fetchParts(), { silentRef })

  useDidShow(() => {
    fetchParts()
  })

  const fetchParts = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/parts', method: 'GET' })
      const data: Part[] = res.data?.data || res.data || []
      setParts(data)
    } catch (err) {
      console.error('[零件] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const filteredParts = keyword
    ? parts.filter(
        (p) =>
          p.part_id.toLowerCase().includes(keyword.toLowerCase()) ||
          p.part_no?.toLowerCase().includes(keyword.toLowerCase()) ||
          p.part_name?.toLowerCase().includes(keyword.toLowerCase()) ||
          p.material?.toLowerCase().includes(keyword.toLowerCase())
      )
    : parts

  const handleCreate = () => {
    setIsEditMode(false)
    setCurrentPart(null)
    setFormData({
      part_id: '',
      part_no: '',
      drawing_no: '',
      part_name: '',
      material: '',
      material_color: '',
      raw_size: '',
      finished_size: '',
      weight_g: '',
      remark: '',
    })
    setShowFormDialog(true)
  }

  const handleEdit = (part: Part) => {
    setIsEditMode(true)
    setCurrentPart(part)
    setFormData({
      part_id: part.part_id || '',
      part_no: part.part_no || '',
      drawing_no: part.drawing_no || '',
      part_name: part.part_name || '',
      material: part.material || '',
      material_color: part.material_color || '',
      raw_size: part.raw_size || '',
      finished_size: part.finished_size || '',
      weight_g: part.weight_g?.toString() || '',
      remark: part.remark || '',
    })
    setShowFormDialog(true)
  }

  const handleDelete = (part: Part) => {
    setCurrentPart(part)
    setShowDeleteDialog(true)
  }

  const handleSubmit = async () => {
    if (!formData.part_id.trim()) {
      alert('请输入零件ID')
      return
    }

    const payload = {
      part_id: formData.part_id,
      part_no: formData.part_no || null,
      drawing_no: formData.drawing_no || null,
      part_name: formData.part_name || null,
      material: formData.material || null,
      material_color: formData.material_color || null,
      raw_size: formData.raw_size || null,
      finished_size: formData.finished_size || null,
      weight_g: formData.weight_g ? parseFloat(formData.weight_g) : null,
      remark: formData.remark || null,
    }

    try {
      if (isEditMode && currentPart) {
        await Network.request({
          url: `/api/parts/${currentPart.id}`,
          method: 'PUT',
          data: payload,
        })
        alert('更新成功')
      } else {
        await Network.request({
          url: '/api/parts',
          method: 'POST',
          data: payload,
        })
        alert('创建成功')
      }
      setShowFormDialog(false)
      fetchParts()
    } catch (err) {
      console.error('[零件] 提交失败:', err)
      alert('提交失败')
    }
  }

  const confirmDelete = async () => {
    if (!currentPart) return
    try {
      const res = await Network.request({
        url: `/api/parts/${currentPart.id}`,
        method: 'DELETE',
      })
      if (res.data?.code !== 200) {
        alert(res.data?.msg || res.data?.message || '删除失败')
        return
      }
      alert('删除成功')
      setShowDeleteDialog(false)
      fetchParts()
    } catch (err) {
      console.error('[零件] 删除失败:', err)
      alert('删除失败')
    }
  }

  const importColumns: ImportColumn[] = useMemo(
    () => [
      { key: 'part_id', label: '零件ID', required: true, aliases: ['零件编号', '零件号', 'partid'] },
      { key: 'part_no', label: '料号', aliases: ['物料编码', 'partno'] },
      { key: 'drawing_no', label: '图纸号', aliases: ['图号', 'drawingno'] },
      { key: 'part_name', label: '零件名称', aliases: ['名称', '品名'] },
      { key: 'material', label: '材料', aliases: ['材质'] },
      { key: 'material_color', label: '颜色', aliases: ['材料颜色'] },
      { key: 'raw_size', label: '毛坯尺寸', aliases: ['毛胚尺寸', 'rawsize'] },
      { key: 'finished_size', label: '成品尺寸', aliases: ['finishsize'] },
      { key: 'weight_g', label: '重量(g)', aliases: ['重量', 'weight'] },
      { key: 'remark', label: '备注', aliases: ['说明'] },
    ],
    []
  )

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const allSelected = filteredParts.length > 0 && filteredParts.every((part) => selectedIds.includes(part.id))

  const toggleSelectAll = () => {
    if (allSelected) {
      const visibleIds = new Set(filteredParts.map((part) => part.id))
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)))
      return
    }
    setSelectedIds(Array.from(new Set([...selectedIds, ...filteredParts.map((part) => part.id)])))
  }

  const handleBatchImport = async (rows: Record<string, string>[]): Promise<ImportResult> => {
    const payload = rows
      .map((row) => ({
        part_id: String(row.part_id || '').trim(),
        part_no: row.part_no || null,
        drawing_no: row.drawing_no || null,
        part_name: row.part_name || null,
        material: row.material || null,
        material_color: row.material_color || null,
        raw_size: row.raw_size || null,
        finished_size: row.finished_size || null,
        weight_g: row.weight_g ? Number(String(row.weight_g).replace(/[^0-9.]/g, '')) || null : null,
        remark: row.remark || null,
      }))
      .filter((row) => row.part_id)

    if (payload.length === 0) throw new Error('没有可导入的零件（零件ID 不能为空）')

    console.log('[零件] 批量导入请求:', payload)
    const res = await Network.request({ url: '/api/parts/batch-import', method: 'POST', data: payload })
    console.log('[零件] 批量导入响应:', res.data)
    if (res.data?.code !== 200) throw new Error(res.data?.msg || res.data?.message || '导入失败')
    fetchParts()
    const data = res.data?.data || {}
    return {
      created: data.created,
      updated: data.updated,
      skipped: data.skipped,
      errors: data.errors,
    }
  }

  const confirmBatchDelete = async () => {
    if (selectedIds.length === 0) return
    try {
      setBatchDeleting(true)
      const res = await Network.request({
        url: '/api/parts/batch-delete',
        method: 'POST',
        data: { ids: selectedIds },
      })
      console.log('[零件] 批量删除响应:', res.data)
      if (res.data?.code !== 200) {
        Taro.showToast({ title: res.data?.msg || '删除失败', icon: 'none' })
        return
      }
      const data = res.data?.data
      const failed: string[] = data?.errors || []
      Taro.showModal({
        title: res.data?.msg || '批量删除完成',
        content: failed.length > 0 ? failed.slice(0, 5).join('\n') : '全部删除成功',
        showCancel: false,
      })
      setShowBatchDeleteDialog(false)
      setSelectedIds([])
      fetchParts()
    } catch (err) {
      console.error('[零件] 批量删除失败:', err)
      Taro.showToast({ title: '批量删除失败', icon: 'none' })
    } finally {
      setBatchDeleting(false)
    }
  }

  return (
    <>
      <View className="p-6 space-y-4">
        {/* 标题栏 */}
        <View className="flex items-center justify-between">
          <View>
            <Text className="block text-2xl font-bold">零件管理</Text>
            <Text className="block text-sm text-muted-foreground mt-1">
              管理零件主数据，包括零件ID、料号、材料、尺寸等信息
            </Text>
          </View>
          <View className="flex items-center gap-2">
            {selectedIds.length > 0 ? (
              <Button variant="destructive" onClick={() => setShowBatchDeleteDialog(true)}>
                <Trash2 size={14} color="#FFFFFF" />
                <Text>批量删除（{selectedIds.length}）</Text>
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setShowImportDialog(true)}>
              <Upload size={14} color="#2F6BFF" />
              <Text>批量新增</Text>
            </Button>
            <Button onClick={handleCreate}>
              <Plus size={14} color="#FFFFFF" />
              <Text>新增零件</Text>
            </Button>
          </View>
        </View>

        {/* 搜索栏 */}
        <Card>
          <CardContent className="p-4">
            <View className="relative">
              <Search size={16} color="#637089" className="absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="搜索零件ID、料号、名称、材料..."
                value={keyword}
                onInput={(e) => setKeyword(e.detail.value)}
                className="pl-10"
              />
            </View>
          </CardContent>
        </Card>

        {/* 统计卡片 */}
        <View className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-muted-foreground">零件总数</Text>
              <Text className="block text-2xl font-bold mt-1">{parts.length}</Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-muted-foreground">搜索结果</Text>
              <Text className="block text-2xl font-bold mt-1">{filteredParts.length}</Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-muted-foreground">材料种类</Text>
              <Text className="block text-2xl font-bold mt-1">
                {new Set(parts.map((p) => p.material).filter(Boolean)).size}
              </Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-muted-foreground">已勾选</Text>
              <Text className="block text-2xl font-bold mt-1">{selectedIds.length}</Text>
            </CardContent>
          </Card>
        </View>

        {/* 勾选操作条 */}
        {selectedIds.length > 0 ? (
          <View className="flex items-center justify-between px-4 py-3 rounded-lg border border-border bg-muted bg-opacity-50">
            <View className="flex items-center gap-2">
              <ListChecks size={16} color="#2F6BFF" />
              <Text className="text-sm text-foreground">已选择 {selectedIds.length} 个零件</Text>
            </View>
            <View className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setSelectedIds([])}>
                <Text className="text-xs">取消选择</Text>
              </Button>
              <Button variant="destructive" size="sm" onClick={() => setShowBatchDeleteDialog(true)}>
                <Trash2 size={14} color="#FFFFFF" />
                <Text className="text-xs">批量删除</Text>
              </Button>
            </View>
          </View>
        ) : null}

        {/* 零件列表 */}
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <View className="p-8 text-center text-muted-foreground">
                <Text>加载中...</Text>
              </View>
            ) : filteredParts.length === 0 ? (
              <View className="p-8 text-center text-muted-foreground">
                <Package size={48} color="#9CA3AF" className="mx-auto mb-2" />
                <Text className="block">暂无零件数据</Text>
              </View>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted bg-opacity-50 hover:bg-transparent">
                    <TableHead className="w-12">
                      <Checkbox checked={allSelected} onCheckedChange={toggleSelectAll} />
                    </TableHead>
                    <TableHead className="w-32">
                      <Text className="text-xs font-semibold text-muted-foreground">零件ID</Text>
                    </TableHead>
                    <TableHead className="w-28">
                      <Text className="text-xs font-semibold text-muted-foreground">料号</Text>
                    </TableHead>
                    <TableHead>
                      <Text className="text-xs font-semibold text-muted-foreground">名称</Text>
                    </TableHead>
                    <TableHead className="w-28">
                      <Text className="text-xs font-semibold text-muted-foreground">材料</Text>
                    </TableHead>
                    <TableHead className="w-24">
                      <Text className="text-xs font-semibold text-muted-foreground">颜色</Text>
                    </TableHead>
                    <TableHead className="w-32">
                      <Text className="text-xs font-semibold text-muted-foreground">毛坯尺寸</Text>
                    </TableHead>
                    <TableHead className="w-32">
                      <Text className="text-xs font-semibold text-muted-foreground">成品尺寸</Text>
                    </TableHead>
                    <TableHead className="w-20 text-right">
                      <Text className="text-xs font-semibold text-muted-foreground">重量(g)</Text>
                    </TableHead>
                    <TableHead className="w-24 text-right">
                      <Text className="text-xs font-semibold text-muted-foreground">操作</Text>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredParts.map((part) => {
                    const checked = selectedIds.includes(part.id)
                    return (
                      <TableRow key={part.id} className={checked ? 'bg-primary bg-opacity-5' : ''}>
                        <TableCell className="w-12">
                          <Checkbox checked={checked} onCheckedChange={() => toggleSelect(part.id)} />
                        </TableCell>
                        <TableCell className="w-32">
                          <Badge variant="outline">
                            <Text className="text-xs">{part.part_id}</Text>
                          </Badge>
                        </TableCell>
                        <TableCell className="w-28">
                          <Text className="block text-sm text-foreground">{part.part_no || '-'}</Text>
                        </TableCell>
                        <TableCell>
                          <Text className="block text-sm text-foreground">{part.part_name || '-'}</Text>
                          {part.drawing_no ? (
                            <Text className="block text-xs text-muted-foreground mt-1">图号 {part.drawing_no}</Text>
                          ) : null}
                        </TableCell>
                        <TableCell className="w-28">
                          <Text className="block text-sm text-muted-foreground">{part.material || '-'}</Text>
                        </TableCell>
                        <TableCell className="w-24">
                          <Text className="block text-sm text-muted-foreground">{part.material_color || '-'}</Text>
                        </TableCell>
                        <TableCell className="w-32">
                          <Text className="block text-sm text-muted-foreground">{part.raw_size || '-'}</Text>
                        </TableCell>
                        <TableCell className="w-32">
                          <Text className="block text-sm text-muted-foreground">{part.finished_size || '-'}</Text>
                        </TableCell>
                        <TableCell className="w-20 text-right">
                          <Text className="block text-sm text-muted-foreground">{part.weight_g || '-'}</Text>
                        </TableCell>
                        <TableCell className="w-24 text-right">
                          <View className="flex items-center justify-end gap-1">
                            <Button size="sm" variant="outline" className="h-8 w-8 px-0" onClick={() => handleEdit(part)}>
                              <Pencil size={14} color="#2F6BFF" />
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              className="h-8 w-8 px-0"
                              onClick={() => handleDelete(part)}
                            >
                              <Trash2 size={14} color="#FFFFFF" />
                            </Button>
                          </View>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* 表单弹窗 */}
        <Dialog open={showFormDialog} onOpenChange={setShowFormDialog}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{isEditMode ? '编辑零件' : '新增零件'}</DialogTitle>
            </DialogHeader>
            <View className="grid grid-cols-2 gap-4 py-4">
              <View className="space-y-2">
                <Text className="text-sm font-medium">零件ID *</Text>
                <Input
                  value={formData.part_id}
                  onInput={(e) => setFormData({ ...formData, part_id: e.detail.value })}
                  placeholder="如：931437"
                  disabled={isEditMode}
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">料号</Text>
                <Input
                  value={formData.part_no}
                  onInput={(e) => setFormData({ ...formData, part_no: e.detail.value })}
                  placeholder="如：931437"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">图纸号</Text>
                <Input
                  value={formData.drawing_no}
                  onInput={(e) => setFormData({ ...formData, drawing_no: e.detail.value })}
                  placeholder="如：DWG-001"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">零件名称</Text>
                <Input
                  value={formData.part_name}
                  onInput={(e) => setFormData({ ...formData, part_name: e.detail.value })}
                  placeholder="如：前模板"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">材料</Text>
                <Input
                  value={formData.material}
                  onInput={(e) => setFormData({ ...formData, material: e.detail.value })}
                  placeholder="如：P20"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">材料颜色</Text>
                <Input
                  value={formData.material_color}
                  onInput={(e) => setFormData({ ...formData, material_color: e.detail.value })}
                  placeholder="如：黑色"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">毛坯尺寸(mm)</Text>
                <Input
                  value={formData.raw_size}
                  onInput={(e) => setFormData({ ...formData, raw_size: e.detail.value })}
                  placeholder="如：100x100x100"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">成品尺寸(mm)</Text>
                <Input
                  value={formData.finished_size}
                  onInput={(e) => setFormData({ ...formData, finished_size: e.detail.value })}
                  placeholder="如：95x95x95"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">重量(g)</Text>
                <Input
                  type="number"
                  value={formData.weight_g}
                  onInput={(e) => setFormData({ ...formData, weight_g: e.detail.value })}
                  placeholder="如：500"
                />
              </View>
              <View className="col-span-2 space-y-2">
                <Text className="text-sm font-medium">备注</Text>
                <Input
                  value={formData.remark}
                  onInput={(e) => setFormData({ ...formData, remark: e.detail.value })}
                  placeholder="备注信息"
                />
              </View>
            </View>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowFormDialog(false)}>
                <Text>取消</Text>
              </Button>
              <Button onClick={handleSubmit}>
                <Text>{isEditMode ? '更新' : '创建'}</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* 删除确认弹窗 */}
        <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>确认删除</DialogTitle>
            </DialogHeader>
            <View className="py-4">
              <Text>确定要删除零件 {currentPart?.part_id} 吗？此操作不可撤销。</Text>
            </View>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
                <Text>取消</Text>
              </Button>
              <Button variant="destructive" onClick={confirmDelete}>
                <Text>删除</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* 批量新增（Excel / 粘贴） */}
        <BulkImportDialog
          open={showImportDialog}
          onOpenChange={setShowImportDialog}
          title="批量新增零件"
          description="支持上传 Excel/CSV，或直接从表格复制粘贴。零件ID 相同的记录会被更新（补充字段）。"
          columns={importColumns}
          sample={'零件ID\t料号\t名称\t材料\t毛坯尺寸\t成品尺寸\t重量(g)\n931437\t931437\t底板\t6061\t95x95x95\t90x90x90\t500'}
          hint="零件ID 必填；已存在的零件ID 会更新非空字段，不会重复插入。"
          templateName="零件批量导入模板"
          onSubmit={handleBatchImport}
        />

        {/* 批量删除确认 */}
        <Dialog open={showBatchDeleteDialog} onOpenChange={setShowBatchDeleteDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>确认批量删除</DialogTitle>
              <DialogDescription>
                将删除 {selectedIds.length} 个零件。已被外发单 / 成本记录引用的零件会自动跳过并给出提示。
              </DialogDescription>
            </DialogHeader>
            <View className="py-4">
              <Text className="block text-sm text-muted-foreground">
                已选零件：{selectedIds.length} 个
              </Text>
            </View>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowBatchDeleteDialog(false)}>
                <Text>取消</Text>
              </Button>
              <Button variant="destructive" onClick={confirmBatchDelete} disabled={batchDeleting}>
                <Text>{batchDeleting ? '删除中...' : '确认删除'}</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </View>
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebPartsPage() {
  return (
    <WebLayout>
      <WebPartsContent />
    </WebLayout>
  )
}
