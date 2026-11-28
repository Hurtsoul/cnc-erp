import { WebLayout } from '@/web/layout'
import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { Shield, UserCheck, UserX, ListChecks, UserPlus, Pencil, Trash2 } from 'lucide-react-taro'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { BatchBar } from '@/web/batch-bar'
import { BulkCreateDialog } from '@/web/bulk-create-dialog'
import { runBulkCreate, runBulkDelete } from '@/web/bulk-actions'

interface Employee {
  id: number
  name: string
  employee_no: string
  position?: string
  phone?: string
  role: string
  is_active: boolean
  can_manage: boolean
  created_at: string
}

export function WebEmployeesContent() {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [roleFilter, setRoleFilter] = useState('all')

  // 批量修改员工
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchRole, setBatchRole] = useState('')
  const [showBulkCreate, setShowBulkCreate] = useState(false)

  const [showRoleDialog, setShowRoleDialog] = useState(false)
  const [currentEmployee, setCurrentEmployee] = useState<Employee | null>(null)
  const [newRole, setNewRole] = useState('employee')

  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新

  const silentRef = useRef(false)

  useLiveSync(['employees', 'attendance_records'], () => fetchEmployees(), { silentRef })


  useDidShow(() => {
    checkAdmin()
    fetchEmployees()
  })

  const checkAdmin = () => {
    const userInfo = Taro.getStorageSync('userInfo')
    if (userInfo?.role !== 'admin') {
      Taro.showToast({ title: '无权限访问', icon: 'none' })
      Taro.redirectTo({ url: '/pages/web-dashboard/index' })
    }
  }

  const fetchEmployees = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/auth/employees', method: 'GET' })
      const data: Employee[] = res.data?.data || res.data || []
      setEmployees(data)
    } catch (err) {
      console.error('[员工] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }

  const filteredEmployees = roleFilter === 'all' ? employees : employees.filter((e) => e.role === roleFilter)

  const handleChangeRole = (employee: Employee) => {
    setCurrentEmployee(employee)
    setNewRole(employee.role || 'employee')
    setShowRoleDialog(true)
  }

  const [editOpen, setEditOpen] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [editTarget, setEditTarget] = useState<Employee | null>(null)
  const [editForm, setEditForm] = useState({ name: '', position: '', phone: '' })

  const openEdit = (employee: Employee) => {
    setEditTarget(employee)
    setEditForm({
      name: employee.name || '',
      position: employee.position || '',
      phone: employee.phone || '',
    })
    setEditOpen(true)
  }

  const handleSaveEdit = async () => {
    if (!editTarget) return
    if (!editForm.name.trim()) {
      Taro.showToast({ title: '请填写姓名', icon: 'none' })
      return
    }
    setEditSaving(true)
    try {
      const res = await Network.request({
        url: '/api/auth/batch-update-employees',
        method: 'POST',
        data: {
          ids: [editTarget.id],
          patch: {
            name: editForm.name.trim(),
            position: editForm.position.trim() || null,
            phone: editForm.phone.trim() || null,
          },
        },
      })
      if (res.data?.code === 200) {
        Taro.showToast({ title: '已保存', icon: 'success' })
        setEditOpen(false)
        fetchEmployees()
      } else {
        Taro.showToast({ title: res.data?.msg || '保存失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[员工管理] 保存失败:', error)
      Taro.showToast({ title: '保存失败', icon: 'none' })
    } finally {
      setEditSaving(false)
    }
  }

  const handleDelete = (employee: Employee) => {
    Taro.showModal({
      title: '删除员工',
      content: `确认删除 ${employee.name}（${employee.employee_no}）？`,
      success: async (result) => {
        if (!result.confirm) return
        try {
          const res = await Network.request({
            url: `/api/auth/employee/${employee.id}`,
            method: 'DELETE',
          })
          if (res.data?.code === 200) {
            Taro.showToast({ title: '已删除', icon: 'success' })
            fetchEmployees()
          } else {
            Taro.showToast({ title: res.data?.msg || '删除失败', icon: 'none' })
          }
        } catch (error) {
          console.error('[员工管理] 删除失败:', error)
          Taro.showToast({ title: '删除失败', icon: 'none' })
        }
      },
    })
  }

  const handleToggleActive = async (employee: Employee) => {
    const userInfo = Taro.getStorageSync('userInfo')
    try {
      await Network.request({
        url: `/api/auth/${employee.is_active ? 'deactivate' : 'activate'}`,
        method: 'POST',
        data: { admin_id: userInfo?.id, employee_id: employee.id },
      })
      fetchEmployees()
      Taro.showToast({ title: employee.is_active ? '已停用' : '已启用', icon: 'success' })
    } catch (err) {
      console.error('[切换状态] 失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const confirmRoleChange = async () => {
    if (!currentEmployee) return
    const userInfo = Taro.getStorageSync('userInfo')
    try {
      await Network.request({
        url: '/api/auth/update-role',
        method: 'POST',
        data: { admin_id: userInfo?.id, employee_id: currentEmployee.id, role: newRole },
      })
      setShowRoleDialog(false)
      fetchEmployees()
      Taro.showToast({ title: '角色已更新', icon: 'success' })
    } catch (err) {
      console.error('[更新角色] 失败:', err)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  const handleBulkCreate = async (rows: Array<Record<string, string>>) => {
    const data = await runBulkCreate('/api/auth/bulk-employees', rows)
    if (data) fetchEmployees()
  }

  const handleBulkDelete = async () => {
    const userInfo = Taro.getStorageSync('userInfo')
    const ok = await runBulkDelete('/api/auth/batch-delete-employees', selectedIdList, '员工', {
      admin_id: userInfo?.id,
    })
    if (ok) {
      setSelectedIds({})
      fetchEmployees()
    }
  }

  // ===== 批量修改员工 =====
  const selectedIdList = Object.keys(selectedIds)
    .filter((key) => selectedIds[key])
    .map((key) => Number(key))
  const selectedCount = selectedIdList.length

  const currentUser = Taro.getStorageSync('userInfo')

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => ({ ...prev, [String(id)]: !prev[String(id)] }))
  }

  const toggleSelectAll = () => {
    if (filteredEmployees.length > 0 && selectedCount === filteredEmployees.length) {
      setSelectedIds({})
      return
    }
    const next: Record<string, boolean> = {}
    filteredEmployees.forEach((emp) => {
      next[String(emp.id)] = true
    })
    setSelectedIds(next)
  }

  const toggleBatchMode = () => {
    setBatchMode((prev) => !prev)
    setSelectedIds({})
    setBatchRole('')
  }

  const handleBatchApply = async (patch: Record<string, unknown>) => {
    if (!selectedIdList.length) {
      Taro.showToast({ title: '请先选择员工', icon: 'none' })
      return
    }
    setBatchBusy(true)
    try {
      const res = await Network.request({
        url: '/api/auth/batch-update-employees',
        method: 'POST',
        data: { admin_id: currentUser?.id, ids: selectedIdList, patch },
      })
      const count = res.data?.data?.count ?? selectedIdList.length
      Taro.showToast({ title: `已更新 ${count} 人`, icon: 'success' })
      setSelectedIds({})
      setBatchRole('')
      fetchEmployees()
    } catch (err) {
      console.error('[批量修改员工] 失败:', err)
      Taro.showToast({ title: '批量修改失败', icon: 'none' })
    } finally {
      setBatchBusy(false)
    }
  }

  return (
    <>
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Filter */}
        <Card>
          <CardContent style={{ padding: '16px' }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <Text style={{ fontSize: '13px', color: '#637089' }}>角色筛选</Text>
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger style={{ width: '120px' }}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部</SelectItem>
                  <SelectItem value="admin">管理员</SelectItem>
                  <SelectItem value="employee">普通员工</SelectItem>
                </SelectContent>
              </Select>
              <Text style={{ fontSize: '12px', color: '#637089', marginLeft: '8px' }}>
                共 {filteredEmployees.length} 人
              </Text>
              <View style={{ flex: 1 }} />
              <Button
                variant={batchMode ? 'default' : 'outline'}
                onClick={toggleBatchMode}
                style={{ height: '30px' }}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <ListChecks size={13} color={batchMode ? '#FFFFFF' : '#637089'} />
                  <Text style={{ fontSize: '12px', color: batchMode ? '#FFFFFF' : undefined }}>
                    {batchMode ? '退出批量' : '批量修改'}
                  </Text>
                </View>
              </Button>
              <Button variant="outline" onClick={() => setShowBulkCreate(true)} style={{ height: '30px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                  <UserPlus size={13} color="#637089" />
                  <Text style={{ fontSize: '12px' }}>批量新增</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* Employee table */}
        <Card>
          <CardContent style={{ padding: '0' }}>
            <View style={{ display: 'grid', gridTemplateColumns: batchMode ? '28px 60px 80px 80px 80px 80px 70px 80px 100px' : '60px 80px 80px 80px 80px 70px 80px 100px', padding: '12px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2', gap: '8px', alignItems: 'center' }}>
              {batchMode && (
                <Checkbox
                  checked={filteredEmployees.length > 0 && selectedCount === filteredEmployees.length}
                  onCheckedChange={toggleSelectAll}
                />
              )}
              {['ID', '姓名', '工号', '职位', '角色', '状态', '电话', '操作'].map((h) => (
                <Text key={h} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{h}</Text>
              ))}
            </View>
            {loading ? (
              <View style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text></View>
            ) : filteredEmployees.length === 0 ? (
              <View style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>暂无员工数据</Text></View>
            ) : (
              filteredEmployees.map((emp) => (
                <View key={emp.id} style={{ display: 'grid', gridTemplateColumns: batchMode ? '28px 60px 80px 80px 80px 80px 70px 80px 100px' : '60px 80px 80px 80px 80px 70px 80px 100px', padding: '12px 16px', borderBottom: '1px solid #F0F3F7', gap: '8px', alignItems: 'center', backgroundColor: selectedIds[String(emp.id)] ? '#F6FAFF' : 'transparent' }}>
                  {batchMode && (
                    <Checkbox checked={!!selectedIds[String(emp.id)]} onCheckedChange={() => toggleSelect(emp.id)} />
                  )}
                  <Text style={{ fontSize: '13px', color: '#637089' }}>{emp.id}</Text>
                  <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>{emp.name}</Text>
                  <Text style={{ fontSize: '13px', color: '#2F6BFF' }}>{emp.employee_no}</Text>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>{emp.position || '-'}</Text>
                  <Badge variant="outline" style={{ borderColor: emp.role === 'admin' ? '#2F6BFF' : '#637089', justifyContent: 'center' }}>
                    <Text style={{ fontSize: '11px', color: emp.role === 'admin' ? '#2F6BFF' : '#637089' }}>{emp.role === 'admin' ? '管理员' : '员工'}</Text>
                  </Badge>
                  <Badge variant="outline" style={{ borderColor: emp.is_active ? '#16A37B' : '#EF4444', justifyContent: 'center' }}>
                    <Text style={{ fontSize: '11px', color: emp.is_active ? '#16A37B' : '#EF4444' }}>{emp.is_active ? '启用' : '停用'}</Text>
                  </Badge>
                  <Text style={{ fontSize: '12px', color: '#637089' }}>{emp.phone || '-'}</Text>
                  <View style={{ display: 'flex', flexDirection: 'row', gap: '4px' }}>
                    <View onClick={() => handleChangeRole(emp)} style={{ padding: '4px', cursor: 'pointer' }}>
                      <Shield size={14} color="#2F6BFF" />
                    </View>
                    <View onClick={() => handleToggleActive(emp)} style={{ padding: '4px', cursor: 'pointer' }}>
                      {emp.is_active ? <UserX size={14} color="#EF4444" /> : <UserCheck size={14} color="#16A37B" />}
                    </View>
                    <View onClick={() => openEdit(emp)} style={{ padding: '4px', cursor: 'pointer' }}>
                      <Pencil size={14} color="#637089" />
                    </View>
                    <View onClick={() => handleDelete(emp)} style={{ padding: '4px', cursor: 'pointer' }}>
                      <Trash2 size={14} color="#EF4444" />
                    </View>
                  </View>
                </View>
              ))
            )}
          </CardContent>
        </Card>
      </View>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <Text style={{ fontSize: '16px', fontWeight: 600, color: '#152033' }}>编辑员工信息</Text>
            </DialogTitle>
          </DialogHeader>
          <View style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <Label><Text style={{ fontSize: '13px', color: '#637089' }}>姓名 *</Text></Label>
              <Input
                className="h-10"
                value={editForm.name}
                onInput={(e) => setEditForm({ ...editForm, name: e.detail.value })}
              />
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <Label><Text style={{ fontSize: '13px', color: '#637089' }}>岗位</Text></Label>
              <Input
                className="h-10"
                value={editForm.position}
                onInput={(e) => setEditForm({ ...editForm, position: e.detail.value })}
              />
            </View>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <Label><Text style={{ fontSize: '13px', color: '#637089' }}>手机号</Text></Label>
              <Input
                className="h-10"
                value={editForm.phone}
                onInput={(e) => setEditForm({ ...editForm, phone: e.detail.value })}
              />
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}><Text>取消</Text></Button>
            <Button onClick={handleSaveEdit} disabled={editSaving}><Text style={{ color: '#FFFFFF' }}>{editSaving ? '保存中...' : '保存'}</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkCreateDialog
        open={showBulkCreate}
        onOpenChange={setShowBulkCreate}
        title="批量新增员工"
        description="一行一名员工，工号重复会自动失败并提示；初始密码默认 123456。"
        fields={[
          { key: 'name', label: '姓名', required: true },
          { key: 'employee_no', label: '工号', required: true },
          { key: 'position', label: '岗位' },
          { key: 'phone', label: '手机号' },
          { key: 'role', label: '角色', options: [{ label: '普通员工', value: 'employee' }, { label: '管理员', value: 'admin' }] },
        ]}
        sample={'王小明\t018\t操作员\t13800002222\t普通员工'}
        hint="角色列可填「普通员工」或「管理员」，留空默认普通员工；新员工初始密码为 123456。"
        onSubmit={handleBulkCreate}
      />

      {batchMode && (
        <BatchBar
          selectedCount={selectedCount}
          total={filteredEmployees.length}
          busy={batchBusy}
          onSelectAll={toggleSelectAll}
          onExit={toggleBatchMode}
        >
          <Select value={batchRole} onValueChange={setBatchRole}>
            <SelectTrigger style={{ width: '120px', height: '28px' }}>
              <SelectValue placeholder="批量角色" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="admin">管理员</SelectItem>
              <SelectItem value="employee">普通员工</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={batchBusy || !batchRole}
            onClick={() => void handleBatchApply({ role: batchRole })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px', color: '#FFFFFF' }}>应用角色</Text>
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
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ can_manage: true })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px' }}>授予管理权限</Text>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={batchBusy}
            onClick={() => void handleBatchApply({ can_manage: false })}
            style={{ height: '28px' }}
          >
            <Text style={{ fontSize: '12px' }}>取消管理权限</Text>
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

      {/* Role Change Dialog */}
      <Dialog open={showRoleDialog} onOpenChange={setShowRoleDialog}>
        <DialogContent style={{ maxWidth: '360px' }}>
          <DialogHeader><DialogTitle>修改角色</DialogTitle></DialogHeader>
          <View style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Text style={{ fontSize: '14px', color: '#152033' }}>
              员工：<Text style={{ fontWeight: 600 }}>{currentEmployee?.name}</Text>（{currentEmployee?.employee_no}）
            </Text>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Text style={{ fontSize: '12px', fontWeight: 500, color: '#152033' }}>角色</Text>
              <Select value={newRole} onValueChange={setNewRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">管理员（全部权限）</SelectItem>
                  <SelectItem value="employee">普通员工（查看+操作）</SelectItem>
                </SelectContent>
              </Select>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRoleDialog(false)}><Text>取消</Text></Button>
            <Button onClick={confirmRoleChange}><Text style={{ color: '#FFFFFF' }}>确认修改</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebEmployeesPage() {
  return (
    <WebLayout>
      <WebEmployeesContent />
    </WebLayout>
  )
}
