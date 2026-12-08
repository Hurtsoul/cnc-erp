import { View, Text, ScrollView, Image } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro, { usePullDownRefresh, useShareAppMessage } from '@tarojs/taro';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { User, QrCode, Settings2, HandHelping, LogOut, Monitor, ChartBar, Clock, Calendar, Users, Bell, ChevronDown, ChevronUp, ShieldAlert, ShieldCheck, ClipboardList, Camera } from 'lucide-react-taro';
import { Network } from '@/network';
import { withPageBoundary } from '@/components/common/with-page-boundary';
import { formatTime, getTodayBeijing } from '@/utils/time';
import { getCompanyLogo, resolveAvatarUrls, clearAvatarCache, clearLogoCache, chooseAndUpload, describeUploadError, DEFAULT_LOGO } from '@/utils/avatar';
import NotifySettingsDialog from '@/components/profile/notify-settings-dialog';

interface Employee {
  id: number;
  name: string;
  employee_no: string;
  position: string | null;
  phone?: string;
  role?: string;
  can_manage?: boolean;
  avatar_key?: string | null;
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
  has_password?: boolean; // 安全脱敏：仅表示是否已设置密码
  avatar_key?: string | null;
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



const ProfilePage = () => {
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [allEmployees, setAllEmployees] = useState<AllEmployee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [avatarMap, setAvatarMap] = useState<Record<string, string>>({});
  const [showNotifyDialog, setShowNotifyDialog] = useState(false);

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
  
  const [showPermissionDialog, setShowPermissionDialog] = useState(false);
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
  
  // 设置（应用偏好 + 账号设置）相关状态
  const [showAccountSettings, setShowAccountSettings] = useState(false);
  const [accountTab, setAccountTab] = useState<'preference' | 'profile' | 'password'>('preference');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // 头像 / 公司 Logo
  const [myAvatarUrl, setMyAvatarUrl] = useState('');
  const [companyLogo, setCompanyLogo] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // 应用偏好设置（本地持久化，key: app_preferences）
  const APP_PREF_KEY = 'app_preferences';
  const defaultPreferences = { soundEnabled: true, vibrateEnabled: true, confirmBeforeDelete: true };
  const [preferences, setPreferences] = useState(defaultPreferences);

  const loadPreferences = () => {
    const saved = Taro.getStorageSync(APP_PREF_KEY);
    if (saved && typeof saved === 'object') {
      setPreferences({ ...defaultPreferences, ...saved });
    }
  };

  const updatePreference = (key: keyof typeof defaultPreferences, value: boolean) => {
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    Taro.setStorageSync(APP_PREF_KEY, next);
    if (value && key === 'vibrateEnabled') {
      Taro.vibrateShort?.({ type: 'light' });
    }
  };

  // 检查登录状态并刷新权限
  useEffect(() => {
    let userInfo = Taro.getStorageSync('userInfo')
    loadPreferences()
    
    if (!userInfo || !userInfo.id) {
      Taro.redirectTo({ url: '/pages/login/index' })
      return
    }
    
    // 先设置employee，确保页面能渲染
    setEmployee(userInfo)
    setIsAdmin(userInfo.role === 'admin')
    fetchAttendanceHistory(userInfo.id)
    fetchPersonalWorkStats(userInfo.id)

    // 加载公司 Logo 与本人头像
    getCompanyLogo().then((url) => setCompanyLogo(url))
    if (userInfo.avatar_key) {
      resolveAvatarUrls([userInfo.avatar_key]).then((map) => {
        if (map[userInfo.avatar_key!]) setMyAvatarUrl(map[userInfo.avatar_key!])
      })
    }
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
      // 获取所有员工（后端已安全脱敏，不再返回明文密码）
      const res = await Network.request({
        url: '/api/auth/employees'
      });
      if (res.data?.data) {
        // 过滤掉HM001-HM005管理员账号
        const filteredEmployees = res.data.data.filter((emp: AllEmployee) => 
          !['HM001', 'HM002', 'HM003', 'HM004', 'HM005'].includes(emp.employee_no)
        );
        setAllEmployees(filteredEmployees);
        const avatarKeys = filteredEmployees.map((e: AllEmployee) => e.avatar_key).filter(Boolean) as string[];
        if (avatarKeys.length) {
          const map = await resolveAvatarUrls(avatarKeys);
          setAvatarMap(map);
        }
      }
    } catch (error) {
      console.error('获取员工列表失败:', error);
    } finally {
      setLoadingEmployees(false);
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
      icon: <ClipboardList size={24} color="#1E40AF" />,
      title: '订单管理',
      subtitle: '订单列表、工序管理、生产记录',
      path: '/pages/orders/index'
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
        setShowNotifyDialog(true);
      }
    },
    {
      icon: <ShieldCheck size={24} color="#1E40AF" />,
      title: '权限管理',
      subtitle: '设置员工为管理员或授予管理权限',
      adminOnly: true,
      onClick: () => {
        fetchAllEmployees();
        setShowPermissionDialog(true);
      }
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
      icon: <Monitor size={24} color="#DC2626" />,
      title: '机台管理',
      subtitle: '查看机台状态，单独重置异常机台',
      manageRequired: true,
      path: '/pages/machine-management/index'
    },
    {
      icon: <Settings2 size={24} color="#6B7280" />,
      title: '设置',
      subtitle: '应用偏好、个人资料与账号安全',
      onClick: () => {
        loadPreferences();
        setEditName(employee?.name || '');
        setEditPhone(employee?.phone || '');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setAccountTab('preference');
        setShowAccountSettings(true);
      }
    },
    {
      icon: <HandHelping size={24} color="#6B7280" />,
      title: '帮助与反馈',
      subtitle: '使用指南和意见反馈',
      path: '/pages/help-feedback/index'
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

  // 统一设置员工权限档位：'employee'(普通员工) | 'manage'(管理授权) | 'admin'(管理员)
  const handleSetPermission = async (empId: number, level: 'employee' | 'manage' | 'admin') => {
    try {
      const currentUserId = Taro.getStorageSync('userInfo')?.id;

      if (level === 'admin') {
        // 设为管理员：角色置 admin，同时清掉普通管理授权标记
        await Network.request({
          url: '/api/auth/update-role',
          method: 'POST',
          data: { admin_id: currentUserId, employee_id: empId, role: 'admin' }
        });
        await Network.request({
          url: '/api/auth/grant-manage-permission',
          method: 'POST',
          data: { admin_id: currentUserId, employee_id: empId, can_manage: false }
        });
      } else {
        // 普通员工或管理授权：角色均为 employee，再设置 can_manage
        await Network.request({
          url: '/api/auth/update-role',
          method: 'POST',
          data: { admin_id: currentUserId, employee_id: empId, role: 'employee' }
        });
        await Network.request({
          url: '/api/auth/grant-manage-permission',
          method: 'POST',
          data: { admin_id: currentUserId, employee_id: empId, can_manage: level === 'manage' }
        });
      }

      const toastMsg = level === 'admin' ? '已设为管理员' : level === 'manage' ? '已授权管理权限' : '已设为普通员工';
      Taro.showToast({ title: toastMsg, icon: 'success' });
      fetchAllEmployees();
    } catch (error) {
      console.error('设置权限失败:', error);
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  // 打开权限档位选择（ActionSheet，移动端友好）
  const handleOpenPermissionSheet = (emp: AllEmployee) => {
    // 当前登录管理员不可降级自己
    if (emp.id === employee?.id) {
      Taro.showToast({ title: '不能修改自己的权限', icon: 'none' });
      return;
    }
    const currentLevel = emp.role === 'admin' ? 'admin' : emp.can_manage ? 'manage' : 'employee';
    Taro.showActionSheet({
      itemList: ['设为普通员工', '授予管理权限', '设为管理员'],
      success: (res) => {
        const levelMap = ['employee', 'manage', 'admin'] as const;
        const next = levelMap[res.tapIndex];
        if (next === currentLevel) return;
        // 降级管理员需二次确认
        if (currentLevel === 'admin' && next !== 'admin') {
          Taro.showModal({
            title: '取消管理员',
            content: `确定将"${emp.name}"降级为${next === 'manage' ? '授权员工' : '普通员工'}吗？`,
            success: (m) => {
              if (m.confirm) handleSetPermission(emp.id, next);
            }
          });
          return;
        }
        handleSetPermission(emp.id, next);
      },
      fail: () => {
        // 用户取消选择（点击遮罩/取消），无需处理
      }
    });
  };

  // 删除用户
  const doDeleteEmployee = async (empId: number) => {
    try {
      const response = await Network.request({
        url: `/api/auth/employee/${empId}?admin_id=${employee?.id}`,
        method: 'DELETE'
      });
      // 后端信封格式：{ code: 200, msg, data: { success, message } }
      const payload = response.data?.data || response.data;
      if (response.data?.code === 200 || payload?.success) {
        Taro.showToast({ title: '已删除用户', icon: 'success' });
        fetchAllEmployees();
      } else {
        Taro.showToast({ title: response.data?.msg || payload?.message || '删除失败', icon: 'none' });
      }
    } catch (error) {
      console.error('删除用户失败:', error);
      Taro.showToast({ title: '删除失败', icon: 'none' });
    }
  };

  const handleDeleteEmployee = (empId: number, empName: string) => {
    if (!preferences.confirmBeforeDelete) {
      doDeleteEmployee(empId);
      return;
    }
    Taro.showModal({
      title: '删除用户',
      content: `确定要删除用户"${empName}"吗？此操作不可恢复。`,
      success: (res) => {
        if (res.confirm) {
          doDeleteEmployee(empId);
        }
      }
    });
  };

  // tabBar 页面必须用 switchTab，navigateTo 会直接失败
  const TAB_BAR_PAGES = ['/pages/index/index', '/pages/schedule/index', '/pages/orders/index', '/pages/profile/index'];

  const handleMenuClick = (item: MenuItem) => {
    if (item.onClick) {
      item.onClick();
    } else if (item.path) {
      if (TAB_BAR_PAGES.includes(item.path)) {
        Taro.switchTab({ url: item.path });
      } else {
        Taro.navigateTo({ url: item.path });
      }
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

  // 上传/更换本人头像
  const handleChangeAvatar = async () => {
    if (!employee || uploadingAvatar) return;
    try {
      setUploadingAvatar(true);
      const json = await chooseAndUpload('/api/auth/avatar', { employee_id: employee.id });
      console.log('[upload avatar] response', json);
      if (json?.code === 200) {
        const url = json.data?.avatar_url;
        const avatarKey = json.data?.avatar_key;
        if (url) {
          setMyAvatarUrl(url);
          clearAvatarCache(avatarKey);
        }
        const updatedInfo = { ...employee, avatar_key: avatarKey };
        setEmployee(updatedInfo);
        Taro.setStorageSync('userInfo', updatedInfo);
        Taro.showToast({ title: '头像已更新', icon: 'success' });
      } else {
        Taro.showToast({ title: json?.msg || '上传失败', icon: 'none' });
      }
    } catch (e: any) {
      const tip = describeUploadError(e);
      if (tip) Taro.showToast({ title: tip, icon: 'none', duration: 2500 });
    } finally {
      setUploadingAvatar(false);
    }
  };

  // 管理员上传公司 Logo
  const handleChangeLogo = async () => {
    if (uploadingLogo) return;
    try {
      setUploadingLogo(true);
      const json = await chooseAndUpload('/api/auth/company-logo', { admin_id: employee?.id });
      console.log('[upload logo] response', json);
      if (json?.code === 200) {
        const url = json.data?.logo_url;
        const key = json.data?.logo_key;
        if (url) {
          setLogoUrl(url);
          setCompanyLogo(url);
          clearAvatarCache(key);
          clearLogoCache();
        }
        Taro.showToast({ title: '公司 Logo 已更新', icon: 'success' });
      } else {
        Taro.showToast({ title: json?.msg || '上传失败', icon: 'none' });
      }
    } catch (e: any) {
      const tip = describeUploadError(e);
      if (tip) Taro.showToast({ title: tip, icon: 'none', duration: 2500 });
    } finally {
      setUploadingLogo(false);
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
            <View className="relative" onClick={handleChangeAvatar}>
              {myAvatarUrl || companyLogo ? (
                <Image
                  src={myAvatarUrl || companyLogo || DEFAULT_LOGO}
                  className="w-16 h-16 rounded-full bg-blue-50 border border-blue-100"
                  mode="aspectFill"
                />
              ) : (
                <View className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center">
                  <User size={32} color="#1E40AF" />
                </View>
              )}
              <View className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-blue-600 border-2 border-white flex items-center justify-center">
                <Camera size={13} color="#ffffff" />
              </View>
            </View>
            <View className="flex-1">
              <Text className="text-lg font-bold">{employee.name}</Text>
              <Text className="block text-sm text-gray-500">工号：{employee.employee_no}</Text>
              {employee.position && (
                <Text className="block text-xs text-gray-400">{employee.position}</Text>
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
                        {emp.avatar_key && avatarMap[emp.avatar_key] ? (
                          <Image src={avatarMap[emp.avatar_key]} className="w-10 h-10 rounded-full bg-blue-50 mr-2" mode="aspectFill" />
                        ) : companyLogo ? (
                          <Image src={companyLogo} className="w-10 h-10 rounded-full bg-blue-50 mr-2" mode="aspectFill" />
                        ) : (
                          <View className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center mr-2">
                            <User size={20} color="#1E40AF" />
                          </View>
                        )}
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
                      
                      {/* 登录信息 - 工号和密码（安全脱敏，不展示明文） */}
                      <View className="bg-white rounded-lg p-3 mb-2 border border-gray-100">
                        <View className="flex items-center justify-between mb-2">
                          <Text className="text-sm text-gray-500">工号</Text>
                          <Text className="text-sm font-bold text-blue-600">{emp.employee_no}</Text>
                        </View>
                        <View className="flex items-center justify-between">
                          <Text className="text-sm text-gray-500">密码</Text>
                          <Text className="text-sm font-bold text-gray-500">{emp.has_password ? '已设置' : '未设置'}</Text>
                        </View>
                      </View>
                      
                      {/* 操作按钮 */}
                      {isAdmin && emp.id !== employee?.id && (
                        <View className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 text-xs py-2"
                            onClick={() => handleOpenPermissionSheet(emp)}
                          >
                            {emp.role === 'admin' ? '管理员' : emp.can_manage ? '已授权' : '设置权限'}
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
      <NotifySettingsDialog open={showNotifyDialog} onOpenChange={setShowNotifyDialog} />

      {/* 权限管理对话框（合并：添加管理员 + 授权管理） */}
      <Dialog open={showPermissionDialog} onOpenChange={setShowPermissionDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>权限管理</DialogTitle>
            <DialogDescription>
              点击员工可在普通员工 / 管理授权 / 管理员之间切换
            </DialogDescription>
          </DialogHeader>
          <View className="py-3">
            {/* 权限说明 */}
            <View className="flex flex-row flex-wrap gap-2 mb-3">
              <Badge variant="secondary" className="text-xs">普通员工</Badge>
              <Badge variant="default" className="text-xs bg-emerald-500">管理授权：改排程/提交订单</Badge>
              <Badge variant="default" className="text-xs bg-orange-500">管理员：全部权限</Badge>
            </View>
            <ScrollView scrollY className="bg-gray-50 rounded-lg max-h-80">
              {loadingEmployees ? (
                <View className="p-4 text-center">
                  <Text className="text-sm text-gray-400">加载中...</Text>
                </View>
              ) : allEmployees.length === 0 ? (
                <View className="p-4 text-center">
                  <Text className="text-sm text-gray-400">暂无员工</Text>
                </View>
              ) : (
                allEmployees.map(emp => {
                  const isSelf = emp.id === employee?.id;
                  return (
                    <View
                      key={emp.id}
                      className={`flex flex-row items-center justify-between p-3 border-b border-gray-100 last:border-b-0 ${isSelf ? '' : 'active:bg-gray-100'}`}
                      onClick={() => !isSelf && handleOpenPermissionSheet(emp)}
                    >
                      <View className="flex flex-row items-center flex-1 min-w-0">
                        {emp.avatar_key && avatarMap[emp.avatar_key] ? (
                          <Image src={avatarMap[emp.avatar_key]} className="w-8 h-8 rounded-full bg-gray-100 mr-3" mode="aspectFill" />
                        ) : companyLogo ? (
                          <Image src={companyLogo} className="w-8 h-8 rounded-full bg-gray-100 mr-3" mode="aspectFill" />
                        ) : (
                          <View className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center mr-3">
                            <Text className="text-xs">{emp.name.charAt(0)}</Text>
                          </View>
                        )}
                        <View className="flex-1 min-w-0">
                          <View className="flex flex-row items-center flex-wrap">
                            <Text className="text-sm font-medium">{emp.name}</Text>
                            {emp.role === 'admin' && (
                              <Badge variant="default" className="ml-2 text-xs bg-orange-500">管理员</Badge>
                            )}
                            {emp.can_manage && emp.role !== 'admin' && (
                              <Badge variant="default" className="ml-2 text-xs bg-emerald-500">已授权</Badge>
                            )}
                            {isSelf && (
                              <Badge variant="default" className="ml-2 text-xs bg-blue-500">我</Badge>
                            )}
                          </View>
                          <Text className="text-xs text-gray-400">{emp.employee_no}</Text>
                        </View>
                      </View>
                      {!isSelf && (
                        <ChevronDown size={18} color="#9CA3AF" className="ml-2" />
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPermissionDialog(false)}>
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

      {/* 设置对话框：应用偏好 + 账号设置 */}
      <Dialog open={showAccountSettings} onOpenChange={setShowAccountSettings}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>设置</DialogTitle>
            <DialogDescription>应用偏好、个人信息与账号安全</DialogDescription>
          </DialogHeader>

          {/* Tab 切换 */}
          <View className="flex gap-2 mb-4">
            <Button
              variant={accountTab === 'preference' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setAccountTab('preference')}
            >
              <Text>偏好设置</Text>
            </Button>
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

          {accountTab === 'preference' ? (
            <View className="space-y-2">
              {/* 提示音 */}
              <View className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-3">
                <View className="flex-1 pr-3">
                  <Text className="block text-sm font-medium text-gray-900">操作提示音</Text>
                  <Text className="block text-xs text-gray-500 mt-1">操作成功或失败时播放提示音</Text>
                </View>
                <Switch
                  checked={preferences.soundEnabled}
                  onCheckedChange={(v) => updatePreference('soundEnabled', v)}
                />
              </View>

              {/* 震动反馈 */}
              <View className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-3">
                <View className="flex-1 pr-3">
                  <Text className="block text-sm font-medium text-gray-900">震动反馈</Text>
                  <Text className="block text-xs text-gray-500 mt-1">关键操作时手机轻微震动</Text>
                </View>
                <Switch
                  checked={preferences.vibrateEnabled}
                  onCheckedChange={(v) => updatePreference('vibrateEnabled', v)}
                />
              </View>

              {/* 删除二次确认 */}
              <View className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-3">
                <View className="flex-1 pr-3">
                  <Text className="block text-sm font-medium text-gray-900">删除二次确认</Text>
                  <Text className="block text-xs text-gray-500 mt-1">删除订单/记录前弹窗确认，防止误删</Text>
                </View>
                <Switch
                  checked={preferences.confirmBeforeDelete}
                  onCheckedChange={(v) => updatePreference('confirmBeforeDelete', v)}
                />
              </View>

              {/* 公司 Logo（仅管理员，作为无头像员工的默认头像） */}
              {isAdmin && (
                <View className="bg-gray-50 rounded-lg px-3 py-3">
                  <View className="flex items-center justify-between">
                    <View className="flex-1 pr-3">
                      <Text className="block text-sm font-medium text-gray-900">公司 Logo</Text>
                      <Text className="block text-xs text-gray-500 mt-1">作为未设置头像人员的默认头像</Text>
                    </View>
                    {(logoUrl || companyLogo) && logoUrl !== DEFAULT_LOGO && companyLogo !== DEFAULT_LOGO ? (
                      <Image src={logoUrl || companyLogo} className="w-12 h-12 rounded-lg bg-white" mode="aspectFit" />
                    ) : null}
                  </View>
                  <Button
                    variant="outline"
                    className="w-full mt-3"
                    disabled={uploadingLogo}
                    onClick={handleChangeLogo}
                  >
                    <Text>{uploadingLogo ? '上传中...' : '更换公司 Logo'}</Text>
                  </Button>
                </View>
              )}

              <DialogFooter>
                <Button onClick={() => setShowAccountSettings(false)}>
                  <Text>完成</Text>
                </Button>
              </DialogFooter>
            </View>
          ) : accountTab === 'profile' ? (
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

export default withPageBoundary(ProfilePage, '个人中心页面渲染出错');
