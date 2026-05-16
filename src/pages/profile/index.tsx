import { View, Text } from '@tarojs/components';
import { Card, CardContent } from '@/components/ui/card';
import { User } from 'lucide-react-taro';

const ProfilePage = () => {
  return (
    <View className="min-h-full bg-gray-50 p-4 flex items-center justify-center">
      <Card className="w-full">
        <CardContent className="py-12">
          <View className="text-center">
            <User size={48} color="#1E40AF" className="mx-auto mb-4" />
            <Text className="text-lg font-semibold">个人中心</Text>
            <Text className="text-sm text-gray-500 mt-2">功能开发中...</Text>
          </View>
        </CardContent>
      </Card>
    </View>
  );
};

export default ProfilePage;
