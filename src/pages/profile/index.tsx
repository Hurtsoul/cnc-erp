import { View, Text, ScrollView } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { User, QrCode, Settings, HandHelping, LogOut, Monitor, ChartBar, Clock, Calendar, Users, Bell, UserPlus, Plus } from 'lucide-react-taro';
import { Network } from '@/network';

interface Employee {
  id: number;
  name: string;
  employee_no: string;
  position: string | null;
  phone?: string;
  role?: string;
  can_manage?: boolean;
}

interface AllEmployee {
  id: number;
  name: string;
  employee_no: string;
  position: string | null;
  phone: string | null;
  is_active: boolean;
  role?: string;
  can_manage?: boolean;
  password?: string; // 仅管理员可见
  created_at: string;
}

interface AttendanceRecord {
  id: number;
  date: string;
  clock_in_time: string;
  clock_out_time: string | null;
  employees: {
    name: string;
    employee_no: string;
  };
}

interface MenuItem {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  path?: string;
  action?: () => void;
  onClick?: () => void;
  adminOnly?: boolean; // 仅管理员可见
  manageRequired?: boolean; // 需要管理权限可见（管理员或被授权员工）
}

interface NotificationSettings {
  id?: number;
  admin_email?: string;
  admin_name?: string;
  send_time?: string;
  is_active?: boolean;
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_secure?: boolean;
  webhook_url?: string;
}

