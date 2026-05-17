import { View, Text } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { Card, CardContent } from '@/components/ui/card';
import { User, QrCode, Settings, HandHelping, LogOut, Monitor, ChartBar } from 'lucide-react-taro';

interface MenuItem {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  path?: string;
  action?: () => void;
}

const ProfilePage = () => {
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

  return (
    <View className="min-h-full bg-gray-50 p-4 pb-20">
      {/* 用户信息卡片 */}
      <Card className="mb-4">
        <CardContent className="p-6">
          <View className="flex items-center gap-4">
            <View className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center">
              <User size={32} color="#1E40AF" />
            </View>
            <View>
              <Text className="text-lg font-bold">张三</Text>
              <Text className="text-sm text-gray-500">工号：CNC001</Text>
              <Text className="text-xs text-gray-400">操作员</Text>
            </View>
          </View>
        </CardContent>
      </Card>

      {/* 快捷功能 */}
      <Card className="mb-4">
        <View className="p-4 border-b border-gray-100">
          <Text className="text-base font-semibold">快捷功能</Text>
        </View>
        {menuItems.slice(0, 3).map((item, index) => (
          <View 
            key={index}
            className="flex items-center justify-between p-4 border-b border-gray-100 active:bg-gray-50"
            onClick={() => handleMenuClick(item)}
          >
            <View className="flex items-center gap-3">
              {item.icon}
              <View>
                <Text className="text-sm font-medium">{item.title}</Text>
                <Text className="text-xs text-gray-400">{item.subtitle}</Text>
              </View>
            </View>
            <Text className="text-gray-300">{'>'}</Text>
          </View>
        ))}
      </Card>

      {/* 其他功能 */}
      <Card>
        <View className="p-4 border-b border-gray-100">
          <Text className="text-base font-semibold">其他</Text>
        </View>
        {menuItems.slice(3).map((item, index) => (
          <View 
            key={index}
            className="flex items-center justify-between p-4 border-b border-gray-100 active:bg-gray-50"
            onClick={() => handleMenuClick(item)}
          >
            <View className="flex items-center gap-3">
              {item.icon}
              <View>
                <Text className="text-sm font-medium">{item.title}</Text>
                <Text className="text-xs text-gray-400">{item.subtitle}</Text>
              </View>
            </View>
            <Text className="text-gray-300">{'>'}</Text>
          </View>
        ))}
      </Card>

      {/* 退出登录 */}
      <Card className="mt-4">
        <View 
          className="flex items-center justify-center p-4 active:bg-gray-50"
          onClick={() => {
            Taro.showModal({
              title: '提示',
              content: '确定要退出登录吗？',
              success: (res) => {
                if (res.confirm) {
                  Taro.showToast({
                    title: '已退出',
                    icon: 'success'
                  });
                }
              }
            });
          }}
        >
          <LogOut size={20} color="#EF4444" />
          <Text className="text-red-500 ml-2">退出登录</Text>
        </View>
      </Card>

      {/* 版本信息 */}
      <View className="text-center mt-6">
        <Text className="text-xs text-gray-300">CNC工厂管理系统 v1.0.0</Text>
      </View>
    </View>
  );
};

export default ProfilePage;
