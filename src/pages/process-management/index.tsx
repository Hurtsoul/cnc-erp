import { useState, useEffect } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useRouter, usePullDownRefresh } from '@tarojs/taro'
import { Network } from '@/network'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown } from 'lucide-react-taro'
import { withPageBoundary } from '@/components/common/with-page-boundary'

interface Process {
  id: number
  process_name: string
  status: string
  output_quantity: number
  planned_quantity: number
  order_id: number
  sequence: number
  created_at: string
  updated_at: string
}

const ProcessManagementPage = () => {
  const router = useRouter()
  const orderId = Number(router.params.orderId)
  const orderNo = router.params.orderNo || ''

  const [processes, setProcesses] = useState<Process[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingProcess, setEditingProcess] = useState<Process | null>(null)
  const [formData, setFormData] = useState({
    process_name: '',
    planned_quantity: 100,
    sequence: 1,
  })

  useEffect(() => {
    if (orderId) {
      fetchProcesses()
    }
  }, [orderId])

  usePullDownRefresh(async () => {
    if (orderId) {
      await fetchProcesses()
    }
    Taro.stopPullDownRefresh()
  })

  const fetchProcesses = async () => {
    try {
      setLoading(true)
      const res = await Network.request({
        url: `/api/processes/order/${orderId}`,
        method: 'GET',
      })
      setProcesses(res.data?.data || [])
    } catch (error) {
      Taro.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = () => {
    setEditingProcess(null)
    setFormData({
      process_name: '',
      planned_quantity: 100,
      sequence: processes.length + 1,
    })
    setShowForm(true)
  }

  const handleEdit = (process: Process) => {
    setEditingProcess(process)
    setFormData({
      process_name: process.process_name,
      planned_quantity: process.planned_quantity,
      sequence: process.sequence,
    })
    setShowForm(true)
  }

  const handleSubmit = async () => {
    if (!formData.process_name) {
      Taro.showToast({ title: '请输入工序名称', icon: 'none' })
      return
    }

    try {
      if (editingProcess) {
        await Network.request({
          url: `/api/processes/${editingProcess.id}`,
          method: 'PUT',
          data: formData,
        })
        Taro.showToast({ title: '修改成功', icon: 'success' })
      } else {
        await Network.request({
          url: `/api/processes/order/${orderId}`,
          method: 'POST',
          data: formData,
        })
        Taro.showToast({ title: '添加成功', icon: 'success' })
      }
      setShowForm(false)
      fetchProcesses()
    } catch (error) {
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const handleDelete = async (process: Process) => {
    const result = await Taro.showModal({
      title: '确认删除',
      content: `确定要删除工序"${process.process_name}"吗？`,
    })
    if (result.confirm) {
      try {
        await Network.request({
          url: `/api/processes/${process.id}`,
          method: 'DELETE',
        })
        Taro.showToast({ title: '删除成功', icon: 'success' })
        fetchProcesses()
      } catch (error) {
        Taro.showToast({ title: '删除失败', icon: 'none' })
      }
    }
  }

  const handleMoveUp = async (_process: Process, index: number) => {
    if (index === 0) return
    const newProcesses = [...processes]
    ;[newProcesses[index], newProcesses[index - 1]] = [newProcesses[index - 1], newProcesses[index]]
    
    try {
      await Promise.all([
        Network.request({
          url: `/api/processes/${newProcesses[index].id}`,
          method: 'PUT',
          data: { sequence: newProcesses[index].sequence },
        }),
        Network.request({
          url: `/api/processes/${newProcesses[index - 1].id}`,
          method: 'PUT',
          data: { sequence: newProcesses[index - 1].sequence },
        }),
      ])
      fetchProcesses()
    } catch (error) {
      Taro.showToast({ title: '调整失败', icon: 'none' })
    }
  }

  const handleMoveDown = async (_process: Process, index: number) => {
    if (index === processes.length - 1) return
    const newProcesses = [...processes]
    ;[newProcesses[index], newProcesses[index + 1]] = [newProcesses[index + 1], newProcesses[index]]
    
    try {
      await Promise.all([
        Network.request({
          url: `/api/processes/${newProcesses[index].id}`,
          method: 'PUT',
          data: { sequence: newProcesses[index].sequence },
        }),
        Network.request({
          url: `/api/processes/${newProcesses[index + 1].id}`,
          method: 'PUT',
          data: { sequence: newProcesses[index + 1].sequence },
        }),
      ])
      fetchProcesses()
    } catch (error) {
      Taro.showToast({ title: '调整失败', icon: 'none' })
    }
  }

  const getStatusBadge = (status: string) => {
    const statusMap: Record<string, { variant: 'default' | 'secondary' | 'destructive' | 'outline'; label: string }> = {
      pending: { variant: 'outline', label: '待开始' },
      in_progress: { variant: 'default', label: '进行中' },
      completed: { variant: 'secondary', label: '已完成' },
    }
    const config = statusMap[status] || statusMap.pending
    return <Badge variant={config.variant}>{config.label}</Badge>
  }

  return (
    <View className="min-h-screen bg-background">
      {/* 订单信息 */}
      <View className="px-4 py-3 bg-surface-container">
        <Text className="block text-sm text-muted-foreground">订单号</Text>
        <Text className="block text-base font-semibold">{orderNo}</Text>
      </View>

      {/* 工序列表 */}
      <ScrollView scrollY className="h-[calc(100vh-200px)] px-4 py-3">
        {loading ? (
          <View className="flex items-center justify-center py-20">
            <Text className="text-sm text-muted-foreground">加载中...</Text>
          </View>
        ) : processes.length === 0 ? (
          <View className="flex flex-col items-center justify-center py-20">
            <Text className="text-4xl mb-4">🔧</Text>
            <Text className="text-base text-muted-foreground mb-4">暂无工序</Text>
            <Button onClick={handleCreate}>
              <Plus size={16} color="#fff" />
              <Text className="ml-1 text-white">添加工序</Text>
            </Button>
          </View>
        ) : (
          <View className="flex flex-col gap-3">
            {processes.map((process, index) => (
              <Card key={process.id}>
                <CardContent className="p-4">
                  <View className="flex items-start justify-between mb-3">
                    <View className="flex-1">
                      <View className="flex items-center gap-2 mb-1">
                        <Text className="text-xs text-muted-foreground">序号 {process.sequence}</Text>
                        {getStatusBadge(process.status)}
                      </View>
                      <Text className="block text-base font-semibold">{process.process_name}</Text>
                    </View>
                    <View className="flex gap-1">
                      {index > 0 && (
                        <Button size="sm" variant="ghost" onClick={() => handleMoveUp(process, index)}>
                          <ArrowUp size={16} color="#6B7280" />
                        </Button>
                      )}
                      {index < processes.length - 1 && (
                        <Button size="sm" variant="ghost" onClick={() => handleMoveDown(process, index)}>
                          <ArrowDown size={16} color="#6B7280" />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => handleEdit(process)}>
                        <Pencil size={16} color="#6B7280" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDelete(process)}>
                        <Trash2 size={16} color="#EF4444" />
                      </Button>
                    </View>
                  </View>
                  <View className="flex items-center gap-4 text-sm text-muted-foreground">
                    <Text>计划: {process.planned_quantity}件</Text>
                    <Text>完成: {process.output_quantity}件</Text>
                  </View>
                </CardContent>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>

      {/* 浮动添加按钮 */}
      {processes.length > 0 && (
        <View
          className="fixed right-4 bottom-20 w-14 h-14 rounded-full bg-primary flex items-center justify-center shadow-lg"
          onClick={handleCreate}
        >
          <Plus size={24} color="#fff" />
        </View>
      )}

      {/* 工序表单弹窗 */}
      {showForm && (
        <View className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }}>
          <View className="bg-background rounded-xl w-full max-w-md p-6">
            <Text className="block text-lg font-semibold mb-4">
              {editingProcess ? '编辑工序' : '添加工序'}
            </Text>
            
            <View className="space-y-4">
              <View>
                <Text className="block text-sm text-muted-foreground mb-1">工序名称</Text>
                <Input
                  value={formData.process_name}
                  onInput={(e) => setFormData({ ...formData, process_name: e.detail.value })}
                  placeholder="如：CNC加工、抛光、质检"
                />
              </View>
              
              <View>
                <Text className="block text-sm text-muted-foreground mb-1">计划数量</Text>
                <Input
                  type="number"
                  value={formData.planned_quantity.toString()}
                  onInput={(e) => setFormData({ ...formData, planned_quantity: Number(e.detail.value) })}
                />
              </View>
              
              <View className="flex gap-2 pt-4">
                <Button variant="outline" className="flex-1" onClick={() => setShowForm(false)}>
                  取消
                </Button>
                <Button className="flex-1" onClick={handleSubmit}>
                  {editingProcess ? '保存' : '添加'}
                </Button>
              </View>
            </View>
          </View>
        </View>
      )}
    </View>
  )
}

export default withPageBoundary(ProcessManagementPage, '工序管理页面渲染出错')
