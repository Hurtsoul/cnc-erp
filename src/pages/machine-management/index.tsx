import { useState, useEffect } from 'react';
import { View, Text } from '@tarojs/components';
import Taro, { usePullDownRefresh } from '@tarojs/taro';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, Power, TriangleAlert, UserPlus } from 'lucide-react-taro';
import { Network } from '@/network';

interface Machine {
  id: number;
  machine_no: string;
  name: string;
  status: string;
  active_operator?: {
    employee_id: number;
    employee_no: string;
    employee_name: string;
    start_time: string;
  };
}

interface Employee {
  id: number;
  name: string;
  employee_no: string;
}

export default function MachineManagement() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [selectedMachine, setSelectedMachine] = useState<Machine | null>(null);
  const [resetting, setResetting] = useState(false);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [assigning, setAssigning] = useState(false);

  useEffect(() => {
    fetchMachines();
  }, []);

  usePullDownRefresh(async () => {
    await fetchMachines();
    Taro.stopPullDownRefresh();
  });

  const fetchMachines = async () => {
    setLoading(true);
    try {
      const res = await Network.request({
        url: '/api/machines',
        method: 'GET'
      });
      
      if (res.data?.code === 200 && res.data?.data) {
        setMachines(res.data.data);
      }
    } catch (error) {
      console.error('获取机器列表失败:', error);
      Taro.showToast({ title: '获取机器列表失败', icon: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleResetClick = (machine: Machine) => {
    setSelectedMachine(machine);
    setResetDialogOpen(true);
  };

  const handleAssignClick = async (machine: Machine) => {
    setSelectedMachine(machine);
    setSelectedEmployeeId(null);
    setAssignDialogOpen(true);
    // 获取员工列表
    await fetchEmployees();
  };

  const fetchEmployees = async () => {
    try {
      const res = await Network.request({
        url: '/api/auth/employees',
        method: 'GET'
      });
      if (res.data?.code === 200 && res.data?.data) {
        // 过滤掉管理员（假设employee_no包含"admin"或name包含"管理员"的为管理员）
        const filteredEmployees = res.data.data.filter((emp: Employee) => 
          !emp.employee_no?.toLowerCase().includes('admin') && 
          !emp.name?.includes('管理员')
        );
        setEmployees(filteredEmployees);
      }
    } catch (error) {
      console.error('获取员工列表失败:', error);
    }
  };

  const handleConfirmAssign = async () => {
    if (!selectedMachine || !selectedEmployeeId) return;
    
    setAssigning(true);
    try {
      const userInfo = Taro.getStorageSync('userInfo');
      const adminId = userInfo?.id || 7;
      
      const res = await Network.request({
        url: `/api/machines/${selectedMachine.id}/assign-operator`,
        method: 'POST',
        data: { 
          employee_id: selectedEmployeeId,
          admin_id: adminId 
        }
      });
      
      if (res.data?.code === 200) {
        Taro.showToast({ title: '上机成功', icon: 'success' });
        setAssignDialogOpen(false);
        fetchMachines();
      } else {
        Taro.showToast({ title: res.data?.msg || '上机失败', icon: 'error' });
      }
    } catch (error) {
      console.error('上机失败:', error);
      Taro.showToast({ title: '上机失败', icon: 'error' });
    } finally {
      setAssigning(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!selectedMachine) return;
    
    setResetting(true);
    try {
      // 获取当前登录员工ID
      const userInfo = Taro.getStorageSync('userInfo');
      const employeeId = userInfo?.id || 7;
      
      const res = await Network.request({
        url: `/api/machines/reset/${selectedMachine.id}`,
        method: 'POST',
        data: { employee_id: employeeId }
      });
      
      if (res.data?.code === 200) {
        Taro.showToast({ title: res.data.msg || '重置成功', icon: 'success' });
        setResetDialogOpen(false);
        fetchMachines(); // 刷新列表
      } else {
        Taro.showToast({ title: res.data?.msg || '重置失败', icon: 'error' });
      }
    } catch (error) {
      console.error('重置机器失败:', error);
      Taro.showToast({ title: '重置失败', icon: 'error' });
    } finally {
      setResetting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    if (status === 'running') {
      return <Badge className="bg-green-500 text-white">运行中</Badge>;
    }
    return <Badge className="bg-gray-400 text-white">空闲</Badge>;
  };

  const formatTime = (time: string) => {
    if (!time) return '';
    const date = new Date(time);
    return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <View className="flex items-center justify-center h-full">
        <Text className="text-gray-500">加载中...</Text>
      </View>
    );
  }

  return (
    <View className="p-4 pb-20">
      {/* 头部 */}
      <View className="flex items-center justify-between mb-4">
        <View className="flex items-center">
          <Power size={20} color="#1890ff" className="mr-2" />
          <Text className="text-lg font-semibold">机台状态管理</Text>
        </View>
        <Button size="sm" variant="outline" onClick={fetchMachines}>
          <RefreshCw size={16} color="#6B7280" className="mr-1" />
          <Text>刷新</Text>
        </Button>
      </View>

      {/* 统计信息 */}
      <View className="flex gap-4 mb-4">
        <View className="flex items-center">
          <Badge className="bg-green-500 text-white mr-1">运行中</Badge>
          <Text className="text-sm">{machines.filter(m => m.status === 'running').length}台</Text>
        </View>
        <View className="flex items-center">
          <Badge className="bg-gray-400 text-white mr-1">空闲</Badge>
          <Text className="text-sm">{machines.filter(m => m.status === 'idle').length}台</Text>
        </View>
      </View>

      {/* 机器列表 */}
      <View className="space-y-3">
        {machines.map(machine => (
          <View 
            key={machine.id}
            className="bg-white rounded-lg p-4 shadow-sm border border-gray-100"
          >
            <View className="flex items-center justify-between">
              {/* 左侧：机器信息 */}
              <View className="flex-1">
                <View className="flex items-center mb-2">
                  <Text className="text-base font-semibold mr-2">{machine.machine_no}</Text>
                  {getStatusBadge(machine.status)}
                </View>
                <Text className="text-sm text-gray-500">{machine.name || 'CNC加工中心'}</Text>
                
                {/* 操作员信息 */}
                {machine.active_operator && (
                  <View className="mt-2 pt-2 border-t border-gray-100">
                    <Text className="text-xs text-gray-500">
                      操作员: {machine.active_operator.employee_no} {machine.active_operator.employee_name}
                    </Text>
                    <Text className="text-xs text-gray-500">
                      上机时间: {formatTime(machine.active_operator.start_time)}
                    </Text>
                  </View>
                )}
              </View>

              {/* 右侧：操作按钮 */}
              <View className="flex gap-2">
                {/* 空闲状态显示上机按钮 */}
                {machine.status !== 'running' && (
                  <Button
                    size="sm"
                    className="bg-blue-500 text-white hover:bg-blue-600"
                    onClick={() => handleAssignClick(machine)}
                  >
                    <UserPlus size={14} color="#ffffff" className="mr-1" />
                    <Text>上机</Text>
                  </Button>
                )}
                {/* 重置按钮 */}
                <Button
                  size="sm"
                  variant="outline"
                  className="border-red-300 text-red-600 hover:bg-red-50"
                  onClick={() => handleResetClick(machine)}
                >
                  <Text>重置</Text>
                </Button>
              </View>
            </View>
          </View>
        ))}
      </View>

      {/* 重置确认弹窗 */}
      {resetDialogOpen && selectedMachine && (
        <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center">
                <TriangleAlert size={20} color="#ef4444" className="mr-2" />
                <Text>确认重置机台</Text>
              </DialogTitle>
            </DialogHeader>
            
            <View className="py-4">
              <View className="bg-red-50 rounded-lg p-3 mb-3">
                <Text className="block text-sm text-red-700 mb-1">
                  机台: {selectedMachine.machine_no}
                </Text>
                <Text className="block text-sm text-red-600">
                  当前状态: {selectedMachine.status === 'running' ? '运行中' : '空闲'}
                </Text>
                {selectedMachine.active_operator && (
                  <Text className="block text-sm text-red-600 mt-1">
                    操作员: {selectedMachine.active_operator.employee_name}
                  </Text>
                )}
              </View>
              
              <Text className="block text-sm text-gray-600 mb-2">
                重置后将执行以下操作：
              </Text>
              <View className="text-sm text-gray-500 space-y-1">
                <Text className="block">• 结束当前所有操作记录</Text>
                <Text className="block">• 机台状态设为空闲</Text>
                {selectedMachine.status === 'running' && (
                  <Text className="block text-red-500">• 操作员将强制下机</Text>
                )}
              </View>
            </View>

            <DialogFooter>
              <Button variant="outline" onClick={() => setResetDialogOpen(false)}>
                <Text>取消</Text>
              </Button>
              <Button 
                className="bg-red-500 text-white" 
                onClick={handleConfirmReset}
                disabled={resetting}
              >
                <Text>{resetting ? '重置中...' : '确认重置'}</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 上机弹窗 */}
      {assignDialogOpen && selectedMachine && (
        <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center">
                <UserPlus size={20} color="#3b82f6" className="mr-2" />
                <Text>管理员上机 - {selectedMachine.machine_no}</Text>
              </DialogTitle>
            </DialogHeader>
            
            <View className="py-4">
              <Text className="block text-sm text-gray-600 mb-3">
                选择要上机的员工：
              </Text>
              
              {/* 员工列表 */}
              <View className="max-h-64 overflow-y-auto space-y-2">
                {employees.length === 0 ? (
                  <View className="py-8 text-center">
                    <Text className="text-sm text-gray-400">暂无可用员工</Text>
                  </View>
                ) : (
                  employees.map(emp => (
                    <View
                      key={emp.id}
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        selectedEmployeeId === emp.id
                          ? 'border-blue-500 bg-blue-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                      onClick={() => setSelectedEmployeeId(emp.id)}
                    >
                      <View className="flex items-center justify-between">
                        <View>
                          <Text className="block text-sm font-medium">{emp.name}</Text>
                          <Text className="block text-xs text-gray-500">{emp.employee_no}</Text>
                        </View>
                        {selectedEmployeeId === emp.id && (
                          <View className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center">
                            <Text className="text-white text-xs">✓</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  ))
                )}
              </View>
            </View>

            <DialogFooter>
              <Button variant="outline" onClick={() => setAssignDialogOpen(false)}>
                <Text>取消</Text>
              </Button>
              <Button 
                className="bg-blue-500 text-white hover:bg-blue-600" 
                onClick={handleConfirmAssign}
                disabled={assigning || !selectedEmployeeId}
              >
                <Text>{assigning ? '上机中...' : '确认上机'}</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </View>
  );
}