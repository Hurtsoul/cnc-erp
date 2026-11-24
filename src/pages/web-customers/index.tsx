import { WebLayout } from '@/web/layout'
import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Network } from '@/network'
import { Plus, Search, Pencil, Trash2, Phone, MapPin, User, ListChecks } from 'lucide-react-taro'
import { Checkbox } from '@/components/ui/checkbox'
import { BatchBar } from '@/web/batch-bar'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import { runBulkCreate, runBulkDelete } from '@/web/bulk-actions'

interface Customer {
  id: number
  name: string
  contact_person?: string
  phone?: string
  email?: string
  address?: string
  remark?: string
  is_active: boolean
  created_at: string
}

export function WebCustomersContent() {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')

  const [showFormDialog, setShowFormDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [currentCustomer, setCurrentCustomer] = useState<Customer | null>(null)
  const [isEditMode, setIsEditMode] = useState(false)

  // 批量修改客户
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchRemark, setBatchRemark] = useState('')
  const [showBulkCreate, setShowBulkCreate] = useState(false)

  const [formData, setFormData] = useState({
    name: '',
    contact_person: '',
    phone: '',
    email: '',
    address: '',
    remark: '',
  })

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  useLiveSync(['customers'], () => fetchCustomers(), { silentRef })


  useDidShow(() => {
    fetchCustomers()
  })

  const fetchCustomers = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/customers', method: 'GET' })
      const data: Customer[] = res.data?.data || res.data || []
      setCustomers(data)
    } catch (err) {
      console.error('[客户] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const filteredCustomers = keyword
    ? customers.filter((c) => c.name.toLowerCase().includes(keyword.toLowerCase()) || c.contact_person?.toLowerCase().includes(keyword.toLowerCase()) || c.phone?.includes(keyword))
    : customers

  const handleCreate = () => {
    setIsEditMode(false)
    setCurrentCustomer(null)
    setFormData({ name: '', contact_person: '', phone: '', email: '', address: '', remark: '' })
    setShowFormDialog(true)
  }

  const handleEdit = (customer: Customer) => {
    setIsEditMode(true)
    setCurrentCustomer(customer)
    setFormData({
      name: customer.name || '',
      contact_person: customer.contact_person || '',
      phone: customer.phone || '',
      email: customer.email || '',
      address: customer.address || '',
      remark: customer.remark || '',
    })
    setShowFormDialog(true)
  }

  const handleDelete = (customer: Customer) => {
    setCurrentCustomer(customer)
    setShowDeleteDialog(true)
  }

  const handleSave = async () => {
    if (!formData.name.trim()) {
      Taro.showToast({ title: '请输入客户名称', icon: 'none' })
      return
    }
    try {
      if (isEditMode && currentCustomer) {
        await Network.request({ url: `/api/customers/${currentCustomer.id}`, method: 'PUT', data: formData })
      } else {
        await Network.request({ url: '/api/customers', method: 'POST', data: formData })
      }
      setShowFormDialog(false)
      fetchCustomers()
      Taro.showToast({ title: '保存成功', icon: 'success' })
    } catch (err) {
      console.error('[保存客户] 失败:', err)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    }
  }

  const confirmDelete = async () => {
    if (!currentCustomer) return
    try {
      await Network.request({ url: `/api/customers/${currentCustomer.id}`, method: 'DELETE' })
      setShowDeleteDialog(false)
      fetchCustomers()
      Taro.showToast({ title: '删除成功', icon: 'success' })
    } catch (err) {
      console.error('[删除客户] 失败:', err)
      Taro.showToast({ title: '删除失败', icon: 'none' })
    }
  }

  const handleBulkCreate = async (rows: Array<Record<string, string>>) => {
    const data = await runBulkCreate('/api/customers/bulk', rows)
    if (data) fetchCustomers()
  }

  const handleBulkDelete = async () => {
    const ok = await runBulkDelete('/api/customers/batch-delete', selectedIdList, '客户')
    if (ok) {
      setSelectedIds({})
      fetchCustomers()
    }
  }

  // ===== 批量修改客户 =====
  const selectedIdList = Object.keys(selectedIds)
    .filter((key) => selectedIds[key])
    .map((key) => Number(key))
  const selectedCount = selectedIdList.length

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const toggleSelectAll = () => {
    if (filteredCustomers.length > 0 && selectedCount === filteredCustomers.length) {
      setSelectedIds({})
      return
    }
    const next: Record<string, boolean> = {}
    filteredCustomers.forEach((customer) => {
      next[String(customer.id)] = true
    })
    setSelectedIds(next)
  }

  const toggleBatchMode = () => {
    setBatchMode((prev) => !prev)
    setSelectedIds({})
    setBatchRemark('')
  }

  const handleBatchApply = async (patch: Record<string, unknown>) => {
    if (!selectedIdList.length) {
      Taro.showToast({ title: '请先选择客户', icon: 'none' })
      return
    }
    setBatchBusy(true)
    try {
      const res = await Network.request({
        url: '/api/customers/batch-update',
        method: 'POST',
        data: { ids: selectedIdList, patch },
      })
      const count = res.data?.data?.count ?? selectedIdList.length
      Taro.showToast({ title: `已更新 ${count} 个客户`, icon: 'success' })
      setSelectedIds({})
      setBatchRemark('')
      fetchCustomers()
    } catch (err) {
      console.error('[批量修改客户] 失败:', err)
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatchBusy(false)
    }
  }

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Filter bar */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '0 12px', border: '1px solid #E6EAF2', flex: 1, maxWidth: '320px' }}>
                <Search size={16} color="#637089" />
                <Input className="w-full bg-transparent border-none" style={{ width: '100%', fontSize: '13px' }} placeholder="搜索客户名、联系人、电话..." value={keyword} onInput={(e) => setKeyword(e.detail.value)} />
              </View>
              <View style={{ flex: 1 }} />
              <Button
                variant={batchMode ? 'default' : 'outline'}
                onClick={toggleBatchMode}
                style={{ height: '36px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ListChecks size={14} color={batchMode ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '13px', color: batchMode ? '#FFFFFF' : undefined }}>
                    {batchMode ? '退出批量' : '批量修改'}
                  </Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => setShowBulkCreate(true)} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Plus size={14} color="#637089" />
                  <Text style={{ fontSize: '13px' }}>批量新增</Text>
                </View>
              </Button>
              <Button onClick={handleCreate} style={{ height: '36px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <Plus size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: '13px' }}>新增客户</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* Customer cards grid */}
        {loading ? (
          <View style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text></View>
        ) : filteredCustomers.length === 0 ? (
          <Card><CardContent style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>暂无客户数据</Text></CardContent></Card>
        ) : (
          <View style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
            {filteredCustomers.map((customer) => (
              <Card
                key={customer.id}
                style={{
                  cursor: 'pointer',
                  borderColor: selectedIds[String(customer.id)] ? '#2F6BFF' : undefined,
                }}
                onClick={() => (batchMode ? toggleSelect(customer.id) : undefined)}
              >
                <CardContent style={{ padding: '20px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: '8px' }}>
                      {batchMode && (
                        <Checkbox
                          checked={!!selectedIds[String(customer.id)]}
                          onCheckedChange={() => toggleSelect(customer.id)}
                        />
                      )}
                    <View>
                      <Text style={{ fontSize: '15px', fontWeight: 600, color: '#152033', display: 'block' }}>{customer.name}</Text>
                      {customer.remark ? (
                        <Badge variant="outline" style={{ marginTop: '4px', borderColor: '#2F6BFF' }}>
                          <Text style={{ fontSize: '10px', color: '#2F6BFF' }}>{customer.remark}</Text>
                        </Badge>
                      ) : null}
                    </View>
                    </View>
                    <View style={{ display: 'flex', flexDirection: 'row', gap: '4px' }}>
                      <View onClick={() => handleEdit(customer)} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Pencil size={14} color="#2F6BFF" />
                      </View>
                      <View onClick={() => handleDelete(customer)} style={{ padding: '4px', cursor: 'pointer' }}>
                        <Trash2 size={14} color="#EF4444" />
                      </View>
                    </View>
                  </View>
                  <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {customer.contact_person ? (
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                        <User size={12} color="#637089" />
                        <Text style={{ fontSize: '12px', color: '#637089' }}>{customer.contact_person}</Text>
                      </View>
                    ) : null}
                    {customer.phone ? (
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                        <Phone size={12} color="#637089" />
                        <Text style={{ fontSize: '12px', color: '#637089' }}>{customer.phone}</Text>
                      </View>
                    ) : null}
                    {customer.address ? (
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                        <MapPin size={12} color="#637089" />
                        <Text style={{ fontSize: '12px', color: '#637089' }} numberOfLines={1}>{customer.address}</Text>
                      </View>
                    ) : null}
                  </View>
                </CardContent>
              </Card>
            ))}
          </View>
        )}
      </View>

      {/* Create/Edit Dialog */}
      <Dialog open={showFormDialog} onOpenChange={setShowFormDialog}>
        <DialogContent style={{ maxWidth: '480px' }}>
          <DialogHeader>
            <DialogTitle>{isEditMode ? '编辑客户' : '新增客户'}</DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 0' }}>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>客户名称 *</Text>
              <Input className="w-full" style={{ fontSize: '13px' }} placeholder="公司/个人名称" value={formData.name} onInput={(e) => setFormData({ ...formData, name: e.detail.value })} />
            </View>
            <View style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>联系人</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="联系人姓名" value={formData.contact_person} onInput={(e) => setFormData({ ...formData, contact_person: e.detail.value })} />
              </View>
              <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>电话</Text>
                <Input className="w-full" style={{ fontSize: '13px' }} placeholder="联系电话" value={formData.phone} onInput={(e) => setFormData({ ...formData, phone: e.detail.value })} />
              </View>
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>邮箱</Text>
              <Input className="w-full" style={{ fontSize: '13px' }} placeholder="电子邮箱" value={formData.email} onInput={(e) => setFormData({ ...formData, email: e.detail.value })} />
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>地址</Text>
              <Input className="w-full" style={{ fontSize: '13px' }} placeholder="详细地址" value={formData.address} onInput={(e) => setFormData({ ...formData, address: e.detail.value })} />
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>备注</Text>
              <Input className="w-full" style={{ fontSize: '13px' }} placeholder="如：VIP客户、长期合作等" value={formData.remark} onInput={(e) => setFormData({ ...formData, remark: e.detail.value })} />
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowFormDialog(false)}><Text>取消</Text></Button>
            <Button onClick={handleSave}><Text style={{ color: '#FFFFFF' }}>保存</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent style={{ maxWidth: '360px' }}>
          <DialogHeader><DialogTitle>确认删除</DialogTitle></DialogHeader>
          <Text style={{ fontSize: '14px', color: '#637089', padding: '8px 0' }}>确认删除客户「{currentCustomer?.name}」？此操作不可撤销。</Text>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}><Text>取消</Text></Button>
            <Button variant="destructive" onClick={confirmDelete}><Text style={{ color: '#FFFFFF' }}>删除</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title="批量新增客户"
        fields={[
          { key: 'name', label: '客户名称', required: true },
          { key: 'contact_person', label: '联系人' },
          { key: 'phone', label: '电话' },
          { key: 'address', label: '地址' },
          { key: 'remark', label: '备注' },
        ]}
        sample={'上海某某机械有限公司\t李工\t13800001111\t上海市嘉定区xx路8号\t长期合作'}
        hint="客户名称必填；其余列可留空（留空时该单元格保持为空）。"
        onSubmit={handleBulkCreate}
      />

      {batchMode && (
        <BatchBar
          selectedCount={selectedCount}
          total={filteredCustomers.length}
          busy={batchBusy}
          onSelectAll={toggleSelectAll}
          onExit={toggleBatchMode}
        >
          <View style={{ width: '170px' }}>
            <Input
              value={batchRemark}
              placeholder="批量备注标签"
              onInput={(e) => setBatchRemark(e.detail.value)}
              style={{ height: '28px', fontSize: '12px' }}
            />
          </View>
          <Button
            size="sm"
            disabled={batchBusy || !batchRemark.trim()}
            onClick={() => void handleBatchApply({ remark: batchRemark.trim() })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用备注</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ is_active: true })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px' }}>批量启用</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ is_active: false })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px' }}>批量停用</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy || !selectedCount}
            onClick={() => void handleBulkDelete()}
            style={{ height: '28px', borderColor: '#FCA5A5' }}
          >
            <Text style={{ fontSize: '12px', color: '#DC2626' }}>删除所选</Text>
          </Button>
        </BatchBar>
      )}

    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebCustomersPage() {
  return (
    <WebLayout>
      <WebCustomersContent />
    </WebLayout>
  )
}
