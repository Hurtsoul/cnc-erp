import { View, Text, ScrollView } from '@tarojs/components';
import { useState, useEffect, useCallback } from 'react';
import Taro, { usePullDownRefresh, useShareAppMessage } from '@tarojs/taro';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { User, QrCode, Settings2, HandHelping, LogOut, Monitor, ChartBar, Clock, Calendar, Users, Bell, UserPlus, Plus, ChevronDown, ChevronUp, ShieldAlert, UserCog, ClipboardList } from 'lucide-react-taro';
import { Network } from '@/network';
import { formatTime, getTodayBeijing } from '@/utils/time';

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
  report_type?: 'daily' | 'weekly';
  daily_content?: string[];
  weekly_content?: string[];
  // 设备运行报表邮件配置
  equipment_report_email?: string;
  equipment_report_time?: string;
  equipment_report_active?: boolean;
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

  useShareAppMessage(() => ({
    title: 'CNC 生产管理',
    path: '/pages/index/index',
  }));

  // 个人工作统计
  const [personalStats, setPersonalStats] = useState<{
    lastMonth: {
      monthLabel: string;
      summary: {
        totalWorkHours: number;
        totalOutput: number;
        totalSetupHours: number;
        totalMachineCount: number;
      };
    };
    week: {
      trend: Array<{
        date: string;
        workHours: number;
        output: number;
        setupHours: number;
        machineCount: number;
        machines: number[];
      }>;
    };
  } | null>(null);
  const [showWorkStats, setShowWorkStats] = useState(false);
  
  // ===== 表单字段更新函数 - 立即更新，不防抖 =====
  const updateNotifyField = useCallback((key: string, value: string | number | boolean) => {
    if (!notifySettings) return;
    setNotifySettings(prev => prev ? { ...prev, [key]: value } : prev);
  }, [notifySettings]);
  
  const [showAddAdminDialog, setShowAddAdminDialog] = useState(false);
  const [showAuthDialog, setShowAuthDialog] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showCrashLogDialog, setShowCrashLogDialog] = useState(false);
  const [crashLogs, setCrashLogs] = useState<any[]>([]);

  const loadCrashLogs = async () => {
    try {
      const res = await Network.request({ url: '/api/notification/crash-logs?limit=50' })
      setCrashLogs(res.data?.data || [])
    } catch (err) {
      console.error('[崩溃日志] 查询失败:', err)
    }
  }

  const [showAttendanceRecords, setShowAttendanceRecords] = useState(false);
  const [showEmployeeList, setShowEmployeeList] = useState(false);
  
  // 账号设置相关状态
  const [showAccountSettings, setShowAccountSettings] = useState(false);
  const [accountTab, setAccountTab] = useState<'profile' | 'password'>('profile');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // 检查登录状态并刷新权限
  useEffect(() => {
    let userInfo = Taro.getStorageSync('userInfo')
    
    if (!userInfo || !userInfo.id) {
      Taro.redirectTo({ url: '/pages/login/index' })
      return
    }
    
    // 先设置employee，确保页面能渲染
    setEmployee(userInfo)
    setIsAdmin(userInfo.role === 'admin')
    fetchAttendanceHistory(userInfo.id)
    fetchPersonalWorkStats(userInfo.id)
    const hasManagePermission = userInfo.role === 'admin' || userInfo.can_manage === true
    if (hasManagePermission) {
      fetchAllEmployees()
    }

    // 始终从服务器刷新最新权限（role / can_manage），避免本地缓存过期
    const refreshUserRole = async () => {
      try {
        const res = await Network.request({
          url: `/api/auth/check-admin?employee_id=${userInfo.id}`
        })
        if (res.data?.data) {
          const { isAdmin: isAdminResult, role } = res.data.data
          const canManage = res.data.data.canManage === true || res.data.data.can_manage === true
          const newRole = role || (isAdminResult ? 'admin' : 'employee')
          // 更新本地存储（同步 role 与 can_manage）
          const updatedUserInfo = { ...userInfo, role: newRole, can_manage: canManage }
          Taro.setStorageSync('userInfo', updatedUserInfo)
          setEmployee(updatedUserInfo)
          setIsAdmin(newRole === 'admin')
          // 管理员或被授权员工，获取员工列表
          if (newRole === 'admin' || canManage) {
            fetchAllEmployees()
          }
        }
      } catch (error) {
        console.error('[个人中心] 获取权限失败:', error)
      }
    }
    refreshUserRole()
  }, [])

  // 下拉刷新
  usePullDownRefresh(async () => {
    const userInfo = Taro.getStorageSync('userInfo')
    if (userInfo?.id) {
      fetchAttendanceHistory(userInfo.id)
      fetchPersonalWorkStats(userInfo.id)
      if (userInfo.role === 'admin') {
        fetchAllEmployees()
      }
    }
    setTimeout(() => {
      Taro.stopPullDownRefresh()
    }, 500)
  })

  // 获取所有员工列表
  const fetchAllEmployees = async () => {
    setLoadingEmployees(true);
    try {
      // 管理员请求包含密码字段
      const res = await Network.request({
        url: '/api/auth/employees?include_password=true'
      });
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
        method: 'POST',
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

  // 手动发送日报（发送前自动保存配置）
  const sendDailyReport = async () => {
    try {
      // 先保存配置
      if (notifySettings?.smtp_host || notifySettings?.smtp_user) {
        Taro.showToast({ title: '先保存配置...', icon: 'loading' });
        setSavingNotify(true);
        await Network.request({
          url: '/api/notification/settings',
          method: 'POST',
          data: notifySettings
        });
        setSavingNotify(false);
      }
      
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

  // 手动发送设备运行报表（发送前自动保存配置）
  const sendEquipmentReport = async () => {
    try {
      // 先保存配置
      if (notifySettings?.smtp_host || notifySettings?.smtp_user) {
        Taro.showToast({ title: '先保存配置...', icon: 'loading' });
        setSavingNotify(true);
        await Network.request({
          url: '/api/notification/settings',
          method: 'POST',
          data: notifySettings
        });
        setSavingNotify(false);
      }
      
      Taro.showToast({ title: '正在发送...', icon: 'loading' });
      const res = await Network.request({
        url: '/api/notification/send-equipment-report',
        method: 'POST',
        data: { date: getTodayBeijing().split(' ')[0] }
      });
      if (res.data?.success) {
        Taro.showToast({ title: '设备报表发送成功', icon: 'success' });
      } else {
        Taro.showToast({ title: res.data?.msg || '发送失败', icon: 'none' });
      }
    } catch (error) {
      console.error('发送设备报表失败:', error);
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
      if (res.data?.data) {
        setAttendanceRecords(res.data.data);
      }
    } catch (error) {
      console.error('获取打卡记录失败:', error);
    } finally {
      setLoadingRecords(false);
    }
  };

  // 获取个人工作统计
  const fetchPersonalWorkStats = async (employeeId: number) => {
    try {
      const res = await Network.request({
        url: `/api/attendance/personal-stats?employee_id=${employeeId}`
      });
      if (res.data?.data) {
        setPersonalStats(res.data.data);
      }
    } catch (error) {
      console.error('获取个人工作统计失败:', error);
    }
  };

  // 格式化日期（判断今天/昨天）
  const formatDateWithLabel = (dateStr: string) => {
    const today = getTodayBeijing();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split('T')[0];
    
    if (dateStr === today) {
      return '今天';
    } else if (dateStr === yesterdayStr) {
      return '昨天';
    }
    // 使用北京时间的月份和日期
    const date = new Date(dateStr + 'T00:00:00+08:00');
    return `${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
  };

  const allMenuItems: MenuItem[] = [
    {
      icon: <ClipboardList size={24} color="#D97706" />,
      title: '生产日报',
      subtitle: '填写并提交当天生产日报',
      path: '/pages/production-report/index'
    },
    {
      icon: <ChartBar size={24} color="#1E40AF" />,
      title: '统计报表',
      subtitle: '生产日报、人员考勤、物料台账报表',
      path: '/pages/reports/index'
    },
    {
      icon: <Settings2 size={24} color="#059669" />,
      title: '设备运行报表',
      subtitle: '设备运行状态、稼动率、故障统计',
      path: '/pages/equipment-report/index'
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
      title: '通知',
      subtitle: '日报/周报自动发送，支持多种内容选项',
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
      icon: <ShieldAlert size={24} color="#DC2626" />,
      title: '崩溃日志',
      subtitle: '查看小程序崩溃记录',
      adminOnly: true,
      onClick: () => {
        loadCrashLogs();
        setShowCrashLogDialog(true);
      }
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
      icon: <Monitor size={24} color="#DC2626" />,
      title: '机台管理',
      subtitle: '查看机台状态，单独重置异常机台',
      manageRequired: true,
      path: '/pages/machine-management/index'
    },
    {
      icon: <Settings2 size={24} color="#6B7280" />,
      title: '设置',
      subtitle: '应用设置与偏好',
      path: '',
      adminOnly: true
    },
    {
      icon: <UserCog size={24} color="#1E40AF" />,
      title: '账号设置',
      subtitle: '修改姓名、密码，查看权限',
      onClick: () => {
        setEditName(employee?.name || '');
        setEditPhone(employee?.phone || '');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setAccountTab('profile');
        setShowAccountSettings(true);
      }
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
      const currentUserId = Taro.getStorageSync('userInfo')?.id;
      const res = await Network.request({
        url: '/api/auth/update-role',
        method: 'POST',
        data: { admin_id: currentUserId, employee_id: empId, role: 'admin' }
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

  // 更新个人资料
  const handleUpdateProfile = async () => {
    if (!employee) return;
    if (!editName.trim()) {
      Taro.showToast({ title: '姓名不能为空', icon: 'none' });
      return;
    }
    setSavingProfile(true);
    try {
      const res = await Network.request({
        url: '/api/auth/profile',
        method: 'PUT',
        data: {
          employee_id: employee.id,
          name: editName.trim(),
          phone: editPhone.trim() || null,
        }
      });
      const data = res.data as any;
      if (data?.code === 200) {
        Taro.showToast({ title: '资料更新成功', icon: 'success' });
        // 更新本地存储的 userInfo
        const updatedInfo = { ...employee, name: editName.trim(), phone: editPhone.trim() || undefined };
        setEmployee(updatedInfo);
        Taro.setStorageSync('userInfo', updatedInfo);
        setShowAccountSettings(false);
      } else {
        Taro.showToast({ title: data?.msg || '更新失败', icon: 'none' });
      }
    } catch (error) {
      console.error('更新资料失败:', error);
      Taro.showToast({ title: '更新失败', icon: 'none' });
    } finally {
      setSavingProfile(false);
    }
  };

  // 修改密码
  const handleChangePassword = async () => {
    if (!employee) return;
    if (!oldPassword) {
      Taro.showToast({ title: '请输入原密码', icon: 'none' });
      return;
    }
    if (!newPassword) {
      Taro.showToast({ title: '请输入新密码', icon: 'none' });
      return;
    }
    if (newPassword.length < 4) {
      Taro.showToast({ title: '新密码至少4位', icon: 'none' });
      return;
    }
    if (newPassword !== confirmPassword) {
      Taro.showToast({ title: '两次密码输入不一致', icon: 'none' });
      return;
    }
    setSavingProfile(true);
    try {
      const res = await Network.request({
        url: '/api/auth/change-password',
        method: 'POST',
        data: {
          employee_id: employee.id,
          old_password: oldPassword,
          new_password: newPassword,
        }
      });
      const data = res.data as any;
      if (data?.code === 200) {
        Taro.showToast({ title: '密码修改成功', icon: 'success' });
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setShowAccountSettings(false);
      } else {
        Taro.showToast({ title: data?.msg || '密码修改失败', icon: 'none' });
      }
    } catch (error) {
      console.error('修改密码失败:', error);
      Taro.showToast({ title: '修改失败', icon: 'none' });
    } finally {
      setSavingProfile(false);
    }
  };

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

      {/* 个人工作统计 - 可折叠 */}
      <Card className="mb-4">
        <CardHeader className="pb-2 cursor-pointer" onClick={() => setShowWorkStats(!showWorkStats)}>
          <View className="flex items-center justify-between">
            <View className="flex items-center">
              <ChartBar size={18} color="#1E40AF" className="mr-2" />
              <CardTitle className="text-base">我的工作量</CardTitle>
            </View>
            {showWorkStats ? (
              <ChevronUp size={20} color="#6B7280" />
            ) : (
              <ChevronDown size={20} color="#6B7280" />
            )}
          </View>
        </CardHeader>
        {showWorkStats && personalStats && (
          <CardContent className="p-4">
            {/* 上月汇总统计 */}
            <View className="mb-4">
              <Text className="text-sm font-semibold text-gray-700 block mb-2">
                {personalStats.lastMonth.monthLabel}汇总
              </Text>
              <View className="grid grid-cols-2 gap-3">
                <View className="bg-blue-50 rounded-xl p-3">
                  <Text className="text-xs text-gray-500 block">工作时间</Text>
                  <Text className="text-xl font-bold text-blue-600">{personalStats.lastMonth.summary.totalWorkHours}</Text>
                  <Text className="text-xs text-gray-400">小时</Text>
                </View>
                <View className="bg-green-50 rounded-xl p-3">
                  <Text className="text-xs text-gray-500 block">总产能</Text>
                  <Text className="text-xl font-bold text-green-600">{personalStats.lastMonth.summary.totalOutput}</Text>
                  <Text className="text-xs text-gray-400">件</Text>
                </View>
                <View className="bg-orange-50 rounded-xl p-3">
                  <Text className="text-xs text-gray-500 block">装夹时间</Text>
                  <Text className="text-xl font-bold text-orange-600">{personalStats.lastMonth.summary.totalSetupHours}</Text>
                  <Text className="text-xs text-gray-400">小时</Text>
                </View>
                <View className="bg-purple-50 rounded-xl p-3">
                  <Text className="text-xs text-gray-500 block">操作机器</Text>
                  <Text className="text-xl font-bold text-purple-600">{personalStats.lastMonth.summary.totalMachineCount}</Text>
                  <Text className="text-xs text-gray-400">台次</Text>
                </View>
              </View>
            </View>

            {/* 7天趋势 */}
            <View>
              <Text className="text-sm font-semibold text-gray-700 block mb-3">近7天趋势</Text>
              <View className="space-y-2">
                {personalStats.week.trend.map((day) => (
                  <View key={day.date} className="bg-gray-50 rounded-xl p-3">
                    <View className="flex items-center justify-between mb-2">
                      <Text className="text-sm font-medium text-gray-700">{day.date.slice(5)}</Text>
                      <View className="flex items-center gap-3">
                        <View className="flex items-center">
                          <View className="w-2 h-2 bg-blue-500 rounded-full mr-1" />
                          <Text className="text-xs text-gray-500">工时</Text>
                        </View>
                        <View className="flex items-center">
                          <View className="w-2 h-2 bg-green-500 rounded-full mr-1" />
                          <Text className="text-xs text-gray-500">产量</Text>
                        </View>
                        <View className="flex items-center">
                          <View className="w-2 h-2 bg-orange-500 rounded-full mr-1" />
                          <Text className="text-xs text-gray-500">装夹</Text>
                        </View>
                      </View>
                    </View>
                    <View className="grid grid-cols-3 gap-2">
                      <View className="bg-blue-100 rounded-lg p-2 text-center">
                        <Text className="text-lg font-bold text-blue-600 block">{day.workHours}</Text>
                        <Text className="text-xs text-gray-500">小时</Text>
                      </View>
                      <View className="bg-green-100 rounded-lg p-2 text-center">
                        <Text className="text-lg font-bold text-green-600 block">{day.output}</Text>
                        <Text className="text-xs text-gray-500">件</Text>
                      </View>
                      <View className="bg-orange-100 rounded-lg p-2 text-center">
                        <Text className="text-lg font-bold text-orange-600 block">{day.setupHours}</Text>
                        <Text className="text-xs text-gray-500">小时</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          </CardContent>
        )}
        {showWorkStats && !personalStats && (
          <CardContent className="p-4 text-center">
            <Text className="text-gray-400">加载中...</Text>
          </CardContent>
        )}
      </Card>

      {/* 打卡记录历史 - 可折叠 */}
      <Card className="mb-4">
        <CardHeader className="pb-2 cursor-pointer" onClick={() => setShowAttendanceRecords(!showAttendanceRecords)}>
          <View className="flex items-center justify-between">
            <View className="flex items-center">
              <Calendar size={18} color="#1E40AF" className="mr-2" />
              <CardTitle className="text-base">打卡记录</CardTitle>
              <Badge variant="secondary" className="ml-2 text-xs">
                {attendanceRecords.length}条
              </Badge>
            </View>
            {showAttendanceRecords ? (
              <ChevronUp size={20} color="#6B7280" />
            ) : (
              <ChevronDown size={20} color="#6B7280" />
            )}
          </View>
        </CardHeader>
        {showAttendanceRecords && (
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
                        <Text className="text-xs text-gray-400">{formatDateWithLabel(record.date)}</Text>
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
        )}
      </Card>

      {/* 已注册用户列表 - 仅管理员可见，可折叠 */}
      {isAdmin && (
        <Card className="mb-4">
          <CardHeader className="pb-2 cursor-pointer" onClick={() => setShowEmployeeList(!showEmployeeList)}>
            <View className="flex items-center justify-between">
              <View className="flex items-center">
                <Users size={20} color="#1E40AF" className="mr-2" />
                <CardTitle className="text-lg">已注册用户</CardTitle>
                <Badge variant="secondary" className="ml-2 text-sm px-2">
                  共 {allEmployees.length} 人
                </Badge>
              </View>
              {showEmployeeList ? (
                <ChevronUp size={20} color="#6B7280" />
              ) : (
                <ChevronDown size={20} color="#6B7280" />
              )}
            </View>
          </CardHeader>
          {showEmployeeList && (
          <CardContent className="p-3">
            <ScrollView scrollY className="max-h-80">
              {loadingEmployees ? (
                <View className="p-4 text-center">
                  <Text className="text-gray-400 text-base">加载中...</Text>
                </View>
              ) : allEmployees.length === 0 ? (
                <View className="p-4 text-center">
                  <Text className="text-gray-400 text-base">暂无注册用户</Text>
                </View>
              ) : (
                <View className="grid grid-cols-2 gap-3">
                  {allEmployees.map((emp) => (
                    <View
                      key={emp.id}
                      className="bg-gray-50 rounded-xl p-3 relative"
                    >
                      {/* 状态标识 - 右上角 */}
                      <View className="absolute top-2 right-2">
                        <Badge variant={emp.is_active ? 'default' : 'secondary'} className="text-xs px-2 py-1">
                          {emp.is_active ? '在职' : '离职'}
                        </Badge>
                      </View>
                      
                      {/* 用户头像和名称 */}
                      <View className="flex items-center mb-2 pr-8">
                        <View className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center mr-2">
                          <User size={20} color="#1E40AF" />
                        </View>
                        <View className="flex-1 min-w-0">
                          <Text className="text-base font-semibold truncate">{emp.name}</Text>
                          {emp.role === 'admin' && (
                            <Badge variant="default" className="text-xs px-2 py-1 mt-1 bg-orange-500">管理员</Badge>
                          )}
                          {emp.can_manage && emp.role !== 'admin' && (
                            <Badge variant="default" className="text-xs px-2 py-1 mt-1 bg-emerald-500">已授权</Badge>
                          )}
                          {emp.id === employee?.id && (
                            <Badge variant="default" className="text-xs px-2 py-1 mt-1 bg-blue-500">我</Badge>
                          )}
                        </View>
                      </View>
                      
                      {/* 登录信息 - 工号和密码 */}
                      <View className="bg-white rounded-lg p-3 mb-2 border border-gray-100">
                        <View className="flex items-center justify-between mb-2">
                          <Text className="text-sm text-gray-500">工号</Text>
                          <Text className="text-sm font-bold text-blue-600">{emp.employee_no}</Text>
                        </View>
                        <View className="flex items-center justify-between">
                          <Text className="text-sm text-gray-500">密码</Text>
                          <Text className="text-sm font-bold text-orange-500">{emp.password || '未设置'}</Text>
                        </View>
                      </View>
                      
                      {/* 操作按钮 */}
                      {isAdmin && emp.role !== 'admin' && emp.id !== employee?.id && (
                        <View className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 text-xs py-2"
                            onClick={() => emp.can_manage ? handleRevokeManagePermission(emp.id) : handleGrantManagePermission(emp.id)}
                          >
                            {emp.can_manage ? '取消授权' : '授权'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 text-xs py-2 text-red-500 border-red-200"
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
          )}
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
        <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>通知设置</DialogTitle>
            <DialogDescription>
              配置日报/周报的发送方式和内容
            </DialogDescription>
          </DialogHeader>
          {notifySettings && (
          <View className="space-y-4">
            {/* 报告类型选择 */}
            <View>
              <Label className="text-sm mb-2">报告类型</Label>
              <View className="flex flex-row gap-2">
                <Button
                  size="sm"
                  variant={notifySettings.report_type === 'daily' ? 'default' : 'outline'}
                  onClick={() => setNotifySettings({ ...notifySettings, report_type: 'daily' })}
                >
                  <Text className="text-xs">日报</Text>
                </Button>
                <Button
                  size="sm"
                  variant={notifySettings.report_type === 'weekly' ? 'default' : 'outline'}
                  onClick={() => setNotifySettings({ ...notifySettings, report_type: 'weekly' })}
                >
                  <Text className="text-xs">周报</Text>
                </Button>
              </View>
            </View>

            {/* 日报内容选项 */}
            {notifySettings.report_type === 'daily' && (
              <View>
                <Label className="text-sm mb-2">日报内容（可多选）</Label>
                <View className="space-y-2">
                  {[
                    { key: 'production', label: '生产日报', desc: '订单产量、出勤工时、异常处理' },
                    { key: 'material', label: '物料日报', desc: '原料领用、消耗、库存、损耗' },
                    { key: 'equipment', label: '设备日报', desc: '设备运行、停机、故障维修' },
                    { key: 'attendance', label: '人员考勤日报', desc: '出勤、请假、迟到、加班' }
                  ].map(item => (
                    <View key={item.key} className="flex items-start p-2 bg-gray-50 rounded-lg">
                      <Checkbox
                        checked={notifySettings.daily_content?.includes(item.key) ?? true}
                        onCheckedChange={(checked) => {
                          const current = notifySettings.daily_content || ['production', 'material', 'equipment', 'attendance'];
                          const updated = checked
                            ? [...current, item.key]
                            : current.filter(k => k !== item.key);
                          setNotifySettings({ ...notifySettings, daily_content: updated });
                        }}
                      />
                      <View className="ml-2 flex-1">
                        <Text className="text-sm font-medium">{item.label}</Text>
                        <Text className="text-xs text-gray-500">{item.desc}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* 周报内容选项 */}
            {notifySettings.report_type === 'weekly' && (
              <View>
                <Label className="text-sm mb-2">周报内容（可多选）</Label>
                <View className="space-y-2">
                  {[
                    { key: 'production_summary', label: '生产汇总', desc: '周产量、达成率、产能对比' },
                    { key: 'material_stock', label: '物料&库存', desc: '消耗、损耗率、库存、待采购' },
                    { key: 'equipment_oee', label: '设备&稼动', desc: '稼动率、OEE、故障统计' },
                    { key: 'personnel_perf', label: '人员&绩效', desc: '出勤、异动、绩效数据' }
                  ].map(item => (
                    <View key={item.key} className="flex items-start p-2 bg-gray-50 rounded-lg">
                      <Checkbox
                        checked={notifySettings.weekly_content?.includes(item.key) ?? true}
                        onCheckedChange={(checked) => {
                          const current = notifySettings.weekly_content || ['production_summary', 'material_stock', 'equipment_oee', 'personnel_perf'];
                          const updated = checked
                            ? [...current, item.key]
                            : current.filter(k => k !== item.key);
                          setNotifySettings({ ...notifySettings, weekly_content: updated });
                        }}
                      />
                      <View className="ml-2 flex-1">
                        <Text className="text-sm font-medium">{item.label}</Text>
                        <Text className="text-xs text-gray-500">{item.desc}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* SMTP邮件服务器配置 */}
            <View className="bg-purple-50 rounded-lg p-3 border border-purple-200">
              <View className="flex flex-row items-center mb-2">
                <Text className="text-sm font-bold text-purple-700">SMTP邮件服务器</Text>
                <Text className="text-xs text-purple-500 ml-2">必填</Text>
              </View>
              <Text className="text-xs text-gray-500 mb-2">
                配置SMTP服务才能发送邮件（QQ邮箱用smtp.qq.com，163用smtp.163.com）
              </Text>
              <View className="space-y-2">
                <View>
                  <Label className="text-xs mb-1">服务器地址</Label>
                  <Input
                    placeholder="smtp.qq.com"
                    value={notifySettings?.smtp_host || ''}
                    onInput={(e) => updateNotifyField('smtp_host', e.detail.value)}
                  />
                </View>
                <View className="flex flex-row gap-2">
                  <View className="flex-1">
                    <Label className="text-xs mb-1">端口</Label>
                    <Input
                      type="number"
                      placeholder="465"
                      value={notifySettings?.smtp_port?.toString() || '465'}
                      onInput={(e) => updateNotifyField('smtp_port', parseInt(e.detail.value) || 465)}
                    />
                  </View>
                  <View className="flex-1">
                    <Label className="text-xs mb-1">加密</Label>
                    <View className="flex flex-row gap-1 mt-1">
                      <Button
                        size="sm"
                        variant={notifySettings?.smtp_secure ? 'default' : 'outline'}
                        onClick={() => updateNotifyField('smtp_secure', true)}
                      >
                        <Text className="text-xs">SSL</Text>
                      </Button>
                      <Button
                        size="sm"
                        variant={!notifySettings?.smtp_secure ? 'default' : 'outline'}
                        onClick={() => updateNotifyField('smtp_secure', false)}
                      >
                        <Text className="text-xs">TLS</Text>
                      </Button>
                    </View>
                  </View>
                </View>
                <View>
                  <Label className="text-xs mb-1">发件邮箱</Label>
                  <Input
                    placeholder="your@qq.com"
                    value={notifySettings?.smtp_user || ''}
                    onInput={(e) => updateNotifyField('smtp_user', e.detail.value)}
                  />
                </View>
                <View>
                  <Label className="text-xs mb-1">授权码/密码</Label>
                  <Input
                    placeholder="授权码"
                    value={notifySettings?.smtp_pass || ''}
                    onInput={(e) => updateNotifyField('smtp_pass', e.detail.value)}
                  />
                  <Text className="text-xs text-gray-400 mt-1">QQ/163邮箱需使用授权码而非密码</Text>
                </View>
              </View>
            </View>

            {/* 企业微信机器人配置 */}
            <View className="bg-green-50 rounded-lg p-3 border border-green-200">
              <View className="flex flex-row items-center mb-2">
                <Text className="text-sm font-bold text-green-700">企业微信机器人</Text>
              </View>
              <Text className="text-xs text-gray-500 mb-2">
                在企业微信群添加机器人获取Webhook地址
              </Text>
              <View>
                <Label className="text-xs mb-1">Webhook地址</Label>
                <Input
                  placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx"
                  value={notifySettings?.webhook_url || ''}
                  onInput={(e) => updateNotifyField('webhook_url', e.detail.value)}
                />
              </View>
            </View>

            {/* 设备运行报表邮件配置 */}
            <View className="bg-orange-50 rounded-lg p-3 border border-orange-200">
              <View className="flex flex-row items-center mb-2">
                <Text className="text-sm font-bold text-orange-700">设备运行报表邮件</Text>
              </View>
              <Text className="text-xs text-gray-500 mb-2">
                每天自动发送设备运行报表Excel到指定邮箱
              </Text>
              <View className="space-y-2">
                <View>
                  <Label className="text-xs mb-1">接收邮箱</Label>
                  <Input
                    placeholder="example@email.com"
                    value={notifySettings?.equipment_report_email || ''}
                    onInput={(e) => updateNotifyField('equipment_report_email', e.detail.value)}
                  />
                </View>
                <View>
                  <Label className="text-xs mb-1">发送时间</Label>
                  <Input
                    placeholder="18:00"
                    value={notifySettings?.equipment_report_time || ''}
                    onInput={(e) => updateNotifyField('equipment_report_time', e.detail.value)}
                  />
                  <Text className="text-xs text-gray-400 mt-1">格式：HH:MM，默认18:00</Text>
                </View>
                <View className="flex items-center pt-2">
                  <Switch
                    checked={notifySettings?.equipment_report_active ?? false}
                    onCheckedChange={(checked) => updateNotifyField('equipment_report_active', checked)}
                  />
                  <Text className="ml-2 text-xs">启用设备报表邮件发送</Text>
                </View>
              </View>
            </View>

            {/* 发送设置 */}
            <View className="bg-blue-50 rounded-lg p-3 border border-blue-200">
              <Label className="text-sm mb-1">发送时间</Label>
              <Input
                placeholder={notifySettings?.report_type === 'daily' ? '18:00' : '周一 09:00'}
                value={notifySettings?.send_time || ''}
                onInput={(e) => updateNotifyField('send_time', e.detail.value)}
              />
              <Text className="text-xs text-gray-400 mt-1">
                {notifySettings.report_type === 'daily' ? '格式：HH:MM，默认18:00' : '格式：周X HH:MM，默认周一09:00'}
              </Text>
            </View>

            {/* 启用开关 */}
            <View className="flex items-center p-2 bg-gray-50 rounded-lg">
              <Switch
                checked={notifySettings.is_active ?? true}
                onCheckedChange={(checked) => setNotifySettings({ ...notifySettings, is_active: checked })}
              />
              <Text className="ml-2 text-sm">启用自动发送</Text>
            </View>

          </View>
          )}
          <DialogFooter className="flex flex-row gap-2 mt-2">
            <Button variant="outline" size="sm" onClick={sendDailyReport}>
              <Text className="text-xs">发送日报</Text>
            </Button>
            <Button variant="outline" size="sm" className="bg-orange-100 border-orange-300" onClick={sendEquipmentReport}>
              <Text className="text-xs text-orange-700">发送设备报表</Text>
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowNotifyDialog(false)}>
              <Text className="text-xs">取消</Text>
            </Button>
            <Button size="sm" onClick={saveNotificationSettings} disabled={savingNotify}>
              <Text className="text-xs">{savingNotify ? '保存中...' : '保存'}</Text>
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

      {/* 崩溃日志对话框 */}
      {showCrashLogDialog && (
        <Dialog open={showCrashLogDialog} onOpenChange={setShowCrashLogDialog}>
          <DialogContent className="max-w-[90vw] max-h-[80vh]">
            <DialogHeader>
              <DialogTitle>
                <Text className="block text-base font-semibold">小程序崩溃日志</Text>
              </DialogTitle>
            </DialogHeader>
            <ScrollView style={{ maxHeight: '60vh' }} className="w-full">
              {crashLogs.length === 0 ? (
                <View className="py-8 flex items-center justify-center">
                  <Text className="block text-gray-400">暂无崩溃日志</Text>
                </View>
              ) : (
                <View className="space-y-2">
                  {crashLogs.map((log: any) => (
                    <View key={log.id} className="bg-red-50 rounded-lg p-3 border border-red-100">
                      <View className="flex flex-row items-center justify-between mb-1">
                        <Badge variant="destructive" className="text-xs">
                          <Text>{log.errorType}</Text>
                        </Badge>
                        <Text className="block text-xs text-gray-400">{new Date(log.createdAt).toLocaleString('zh-CN')}</Text>
                      </View>
                      <Text className="block text-sm text-red-700 font-medium">{log.errorMessage}</Text>
                      {log.pagePath && (
                        <Text className="block text-xs text-gray-500 mt-1">页面: {log.pagePath}</Text>
                      )}
                      {log.platform && (
                        <Text className="block text-xs text-gray-500">平台: {log.platform} {log.appVersion ? `v${log.appVersion}` : ''}</Text>
                      )}
                      {log.errorStack && (
                        <View className="mt-1 bg-gray-800 rounded p-2">
                          <Text className="block text-xs text-gray-300" style={{ fontFamily: 'monospace' }}>{log.errorStack}</Text>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowCrashLogDialog(false)}>
                <Text>关闭</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 账号设置对话框 */}
      <Dialog open={showAccountSettings} onOpenChange={setShowAccountSettings}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>账号设置</DialogTitle>
            <DialogDescription>管理您的个人信息和账号安全</DialogDescription>
          </DialogHeader>

          {/* Tab 切换 */}
          <View className="flex gap-2 mb-4">
            <Button
              variant={accountTab === 'profile' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setAccountTab('profile')}
            >
              <Text>修改资料</Text>
            </Button>
            <Button
              variant={accountTab === 'password' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setAccountTab('password')}
            >
              <Text>修改密码</Text>
            </Button>
          </View>

          {accountTab === 'profile' ? (
            <View className="space-y-4">
              {/* 当前权限信息 */}
              <View className="bg-gray-50 rounded-lg p-3">
                <Text className="block text-xs text-gray-500 mb-1">当前权限</Text>
                <View className="flex items-center gap-2">
                  <Badge variant={employee?.role === 'admin' ? 'default' : 'secondary'}>
                    <Text className="text-xs">{employee?.role === 'admin' ? '管理员' : '普通员工'}</Text>
                  </Badge>
                  {employee?.can_manage && (
                    <Badge variant="outline">
                      <Text className="text-xs">管理权限</Text>
                    </Badge>
                  )}
                </View>
                <Text className="block text-xs text-gray-400 mt-1">工号：{employee?.employee_no}</Text>
              </View>

              {/* 姓名 */}
              <View className="space-y-1">
                <Label>姓名</Label>
                <View className="bg-gray-50 rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent"
                    value={editName}
                    onInput={(e) => setEditName(e.detail.value)}
                    placeholder="请输入姓名"
                  />
                </View>
              </View>

              {/* 手机号 */}
              <View className="space-y-1">
                <Label>手机号（选填）</Label>
                <View className="bg-gray-50 rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent"
                    value={editPhone}
                    onInput={(e) => setEditPhone(e.detail.value)}
                    placeholder="请输入手机号"
                    type="number"
                  />
                </View>
              </View>

              <DialogFooter>
                <Button variant="outline" onClick={() => setShowAccountSettings(false)}>
                  <Text>取消</Text>
                </Button>
                <Button onClick={handleUpdateProfile} disabled={savingProfile}>
                  <Text>{savingProfile ? '保存中...' : '保存'}</Text>
                </Button>
              </DialogFooter>
            </View>
          ) : (
            <View className="space-y-4">
              {/* 原密码 */}
              <View className="space-y-1">
                <Label>原密码</Label>
                <View className="bg-gray-50 rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent"
                    value={oldPassword}
                    onInput={(e) => setOldPassword(e.detail.value)}
                    placeholder="请输入原密码"
                    password
                  />
                </View>
              </View>

              {/* 新密码 */}
              <View className="space-y-1">
                <Label>新密码</Label>
                <View className="bg-gray-50 rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent"
                    value={newPassword}
                    onInput={(e) => setNewPassword(e.detail.value)}
                    placeholder="请输入新密码（至少4位）"
                    password
                  />
                </View>
              </View>

              {/* 确认新密码 */}
              <View className="space-y-1">
                <Label>确认新密码</Label>
                <View className="bg-gray-50 rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent"
                    value={confirmPassword}
                    onInput={(e) => setConfirmPassword(e.detail.value)}
                    placeholder="请再次输入新密码"
                    password
                  />
                </View>
              </View>

              <DialogFooter>
                <Button variant="outline" onClick={() => setShowAccountSettings(false)}>
                  <Text>取消</Text>
                </Button>
                <Button onClick={handleChangePassword} disabled={savingProfile}>
                  <Text>{savingProfile ? '修改中...' : '确认修改'}</Text>
                </Button>
              </DialogFooter>
            </View>
          )}
        </DialogContent>
      </Dialog>

    </View>
  );
};

export default ProfilePage;
