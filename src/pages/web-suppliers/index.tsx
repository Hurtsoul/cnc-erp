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
import { Plus, Search, Pencil, Trash2, Building2 } from 'lucide-react-taro'

interface Supplier {
  id: number
  name: string
  alias?: string[]
  contact?: string
  phone?: string
  remark?: string
  created_at: string
}

export function WebSuppliersContent() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')

  const [showFormDialog, setShowFormDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [currentSupplier, setCurrentSupplier] = useState<Supplier | null>(null)
  const [isEditMode, setIsEditMode] = useState(false)

  const [formData, setFormData] = useState({
    name: '',
    alias: '',
    contact: '',
    phone: '',
    remark: '',
  })

  const silentRef = useRef(false)

  useLiveSync(['suppliers'], () => fetchSuppliers(), { silentRef })

  useDidShow(() => {
    fetchSuppliers()
  })

  const fetchSuppliers = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/suppliers', method: 'GET' })
      const data: Supplier[] = res.data?.data || res.data || []
      setSuppliers(data)
    } catch (err) {
      console.error('[供应商] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const filteredSuppliers = keyword
    ? suppliers.filter(
        (s) =>
          s.name.toLowerCase().includes(keyword.toLowerCase()) ||
          s.alias?.some((a) => a.toLowerCase().includes(keyword.toLowerCase())) ||
          s.contact?.toLowerCase().includes(keyword.toLowerCase()) ||
          s.phone?.includes(keyword)
      )
    : suppliers

  const handleCreate = () => {
    setIsEditMode(false)
    setCurrentSupplier(null)
    setFormData({
      name: '',
      alias: '',
      contact: '',
      phone: '',
      remark: '',
    })
    setShowFormDialog(true)
  }

  const handleEdit = (supplier: Supplier) => {
    setIsEditMode(true)
    setCurrentSupplier(supplier)
    setFormData({
      name: supplier.name || '',
      alias: supplier.alias?.join('、') || '',
      contact: supplier.contact || '',
      phone: supplier.phone || '',
      remark: supplier.remark || '',
    })
    setShowFormDialog(true)
  }

  const handleDelete = (supplier: Supplier) => {
    setCurrentSupplier(supplier)
    setShowDeleteDialog(true)
  }

  const handleSubmit = async () => {
    if (!formData.name.trim()) {
      alert('请输入供应商名称')
      return
    }

    const payload = {
      name: formData.name,
      alias: formData.alias
        ? formData.alias
            .split(/[、,，]/)
            .map((a) => a.trim())
            .filter(Boolean)
        : [],
      contact: formData.contact || null,
      phone: formData.phone || null,
      remark: formData.remark || null,
    }

    try {
      if (isEditMode && currentSupplier) {
        await Network.request({
          url: `/api/suppliers/${currentSupplier.id}`,
          method: 'PUT',
          data: payload,
        })
        alert('更新成功')
      } else {
        await Network.request({
          url: '/api/suppliers',
          method: 'POST',
          data: payload,
        })
        alert('创建成功')
      }
      setShowFormDialog(false)
      fetchSuppliers()
    } catch (err) {
      console.error('[供应商] 提交失败:', err)
      alert('提交失败')
    }
  }

  const confirmDelete = async () => {
    if (!currentSupplier) return
    try {
      const res = await Network.request({
        url: `/api/suppliers/${currentSupplier.id}`,
        method: 'DELETE',
      })
      if (res.data?.code !== 200) {
        alert(res.data?.msg || res.data?.message || '删除失败')
        return
      }
      alert('删除成功')
      setShowDeleteDialog(false)
      fetchSuppliers()
    } catch (err) {
      console.error('[供应商] 删除失败:', err)
      alert('删除失败')
    }
  }

  return (
    <>
      <View className="p-6 space-y-4">
        {/* 标题栏 */}
        <View className="flex items-center justify-between">
          <View>
            <Text className="block text-2xl font-bold">供应商管理</Text>
            <Text className="block text-sm text-muted-foreground mt-1">
              管理供应商主数据，包括名称、别名、联系人等信息
            </Text>
          </View>
          <Button onClick={handleCreate}>
            <Plus size={14} color="#FFFFFF" />
            <Text>新增供应商</Text>
          </Button>
        </View>

        {/* 搜索栏 */}
        <Card>
          <CardContent className="p-4">
            <View className="relative">
              <Search size={16} color="#637089" className="absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="搜索供应商名称、别名、联系人、电话..."
                value={keyword}
                onInput={(e) => setKeyword(e.detail.value)}
                className="pl-10"
              />
            </View>
          </CardContent>
        </Card>

        {/* 统计卡片 */}
        <View className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-muted-foreground">供应商总数</Text>
              <Text className="block text-2xl font-bold mt-1">{suppliers.length}</Text>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <Text className="block text-sm text-muted-foreground">搜索结果</Text>
              <Text className="block text-2xl font-bold mt-1">{filteredSuppliers.length}</Text>
            </CardContent>
          </Card>
        </View>

        {/* 供应商列表 */}
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <View className="p-8 text-center text-muted-foreground">
                <Text>加载中...</Text>
              </View>
            ) : filteredSuppliers.length === 0 ? (
              <View className="p-8 text-center text-muted-foreground">
                <Building2 size={48} color="#9CA3AF" className="mx-auto mb-2" />
                <Text className="block">暂无供应商数据</Text>
              </View>
            ) : (
              <View className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted bg-opacity-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-sm font-medium">供应商名称</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">别名</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">联系人</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">电话</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">备注</th>
                      <th className="px-4 py-3 text-left text-sm font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredSuppliers.map((supplier) => (
                      <tr key={supplier.id} className="hover:bg-muted hover:bg-opacity-30">
                        <td className="px-4 py-3">
                          <Badge variant="outline">{supplier.name}</Badge>
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {(supplier.alias?.length || 0) > 0 ? (
                            <View className="flex flex-wrap gap-1">
                              {supplier.alias?.map((a, i) => (
                                <Badge key={i} variant="secondary" className="text-xs">
                                  {a}
                                </Badge>
                              ))}
                            </View>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm">{supplier.contact || '-'}</td>
                        <td className="px-4 py-3 text-sm">{supplier.phone || '-'}</td>
                        <td className="px-4 py-3 text-sm">{supplier.remark || '-'}</td>
                        <td className="px-4 py-3">
                          <View className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => handleEdit(supplier)}>
                              <Pencil size={14} color="#2F6BFF" />
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => handleDelete(supplier)}
                            >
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
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{isEditMode ? '编辑供应商' : '新增供应商'}</DialogTitle>
            </DialogHeader>
            <View className="grid grid-cols-1 gap-4 py-4">
              <View className="space-y-2">
                <Text className="text-sm font-medium">供应商名称 *</Text>
                <Input
                  value={formData.name}
                  onInput={(e) => setFormData({ ...formData, name: e.detail.value })}
                  placeholder="如：迁凯模具"
                  disabled={isEditMode}
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">别名（多个用顿号或逗号分隔）</Text>
                <Input
                  value={formData.alias}
                  onInput={(e) => setFormData({ ...formData, alias: e.detail.value })}
                  placeholder="如：迁凯、仟凯"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">联系人</Text>
                <Input
                  value={formData.contact}
                  onInput={(e) => setFormData({ ...formData, contact: e.detail.value })}
                  placeholder="如：张三"
                />
              </View>
              <View className="space-y-2">
                <Text className="text-sm font-medium">电话</Text>
                <Input
                  value={formData.phone}
                  onInput={(e) => setFormData({ ...formData, phone: e.detail.value })}
                  placeholder="如：13800138000"
                />
              </View>
              <View className="space-y-2">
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
              <Text>确定要删除供应商 {currentSupplier?.name} 吗？此操作不可撤销。</Text>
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
export default function WebSuppliersPage() {
  return (
    <WebLayout>
      <WebSuppliersContent />
    </WebLayout>
  )
}
