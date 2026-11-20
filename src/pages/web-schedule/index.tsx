import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { Plus, Pencil, Trash2 } from 'lucide-react-taro'

interface ScheduleItem {
  id: number
  order_id: number
  order_no?: string
  machine_id: number
  machine_name?: string
  process_name: string
  start_time: string
  end_time: string
  status: string
  progress?: string
  assigned_employee_id?: number
  employee_name?: string
  note?: string
}

const SCHEDULE_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: '待开始', color: '#F59E0B' },
  in_progress: { label: '进行中', color: '#2F6BFF' },
  completed: { label: '已完成', color: '#16A37B' },
  cancelled: { label: '已取消', color: '#637089' },
}

export default function WebSchedulePage() {
  const [schedules, setSchedules] = useState<ScheduleItem[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFilter, setDateFilter] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  const [statusFilter, setStatusFilter] = useState('all')

  // Dialog
  const [showFormDialog, setShowFormDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [currentSchedule, setCurrentSchedule] = useState<ScheduleItem | null>(null)
  const [isEditMode, setIsEditMode] = useState(false)

  // Form
  const [formData, setFormData] = useState({
    order_id: '',
    machine_id: '',
    process_name: '',
    start_time: '',
    end_time: '',
    assigned_employee_id: '',
    note: '',
  })

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  useLiveSync(['schedules', 'orders'], () => fetchSchedules(), { silentRef })


  useDidShow(() => {
    fetchSchedules()
  })

  const fetchSchedules = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const url = dateFilter ? `/api/schedules?date=${dateFilter}` : '/api/schedules'
      const res = await Network.request({ url, method: 'GET' })
      let data: ScheduleItem[] = res.data?.data || res.data || []
      if (statusFilter !== 'all') {
        data = data.filter((s) => s.status === statusFilter)
      }
      setSchedules(data)
    } catch (err) {
      console.error('[Web排程] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = () => {
    setIsEditMode(false)
    setCurrentSchedule(null)
    setFormData({ order_id: '', machine_id: '', process_name: '', start_time: '', end_time: '', assigned_employee_id: '', note: '' })
    setShowFormDialog(true)
  }

  const handleEdit = (item: ScheduleItem) => {
    setIsEditMode(true)
    setCurrentSchedule(item)
    setFormData({
      order_id: String(item.order_id || ''),
      machine_id: String(item.machine_id || ''),
      process_name: item.process_name || '',
      start_time: item.start_time ? item.start_time.substring(0, 16) : '',
      end_time: item.end_time ? item.end_time.substring(0, 16) : '',
      assigned_employee_id: String(item.assigned_employee_id || ''),
      note: item.note || '',
    })
    setShowFormDialog(true)
  }

  const handleDelete = (item: ScheduleItem) => {
    setCurrentSchedule(item)
    setShowDeleteDialog(true)
  }

  const handleSave = async () => {
    if (!formData.process_name || !formData.start_time || !formData.end_time) {
      Taro.showToast({ title: '请填写必要信息', icon: 'none' })
      return
    }
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const payload = {
        order_id: Number(formData.order_id) || undefined,
        machine_id: Number(formData.machine_id) || undefined,
        process_name: formData.process_name,
        start_time: formData.start_time,
        end_time: formData.end_time,
        assigned_employee_id: formData.assigned_employee_id ? Number(formData.assigned_employee_id) : undefined,
        note: formData.note,
        operator_id: userInfo?.id,
      }
      if (isEditMode && currentSchedule) {
        await Network.request({
          url: `/api/schedules/${currentSchedule.id}`,
          method: 'PUT',
          data: { ...payload, updated_by: userInfo?.id },
        })
      } else {
        await Network.request({ url: '/api/schedules', method: 'POST', data: payload })
      }
      setShowFormDialog(false)
      fetchSchedules()
      Taro.showToast({ title: '保存成功', icon: 'success' })
    } catch (err) {
      console.error('[保存排程] 失败:', err)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    }
  }

  const confirmDelete = async () => {
    if (!currentSchedule) return
    try {
      await Network.request({ url: `/api/schedules/${currentSchedule.id}`, method: 'DELETE' })
      setShowDeleteDialog(false)
      fetchSchedules()
      Taro.showToast({ title: '删除成功', icon: 'success' })
    } catch (err) {
      console.error('[删除排程] 失败:', err)
      Taro.showToast({ title: '删除失败', icon: 'none' })
    }
  }

  return (
    <WebLayout title="排程管理">
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Filter bar */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>日期</Text>
                <Input
                  className="bg-transparent"
                  style={{ width: '150px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }}
                  placeholder="YYYY-MM-DD"
                  value={dateFilter}
                  onInput={(e) => setDateFilter(e.detail.value)}
                  onConfirm={fetchSchedules}
                />
              </View>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger style={{ width: '120px' }}>
                  <SelectValue placeholder="状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态</SelectItem>
                  <SelectItem value="pending">待开始</SelectItem>
                  <SelectItem value="in_progress">进行中</SelectItem>
                  <SelectItem value="completed">已完成</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={fetchSchedules} style={{ height: '36px' }}>
                <Text style={{ fontSize: '13px' }}>查询</Text>
              </Button>
              <View style={{ flex: 1 }} />
              <Button onClick={handleCreate} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Plus size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>新建排程</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* Schedule table */}
        <Card>
          <CardContent style={{ padding: '0' }}>
            <View
              style={{
                display: 'grid',
                gridTemplateColumns: '60px 120px 100px 80px 80px 140px 140px 70px 80px',
                padding: '12px 16px',
                backgroundColor: '#F6F8FB',
                borderBottom: '1px solid #E6EAF2',
                gap: '8px',
              }}
            >
              {['ID', '订单号', '工序', '机台', '操作人', '开始时间', '结束时间', '状态', '操作'].map((h) => (
                <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{h}</Text>
              ))}
            </View>
            {loading ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text>
              </View>
            ) : schedules.length === 0 ? (
              <View style={{ padding: '40px', textAlign: 'center' }}>
                <Text style={{ fontSize: '13px', color: '#637089' }}>暂无排程数据</Text>
              </View>
            ) : (
              schedules.map((item) => {
                const sInfo = SCHEDULE_STATUS[item.status] || SCHEDULE_STATUS.pending
                return (
                  <View
                    key={item.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '60px 120px 100px 80px 80px 140px 140px 70px 80px',
                      padding: '12px 16px',
                      borderBottom: '1px solid #F0F3F7',
                      gap: '8px',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: '13px', color: '#637089' }}>{item.id}</Text>
                    <Text style={{ fontSize: '13px', color: '#2F6BFF' }}>{item.order_no || '-'}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033' }}>{item.process_name}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033' }}>{item.machine_name || '-'}</Text>
                    <Text style={{ fontSize: '13px', color: '#152033' }}>{item.employee_name || '-'}</Text>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>
                      {item.start_time ? new Date(item.start_time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-'}
                    </Text>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>
                      {item.end_time ? new Date(item.end_time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-'}
                    </Text>
                    <Badge variant="outline" style={{ borderColor: sInfo.color, justifyContent: 'center' }}>
                      <Text style={{ fontSize: '11px', color: sInfo.color }}>{sInfo.label}</Text>
                    </Badge>
                    <View style={{ display: 'flex', flexDirection: 'row', gap: '4px' }}>
                      <View onClick={() => handleEdit(item)} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Pencil size={14} color="#2F6BFF" />
                      </View>
                      <View onClick={() => handleDelete(item)} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Trash2 size={14} color="#EF4444" />
                      </View>
                    </View>
                  </View>
                )
              })
            )}
          </CardContent>
        </Card>
      </View>

      {/* Create/Edit Dialog */}
      <Dialog open={showFormDialog} onOpenChange={setShowFormDialog}>
        <DialogContent style={{ maxWidth: '480px' }}>
          <DialogHeader>
            <DialogTitle>{isEditMode ? '编辑排程' : '新建排程'}</DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 0' }}>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>工序名称 *</Text>
              <Input className="w-full" style={{ fontSize: '13px' }} placeholder="如：粗车、精铣" value={formData.process_name} onInput={(e) => setFormData({ ...formData, process_name: e.detail.value })} />
            </View>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>订单ID</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="订单ID" type="number" value={formData.order_id} onInput={(e) => setFormData({ ...formData, order_id: e.detail.value })} />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>机台ID</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="机台ID" type="number" value={formData.machine_id} onInput={(e) => setFormData({ ...formData, machine_id: e.detail.value })} />
              </View>
            </View>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>开始时间 *</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="2025-01-15 08:00" value={formData.start_time} onInput={(e) => setFormData({ ...formData, start_time: e.detail.value })} />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>结束时间 *</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="2025-01-15 17:00" value={formData.end_time} onInput={(e) => setFormData({ ...formData, end_time: e.detail.value })} />
              </View>
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>备注</Text>
              <Input className="w-full" style={{ fontSize: '13px' }} placeholder="备注信息" value={formData.note} onInput={(e) => setFormData({ ...formData, note: e.detail.value })} />
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowFormDialog(false)}><Text>取消</Text></Button>
            <Button onClick={handleSave}><Text style={{ color: '#FFFFFF' }}>保存</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent style={{ maxWidth: '360px' }}>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
          </DialogHeader>
          <Text style={{ fontSize: '14px', color: '#637089', padding: '8px 0' }}>
            确认删除排程 #{currentSchedule?.id}（{currentSchedule?.process_name}）？此操作不可撤销。
          </Text>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}><Text>取消</Text></Button>
            <Button variant="destructive" onClick={confirmDelete}><Text style={{ color: '#FFFFFF' }}>删除</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </WebLayout>
  )
}
