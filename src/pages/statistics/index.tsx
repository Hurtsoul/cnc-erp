import { useState, useEffect } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Calendar, Download } from 'lucide-react-taro';
import { Network } from '@/network';

interface AttendanceRecord {
  id: number;
  employee_id: number;
  machine_id: number | null;
  date: string;
  clock_in_time: string | null;
  clock_out_time: string | null;
  status: string;
  employee: { name: string; employee_no: string };
  machine: { name: string; machine_no: string } | null;
}

interface MachineStat {
  id: number;
  name: string;
  machine_no: string;
  status: string;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  pendingTasks: number;
  workHours: string;
  utilizationRate: string;
}

interface Order {
  id: number;
  order_no: string;
  customer_name: string;
  product_name: string;
  quantity: number;
  status: string;
  priority: number;
}

interface ScheduleRecord {
  id: number;
  machine_id: number;
  process_name: string;
  start_time: string;
  end_time: string;
  status: string;
  part_number?: string;
  output_quantity?: number;
  updated_by?: number;
  cnc_machines: { name: string; machine_no: string };
  updater?: { name: string; employee_no: string };
}

interface ScheduleStats {
  date: string;
  totalSchedules: number;
  completedSchedules: number;
  inProgressSchedules: number;
  pendingSchedules: number;
  schedules: ScheduleRecord[];
}

interface ProductionRecord {
  id: number;
  machineId: number;
  machineNo: string;
  machineName: string;
  employeeId?: number;
  employeeName?: string;
  employeeNo?: string;
  startTime: string;
  endTime?: string;
  status: string;
  partNumber?: string;
  processName?: string;
  outputQuantity?: number;
  updaterName?: string;
  updaterNo?: string;
}

interface AttendanceStats {
  date: string;
  totalEmployees: number;
  attendedEmployees: number;
  absentCount: number;
  lateCount: number;
  earlyLeaveCount: number;
  attendanceRate: string;
  records: AttendanceRecord[];
}

interface MachineStats {
  date: string;
  totalMachines: number;
  activeMachines: number;
  idleMachines: number;
  totalWorkHours: string;
  avgUtilizationRate: string;
  machines: MachineStat[];
  productionRecords: ProductionRecord[];
}

interface OrderStats {
  date: string;
  todayOrdersCount: number;
  todayOrdersTotal: number;
  activeOrdersCount: number;
  completedTasksCount: number;
  todayOrders: Order[];
  activeOrders: Order[];
}

