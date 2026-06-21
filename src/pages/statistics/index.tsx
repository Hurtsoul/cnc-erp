import { useState, useEffect } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Calendar, Download, ChevronLeft, ChevronRight, FileText, Activity, Users, Cpu, Package } from 'lucide-react-taro';
import { Network } from '@/network';
import { formatTime, formatDate } from '@/utils/time';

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

interface DailyReportRecord {
  date: string;
  hasAttendance: boolean;
  hasMachine: boolean;
  hasSchedule: boolean;
  totalRecords: number;
}

interface UsageRecord {
  id: number;
  employeeId: number;
  employeeName: string;
  employeeNo: string;
  startTime: string;
  endTime: string | null;
  status: string;
  // 排程细节
  partNumber?: string;
  process?: string;
  piecesPerMold?: number;
  setupTime?: number;
  outputQuantity?: number;
  productionTime?: number;
  updatedBy?: string;
  updaterNo?: string;
}

interface GanttMachine {
  machineId: number;
  machineNo: string;
  machineName: string;
  machineStatus: string;
  usageRecords: UsageRecord[];
}

interface GanttData {
  date: string;
  totalMachines: number;
  activeMachines: number;
  ganttData: GanttMachine[];
}

export default function StatisticsPage() {
  const [activeTab, setActiveTab] = useState('gantt');
  // 使用本地时间获取今天的日期，而不是UTC时间
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });
  
  const [attendanceStats, setAttendanceStats] = useState<AttendanceStats | null>(null);
  const [machineStats, setMachineStats] = useState<MachineStats | null>(null);
  const [orderStats, setOrderStats] = useState<OrderStats | null>(null);
  const [scheduleStats, setScheduleStats] = useState<ScheduleStats | null>(null);
  const [ganttData, setGanttData] = useState<GanttData | null>(null);
  
  // 日报历史记录
  const [reportHistory, setReportHistory] = useState<DailyReportRecord[]>([]);
  const [showDatePicker, setShowDatePicker] = useState(false);
  
  // 甘特图展开的记录
  const [expandedRecord, setExpandedRecord] = useState<{machineId: number, recordId: number} | null>(null);

  useEffect(() => {
    loadStatistics();
    loadReportHistory();
  }, [selectedDate]);

  // 格式化本地日期为YYYY-MM-DD格式（北京时间）
  const formatLocalDate = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // 生成过去60天的日期列表
  const generateDateList = () => {
    const dates: string[] = [];
    const today = new Date();
    for (let i = 0; i < 60; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() - i);
      dates.push(formatLocalDate(date));
    }
    return dates;
  };

  const dateList = generateDateList();

  const loadStatistics = async () => {
    try {
      const [attRes, machineRes, orderRes, scheduleRes, ganttRes] = await Promise.all([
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
        Network.request({
          url: '/api/statistics/gantt',
          method: 'GET',
          data: { date: selectedDate },
        }),
      ]);

      console.log('Attendance response:', attRes.data);
      console.log('Machine response:', machineRes.data);
      console.log('Order response:', orderRes.data);
      console.log('Schedule response:', scheduleRes.data);
      console.log('Gantt response:', ganttRes.data);

      setAttendanceStats(attRes.data as AttendanceStats);
      setMachineStats(machineRes.data as MachineStats);
      setOrderStats(orderRes.data as OrderStats);
      setScheduleStats(scheduleRes.data as ScheduleStats);
      setGanttData(ganttRes.data as GanttData);
    } catch (error) {
      console.error('Failed to load statistics:', error);
      Taro.showToast({ title: '加载失败', icon: 'error' });
    }
  };

  // 加载日报历史记录
  const loadReportHistory = async () => {
    try {
      const res = await Network.request({
        url: '/api/statistics/report-history',
        method: 'GET',
      });
      setReportHistory(res.data as DailyReportRecord[]);
    } catch (error) {
      console.error('Failed to load report history:', error);
    }
  };

  // 切换日期
  const changeDate = (direction: 'prev' | 'next') => {
    const currentIndex = dateList.indexOf(selectedDate);
    if (direction === 'prev' && currentIndex < dateList.length - 1) {
      setSelectedDate(dateList[currentIndex + 1]);
    } else if (direction === 'next' && currentIndex > 0) {
      setSelectedDate(dateList[currentIndex - 1]);
    }
  };

  // 导出Excel（小程序端）
  const handleExport = async (type: string, exportDate?: string) => {
    try {
      Taro.showLoading({ title: '导出中...' });
      
      const dateToUse = exportDate || selectedDate;
      const url = `/api/export/${type}?date=${dateToUse}`;
      
      const res = await Network.downloadFile({ url });
      
      if (res.statusCode === 200) {
        const fileName = type === 'daily-report' ? `日报_${dateToUse}.xlsx` : 
                         type === 'attendance' ? `打卡记录_${dateToUse}.xlsx` :
                         type === 'machines' ? `设备统计_${dateToUse}.xlsx` : `订单统计_${dateToUse}.xlsx`;
        
        const savedFilePath = `${Taro.env.USER_DATA_PATH}/${fileName}`;
        
        await Taro.saveFile({
          tempFilePath: res.tempFilePath,
          filePath: savedFilePath,
        });
        
        Taro.hideLoading();
        
        // 打开文档，让用户可以预览或分享
        Taro.openDocument({
          filePath: savedFilePath,
          fileType: 'xlsx',
          showMenu: true,
          success: () => {
            console.log('打开文档成功');
          },
          fail: (err) => {
            console.error('打开文档失败:', err);
            Taro.showToast({ title: '文件已保存', icon: 'success' });
          }
        });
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
  const handleExportH5 = async (type: string, date?: string) => {
    try {
      Taro.showLoading({ title: '导出中...' });
      
      const exportDate = date || selectedDate;
      const url = `/api/export/${type}?date=${exportDate}`;
      
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('导出失败');
      }
      
      const blob = await response.blob();
      
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${type}_${exportDate}.xlsx`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      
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
    <View className="min-h-screen bg-slate-100">
      {/* 顶部标题 */}
      <View className="bg-slate-800 px-4 py-4">
        <Text className="text-white text-lg font-bold">统计报表</Text>
        <Text className="text-slate-400 text-xs">保留60天历史记录，可按天下载</Text>
      </View>

      {/* 日期选择器 */}
      <View className="bg-white px-4 py-3 border-b border-slate-200">
        <View className="flex items-center justify-between">
          <View 
            className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center"
            onClick={() => changeDate('next')}
          >
            <ChevronLeft size={20} color="#64748b" />
          </View>
          
          <View 
            className="flex-1 mx-3 bg-slate-50 rounded-xl px-4 py-3 flex items-center justify-center"
            onClick={() => setShowDatePicker(!showDatePicker)}
          >
            <Calendar size={18} color="#3b82f6" className="mr-2" />
            <Text className="text-slate-700 font-medium">{formatDate(selectedDate)}</Text>
          </View>
          
          <View 
            className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center"
            onClick={() => changeDate('prev')}
          >
            <ChevronRight size={20} color="#64748b" />
          </View>
        </View>

        {/* 日期选择器下拉 */}
        {showDatePicker && (
          <View className="mt-3 bg-slate-50 rounded-xl max-h-60 overflow-hidden">
            <ScrollView scrollY className="h-60">
              {dateList.map((date) => (
                <View
                  key={date}
                  className={`px-4 py-3 border-b border-slate-100 flex items-center justify-between ${
                    date === selectedDate ? 'bg-blue-50' : ''
                  }`}
                  onClick={() => {
                    setSelectedDate(date);
                    setShowDatePicker(false);
                  }}
                >
                  <Text className={date === selectedDate ? 'text-blue-600 font-medium' : 'text-slate-700'}>
                    {formatDate(date)}
                  </Text>
                  {date === selectedDate && (
                    <View className="w-2 h-2 rounded-full bg-blue-500" />
                  )}
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </View>

      {/* 概览仪表盘 */}
      <View className="px-4 py-3">
        <View className="bg-gradient-to-r from-slate-800 to-slate-700 rounded-2xl p-4 mb-3">
          <Text className="text-white text-lg font-bold mb-3">今日概览</Text>
          <View className="grid grid-cols-2 gap-3">
            {/* 开机率 */}
            <View className="bg-white bg-opacity-10 backdrop-blur rounded-xl p-3">
              <View className="flex items-center mb-1">
                <Activity size={14} color="#10b981" />
                <Text className="text-slate-300 text-xs ml-1">开机率</Text>
              </View>
              <Text className="text-white text-2xl font-bold">
                {ganttData?.totalMachines ? 
                  ((ganttData.activeMachines / ganttData.totalMachines) * 100).toFixed(0) : 0}%
              </Text>
              <Text className="text-slate-400 text-xs mt-1">
                {ganttData?.activeMachines || 0}/{ganttData?.totalMachines || 0}台
              </Text>
            </View>
            {/* 出勤率 */}
            <View className="bg-white bg-opacity-10 backdrop-blur rounded-xl p-3">
              <View className="flex items-center mb-1">
                <Users size={14} color="#3b82f6" />
                <Text className="text-slate-300 text-xs ml-1">出勤率</Text>
              </View>
              <Text className="text-white text-2xl font-bold">
                {attendanceStats?.attendanceRate || 0}%
              </Text>
              <Text className="text-slate-400 text-xs mt-1">
                {attendanceStats?.attendedEmployees || 0}/{attendanceStats?.totalEmployees || 0}人
              </Text>
            </View>
            {/* 生产记录 */}
            <View className="bg-white bg-opacity-10 backdrop-blur rounded-xl p-3">
              <View className="flex items-center mb-1">
                <Cpu size={14} color="#f59e0b" />
                <Text className="text-slate-300 text-xs ml-1">生产记录</Text>
              </View>
              <Text className="text-white text-2xl font-bold">
                {machineStats?.productionRecords?.length || 0}
              </Text>
              <Text className="text-slate-400 text-xs mt-1">条操作记录</Text>
            </View>
            {/* 总产量 */}
            <View className="bg-white bg-opacity-10 backdrop-blur rounded-xl p-3">
              <View className="flex items-center mb-1">
                <Package size={14} color="#10b981" />
                <Text className="text-slate-300 text-xs ml-1">总产量</Text>
              </View>
              <Text className="text-white text-2xl font-bold">
                {machineStats?.productionRecords?.reduce((sum, r) => sum + (r.outputQuantity || 0), 0) || 0}
              </Text>
              <Text className="text-slate-400 text-xs mt-1">件</Text>
            </View>
          </View>
        </View>
      </View>

      {/* 综合日报导出按钮 */}
      <View className="px-4 py-3">
        <View 
          className="bg-emerald-500 rounded-xl px-4 py-3 flex items-center justify-center shadow-sm"
          onClick={() => {
            if (Taro.getEnv() === 'WEB') {
              handleExportH5('daily-report');
            } else {
              handleExport('daily-report');
            }
          }}
        >
          <Download size={18} color="#fff" />
          <Text className="text-white font-medium ml-2">下载当天综合日报</Text>
        </View>
      </View>

      {/* 历史日报列表 */}
      <View className="px-4 mb-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center">
              <FileText size={16} color="#3b82f6" className="mr-2" />
              历史日报（最近60天）
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ScrollView scrollY className="max-h-48">
              {reportHistory.length > 0 ? (
                reportHistory.map((report) => (
                  <View
                    key={report.date}
                    className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
                  >
                    <View>
                      <Text className="text-slate-700 text-sm">{formatDate(report.date)}</Text>
                      <Text className="text-slate-400 text-xs">
                        打卡{report.hasAttendance ? '✓' : '✗'} 
                        设备{report.hasMachine ? '✓' : '✗'} 
                        排程{report.hasSchedule ? '✓' : '✗'}
                      </Text>
                    </View>
                    <View
                      className="bg-slate-100 px-3 py-2 rounded-lg"
                      onClick={() => {
                        if (Taro.getEnv() === 'WEB') {
                          handleExportH5('daily-report', report.date);
                        } else {
                          handleExport('daily-report', report.date);
                        }
                      }}
                    >
                      <Text className="text-slate-600 text-xs">下载</Text>
                    </View>
                  </View>
                ))
              ) : (
                <View className="py-8 text-center">
                  <Text className="text-slate-400 text-sm">暂无历史记录</Text>
                </View>
              )}
            </ScrollView>
          </CardContent>
        </Card>
      </View>

      {/* Tab切换 */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full grid grid-cols-5">
          <TabsTrigger value="gantt" className="text-xs">甘特图</TabsTrigger>
          <TabsTrigger value="attendance" className="text-xs">打卡</TabsTrigger>
          <TabsTrigger value="machines" className="text-xs">设备</TabsTrigger>
          <TabsTrigger value="orders" className="text-xs">订单</TabsTrigger>
          <TabsTrigger value="schedules" className="text-xs">排程</TabsTrigger>
        </TabsList>

        {/* 甘特图 */}
        <TabsContent value="gantt">
          <ScrollView scrollY className="h-[calc(100vh-400px)]">
            {/* 汇总 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">总机台数</Text>
                  <Text className="block text-xl font-bold text-slate-800">{ganttData?.totalMachines || 0}</Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">运行中</Text>
                  <Text className="block text-xl font-bold text-emerald-500">{ganttData?.activeMachines || 0}</Text>
                </CardContent>
              </Card>
            </View>

            {/* 甘特图主体 - 现代时间线风格 */}
            <View className="px-4 pb-4">
              <Card className="overflow-hidden">
                <CardHeader className="bg-gradient-to-r from-slate-800 to-slate-700 pb-3">
                  <CardTitle className="text-lg text-white flex items-center">
                    <View className="w-1 h-5 bg-emerald-400 rounded mr-2" />
                    机台使用时间线
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {/* 时间刻度尺 */}
                  <View className="bg-slate-50 border-b border-slate-200 px-4 py-3">
                    <View className="flex items-center">
                      <View className="w-24 shrink-0" />
                      <View className="flex-1 relative h-6">
                        {[0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22].map((hour) => (
                          <View key={hour} className="absolute flex flex-col items-center" style={{ left: `${hour / 24 * 100}%` }}>
                            <View className="w-px h-2 bg-slate-400" />
                            <Text className="text-xs text-slate-500 mt-1 font-medium">{hour}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </View>

                  {/* 机台列表 */}
                  <View className="divide-y divide-slate-100">
                    {ganttData?.ganttData?.map((machine) => {
                      const statusColor = machine.machineStatus === 'running' ? 'bg-emerald-500' : 
                                         machine.machineStatus === 'setup' ? 'bg-amber-500' :
                                         machine.machineStatus === 'repair' ? 'bg-red-500' :
                                         machine.machineStatus === 'stopped' ? 'bg-gray-400' : 'bg-slate-300';
                      
                      const statusText = machine.machineStatus === 'running' ? '运行中' :
                                        machine.machineStatus === 'setup' ? '调机中' :
                                        machine.machineStatus === 'repair' ? '维修中' :
                                        machine.machineStatus === 'stopped' ? '已停机' : '空闲';
                      
                      return (
                        <View key={machine.machineId} className="hover:bg-slate-50">
                          {/* 机台行 */}
                          <View className="flex items-center px-4 py-3">
                            {/* 机台名称 */}
                            <View className="w-24 shrink-0 flex flex-col gap-1">
                              <View className="flex items-center gap-2">
                                <View className={`w-3 h-3 rounded-full ${statusColor}`} />
                                <Text className="text-sm font-bold text-slate-700">{machine.machineNo}</Text>
                              </View>
                              <Text className="text-xs text-slate-400 ml-5">{statusText}</Text>
                            </View>
                            
                            {/* 时间条区域 */}
                            <View className="flex-1 relative h-12">
                              {/* 背景网格线 */}
                              <View className="absolute inset-0 flex">
                                {[0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22].map(hour => (
                                  <View key={hour} className="flex-1 border-l border-dashed border-slate-200" />
                                ))}
                              </View>
                              
                              {/* 使用记录条 */}
                              {machine.usageRecords?.map((record, idx) => {
                                const startHour = new Date(record.startTime).getHours() + new Date(record.startTime).getMinutes() / 60;
                                const endHour = record.endTime 
                                  ? new Date(record.endTime).getHours() + new Date(record.endTime).getMinutes() / 60
                                  : new Date().getHours() + new Date().getMinutes() / 60;
                                const left = Math.max(0, startHour / 24 * 100);
                                const width = Math.min(100 - left, (endHour - startHour) / 24 * 100);
                                const isExpanded = expandedRecord?.machineId === machine.machineId && expandedRecord?.recordId === record.id;
                                const isActive = record.status === 'active';
                                
                                return (
                                  <View
                                    key={idx}
                                    className={`absolute top-1 h-10 rounded-lg shadow-md overflow-hidden ${isExpanded ? 'ring-2 ring-emerald-400 ring-offset-1' : ''}`}
                                    style={{ 
                                      left: `${left}%`, 
                                      width: `${Math.max(width, 8)}%`,
                                      cursor: 'pointer'
                                    }}
                                    onClick={() => setExpandedRecord(isExpanded ? null : { machineId: machine.machineId, recordId: record.id })}
                                  >
                                    {/* 渐变背景 */}
                                    <View className={`h-full ${isActive ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-blue-400 to-blue-500'}`}>
                                      <View className="h-full flex items-center justify-center px-2">
                                        {isActive ? (
                                          <View className="flex items-center gap-1">
                                            <View className="w-2 h-2 bg-white rounded-full animate-pulse" />
                                            <Text className="text-xs text-white font-medium">进行中</Text>
                                          </View>
                                        ) : (
                                          <Text className="text-xs text-white font-medium truncate">{record.employeeName}</Text>
                                        )}
                                      </View>
                                    </View>
                                  </View>
                                );
                              })}
                              
                              {/* 空闲状态 */}
                              {machine.machineStatus === 'idle' && !machine.usageRecords?.length && (
                                <View className="absolute inset-0 flex items-center justify-center">
                                  <Text className="text-xs text-slate-300">— 空闲 —</Text>
                                </View>
                              )}
                            </View>
                          </View>
                          
                          {/* 展开的详情面板 */}
                          {machine.usageRecords?.map((record, idx) => {
                            const isExpanded = expandedRecord?.machineId === machine.machineId && expandedRecord?.recordId === record.id;
                            if (!isExpanded) return null;
                            
                            return (
                              <View key={`detail-${idx}`} className="bg-gradient-to-r from-emerald-50 via-teal-50 to-cyan-50 px-4 py-4 border-t border-emerald-100">
                                {/* 标题栏 */}
                                <View className="flex items-center justify-between mb-3">
                                  <View className="flex items-center gap-2">
                                    <View className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center">
                                      <Text className="text-white text-sm font-bold">{record.employeeName?.charAt(0)}</Text>
                                    </View>
                                    <View>
                                      <Text className="text-base font-bold text-slate-800">{record.employeeName}</Text>
                                      <Text className="text-xs text-slate-400">工号: {record.employeeNo}</Text>
                                    </View>
                                  </View>
                                  <View className="bg-emerald-500 text-white px-3 py-2 rounded-full flex items-center gap-1">
                                    <Text className="text-xs font-medium">
                                      {record.startTime ? new Date(record.startTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''} - 
                                      {record.endTime ? new Date(record.endTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '进行中'}
                                    </Text>
                                  </View>
                                </View>
                                
                                {/* 信息网格 */}
                                <View className="grid grid-cols-4 gap-2">
                                  <View className="bg-white rounded-xl p-3 shadow-sm">
                                    <Text className="text-xs text-slate-400 mb-1">料号</Text>
                                    <Text className="text-sm font-semibold text-slate-700">{record.partNumber || '-'}</Text>
                                  </View>
                                  <View className="bg-white rounded-xl p-3 shadow-sm">
                                    <Text className="text-xs text-slate-400 mb-1">工序</Text>
                                    <Text className="text-sm font-semibold text-slate-700">{record.process || '-'}</Text>
                                  </View>
                                  <View className="bg-white rounded-xl p-3 shadow-sm">
                                    <Text className="text-xs text-slate-400 mb-1">一模出</Text>
                                    <Text className="text-sm font-semibold text-slate-700">{record.piecesPerMold || '-'}</Text>
                                  </View>
                                  <View className="bg-white rounded-xl p-3 shadow-sm">
                                    <Text className="text-xs text-slate-400 mb-1">装夹时间</Text>
                                    <Text className="text-sm font-semibold text-slate-700">{record.setupTime || '-'}秒</Text>
                                  </View>
                                  <View className="bg-amber-100 rounded-xl p-3 shadow-sm col-span-2">
                                    <Text className="text-xs text-amber-600 mb-1">📦 当班产量</Text>
                                    <Text className="text-xl font-bold text-amber-700">{record.outputQuantity || '-'}</Text>
                                  </View>
                                  <View className="bg-white rounded-xl p-3 shadow-sm">
                                    <Text className="text-xs text-slate-400 mb-1">生产时间</Text>
                                    <Text className="text-sm font-semibold text-slate-700">{record.productionTime || '-'}秒</Text>
                                  </View>
                                  <View className="bg-white rounded-xl p-3 shadow-sm">
                                    <Text className="text-xs text-slate-400 mb-1">提交人</Text>
                                    <Text className="text-sm font-semibold text-slate-700">{record.updatedBy || '-'}</Text>
                                  </View>
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      );
                    })}
                  </View>

                  {!ganttData?.ganttData?.length && (
                    <View className="py-12 text-center bg-slate-50">
                      <Text className="text-base text-slate-400">暂无数据</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>

            {/* 图例 */}
            <View className="px-4 pb-24">
              <View className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100">
                <Text className="text-lg text-slate-700 mb-3 font-semibold">状态说明</Text>
                <View className="flex flex-wrap items-center gap-5">
                  <View className="flex items-center gap-2">
                    <View className="w-5 h-5 rounded-full bg-emerald-500" />
                    <Text className="text-base text-slate-700 font-medium">运行中</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-5 h-5 rounded-full bg-amber-500" />
                    <Text className="text-base text-slate-700 font-medium">调机</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-5 h-5 rounded-full bg-red-500" />
                    <Text className="text-base text-slate-700 font-medium">修机</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-5 h-5 rounded-full bg-slate-300" />
                    <Text className="text-base text-slate-700 font-medium">空闲</Text>
                  </View>
                  <View className="flex items-center gap-2 ml-3 pl-3 border-l border-slate-200">
                    <View className="w-8 h-4 rounded bg-gradient-to-r from-blue-400 to-blue-500" />
                    <Text className="text-base text-slate-700 font-medium">已完成</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <View className="w-8 h-4 rounded bg-gradient-to-r from-emerald-500 to-teal-500" />
                    <Text className="text-base text-slate-700 font-medium">进行中</Text>
                  </View>
                </View>
              </View>
            </View>
          </ScrollView>
        </TabsContent>

        {/* 打卡统计 */}
        <TabsContent value="attendance">
          <ScrollView scrollY className="h-[calc(100vh-480px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">应到人数</Text>
                  <Text className="block text-2xl font-bold text-slate-800">
                    {attendanceStats?.totalEmployees || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">实到人数</Text>
                  <Text className="block text-2xl font-bold text-emerald-600">
                    {attendanceStats?.attendedEmployees || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">迟到人数</Text>
                  <Text className="block text-2xl font-bold text-amber-600">
                    {attendanceStats?.lateCount || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">出勤率</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {attendanceStats?.attendanceRate || 0}%
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 打卡明细表格 */}
            <View className="px-4 pb-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">打卡明细</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <ScrollView scrollY className="max-h-64">
                    {/* 表头 */}
                    <View className="flex bg-slate-50 px-3 py-2 border-b border-slate-100 sticky top-0">
                      <View className="w-16"><Text className="text-xs text-slate-500 font-medium">工号</Text></View>
                      <View className="w-14"><Text className="text-xs text-slate-500 font-medium">姓名</Text></View>
                      <View className="flex-1"><Text className="text-xs text-slate-500 font-medium">上班</Text></View>
                      <View className="flex-1"><Text className="text-xs text-slate-500 font-medium">下班</Text></View>
                      <View className="w-12"><Text className="text-xs text-slate-500 font-medium">机台</Text></View>
                    </View>
                    
                    {/* 表体 */}
                    {attendanceStats?.records?.map((record) => (
                      <View key={record.id} className="flex px-3 py-2 border-b border-slate-50 hover:bg-slate-50">
                        <View className="w-16">
                          <Text className="text-xs text-slate-700">{record.employee?.employee_no}</Text>
                        </View>
                        <View className="w-14">
                          <Text className="text-xs text-slate-700 truncate">{record.employee?.name}</Text>
                        </View>
                        <View className="flex-1">
                          <Text className="text-xs text-slate-700">
                            {formatTime(record.clock_in_time)}
                          </Text>
                        </View>
                        <View className="flex-1">
                          <Text className="text-xs text-slate-700">{formatTime(record.clock_out_time)}</Text>
                        </View>
                        <View className="w-12">
                          <Text className="text-xs text-slate-700 truncate">
                            {record.machine?.machine_no || '-'}
                          </Text>
                        </View>
                      </View>
                    ))}
                    
                    {!attendanceStats?.records?.length && (
                      <View className="py-8 text-center">
                        <Text className="text-slate-400 text-sm">暂无打卡记录</Text>
                      </View>
                    )}
                  </ScrollView>
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>

        {/* 设备统计 */}
        <TabsContent value="machines">
          <ScrollView scrollY className="h-[calc(100vh-480px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">设备总数</Text>
                  <Text className="block text-2xl font-bold text-slate-800">
                    {machineStats?.totalMachines || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">运行设备</Text>
                  <Text className="block text-2xl font-bold text-emerald-600">
                    {machineStats?.activeMachines || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">总工时</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {machineStats?.totalWorkHours || 0}h
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">平均利用率</Text>
                  <Text className="block text-2xl font-bold text-purple-600">
                    {machineStats?.avgUtilizationRate || 0}%
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 生产记录明细 */}
            <View className="px-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">生产记录明细</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {machineStats?.productionRecords && machineStats.productionRecords.length > 0 ? (
                    <ScrollView scrollY className="max-h-80">
                      {/* 表头 */}
                      <View className="flex bg-slate-50 px-3 py-2 border-b border-slate-100">
                        <View className="w-14"><Text className="text-xs text-slate-500">机台</Text></View>
                        <View className="flex-1"><Text className="text-xs text-slate-500">扫码人</Text></View>
                        <View className="flex-1"><Text className="text-xs text-slate-500">料号</Text></View>
                        <View className="w-12"><Text className="text-xs text-slate-500">产量</Text></View>
                        <View className="flex-1"><Text className="text-xs text-slate-500">提交人</Text></View>
                      </View>
                      
                      {machineStats.productionRecords.map((record) => (
                        <View key={record.id} className="flex px-3 py-2 border-b border-slate-50">
                          <View className="w-14">
                            <Text className="text-xs text-slate-700">{record.machineNo}</Text>
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs text-slate-700">{record.employeeName || '-'}</Text>
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs text-slate-700">{record.partNumber || '-'}</Text>
                          </View>
                          <View className="w-12">
                            <Text className="text-xs text-amber-600 font-medium">{record.outputQuantity || '-'}</Text>
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs text-slate-700">{record.updaterName || '-'}</Text>
                          </View>
                        </View>
                      ))}
                    </ScrollView>
                  ) : (
                    <View className="py-8 text-center">
                      <Text className="text-slate-400 text-sm">暂无生产记录</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>

        {/* 订单统计 */}
        <TabsContent value="orders">
          <ScrollView scrollY className="h-[calc(100vh-480px)]">
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">今日订单</Text>
                  <Text className="block text-2xl font-bold text-slate-800">
                    {orderStats?.todayOrdersCount || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">进行中订单</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {orderStats?.activeOrdersCount || 0}
                  </Text>
                </CardContent>
              </Card>
            </View>
            
            {!orderStats?.todayOrders?.length && (
              <View className="py-8 text-center">
                <Text className="text-slate-400 text-sm">暂无订单数据</Text>
              </View>
            )}
          </ScrollView>
        </TabsContent>

        {/* 排程统计 */}
        <TabsContent value="schedules">
          <ScrollView scrollY className="h-[calc(100vh-480px)]">
            {/* 汇总卡片 */}
            <View className="grid grid-cols-2 gap-3 p-4">
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">排程总数</Text>
                  <Text className="block text-2xl font-bold text-slate-800">
                    {scheduleStats?.totalSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">已完成</Text>
                  <Text className="block text-2xl font-bold text-emerald-600">
                    {scheduleStats?.completedSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">进行中</Text>
                  <Text className="block text-2xl font-bold text-blue-600">
                    {scheduleStats?.inProgressSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <Text className="block text-xs text-slate-500 mb-1">待处理</Text>
                  <Text className="block text-2xl font-bold text-amber-600">
                    {scheduleStats?.pendingSchedules || 0}
                  </Text>
                </CardContent>
              </Card>
            </View>

            {/* 排程明细 */}
            <View className="px-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">排程明细</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {scheduleStats?.schedules && scheduleStats.schedules.length > 0 ? (
                    scheduleStats.schedules.map((schedule) => (
                      <View key={schedule.id} className="flex items-center px-3 py-3 border-b border-slate-100">
                        <View className="flex-1">
                          <View className="flex items-center">
                            <Text className="text-sm font-medium text-slate-800 mr-2">
                              {schedule.cnc_machines?.machine_no}
                            </Text>
                            <Text className="text-xs text-slate-500">
                              {schedule.process_name || '未分配工序'}
                            </Text>
                          </View>
                          <Text className="text-xs text-slate-400 mt-1">
                            {schedule.updater?.name ? `提交人: ${schedule.updater.name}` : '未提交'}
                          </Text>
                        </View>
                        <View className={`px-2 py-1 rounded text-xs ${
                          schedule.status === 'completed' ? 'bg-emerald-100 text-emerald-600' :
                          schedule.status === 'in_progress' ? 'bg-blue-100 text-blue-600' :
                          'bg-slate-100 text-slate-500'
                        }`}
                        >
                          {schedule.status === 'completed' ? '已完成' : 
                           schedule.status === 'in_progress' ? '进行中' : '待处理'}
                        </View>
                      </View>
                    ))
                  ) : (
                    <View className="py-8 text-center">
                      <Text className="text-slate-400 text-sm">暂无排程记录</Text>
                    </View>
                  )}
                </CardContent>
              </Card>
            </View>
          </ScrollView>
        </TabsContent>
      </Tabs>

      {/* 导出当前Tab数据按钮 */}
      <View className="fixed bottom-4 left-4 right-4 bg-white rounded-xl shadow-lg p-3 flex gap-3">
        <View
          className="flex-1 bg-slate-800 rounded-lg py-3 flex items-center justify-center"
          onClick={() => {
            const type = activeTab === 'attendance' ? 'attendance' : 
                        activeTab === 'machines' ? 'machines' : 'orders';
            if (Taro.getEnv() === 'WEB') {
              handleExportH5(type);
            } else {
              handleExport(type);
            }
          }}
        >
          <Download size={16} color="#fff" />
          <Text className="text-white text-sm ml-2">导出当前数据</Text>
        </View>
      </View>
    </View>
  );
}
