import { WebLayout } from '@/web/layout'
import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { Plus, Search, Pencil, Trash2, Package } from 'lucide-react-taro'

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
          <Button onClick={handleCreate}>
            <Plus size={14} color="#FFFFFF" />
            <Text>新增零件</Text>
          </Button>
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
        <View className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
        </View>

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
              <View className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted bg-opacity-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-sm font-medium">零件ID</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">料号</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">名称</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">材料</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">颜色</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">毛坯尺寸</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">成品尺寸</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">重量(g)</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredParts.map((part) => (
                      <tr key={part.id} className="hover:bg-muted hover:bg-opacity-30">
                        <td className="px-4 py-3">
                          <Badge variant="outline">{part.part_id}</Badge>
                        </td>
                        <td className="px-4 py-3 text-sm">{part.part_no || '-'}</td>
                        <td className="px-4 py-3 text-sm">{part.part_name || '-'}</td>
                        <td className="px-4 py-3 text-sm">{part.material || '-'}</td>
                        <td className="px-4 py-3 text-sm">{part.material_color || '-'}</td>
                        <td className="px-4 py-3 text-sm font-mono">{part.raw_size || '-'}</td>
                        <td className="px-4 py-3 text-sm font-mono">{part.finished_size || '-'}</td>
                        <td className="px-4 py-3 text-sm">{part.weight_g || '-'}</td>
                        <td className="px-4 py-3">
                          <View className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => handleEdit(part)}>
                              <Pencil size={14} color="#2F6BFF" />
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => handleDelete(part)}>
                              <Trash2 size={14} color="#EF4444" />
                            </Button>
                          </View>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </View>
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
