import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { Shield, UserCheck, UserX } from 'lucide-react-taro'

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

export default function WebEmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [roleFilter, setRoleFilter] = useState('all')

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

  return (
    <WebLayout title="员工管理">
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
            </View>
          </CardContent>
        </Card>

        {/* Employee table */}
        <Card>
          <CardContent style={{ padding: '0' }}>
            <View style={{ display: 'grid', gridTemplateColumns: '60px 80px 80px 80px 80px 70px 80px 100px', padding: '12px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2', gap: '8px' }}>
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
                <View key={emp.id} style={{ display: 'grid', gridTemplateColumns: '60px 80px 80px 80px 80px 70px 80px 100px', padding: '12px 16px', borderBottom: '1px solid #F0F3F7', gap: '8px', alignItems: 'center' }}>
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
                  </View>
                </View>
              ))
            )}
          </CardContent>
        </Card>
      </View>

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
    </WebLayout>
  )
}