const ProfilePage = () => {
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [allEmployees, setAllEmployees] = useState<AllEmployee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [showNotifyDialog, setShowNotifyDialog] = useState(false);
  const [notifySettings, setNotifySettings] = useState<NotificationSettings | null>(null);
  const [savingNotify, setSavingNotify] = useState(false);
  const [showAddAdminDialog, setShowAddAdminDialog] = useState(false);
  const [showAuthDialog, setShowAuthDialog] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // 检查登录状态并刷新权限
  useEffect(() => {
    let userInfo = Taro.getStorageSync('userInfo')
    console.log('[个人中心] 用户信息:', userInfo)
    
    if (!userInfo || !userInfo.id) {
      Taro.redirectTo({ url: '/pages/login/index' })
      return
    }
    
    // 先设置employee，确保页面能渲染
    setEmployee(userInfo)
    setIsAdmin(userInfo.role === 'admin')
    fetchAttendanceHistory(userInfo.id)
    if (userInfo.role === 'admin') {
      fetchAllEmployees()
    }
    
    // 如果本地没有 role 字段，从服务器刷新
    if (!userInfo.role) {
      console.log('[个人中心] 本地无权限信息，正在刷新...')
      const refreshUserRole = async () => {
        try {
          const res = await Network.request({
            url: `/api/auth/check-admin?employee_id=${userInfo.id}`
          })
          console.log('[个人中心] 权限检查:', res.data)
          if (res.data?.data) {
            const { isAdmin: isAdminResult, role } = res.data.data
            const newRole = role || (isAdminResult ? 'admin' : 'employee')
            // 更新本地存储
            const updatedUserInfo = { ...userInfo, role: newRole }
            Taro.setStorageSync('userInfo', updatedUserInfo)
            setEmployee(updatedUserInfo)
            setIsAdmin(newRole === 'admin')
            console.log('[个人中心] 已更新用户权限:', newRole)
            // 如果是管理员，获取员工列表
            if (newRole === 'admin') {
              fetchAllEmployees()
            }
          }
        } catch (error) {
          console.error('[个人中心] 获取权限失败:', error)
        }
      }
      refreshUserRole()
    }
  }, [])

  // 获取所有员工列表
  const fetchAllEmployees = async () => {
    setLoadingEmployees(true);
    try {
      // 管理员请求包含密码字段
      const res = await Network.request({
        url: '/api/auth/employees?include_password=true'
      });
      console.log('员工列表:', res.data);
      if (res.data?.data) {
        // 过滤掉HM001-HM005管理员账号
        const filteredEmployees = res.data.data.filter((emp: AllEmployee) => 
          !['HM001', 'HM002', 'HM003', 'HM004', 'HM005'].includes(emp.employee_no)
        );
        setAllEmployees(filteredEmployees);
      }
    } catch (error) {
      console.error('获取员工列表失败:', error);
    } finally {
      setLoadingEmployees(false);
    }
  };

  // 获取通知设置
  const fetchNotificationSettings = async () => {
    try {
      const res = await Network.request({
        url: '/api/notification/settings'
      });
      if (res.data?.data) {
        setNotifySettings(res.data.data);
      }
    } catch (error) {
      console.error('获取通知设置失败:', error);
    }
  };

  // 保存通知设置
  const saveNotificationSettings = async () => {
    if (!notifySettings) return;
    setSavingNotify(true);
    try {
      await Network.request({
        url: '/api/notification/settings',
        method: 'PUT',
        data: notifySettings
      });
      Taro.showToast({ title: '保存成功', icon: 'success' });
      setShowNotifyDialog(false);
    } catch (error) {
      console.error('保存通知设置失败:', error);
      Taro.showToast({ title: '保存失败', icon: 'error' });
    } finally {
      setSavingNotify(false);
    }
  };

  // 手动发送日报
  const sendDailyReport = async () => {
    try {
      const res = await Network.request({
        url: '/api/notification/send-report',
        method: 'POST'
      });
      if (res.data?.success) {
        Taro.showToast({ title: '发送成功', icon: 'success' });
      } else {
        Taro.showToast({ title: res.data?.msg || '发送失败', icon: 'none' });
      }
    } catch (error) {
      console.error('发送日报失败:', error);
      Taro.showToast({ title: '发送失败', icon: 'error' });
    }
  };

  // 获取打卡记录历史
  const fetchAttendanceHistory = async (employeeId: number) => {
    setLoadingRecords(true);
    try {
      const res = await Network.request({
        url: `/api/attendance/history?employee_id=${employeeId}&limit=30`
      });
      console.log('打卡记录历史:', res.data);
      if (res.data?.data) {
        setAttendanceRecords(res.data.data);
      }
    } catch (error) {
      console.error('获取打卡记录失败:', error);
    } finally {
      setLoadingRecords(false);
    }
  };

  // 格式化时间
  const formatTime = (timeStr: string | null | undefined) => {
    if (!timeStr) return '--:--';
    const date = new Date(timeStr);
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  };

  // 格式化日期
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    
    if (dateStr === today.toISOString().split('T')[0]) {
      return '今天';
    } else if (dateStr === yesterday.toISOString().split('T')[0]) {
      return '昨天';
    }
    return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  };

  const allMenuItems: MenuItem[] = [
    {
      icon: <ChartBar size={24} color="#1E40AF" />,
      title: '统计报表',
      subtitle: '每日打卡、设备、订单统计数据',
      path: '/pages/statistics/index'
    },
    {
      icon: <QrCode size={24} color="#1E40AF" />,
      title: '机台二维码',
      subtitle: '查看和下载40台CNC机台二维码',
      path: '/pages/qrcode/index',
      manageRequired: true // 管理员和被授权员工可见
    },
    {
      icon: <Bell size={24} color="#1E40AF" />,
      title: '日报通知',
      subtitle: '每天自动发送综合日报给管理员',
      adminOnly: true,
      onClick: () => {
        fetchNotificationSettings();
        setShowNotifyDialog(true);
      }
    },
    {
      icon: <Monitor size={24} color="#1E40AF" />,
      title: '设备管理',
      subtitle: '管理CNC设备信息和排程',
      path: '/pages/schedule/index',
      manageRequired: true // 管理员和被授权员工可见
    },
    {
      icon: <UserPlus size={24} color="#1E40AF" />,
      title: '添加管理员',
      subtitle: '将员工升级为管理员',
      adminOnly: true,
      onClick: () => setShowAddAdminDialog(true)
    },
    {
      icon: <Users size={24} color="#1E40AF" />,
      title: '授权管理',
      subtitle: '授权员工修改排程和提交订单',
      adminOnly: true,
      onClick: () => {
        fetchAllEmployees();
        setShowAuthDialog(true);
      }
    },
    {
      icon: <Settings size={24} color="#6B7280" />,
      title: '设置',
      subtitle: '应用设置与偏好',
      path: '',
      adminOnly: true
    },
    {
      icon: <HandHelping size={24} color="#6B7280" />,
      title: '帮助与反馈',
      subtitle: '使用指南和意见反馈',
      path: ''
    }
  ];

  // 根据角色和权限过滤菜单
  const menuItems = allMenuItems.filter(item => {
    // 仅管理员可见
    if (item.adminOnly) {
      return employee?.role === 'admin';
    }
    // 需要管理权限（管理员或被授权员工）
    if (item.manageRequired) {
      return employee?.role === 'admin' || employee?.can_manage === true;
    }
    return true;
  });

  // 添加管理员
  const handleAddAdmin = async (empId: number) => {
    try {
      const res = await Network.request({
        url: '/api/auth/employees/' + empId + '/role',
        method: 'PUT',
        data: { role: 'admin' }
      });
      if (res.data) {
        Taro.showToast({ title: '已设为管理员', icon: 'success' });
        setShowAddAdminDialog(false);
        // 刷新员工列表
        fetchAllEmployees();
      }
    } catch (error) {
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  // 授权管理权限
  const handleGrantManagePermission = async (empId: number) => {
    try {
      const currentUserId = Taro.getStorageSync('userInfo')?.id;
      const res = await Network.request({
        url: '/api/auth/grant-manage-permission',
        method: 'POST',
        data: { admin_id: currentUserId, employee_id: empId, can_manage: true }
      });
      if (res.data) {
        Taro.showToast({ title: '已授权管理权限', icon: 'success' });
        fetchAllEmployees();
      }
    } catch (error) {
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  // 取消管理权限
  const handleRevokeManagePermission = async (empId: number) => {
    try {
      const currentUserId = Taro.getStorageSync('userInfo')?.id;
      const res = await Network.request({
        url: '/api/auth/grant-manage-permission',
        method: 'POST',
        data: { admin_id: currentUserId, employee_id: empId, can_manage: false }
      });
      if (res.data) {
        Taro.showToast({ title: '已取消管理权限', icon: 'success' });
        fetchAllEmployees();
      }
    } catch (error) {
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  // 删除用户
  const handleDeleteEmployee = async (empId: number, empName: string) => {
    Taro.showModal({
      title: '删除用户',
      content: `确定要删除用户"${empName}"吗？此操作不可恢复。`,
      success: async (res) => {
        if (res.confirm) {
          try {
            const response = await Network.request({
              url: `/api/auth/employee/${empId}?admin_id=${employee?.id}`,
              method: 'DELETE'
            });
            if (response.data?.success) {
              Taro.showToast({ title: '已删除用户', icon: 'success' });
              fetchAllEmployees();
            } else {
              Taro.showToast({ title: response.data?.msg || '删除失败', icon: 'none' });
            }
          } catch (error) {
            console.error('删除用户失败:', error);
            Taro.showToast({ title: '删除失败', icon: 'none' });
          }
        }
      }
    });
  };

  const handleMenuClick = (item: MenuItem) => {
    if (item.onClick) {
      item.onClick();
    } else if (item.path) {
      Taro.navigateTo({ url: item.path });
    } else {
      Taro.showToast({
        title: '功能开发中',
        icon: 'none'
      });
    }
  };

  const handleLogout = () => {
    Taro.showModal({
      title: '退出登录',
      content: '确定要退出当前账号吗？',
      success: (res) => {
        if (res.confirm) {
          // 清除登录信息
          Taro.removeStorageSync('userInfo')
          Taro.removeStorageSync('token')
          
          Taro.showToast({ title: '已退出登录', icon: 'success' })
          
          // 跳转到登录页
          setTimeout(() => {
            Taro.redirectTo({ url: '/pages/login/index' })
          }, 1000)
        }
      }
    })
  }

  // 未登录时显示加载
  if (!employee) {
    return (
      <View className="flex items-center justify-center min-h-screen bg-gray-50">
        <Text className="text-gray-500">正在加载...</Text>
      </View>
    );
  }

  return (
    <View className="min-h-full bg-gray-50 p-4 pb-20">
      {/* 用户信息卡片 */}
      <Card className="mb-4">
        <CardContent className="p-6">
          <View className="flex items-center gap-4">
            <View className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center">
              <User size={32} color="#1E40AF" />
            </View>
            <View className="flex-1">
              <Text className="text-lg font-bold">{employee.name}</Text>
              <Text className="text-sm text-gray-500">工号：{employee.employee_no}</Text>
              {employee.position && (
                <Text className="text-xs text-gray-400">{employee.position}</Text>
              )}
            </View>
          </View>
        </CardContent>
      </Card>

      {/* 打卡记录历史 */}
      <Card className="mb-4">
        <CardHeader className="pb-2">
          <View className="flex items-center">
            <Calendar size={18} color="#1E40AF" className="mr-2" />
            <CardTitle className="text-base">打卡记录</CardTitle>
          </View>
        </CardHeader>
        <CardContent className="p-0">
          <ScrollView scrollY className="max-h-64">
            {loadingRecords ? (
              <View className="p-4 text-center">
                <Text className="text-gray-400">加载中...</Text>
              </View>
            ) : attendanceRecords.length === 0 ? (
              <View className="p-4 text-center">
                <Text className="text-gray-400">暂无打卡记录</Text>
              </View>
            ) : (
              <View>
                {attendanceRecords.map((record) => (
                  <View 
                    key={record.id} 
                    className="flex items-center justify-between p-3 border-b border-gray-50"
                  >
                    <View className="flex items-center">
                      <View className="w-8 text-center mr-3">
                        <Text className="text-xs text-gray-400">{formatDate(record.date)}</Text>
                      </View>
                      <View className="flex items-center">
                        <View className="text-center">
                          <View className="flex items-center">
                            <Clock size={12} color="#10B981" className="mr-1" />
                            <Text className="text-sm font-medium text-green-600">
                              {formatTime(record.clock_in_time)}
                            </Text>
                          </View>
                        </View>
                        <Text className="mx-2 text-gray-300">-</Text>
                        <View className="text-center">
                          <Text className="text-sm font-medium text-red-500">
                            {formatTime(record.clock_out_time)}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <Badge variant={record.clock_out_time ? 'secondary' : 'default'} className="text-xs">
                      {record.clock_out_time ? '已完成' : '进行中'}
                    </Badge>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        </CardContent>
      </Card>

      {/* 已注册用户列表 - 仅管理员可见 */}
      {isAdmin && (
        <Card className="mb-4">
          <CardHeader className="pb-2">
            <View className="flex items-center justify-between">
              <View className="flex items-center">
                <Users size={18} color="#1E40AF" className="mr-2" />
                <CardTitle className="text-base">已注册用户</CardTitle>
              </View>
              <Badge variant="secondary" className="text-xs">
                共 {allEmployees.length} 人
              </Badge>
            </View>
          </CardHeader>
          <CardContent className="p-3">
            <ScrollView scrollY className="max-h-80">
              {loadingEmployees ? (
                <View className="p-4 text-center">
                  <Text className="text-gray-400">加载中...</Text>
                </View>
              ) : allEmployees.length === 0 ? (
                <View className="p-4 text-center">
                  <Text className="text-gray-400">暂无注册用户</Text>
                </View>
              ) : (
                <View className="grid grid-cols-2 gap-2">
                  {allEmployees.map((emp) => (
                    <View
                      key={emp.id}
                      className="bg-gray-50 rounded-lg p-3 relative"
                    >
                      {/* 状态标识 - 右上角 */}
                      <View className="absolute top-2 right-2">
                        <Badge variant={emp.is_active ? 'default' : 'secondary'} className="text-[10px] px-1">
                          {emp.is_active ? '在职' : '离职'}
                        </Badge>
                      </View>
                      
                      {/* 用户头像和名称 */}
                      <View className="flex items-center mb-2 pr-6">
                        <View className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center mr-2">
                          <User size={18} color="#1E40AF" />
                        </View>
                        <View className="flex-1 min-w-0">
                          <View className="flex items-center gap-1 flex-wrap">
                            <Text className="text-sm font-medium truncate">{emp.name}</Text>
                            {emp.id === employee?.id && (
                              <Badge variant="default" className="text-[10px] px-1 bg-blue-500">我</Badge>
                            )}
                          </View>
                          {emp.role === 'admin' && (
                            <Badge variant="default" className="text-[10px] px-1 mt-1 bg-orange-500">管理员</Badge>
                          )}
                          {emp.can_manage && emp.role !== 'admin' && (
                            <Badge variant="default" className="text-[10px] px-1 mt-1 bg-emerald-500">已授权</Badge>
                          )}
                        </View>
                      </View>
                      
                      {/* 登录信息 - 工号和密码 */}
                      <View className="bg-white rounded-md p-2 mb-2 border border-gray-100">
                        <View className="flex items-center justify-between mb-1">
                          <Text className="text-xs text-gray-500">工号</Text>
                          <Text className="text-xs font-semibold text-blue-600">{emp.employee_no}</Text>
                        </View>
                        <View className="flex items-center justify-between">
                          <Text className="text-xs text-gray-500">密码</Text>
                          <Text className="text-xs font-semibold text-orange-500">{emp.password || '未设置'}</Text>
                        </View>
                      </View>
                      
                      {/* 操作按钮 */}
                      {isAdmin && emp.role !== 'admin' && emp.id !== employee?.id && (
                        <View className="flex gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 text-[10px] py-1 h-6"
                            onClick={() => emp.can_manage ? handleRevokeManagePermission(emp.id) : handleGrantManagePermission(emp.id)}
                          >
                            {emp.can_manage ? '取消授权' : '授权'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 text-[10px] py-1 h-6 text-red-500 border-red-200"
                            onClick={() => handleDeleteEmployee(emp.id, emp.name)}
                          >
                            删除
                          </Button>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </CardContent>
        </Card>
      )}

      {/* 快捷功能 */}
      <Card className="mb-4">
        <View className="p-4 border-b border-gray-100">
          <Text className="text-base font-semibold">快捷功能</Text>
        </View>
        <View className="p-0">
          {menuItems.map((item, index) => (
            <View
              key={index}
              className="flex items-center p-4 border-b border-gray-50 active:bg-gray-50"
              onClick={() => handleMenuClick(item)}
            >
              <View className="mr-3">{item.icon}</View>
              <View className="flex-1">
                <Text className="text-base">{item.title}</Text>
                <Text className="text-xs text-gray-400">{item.subtitle}</Text>
              </View>
              <Text className="text-gray-300">{'>'}</Text>
            </View>
          ))}
        </View>
      </Card>

      {/* 退出登录按钮 */}
      <Button 
        className="w-full bg-red-500 text-white mt-4"
        onClick={handleLogout}
      >
        <LogOut size={20} color="#FFFFFF" className="mr-2" />
        <Text className="text-white">退出登录</Text>
      </Button>

      {/* 版本信息 */}
      <View className="mt-6 text-center">
        <Text className="text-xs text-gray-300">CNC工厂管理系统 v1.0</Text>
      </View>

      {/* 通知设置对话框 */}
      <Dialog open={showNotifyDialog} onOpenChange={setShowNotifyDialog}>
        <DialogContent className="max-w-sm max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>日报通知设置</DialogTitle>
            <DialogDescription>
              配置每日综合日报的发送方式
            </DialogDescription>
          </DialogHeader>
          {notifySettings && (
          <View className="space-y-4">
            {/* 企业微信机器人配置 - 主要方式 */}
            <View className="bg-green-50 rounded-lg p-4 border border-green-200">
              <View className="flex flex-row items-center mb-2">
                <Text className="text-base font-bold text-green-700">📱 企业微信机器人（推荐）</Text>
              </View>
              <Text className="text-xs text-gray-500 mb-2">
                在企业微信群里添加机器人，获取Webhook地址，日报将自动推送到群里
              </Text>
              <View>
                <Label className="text-sm mb-1">机器人Webhook地址</Label>
                <Input
                  placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx"
                  value={notifySettings.webhook_url || ''}
                  onInput={(e) => setNotifySettings({ ...notifySettings, webhook_url: e.detail.value })}
                />
              </View>
            </View>

            {/* 发送时间 */}
            <View>
              <Label className="text-sm mb-1">发送时间</Label>
              <Input
                placeholder="18:00"
                value={notifySettings.send_time || ''}
                onInput={(e) => setNotifySettings({ ...notifySettings, send_time: e.detail.value })}
              />
              <Text className="text-xs text-gray-400 mt-1">格式：HH:MM，默认18:00</Text>
            </View>

            {/* 启用开关 */}
            <View className="flex items-center">
              <Switch
                checked={notifySettings.is_active ?? true}
                onCheckedChange={(checked) => setNotifySettings({ ...notifySettings, is_active: checked })}
              />
              <Text className="ml-2 text-sm">启用每日自动发送</Text>
            </View>

            {/* 邮件配置 - 可选 */}
            <View className="bg-gray-50 rounded-lg p-4 border border-gray-200">
              <View className="flex flex-row items-center mb-2">
                <Text className="text-sm font-medium text-gray-600">📧 邮件发送（可选）</Text>
              </View>
              <View className="space-y-3">
                <View>
                  <Label className="text-xs mb-1">管理员邮箱</Label>
                  <Input
                    placeholder="admin@example.com"
                    value={notifySettings.admin_email || ''}
                    onInput={(e) => setNotifySettings({ ...notifySettings, admin_email: e.detail.value })}
                  />
                </View>
                <View>
                  <Label className="text-xs mb-1">SMTP服务器</Label>
                  <Input
                    placeholder="smtp.example.com"
                    value={notifySettings.smtp_host || ''}
                    onInput={(e) => setNotifySettings({ ...notifySettings, smtp_host: e.detail.value })}
                  />
                </View>
                <View className="flex gap-2">
                  <View className="flex-1">
                    <Label className="text-xs mb-1">端口</Label>
                    <Input
                      placeholder="587"
                      value={notifySettings.smtp_port?.toString() || ''}
                      onInput={(e) => setNotifySettings({ ...notifySettings, smtp_port: parseInt(e.detail.value) || 587 })}
                    />
                  </View>
                  <View className="flex-1">
                    <Label className="text-xs mb-1">SSL</Label>
                    <View className="flex items-center h-10">
                      <Switch
                        checked={notifySettings.smtp_secure || false}
                        onCheckedChange={(checked) => setNotifySettings({ ...notifySettings, smtp_secure: checked })}
                      />
                    </View>
                  </View>
                </View>
                <View>
                  <Label className="text-xs mb-1">SMTP用户名</Label>
                  <Input
                    placeholder="user@example.com"
                    value={notifySettings.smtp_user || ''}
                    onInput={(e) => setNotifySettings({ ...notifySettings, smtp_user: e.detail.value })}
                  />
                </View>
                <View>
                  <Label className="text-xs mb-1">SMTP密码</Label>
                  <Input
                    password
                    placeholder="••••••••"
                    value={notifySettings.smtp_pass || ''}
                    onInput={(e) => setNotifySettings({ ...notifySettings, smtp_pass: e.detail.value })}
                  />
                </View>
              </View>
            </View>
          </View>
          )}
          <DialogFooter className="flex flex-row gap-2">
            <Button variant="outline" onClick={sendDailyReport}>
              <Text>立即发送</Text>
            </Button>
            <Button variant="outline" onClick={() => setShowNotifyDialog(false)}>
              <Text>取消</Text>
            </Button>
            <Button onClick={saveNotificationSettings} disabled={savingNotify}>
              <Text>{savingNotify ? '保存中...' : '保存'}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 添加管理员对话框 */}
      <Dialog open={showAddAdminDialog} onOpenChange={setShowAddAdminDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>添加管理员</DialogTitle>
            <DialogDescription>
              从现有员工中选择并设置为管理员
            </DialogDescription>
          </DialogHeader>
          <View className="py-4">
            <Text className="text-sm text-gray-500 mb-2">选择员工</Text>
            <View className="bg-gray-50 rounded-lg max-h-60 overflow-y-auto">
              {allEmployees.filter(e => e.role !== 'admin').map(emp => (
                <View
                  key={emp.id}
                  className="flex flex-row items-center justify-between p-3 border-b border-gray-100 last:border-b-0"
                  onClick={() => handleAddAdmin(emp.id)}
                >
                  <View className="flex flex-row items-center">
                    <View className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center mr-3">
                      <Text className="text-xs">{emp.name.charAt(0)}</Text>
                    </View>
                    <View>
                      <Text className="text-sm font-medium">{emp.name}</Text>
                      <Text className="text-xs text-gray-400">{emp.employee_no}</Text>
                    </View>
                  </View>
                  <Plus size={18} color="#3b82f6" className="text-blue-500" />
                </View>
              ))}
              {allEmployees.filter(e => e.role !== 'admin').length === 0 && (
                <View className="p-4 text-center">
                  <Text className="text-sm text-gray-400">没有可添加的员工</Text>
                </View>
              )}
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddAdminDialog(false)}>
              <Text>关闭</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 授权管理对话框 */}
      <Dialog open={showAuthDialog} onOpenChange={setShowAuthDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>授权管理</DialogTitle>
            <DialogDescription>
              授权员工修改排程和提交订单的权限
            </DialogDescription>
          </DialogHeader>
          <View className="py-4">
            <Text className="text-sm text-gray-500 mb-2">员工列表</Text>
            <ScrollView scrollY className="bg-gray-50 rounded-lg max-h-80">
              {loadingEmployees ? (
                <View className="p-4 text-center">
                  <Text className="text-sm text-gray-400">加载中...</Text>
                </View>
              ) : (
                allEmployees.map(emp => (
                  <View
                    key={emp.id}
                    className="flex flex-row items-center justify-between p-3 border-b border-gray-100 last:border-b-0"
                  >
                    <View className="flex flex-row items-center">
                      <View className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center mr-3">
                        <Text className="text-xs">{emp.name.charAt(0)}</Text>
                      </View>
                      <View>
                        <View className="flex flex-row items-center">
                          <Text className="text-sm font-medium">{emp.name}</Text>
                          {emp.role === 'admin' && (
                            <Badge variant="default" className="ml-2 text-xs bg-orange-500">管理员</Badge>
                          )}
                          {emp.can_manage && emp.role !== 'admin' && (
                            <Badge variant="default" className="ml-2 text-xs bg-emerald-500">已授权</Badge>
                          )}
                        </View>
                        <Text className="text-xs text-gray-400">{emp.employee_no}</Text>
                      </View>
                    </View>
                    {/* 管理员可以授权普通员工 */}
                    {emp.role !== 'admin' && (
                      emp.can_manage ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs text-red-500 border-red-300"
                          onClick={() => handleRevokeManagePermission(emp.id)}
                        >
                          取消授权
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs text-emerald-500 border-emerald-300"
                          onClick={() => handleGrantManagePermission(emp.id)}
                        >
                          授权
                        </Button>
                      )
                    )}
                  </View>
                ))
              )}
            </ScrollView>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAuthDialog(false)}>
              <Text>关闭</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
};

export default ProfilePage;
