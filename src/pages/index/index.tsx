import { View, Text } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Clock, User, Calendar } from 'lucide-react-taro';

interface AttendanceRecord {
  id: number;
  employee_id: number;
  clock_in_time: string | null;
  clock_out_time: string | null;
  date: string;
  note: string | null;
  created_at: string;
}

interface Employee {
  id: number;
  name: string;
  employee_no: string;
  position: string | null;
}

const IndexPage = () => {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [employee] = useState<Employee>({
    id: 1,
    name: '张三',
    employee_no: 'CNC001',
    position: '操作员'
  });
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // 更新当前时间
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 加载今日打卡记录
  useEffect(() => {
    loadTodayRecord();
  }, []);

  const loadTodayRecord = async () => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const res = await Network.request({
        url: '/api/attendance/today',
        method: 'GET',
        data: { employee_id: employee.id, date: today }
      });
      
      console.log('加载打卡记录响应:', res.data);
      
      if (res.data?.data) {
        setTodayRecord(res.data.data as AttendanceRecord);
      }
    } catch (error) {
      console.error('加载打卡记录失败:', error);
    }
  };

  const handleClockIn = async () => {
    if (isLoading) return;
    
    setIsLoading(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const res = await Network.request({
        url: '/api/attendance/clock-in',
        method: 'POST',
        data: {
          employee_id: employee.id,
          date: today
        }
      });
      
      console.log('上班打卡响应:', res.data);
      
      if (res.data?.data) {
        setTodayRecord(res.data.data as AttendanceRecord);
        Taro.showToast({
          title: '上班打卡成功',
          icon: 'success'
        });
      }
    } catch (error) {
      console.error('上班打卡失败:', error);
      Taro.showToast({
        title: '打卡失败，请重试',
        icon: 'none'
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleClockOut = async () => {
    if (isLoading || !todayRecord) return;
    
    setIsLoading(true);
    try {
      const res = await Network.request({
        url: '/api/attendance/clock-out',
        method: 'POST',
        data: {
          record_id: todayRecord.id
        }
      });
      
      console.log('下班打卡响应:', res.data);
      
      if (res.data?.data) {
        setTodayRecord(res.data.data as AttendanceRecord);
        Taro.showToast({
          title: '下班打卡成功',
          icon: 'success'
        });
      }
    } catch (error) {
      console.error('下班打卡失败:', error);
      Taro.showToast({
        title: '打卡失败，请重试',
        icon: 'none'
      });
    } finally {
      setIsLoading(false);
    }
  };

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'long'
    });
  };

  const formatClockTime = (timeString: string | null) => {
    if (!timeString) return '--:--';
    const date = new Date(timeString);
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getWorkStatus = () => {
    if (!todayRecord) return '未打卡';
    if (todayRecord.clock_out_time) return '已下班';
    if (todayRecord.clock_in_time) return '工作中';
    return '未打卡';
  };

  const getStatusBadgeVariant = () => {
    const status = getWorkStatus();
    if (status === '工作中') return 'default';
    if (status === '已下班') return 'secondary';
    return 'outline';
  };

  return (
    <View className="min-h-full bg-gray-50 p-4">
      {/* 顶部：时间和员工信息 */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <View className="flex items-center justify-between mb-4">
            <View className="flex items-center gap-2">
              <User size={20} color="#1E40AF" />
              <Text className="text-base font-semibold">{employee.name}</Text>
            </View>
            <Badge variant={getStatusBadgeVariant()}>{getWorkStatus()}</Badge>
          </View>
          
          <View className="flex items-center gap-2 mb-2">
            <Calendar size={16} color="#6B7280" />
            <Text className="text-sm text-gray-500">{formatDate(currentTime)}</Text>
          </View>
          
          <View className="flex items-center gap-2">
            <Clock size={16} color="#6B7280" />
            <Text className="text-2xl font-bold text-blue-800">{formatTime(currentTime)}</Text>
          </View>
        </CardContent>
      </Card>

      {/* 打卡按钮区域 */}
      <Card className="mb-4">
        <CardContent className="p-6">
          <View className="flex flex-col gap-4">
            {!todayRecord?.clock_in_time ? (
              <Button 
                className="w-full h-16 text-lg" 
                onClick={handleClockIn}
                disabled={isLoading}
              >
                上班打卡
              </Button>
            ) : !todayRecord.clock_out_time ? (
              <>
                <Button 
                  className="w-full h-16 text-lg bg-green-600 hover:bg-green-700" 
                  onClick={handleClockOut}
                  disabled={isLoading}
                >
                  下班打卡
                </Button>
                <Text className="text-center text-sm text-gray-500">
                  上班时间：{formatClockTime(todayRecord.clock_in_time)}
                </Text>
              </>
            ) : (
              <View className="text-center">
                <Text className="text-lg font-semibold text-green-600">今日打卡已完成</Text>
                <Text className="block text-sm text-gray-500 mt-2">
                  上班：{formatClockTime(todayRecord.clock_in_time)} | 
                  下班：{formatClockTime(todayRecord.clock_out_time)}
                </Text>
              </View>
            )}
          </View>
        </CardContent>
      </Card>

      {/* 打卡记录 */}
      <Card>
        <CardHeader>
          <CardTitle>今日打卡记录</CardTitle>
        </CardHeader>
        <CardContent>
          {todayRecord ? (
            <View className="space-y-3">
              <View className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <Text className="text-sm text-gray-600">上班打卡</Text>
                <Text className="text-sm font-semibold">
                  {formatClockTime(todayRecord.clock_in_time)}
                </Text>
              </View>
              <View className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <Text className="text-sm text-gray-600">下班打卡</Text>
                <Text className="text-sm font-semibold">
                  {formatClockTime(todayRecord.clock_out_time)}
                </Text>
              </View>
            </View>
          ) : (
            <View className="text-center py-8">
              <Text className="text-gray-400">暂无打卡记录</Text>
            </View>
          )}
        </CardContent>
      </Card>
    </View>
  );
};

export default IndexPage;
