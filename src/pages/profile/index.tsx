import { View, Text } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { User, QrCode, Settings, HandHelping, LogOut, Monitor, ChartBar } from 'lucide-react-taro';

interface Employee {
  id: number;
  name: string;
  employee_no: string;
  position: string | null;
  phone?: string;
}

interface MenuItem {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  path?: string;
  action?: () => void;
}

const ProfilePage = () => {
  const [employee, setEmployee] = useState<Employee | null>(null);

  // 检查登录状态
  useEffect(() => {
    const userInfo = Taro.getStorageSync('userInfo')
    console.log('[个人中心] 用户信息:', userInfo)
    
    if (!userInfo || !userInfo.id) {
      Taro.redirectTo({ url: '/pages/login/index' })
      return
    }
    
    setEmployee(userInfo)
  }, [])

  const menuItems: MenuItem[] = [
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
      path: '/pages/qrcode/index'
    },
    {
      icon: <Monitor size={24} color="#1E40AF" />,
      title: '设备管理',
      subtitle: '管理CNC设备信息',
      path: '/pages/schedule/index'
    },
    {
      icon: <Settings size={24} color="#6B7280" />,
      title: '设置',
      subtitle: '应用设置与偏好',
      path: ''
    },
    {
      icon: <HandHelping size={24} color="#6B7280" />,
      title: '帮助与反馈',
      subtitle: '使用指南和意见反馈',
      path: ''
    }
  ];

  const handleMenuClick = (item: MenuItem) => {
    if (item.path) {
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
    </View>
  );
};

export default ProfilePage;
