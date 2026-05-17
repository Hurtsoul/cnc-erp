import { View, Text } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Clock, User, Calendar, ScanLine, Monitor } from 'lucide-react-taro';

interface AttendanceRecord {
  id: number;
  employee_id: number;
  clock_in_time: string | null;
  clock_out_time: string | null;
  date: string;
  note: string | null;
  machine_id: number | null;
  created_at: string;
}

interface Employee {
  id: number;
  name: string;
  employee_no: string;
  position: string | null;
}

interface Machine {
  id: number;
  name: string;
  machine_no: string;
}

const IndexPage = () => {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [currentMachine, setCurrentMachine] = useState<Machine | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  
  // 检测是否在小程序环境
  const isMiniApp = Taro.getEnv() === Taro.ENV_TYPE.WEAPP || Taro.getEnv() === Taro.ENV_TYPE.TT;

  // 检查登录状态
  useEffect(() => {
    const checkLogin = () => {
      const userInfo = Taro.getStorageSync('userInfo')
      console.log('[打卡页] 用户信息:', userInfo)
      
      if (!userInfo || !userInfo.id) {
        Taro.redirectTo({ url: '/pages/login/index' })
        return
      }
      
      setEmployee(userInfo)
    }
    checkLogin()
  }, [])

  // 更新当前时间
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 加载今日打卡记录
  useEffect(() => {
    if (employee?.id) {
      loadTodayRecord();
    }
  }, [employee?.id]);

  const loadTodayRecord = async () => {
    if (!employee?.id) return
    
    try {
      const today = new Date().toISOString().split('T')[0];
      const res = await Network.request({
        url: '/api/attendance/today',
        method: 'GET',
        data: { employee_id: employee.id, date: today }
      });
      
      console.log('加载打卡记录响应:', res.data);
      
      if (res.data?.data) {
        const record = res.data.data as AttendanceRecord;
        setTodayRecord(record);
        
        // 如果有关联的机台，加载机台信息
        if (record.machine_id) {
          await loadMachineInfo(record.machine_id);
        }
      }
    } catch (error) {
      console.error('加载打卡记录失败:', error);
    }
  };

  const loadMachineInfo = async (machineId: number) => {
    try {
      const res = await Network.request({
        url: `/api/machines/${machineId}`,
        method: 'GET'
      });
      
      if (res.data?.data) {
        setCurrentMachine(res.data.data as Machine);
      }
    } catch (error) {
      console.error('加载机台信息失败:', error);
    }
  };

  // 扫码打卡
  const handleScanClockIn = async () => {
    if (isLoading) return;
    
    // 平台检测
    if (!isMiniApp) {
      Taro.showToast({
        title: '扫码功能仅在小程序中可用',
        icon: 'none'
      });
      return;
    }
    
    try {
      const result = await Taro.scanCode({
        scanType: ['qrCode']
      });
      
      console.log('扫码结果:', result);
      
      // 解析二维码内容: cnc://clock-in?machine_id=1
      const qrContent = result.result;
      const urlMatch = qrContent.match(/cnc:\/\/clock-in\?machine_id=(\d+)/);
      
      if (!urlMatch) {
        Taro.showToast({
          title: '无效的二维码',
          icon: 'none'
        });
        return;
      }
      
      const machineId = parseInt(urlMatch[1]);
      
      // 调用打卡接口
      await doClockIn(machineId);
      
    } catch (error) {
      console.error('扫码失败:', error);
      Taro.showToast({
        title: '扫码取消或失败',
        icon: 'none'
      });
    }
  };

  // 普通打卡（不关联机台）
  const handleClockIn = async () => {
    if (isLoading) return;
    await doClockIn();
  };

  // 执行打卡
  const doClockIn = async (machineId?: number) => {
    if (!employee) {
      Taro.showToast({ title: '请先登录', icon: 'none' })
      Taro.redirectTo({ url: '/pages/login/index' })
      return
    }
    
    setIsLoading(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const requestData: any = {
        employee_id: employee.id,
        date: today
      };
      
      if (machineId) {
        requestData.machine_id = machineId;
      }
      
      const res = await Network.request({
        url: '/api/attendance/clock-in',
        method: 'POST',
        data: requestData
      });
      
      console.log('上班打卡响应:', res.data);
      
      if (res.data?.data) {
        const record = res.data.data as AttendanceRecord;
        setTodayRecord(record);
        
        // 如果关联了机台，加载机台信息
        if (machineId) {
          await loadMachineInfo(machineId);
          Taro.showToast({
            title: '扫码打卡成功',
            icon: 'success'
          });
        } else {
          Taro.showToast({
            title: '上班打卡成功',
            icon: 'success'
          });
        }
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

  // 未登录时显示加载
  if (!employee) {
    return (
      <View className="flex items-center justify-center min-h-screen bg-gray-50">
        <Text className="text-gray-500">正在检查登录状态...</Text>
      </View>
    );
  }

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
              <>
                {/* 扫码打卡按钮（小程序环境） */}
                {isMiniApp && (
                  <Button 
                    className="w-full h-16 text-lg bg-blue-600 hover:bg-blue-700" 
                    onClick={handleScanClockIn}
                    disabled={isLoading}
                  >
                    <ScanLine size={24} color="#FFFFFF" className="mr-2" />
                    <Text className="text-white">扫码打卡</Text>
                  </Button>
                )}
                {/* 普通打卡按钮 */}
                <Button 
                  className="w-full h-16 text-lg" 
                  onClick={handleClockIn}
                  disabled={isLoading}
                >
                  上班打卡
                </Button>
                {isMiniApp && (
                  <Text className="text-center text-xs text-gray-400">
                    扫描机台二维码可自动关联设备
                  </Text>
                )}
              </>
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

      {/* 当前机台信息 */}
      {currentMachine && (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>当前工作机台</CardTitle>
          </CardHeader>
          <CardContent>
            <View className="flex items-center gap-3 p-3 bg-blue-50 rounded-lg">
              <Monitor size={24} color="#1E40AF" />
              <View>
                <Text className="text-base font-semibold">{currentMachine.name}</Text>
                <Text className="text-sm text-gray-500">机台编号：{currentMachine.machine_no}</Text>
              </View>
            </View>
          </CardContent>
        </Card>
      )}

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
              {todayRecord.machine_id && (
                <View className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                  <Text className="text-sm text-gray-600">关联机台</Text>
                  <Text className="text-sm font-semibold text-blue-600">
                    {currentMachine?.machine_no || `机台ID: ${todayRecord.machine_id}`}
                  </Text>
                </View>
              )}
            </View>
          ) : (
            <View className="text-center py-8">
              <Text className="text-gray-400">暂无打卡记录</Text>
            </View>
          )}
        </CardContent>
      </Card>
      
      {/* H5环境提示 */}
      {!isMiniApp && (
        <View className="fixed bottom-20 left-4 right-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
          <Text className="text-xs text-yellow-700 text-center">
            扫码打卡功能仅在小程序中可用，请在微信或抖音小程序中打开体验完整功能
          </Text>
        </View>
      )}
    </View>
  );
};

export default IndexPage;
