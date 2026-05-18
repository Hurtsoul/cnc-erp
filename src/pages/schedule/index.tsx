import { View, Text, ScrollView } from '@tarojs/components';
import { useState, useEffect } from 'react';
import { Network } from '@/network';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Calendar, Clock, Wrench, User } from 'lucide-react-taro';

interface Schedule {
  id: number;
  order_id: number;
  machine_id: number;
  process_name: string;
  start_time: string;
  end_time: string;
  status: string;
  progress: string;
  assigned_employee_id: number | null;
  note: string | null;
}

interface Machine {
  id: number;
  name: string;
  machine_no: string;
  status: string;
  isRunning?: boolean;
  currentOperator?: {
    employeeId: number;
    employeeName: string;
    employeeNo: string;
    startTime: string;
  } | null;
}

const SchedulePage = () => {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [selectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    loadData();
    // 每30秒刷新一次数据，保持状态最新
    const interval = setInterval(loadData, 30000);
    return () => clearInterval(interval);
  }, [selectedDate]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      // 加载设备列表（包含当前操作员工）
      const machinesRes = await Network.request({
        url: '/api/machines/status/operators',
        method: 'GET'
      });
      
      console.log('Machines response:', machinesRes.data);
      
      if (machinesRes.data?.data) {
        setMachines(machinesRes.data.data as Machine[]);
      }

      // 加载排程数据
      const schedulesRes = await Network.request({
        url: '/api/schedules',
        method: 'GET',
        data: { date: selectedDate }
      });
      
      if (schedulesRes.data?.data) {
        setSchedules(schedulesRes.data.data as Schedule[]);
      }
    } catch (error) {
      console.error('加载数据失败:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'bg-green-500';
      case 'in_progress':
        return 'bg-blue-500';
      case 'pending':
        return 'bg-gray-300';
      default:
        return 'bg-gray-300';
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <Badge className="bg-green-100 text-green-700">已完成</Badge>;
      case 'in_progress':
        return <Badge className="bg-blue-100 text-blue-700">进行中</Badge>;
      case 'pending':
        return <Badge variant="outline">待开始</Badge>;
      default:
        return <Badge variant="outline">未知</Badge>;
    }
  };

  const getMachineStatusBadge = (machine: Machine) => {
    if (machine.currentOperator) {
      return <Badge className="bg-green-500 text-white">运行中</Badge>;
    }
    switch (machine.status) {
      case 'running':
        return <Badge className="bg-green-500 text-white">运行中</Badge>;
      case 'idle':
        return <Badge variant="secondary">空闲</Badge>;
      case 'maintenance':
        return <Badge className="bg-amber-500 text-white">维护</Badge>;
      default:
        return <Badge variant="outline">未知</Badge>;
    }
  };

  const calculateDuration = (startTime: string, endTime: string) => {
    const start = new Date(startTime);
    const end = new Date(endTime);
    const durationMs = end.getTime() - start.getTime();
    const hours = Math.floor(durationMs / (1000 * 60 * 60));
    const minutes = Math.floor((durationMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}小时${minutes}分钟`;
  };

  const calculatePosition = (startTime: string, endTime: string) => {
    const start = new Date(startTime);
    const end = new Date(endTime);
    
    const dayStart = new Date(start);
    dayStart.setHours(8, 0, 0, 0);
    
    const startOffset = start.getTime() - dayStart.getTime();
    const duration = end.getTime() - start.getTime();
    
    const left = (startOffset / (1000 * 60 * 60)) * 100;
    const width = (duration / (1000 * 60 * 60)) * 100;
    
    return { left: Math.max(0, left), width: Math.max(60, width) };
  };

  const renderGanttChart = (machineId: number) => {
    const machineSchedules = schedules.filter(s => s.machine_id === machineId);
    
    return (
      <View className="relative h-16 bg-gray-50 rounded overflow-hidden">
        <View className="absolute top-0 left-0 right-0 bottom-0 flex">
          {[8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((hour) => (
            <View key={hour} className="flex-1 border-l border-gray-200 relative">
              <Text className="absolute top-0 left-1 text-xs text-gray-400">{hour}:00</Text>
            </View>
          ))}
        </View>
        
        {machineSchedules.map((schedule) => {
          const position = calculatePosition(schedule.start_time, schedule.end_time);
          return (
            <View
              key={schedule.id}
              className={`absolute top-6 h-8 rounded ${getStatusColor(schedule.status)} flex items-center px-2`}
              style={{ left: `${position.left}px`, width: `${position.width}px` }}
            >
              <Text className="text-xs text-white truncate">{schedule.process_name}</Text>
            </View>
          );
        })}
      </View>
    );
  };

  // 统计信息
  const runningMachines = machines.filter(m => m.currentOperator).length;
  const totalMachines = machines.length;

  return (
    <View className="min-h-full bg-gray-50 p-4">
      {/* 日期选择 */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <View className="flex items-center justify-between">
            <View className="flex items-center gap-2">
              <Calendar size={20} color="#1E40AF" />
              <Text className="text-base font-semibold">排程视图</Text>
            </View>
            <Text className="text-sm text-gray-500">{selectedDate}</Text>
          </View>
        </CardContent>
      </Card>

      {/* 运行状态统计 */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <View className="flex items-center justify-around">
            <View className="text-center">
              <Text className="block text-2xl font-bold text-blue-600">{totalMachines}</Text>
              <Text className="block text-xs text-gray-500">设备总数</Text>
            </View>
            <View className="text-center">
              <Text className="block text-2xl font-bold text-green-600">{runningMachines}</Text>
              <Text className="block text-xs text-gray-500">运行中</Text>
            </View>
            <View className="text-center">
              <Text className="block text-2xl font-bold text-gray-400">{totalMachines - runningMachines}</Text>
              <Text className="block text-xs text-gray-500">空闲</Text>
            </View>
          </View>
        </CardContent>
      </Card>

      {/* 设备列表 */}
      {isLoading ? (
        <View className="flex justify-center items-center py-12">
          <Text className="text-gray-400">加载中...</Text>
        </View>
      ) : machines.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <View className="text-center">
              <Wrench size={48} color="#D1D5DB" className="mx-auto mb-4" />
              <Text className="text-gray-400">暂无设备数据</Text>
              <Text className="text-sm text-gray-400 mt-2">请先添加CNC设备</Text>
            </View>
          </CardContent>
        </Card>
      ) : (
        <ScrollView scrollY className="h-full">
          {machines.map((machine) => (
            <Card key={machine.id} className="mb-4">
              <CardHeader>
                <View className="flex items-center justify-between">
                  <View className="flex items-center gap-2">
                    <Wrench size={18} color="#1E40AF" />
                    <CardTitle className="text-base">{machine.name}</CardTitle>
                    <Text className="text-xs text-gray-500">({machine.machine_no})</Text>
                  </View>
                  {getMachineStatusBadge(machine)}
                </View>
              </CardHeader>
              <CardContent>
                {/* 当前操作员工 */}
                {machine.currentOperator ? (
                  <View className="mb-3 p-3 bg-green-50 rounded-lg border border-green-200">
                    <View className="flex items-center gap-2">
                      <User size={16} color="#16A34A" />
                      <Text className="text-sm font-semibold text-green-700">
                        当前操作: {machine.currentOperator.employeeName}
                      </Text>
                      <Text className="text-xs text-green-600">
                        ({machine.currentOperator.employeeNo})
                      </Text>
                    </View>
                    <Text className="text-xs text-green-500 mt-1">
                      开始于 {formatTime(machine.currentOperator.startTime)}
                    </Text>
                  </View>
                ) : (
                  <View className="mb-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                    <View className="flex items-center gap-2">
                      <User size={16} color="#9CA3AF" />
                      <Text className="text-sm text-gray-500">当前无人操作</Text>
                    </View>
                  </View>
                )}
                
                {/* 甘特图 */}
                {renderGanttChart(machine.id)}
                
                {/* 工序列表 */}
                {schedules.filter(s => s.machine_id === machine.id).length > 0 && (
                  <View className="mt-4 space-y-2">
                    {schedules
                      .filter(s => s.machine_id === machine.id)
                      .map((schedule) => (
                        <View key={schedule.id} className="p-3 bg-white rounded-lg border">
                          <View className="flex items-center justify-between mb-2">
                            <Text className="text-sm font-semibold">{schedule.process_name}</Text>
                            {getStatusBadge(schedule.status)}
                          </View>
                          <View className="flex items-center gap-2 mb-2">
                            <Clock size={14} color="#6B7280" />
                            <Text className="text-xs text-gray-500">
                              {formatTime(schedule.start_time)} - {formatTime(schedule.end_time)}
                            </Text>
                            <Text className="text-xs text-gray-400">
                              ({calculateDuration(schedule.start_time, schedule.end_time)})
                            </Text>
                          </View>
                          <Progress 
                            value={parseFloat(schedule.progress)} 
                            className="h-2"
                          />
                          <Text className="text-xs text-gray-500 mt-1">
                            进度: {parseFloat(schedule.progress).toFixed(1)}%
                          </Text>
                        </View>
                      ))}
                  </View>
                )}
              </CardContent>
            </Card>
          ))}
        </ScrollView>
      )}
    </View>
  );
};

export default SchedulePage;
