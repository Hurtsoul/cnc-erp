import { useState, useEffect } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { Card, CardContent } from '@/components/ui/card';
import { Calendar, Download, ChevronLeft, ChevronRight, Activity, Users, Cpu, Package, ChevronDown, ChevronUp, Clock, Wrench, FileText } from 'lucide-react-taro';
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
  // 使用本地时间获取今天的日期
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
  
  // 展开状态
  const [expandedSections, setExpandedSections] = useState({
    gantt: true,
    attendance: false,
    machines: false,
    orders: false,
    schedules: false,
    history: false
  });

  useEffect(() => {
    loadStatistics();
    loadReportHistory();
  }, [selectedDate]);

  // 格式化本地日期为YYYY-MM-DD格式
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

      console.log('Statistics loaded:', { attRes, machineRes, orderRes, scheduleRes, ganttRes });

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

  // 切换展开状态
  const toggleSection = (section: string) => {
    setExpandedSections(prev => ({
      ...prev,
      [section]: !prev[section as keyof typeof prev]
    }));
  };

  // 导出Excel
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

  // H5端导出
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

  // 状态颜色映射
  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      'running': 'bg-emerald-500',
      'setup': 'bg-amber-500',
      'repair': 'bg-red-500',
      'stopped': 'bg-gray-400',
      'active': 'bg-emerald-500',
      'completed': 'bg-blue-500',
      'pending': 'bg-gray-400',
    };
    return colors[status] || 'bg-slate-300';
  };

  const getStatusText = (status: string) => {
    const texts: Record<string, string> = {
      'running': '运行中',
      'setup': '调机中',
      'repair': '维修中',
      'stopped': '已停机',
      'active': '运行中',
      'completed': '已完成',
      'pending': '待处理',
    };
    return texts[status] || '空闲';
  };

  return (
    <View className="min-h-screen bg-slate-100">
      {/* 顶部标题 */}
      <View className="bg-slate-800 px-4 py-4">
        <Text className="text-white text-lg font-bold">统计报表</Text>
        <Text className="text-slate-400 text-xs">保留60天历史记录</Text>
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
        <View className="bg-gradient-to-r from-slate-800 to-slate-700 rounded-2xl p-4">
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

      {/* 导出按钮 */}
      <View className="px-4 py-2">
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
          <Text className="text-white font-medium ml-2">下载综合日报</Text>
        </View>
      </View>

      {/* 甘特图 - 机台使用情况 */}
      <View className="px-4 py-2">
        <Card>
          <View 
            className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
            onClick={() => toggleSection('gantt')}
          >
            <View className="flex items-center">
              <Activity size={18} color="#10b981" />
              <Text className="text-slate-800 font-bold ml-2">机台使用时间线</Text>
              <Text className="text-slate-400 text-xs ml-2">({ganttData?.ganttData?.length || 0}台)</Text>
            </View>
            {expandedSections.gantt ? <ChevronUp size={20} color="#64748b" /> : <ChevronDown size={20} color="#64748b" />}
          </View>
          
          {expandedSections.gantt && (
            <CardContent className="p-0">
              {/* 时间刻度尺 */}
              <View className="bg-slate-50 border-b border-slate-200 px-4 py-2">
                <View className="flex items-center">
                  <View className="w-20 shrink-0" />
                  <View className="flex-1 relative h-5">
                    {[0, 6, 12, 18, 24].map((hour) => (
                      <View key={hour} className="absolute flex flex-col items-center" style={{ left: `${hour / 24 * 100}%` }}>
                        <Text className="text-xs text-slate-500">{hour}时</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </View>

              {/* 机台列表 - 限制高度可滚动 */}
              <ScrollView scrollY className="max-h-80">
                {ganttData?.ganttData?.map((machine) => {
                  const statusColor = getStatusColor(machine.machineStatus);
                  const statusText = getStatusText(machine.machineStatus);
                  
                  return (
                    <View key={machine.machineId} className="border-b border-slate-50">
                      <View className="flex items-center px-4 py-2">
                        {/* 机台名称 */}
                        <View className="w-20 shrink-0">
                          <View className="flex items-center gap-1">
                            <View className={`w-2 h-2 rounded-full ${statusColor}`} />
                            <Text className="text-sm font-medium text-slate-700">{machine.machineNo}</Text>
                          </View>
                          <Text className="text-xs text-slate-400">{statusText}</Text>
                        </View>
                        
                        {/* 时间条区域 */}
                        <View className="flex-1 relative h-8">
                          {machine.usageRecords?.map((record, idx) => {
                            const startHour = new Date(record.startTime).getHours() + new Date(record.startTime).getMinutes() / 60;
                            const endHour = record.endTime 
                              ? new Date(record.endTime).getHours() + new Date(record.endTime).getMinutes() / 60
                              : 24;
                            const left = Math.max(0, startHour / 24 * 100);
                            const width = Math.min(100 - left, (endHour - startHour) / 24 * 100);
                            
                            return (
                              <View
                                key={idx}
                                className="absolute top-1 h-6 rounded bg-emerald-500"
                                style={{ left: `${left}%`, width: `${Math.max(width, 3)}%` }}
                              />
                            );
                          })}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </CardContent>
          )}
        </Card>
      </View>

      {/* 打卡记录 */}
      <View className="px-4 py-2">
        <Card>
          <View 
            className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
            onClick={() => toggleSection('attendance')}
          >
            <View className="flex items-center">
              <Users size={18} color="#3b82f6" />
              <Text className="text-slate-800 font-bold ml-2">打卡记录</Text>
              <Text className="text-slate-400 text-xs ml-2">({attendanceStats?.records?.length || 0}条)</Text>
            </View>
            {expandedSections.attendance ? <ChevronUp size={20} color="#64748b" /> : <ChevronDown size={20} color="#64748b" />}
          </View>
          
          {expandedSections.attendance && (
            <CardContent className="p-0">
              <ScrollView scrollY className="max-h-60">
                {attendanceStats?.records?.map((record) => (
                  <View key={record.id} className="flex items-center justify-between px-4 py-3 border-b border-slate-50">
                    <View>
                      <Text className="text-sm font-medium text-slate-700">{record.employee?.name || '未知'}</Text>
                      <Text className="text-xs text-slate-400">{record.employee?.employee_no || '-'}</Text>
                    </View>
                    <View className="text-right">
                      <Text className="text-xs text-emerald-600">
                        上班: {record.clock_in_time ? formatTime(record.clock_in_time) : '-'}
                      </Text>
                      <Text className="text-xs text-red-500">
                        下班: {record.clock_out_time ? formatTime(record.clock_out_time) : '-'}
                      </Text>
                    </View>
                  </View>
                ))}
                {(!attendanceStats?.records || attendanceStats.records.length === 0) && (
                  <View className="py-8 text-center">
                    <Text className="text-slate-400 text-sm">暂无打卡记录</Text>
                  </View>
                )}
              </ScrollView>
            </CardContent>
          )}
        </Card>
      </View>

      {/* 设备统计 */}
      <View className="px-4 py-2">
        <Card>
          <View 
            className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
            onClick={() => toggleSection('machines')}
          >
            <View className="flex items-center">
              <Cpu size={18} color="#f59e0b" />
              <Text className="text-slate-800 font-bold ml-2">设备统计</Text>
              <Text className="text-slate-400 text-xs ml-2">({machineStats?.machines?.length || 0}台)</Text>
            </View>
            {expandedSections.machines ? <ChevronUp size={20} color="#64748b" /> : <ChevronDown size={20} color="#64748b" />}
          </View>
          
          {expandedSections.machines && (
            <CardContent className="p-0">
              <ScrollView scrollY className="max-h-60">
                {machineStats?.machines?.map((machine) => (
                  <View key={machine.id} className="flex items-center justify-between px-4 py-3 border-b border-slate-50">
                    <View className="flex items-center">
                      <View className={`w-2 h-2 rounded-full mr-2 ${getStatusColor(machine.status)}`} />
                      <View>
                        <Text className="text-sm font-medium text-slate-700">{machine.machine_no}</Text>
                        <Text className="text-xs text-slate-400">{getStatusText(machine.status)}</Text>
                      </View>
                    </View>
                    <View className="text-right">
                      <Text className="text-xs text-slate-600">工时: {machine.workHours}</Text>
                      <Text className="text-xs text-emerald-600">利用率: {machine.utilizationRate}</Text>
                    </View>
                  </View>
                ))}
                {(!machineStats?.machines || machineStats.machines.length === 0) && (
                  <View className="py-8 text-center">
                    <Text className="text-slate-400 text-sm">暂无设备数据</Text>
                  </View>
                )}
              </ScrollView>
            </CardContent>
          )}
        </Card>
      </View>

      {/* 排程统计 */}
      <View className="px-4 py-2">
        <Card>
          <View 
            className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
            onClick={() => toggleSection('schedules')}
          >
            <View className="flex items-center">
              <Wrench size={18} color="#8b5cf6" />
              <Text className="text-slate-800 font-bold ml-2">排程统计</Text>
              <Text className="text-slate-400 text-xs ml-2">({scheduleStats?.schedules?.length || 0}条)</Text>
            </View>
            {expandedSections.schedules ? <ChevronUp size={20} color="#64748b" /> : <ChevronDown size={20} color="#64748b" />}
          </View>
          
          {expandedSections.schedules && (
            <CardContent className="p-0">
              <View className="grid grid-cols-4 gap-2 px-4 py-3 bg-slate-50">
                <View className="text-center">
                  <Text className="text-lg font-bold text-slate-800">{scheduleStats?.totalSchedules || 0}</Text>
                  <Text className="text-xs text-slate-500">总数</Text>
                </View>
                <View className="text-center">
                  <Text className="text-lg font-bold text-emerald-600">{scheduleStats?.completedSchedules || 0}</Text>
                  <Text className="text-xs text-slate-500">完成</Text>
                </View>
                <View className="text-center">
                  <Text className="text-lg font-bold text-blue-600">{scheduleStats?.inProgressSchedules || 0}</Text>
                  <Text className="text-xs text-slate-500">进行中</Text>
                </View>
                <View className="text-center">
                  <Text className="text-lg font-bold text-slate-500">{scheduleStats?.pendingSchedules || 0}</Text>
                  <Text className="text-xs text-slate-500">待处理</Text>
                </View>
              </View>
              <ScrollView scrollY className="max-h-48">
                {scheduleStats?.schedules?.map((schedule) => (
                  <View key={schedule.id} className="flex items-center justify-between px-4 py-2 border-b border-slate-50">
                    <View>
                      <Text className="text-sm font-medium text-slate-700">{schedule.cnc_machines?.machine_no || '-'}</Text>
                      <Text className="text-xs text-slate-400">{schedule.process_name || '-'}</Text>
                    </View>
                    <View
                      className={`px-2 py-1 rounded text-xs ${
                        schedule.status === 'completed' ? 'bg-emerald-100 text-emerald-600' :
                        schedule.status === 'in_progress' ? 'bg-blue-100 text-blue-600' :
                        'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {schedule.status === 'completed' ? '已完成' : schedule.status === 'in_progress' ? '进行中' : '待处理'}
                    </View>
                  </View>
                ))}
              </ScrollView>
            </CardContent>
          )}
        </Card>
      </View>

      {/* 订单统计 */}
      <View className="px-4 py-2">
        <Card>
          <View 
            className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
            onClick={() => toggleSection('orders')}
          >
            <View className="flex items-center">
              <FileText size={18} color="#ec4899" />
              <Text className="text-slate-800 font-bold ml-2">订单统计</Text>
              <Text className="text-slate-400 text-xs ml-2">({orderStats?.activeOrders?.length || 0}个)</Text>
            </View>
            {expandedSections.orders ? <ChevronUp size={20} color="#64748b" /> : <ChevronDown size={20} color="#64748b" />}
          </View>
          
          {expandedSections.orders && (
            <CardContent className="p-0">
              <View className="grid grid-cols-2 gap-2 px-4 py-3 bg-slate-50">
                <View className="text-center">
                  <Text className="text-lg font-bold text-slate-800">{orderStats?.todayOrdersCount || 0}</Text>
                  <Text className="text-xs text-slate-500">今日订单</Text>
                </View>
                <View className="text-center">
                  <Text className="text-lg font-bold text-blue-600">{orderStats?.activeOrdersCount || 0}</Text>
                  <Text className="text-xs text-slate-500">进行中</Text>
                </View>
              </View>
              <ScrollView scrollY className="max-h-48">
                {orderStats?.activeOrders?.map((order) => (
                  <View key={order.id} className="flex items-center justify-between px-4 py-2 border-b border-slate-50">
                    <View>
                      <Text className="text-sm font-medium text-slate-700">{order.order_no}</Text>
                      <Text className="text-xs text-slate-400">{order.product_name}</Text>
                    </View>
                    <View className="text-right">
                      <Text className="text-xs text-slate-600">数量: {order.quantity}</Text>
                      <Text className="text-xs text-slate-400">{order.customer_name}</Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            </CardContent>
          )}
        </Card>
      </View>

      {/* 历史日报 */}
      <View className="px-4 py-2 pb-8">
        <Card>
          <View 
            className="flex items-center justify-between px-4 py-3 border-b border-slate-100"
            onClick={() => toggleSection('history')}
          >
            <View className="flex items-center">
              <Clock size={18} color="#64748b" />
              <Text className="text-slate-800 font-bold ml-2">历史日报</Text>
              <Text className="text-slate-400 text-xs ml-2">(最近60天)</Text>
            </View>
            {expandedSections.history ? <ChevronUp size={20} color="#64748b" /> : <ChevronDown size={20} color="#64748b" />}
          </View>
          
          {expandedSections.history && (
            <CardContent className="p-0">
              <ScrollView scrollY className="max-h-60">
                {reportHistory.length > 0 ? (
                  reportHistory.map((report) => (
                    <View
                      key={report.date}
                      className="flex items-center justify-between px-4 py-3 border-b border-slate-50"
                    >
                      <View>
                        <Text className="text-sm text-slate-700">{formatDate(report.date)}</Text>
                        <Text className="text-xs text-slate-400">
                          打卡{report.hasAttendance ? '✓' : '✗'} 
                          设备{report.hasMachine ? '✓' : '✗'} 
                          排程{report.hasSchedule ? '✓' : '✗'}
                        </Text>
                      </View>
                      <View
                        className="bg-emerald-100 px-3 py-1 rounded-lg"
                        onClick={() => {
                          if (Taro.getEnv() === 'WEB') {
                            handleExportH5('daily-report', report.date);
                          } else {
                            handleExport('daily-report', report.date);
                          }
                        }}
                      >
                        <Text className="text-emerald-600 text-xs font-medium">下载</Text>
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
          )}
        </Card>
      </View>
    </View>
  );
}