export default function StatisticsPage() {
  const [activeTab, setActiveTab] = useState('attendance');
  const selectedDate = new Date().toISOString().split('T')[0]; // 默认当天
  const [loading, setLoading] = useState(false);
  
  const [attendanceStats, setAttendanceStats] = useState<AttendanceStats | null>(null);
  const [machineStats, setMachineStats] = useState<MachineStats | null>(null);
  const [orderStats, setOrderStats] = useState<OrderStats | null>(null);
  const [scheduleStats, setScheduleStats] = useState<ScheduleStats | null>(null);

  useEffect(() => {
    loadStatistics();
  }, []);

  const loadStatistics = async () => {
    setLoading(true);
    try {
      const [attRes, machineRes, orderRes, scheduleRes] = await Promise.all([
        Network.request({
          url: '/api/statistics/attendance',
          method: 'GET',
          data: { date: selectedDate },
        }),
        Network.request({
          url: '/api/statistics/machines',
          method: 'GET',
          data: { date: selectedDate },
        }),
        Network.request({
          url: '/api/statistics/orders',
          method: 'GET',
          data: { date: selectedDate },
        }),
        Network.request({
          url: '/api/statistics/schedules',
          method: 'GET',
          data: { date: selectedDate },
        }),
      ]);

      console.log('Attendance response:', attRes.data);
      console.log('Machine response:', machineRes.data);
      console.log('Order response:', orderRes.data);
      console.log('Schedule response:', scheduleRes.data);

      // API直接返回数据对象，不需要再访问 .data
      setAttendanceStats(attRes.data as AttendanceStats);
      setMachineStats(machineRes.data as MachineStats);
      setOrderStats(orderRes.data as OrderStats);
      setScheduleStats(scheduleRes.data as ScheduleStats);
    } catch (error) {
      console.error('Failed to load statistics:', error);
      Taro.showToast({ title: '加载失败', icon: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (timeStr: string | null) => {
    if (!timeStr) return '-';
    const time = timeStr.split('T')[1] || timeStr;
    return time.substring(0, 5);
  };

  // 导出Excel
  const handleExport = async (type: string) => {
    try {
      Taro.showLoading({ title: '导出中...' });
      
      const url = `/api/export/${type}?date=${selectedDate}`;
      
      // 使用 Network.downloadFile 下载文件
      const res = await Network.downloadFile({ url });
      
      if (res.statusCode === 200) {
        // 保存到相册/文件
        const fileName = type === 'daily-report' ? `日报_${selectedDate}.xlsx` : 
                         type === 'attendance' ? `打卡记录_${selectedDate}.xlsx` :
                         type === 'machines' ? `设备统计_${selectedDate}.xlsx` : `订单统计_${selectedDate}.xlsx`;
        
        await Taro.saveFile({
          tempFilePath: res.tempFilePath,
          filePath: `${Taro.env.USER_DATA_PATH}/${fileName}`,
        });
        
        Taro.hideLoading();
        Taro.showToast({ title: '导出成功', icon: 'success' });
      } else {
        throw new Error('导出失败');
      }
    } catch (error) {
      Taro.hideLoading();
      console.error('Export error:', error);
      Taro.showToast({ title: '导出失败', icon: 'error' });
    }
  };

  // H5端直接打开下载链接
  const handleExportH5 = async (type: string) => {
    try {
      Taro.showLoading({ title: '导出中...' });
      
      // 使用相对路径，让Vite proxy处理
      const url = `/api/export/${type}?date=${selectedDate}`;
      
      // 使用fetch下载
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('导出失败');
      }
      
      const blob = await response.blob();
      
      // 创建下载链接
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${type}_${selectedDate}.xlsx`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      
      // 延迟释放URL和移除元素
      setTimeout(() => {
        URL.revokeObjectURL(blobUrl);
        document.body.removeChild(link);
      }, 100);
      
      Taro.hideLoading();
      Taro.showToast({ title: '导出成功', icon: 'success' });
    } catch (error) {
      Taro.hideLoading();
      console.error('Export error:', error);
      Taro.showToast({ title: '导出失败', icon: 'error' });
    }
  };

  return (
    <View className="min-h-screen bg-gray-50">
      {/* 日期显示和导出按钮 */}
      <View className="bg-white px-4 py-3 flex items-center justify-between border-b border-gray-100">
        <View className="flex items-center">
          <Calendar size={18} color="#3b82f6" className="mr-2" />
          <Text className="text-gray-700">统计日期</Text>
        </View>
        <View className="flex items-center gap-3">
          <Text className="text-blue-600 font-medium">{selectedDate}</Text>
          <View 
            className="flex items-center bg-blue-500 px-3 py-2 rounded-full"
            onClick={() => {
              // 判断平台
              if (Taro.getEnv() === 'WEB') {
                handleExportH5(activeTab === 'attendance' ? 'attendance' : 
                               activeTab === 'machines' ? 'machines' : 'orders');
              } else {
                handleExport(activeTab === 'attendance' ? 'attendance' : 
                             activeTab === 'machines' ? 'machines' : 'orders');
              }
            }}
          >
            <Download size={14} color="#fff" />
            <Text className="text-white text-xs ml-1">导出</Text>
          </View>
        </View>
      </View>

      {/* 综合日报导出按钮 */}
      <View className="bg-white px-4 py-2 border-b border-gray-100">
        <View 
          className="flex items-center justify-center bg-green-500 py-2 rounded-lg"
          onClick={() => {
            if (Taro.getEnv() === 'WEB') {
              handleExportH5('daily-report');
            } else {
              handleExport('daily-report');
            }
          }}
        >
          <Download size={16} color="#fff" />
          <Text className="text-white text-sm ml-2">下载综合日报（多Sheet）</Text>
        </View>
      </View>

      {/* Tab切换 */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full grid grid-cols-4">
          <TabsTrigger value="attendance" className="text-xs">打卡统计</TabsTrigger>
          <TabsTrigger value="machines" className="text-xs">设备统计</TabsTrigger>
          <TabsTrigger value="orders" className="text-xs">订单统计</TabsTrigger>
          <TabsTrigger value="schedules" className="text-xs">排程统计</TabsTrigger>
        </TabsList>

        {/* 打卡统计 */}
        <TabsContent value="attendance">
          <ScrollView scrollY className="h-[calc(100vh-200px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">应到人数</Text>
                  <Text className="block text-2xl font-bold text-gray-800">
                    {attendanceStats?.totalEmployees || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">实到人数</Text>
                  <Text className="block text-2xl font-bold text-green-600">
                    {attendanceStats?.attendedEmployees || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">迟到人数</Text>
                  <Text className="block text-2xl font-bold text-yellow-600">
                    {attendanceStats?.lateCount || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">出勤率</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {attendanceStats?.attendanceRate || 0}%
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 打卡明细表格 */}
            <View className="px-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">打卡明细</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {/* 表头 */}
                  <View className="flex bg-gray-50 px-3 py-2 border-b border-gray-100">
                    <View className="w-20"><Text className="text-xs text-gray-500">工号</Text></View>
                    <View className="w-16"><Text className="text-xs text-gray-500">姓名</Text></View>
                    <View className="flex-1"><Text className="text-xs text-gray-500">上班</Text></View>
                    <View className="flex-1"><Text className="text-xs text-gray-500">下班</Text></View>
                    <View className="w-16"><Text className="text-xs text-gray-500">机台</Text></View>
                  </View>
                  
                  {/* 表体 */}
                  {attendanceStats?.records?.map((record) => (
                    <View key={record.id} className="flex px-3 py-2 border-b border-gray-50">
                      <View className="w-20">
                        <Text className="text-xs text-gray-700">{record.employee?.employee_no}</Text>
                      </View>
                      <View className="w-16">
                        <Text className="text-xs text-gray-700">{record.employee?.name}</Text>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs text-gray-700">{formatTime(record.clock_in_time)}</Text>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs text-gray-700">{formatTime(record.clock_out_time)}</Text>
                      </View>
                      <View className="w-16">
                        <Text className="text-xs text-gray-700">
                          {record.machine?.machine_no || '-'}
                        </Text>
                      </View>
                    </View>
                  ))}
                  
                  {!attendanceStats?.records?.length && (
                    <View className="py-8 text-center">
                      <Text className="text-gray-400 text-sm">暂无打卡记录</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>

        {/* 设备统计 */}
        <TabsContent value="machines">
          <ScrollView scrollY className="h-[calc(100vh-200px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">设备总数</Text>
                  <Text className="block text-2xl font-bold text-gray-800">
                    {machineStats?.totalMachines || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">运行设备</Text>
                  <Text className="block text-2xl font-bold text-green-600">
                    {machineStats?.activeMachines || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">总工时</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {machineStats?.totalWorkHours || 0}h
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">平均利用率</Text>
                  <Text className="block text-2xl font-bold text-purple-600">
                    {machineStats?.avgUtilizationRate || 0}%
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 设备明细表格 */}
            <View className="px-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">设备使用明细</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {/* 表头 */}
                  <View className="flex bg-gray-50 px-3 py-2 border-b border-gray-100">
                    <View className="w-16"><Text className="text-xs text-gray-500">编号</Text></View>
                    <View className="flex-1"><Text className="text-xs text-gray-500">名称</Text></View>
                    <View className="w-12"><Text className="text-xs text-gray-500">工时</Text></View>
                    <View className="w-14"><Text className="text-xs text-gray-500">利用率</Text></View>
                    <View className="w-12"><Text className="text-xs text-gray-500">任务</Text></View>
                  </View>
                  
                  {/* 表体 */}
                  {machineStats?.machines?.map((machine) => (
                    <View key={machine.id} className="flex px-3 py-2 border-b border-gray-50">
                      <View className="w-16">
                        <Text className="text-xs text-gray-700">{machine.machine_no}</Text>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs text-gray-700 truncate">{machine.name}</Text>
                      </View>
                      <View className="w-12">
                        <Text className="text-xs text-gray-700">{machine.workHours}h</Text>
                      </View>
                      <View className="w-14">
                        <Text className={`text-xs ${parseFloat(machine.utilizationRate) > 70 ? 'text-green-600' : 'text-gray-700'}`}>
                          {machine.utilizationRate}%
                        </Text>
                      </View>
                      <View className="w-12">
                        <Text className="text-xs text-gray-700">{machine.totalTasks}</Text>
                      </View>
                    </View>
                  ))}
                  
                  {!machineStats?.machines?.length && (
                    <View className="py-8 text-center">
                      <Text className="text-gray-400 text-sm">暂无设备数据</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>

            {/* 生产记录明细 - 显示谁提交了排程 */}
            <View className="px-4 mt-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">生产记录明细（扫码上机）</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {/* 表头 */}
                  <View className="flex bg-gray-50 px-3 py-2 border-b border-gray-100">
                    <View className="w-14"><Text className="text-xs text-gray-500">机台</Text></View>
                    <View className="w-14"><Text className="text-xs text-gray-500">扫码人</Text></View>
                    <View className="flex-1"><Text className="text-xs text-gray-500">料号</Text></View>
                    <View className="w-12"><Text className="text-xs text-gray-500">产量</Text></View>
                    <View className="w-14"><Text className="text-xs text-gray-500">提交人</Text></View>
                  </View>
                  
                  {/* 表体 */}
                  {machineStats?.productionRecords?.map((record) => (
                    <View key={record.id} className="flex px-3 py-2 border-b border-gray-50">
                      <View className="w-14">
                        <Text className="text-xs text-gray-700">{record.machineNo}</Text>
                      </View>
                      <View className="w-14">
                        <Text className="text-xs text-gray-700">{record.employeeName || '-'}</Text>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs text-gray-700 truncate">{record.partNumber || '-'}</Text>
                      </View>
                      <View className="w-12">
                        <Text className="text-xs text-gray-700">{record.outputQuantity || '-'}</Text>
                      </View>
                      <View className="w-14">
                        <Text className="text-xs text-green-600">{record.updaterName || '-'}</Text>
                      </View>
                    </View>
                  ))}
                  
                  {!machineStats?.productionRecords?.length && (
                    <View className="py-8 text-center">
                      <Text className="text-gray-400 text-sm">暂无生产记录</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>

        {/* 订单统计 */}
        <TabsContent value="orders">
          <ScrollView scrollY className="h-[calc(100vh-200px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">今日新订单</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {orderStats?.todayOrdersCount || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">进行中订单</Text>
                  <Text className="block text-2xl font-bold text-orange-600">
                    {orderStats?.activeOrdersCount || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">今日完成工序</Text>
                  <Text className="block text-2xl font-bold text-green-600">
                    {orderStats?.completedTasksCount || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">今日订单总量</Text>
                  <Text className="block text-2xl font-bold text-gray-800">
                    {orderStats?.todayOrdersTotal || 0}
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 进行中订单表格 */}
            <View className="px-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">进行中订单</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {/* 表头 */}
                  <View className="flex bg-gray-50 px-3 py-2 border-b border-gray-100">
                    <View className="w-24"><Text className="text-xs text-gray-500">订单号</Text></View>
                    <View className="flex-1"><Text className="text-xs text-gray-500">客户</Text></View>
                    <View className="w-14"><Text className="text-xs text-gray-500">数量</Text></View>
                    <View className="w-10"><Text className="text-xs text-gray-500">优先级</Text></View>
                  </View>
                  
                  {/* 表体 */}
                  {orderStats?.activeOrders?.map((order) => (
                    <View key={order.id} className="flex px-3 py-2 border-b border-gray-50">
                      <View className="w-24">
                        <Text className="text-xs text-gray-700">{order.order_no}</Text>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs text-gray-700 truncate">{order.customer_name}</Text>
                      </View>
                      <View className="w-14">
                        <Text className="text-xs text-gray-700">{order.quantity}</Text>
                      </View>
                      <View className="w-10">
                        <Text className="text-xs text-gray-700">{order.priority}</Text>
                      </View>
                    </View>
                  ))}
                  
                  {!orderStats?.activeOrders?.length && (
                    <View className="py-8 text-center">
                      <Text className="text-gray-400 text-sm">暂无进行中订单</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>

        {/* 排程统计 */}
        <TabsContent value="schedules">
          <ScrollView scrollY className="h-[calc(100vh-200px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">排程总数</Text>
                  <Text className="block text-2xl font-bold text-gray-800">
                    {scheduleStats?.totalSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">已完成</Text>
                  <Text className="block text-2xl font-bold text-green-600">
                    {scheduleStats?.completedSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">进行中</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {scheduleStats?.inProgressSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-gray-500 mb-1">待处理</Text>
                  <Text className="block text-2xl font-bold text-orange-600">
                    {scheduleStats?.pendingSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 排程明细表格 */}
            <View className="px-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">排程明细（显示提交人）</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {/* 表头 */}
                  <View className="flex bg-gray-50 px-3 py-2 border-b border-gray-100">
                    <View className="w-14"><Text className="text-xs text-gray-500">机台</Text></View>
                    <View className="flex-1"><Text className="text-xs text-gray-500">工序</Text></View>
                    <View className="w-10"><Text className="text-xs text-gray-500">状态</Text></View>
                    <View className="w-14"><Text className="text-xs text-gray-500">提交人</Text></View>
                  </View>
                  
                  {/* 表体 */}
                  {scheduleStats?.schedules?.map((schedule) => (
                    <View key={schedule.id} className="flex px-3 py-2 border-b border-gray-50">
                      <View className="w-14">
                        <Text className="text-xs text-gray-700">{schedule.cnc_machines?.machine_no || '-'}</Text>
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs text-gray-700 truncate">{schedule.process_name || '-'}</Text>
                      </View>
                      <View className="w-10">
                        <Text className={`text-xs ${schedule.status === 'completed' ? 'text-green-600' : schedule.status === 'in_progress' ? 'text-blue-600' : 'text-orange-600'}`}>
                          {schedule.status === 'completed' ? '完成' : schedule.status === 'in_progress' ? '进行' : '待处理'}
                        </Text>
                      </View>
                      <View className="w-14">
                        <Text className="text-xs text-green-600">{schedule.updater?.name || '-'}</Text>
                      </View>
                    </View>
                  ))}
                  
                  {!scheduleStats?.schedules?.length && (
                    <View className="py-8 text-center">
                      <Text className="text-gray-400 text-sm">暂无排程数据</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>
      </Tabs>

      {loading && (
        <View className="fixed inset-0 bg-black bg-opacity-30 flex items-center justify-center z-50">
          <View className="bg-white px-6 py-4 rounded-lg">
            <Text className="text-gray-700">加载中...</Text>
          </View>
        </View>
      )}
    </View>
  );
}
