import { useState, useEffect } from 'react';
import { View, Text } from '@tarojs/components';
import Taro, { usePullDownRefresh } from '@tarojs/taro';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, Power, TriangleAlert, UserPlus, Check } from 'lucide-react-taro';
import { Network } from '@/network';
import { PageErrorBoundary } from '@/components/common/page-error-boundary';

interface Machine {
  id: number;
  machine_no: string;
  name: string;
  status: string;
  isRunning: boolean;
  currentOperator?: {
    employeeId: number;
    employeeNo: string;
    employeeName: string;
    startTime: string;
  } | null;
}

interface Employee {
  id: number;
  name: string;
  employee_no: string;
  role?: string;
  is_active?: boolean;
}

function MachineManagement() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [selectedMachine, setSelectedMachine] = useState<Machine | null>(null);
  const [resetting, setResetting] = useState(false);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [assigning, setAssigning] = useState(false);
  // 批量上机模式
  const [batchMode, setBatchMode] = useState(false);
  const [selectedMachineIds, setSelectedMachineIds] = useState<Set<number>>(new Set());
  const [batchAssignDialogOpen, setBatchAssignDialogOpen] = useState(false);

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
      // 兼容信封 {code,data:[]} 与直接数组两种返回结构
      const list: Employee[] = Array.isArray(res.data)
        ? res.data
        : (res.data?.data || []);
      if (!Array.isArray(list)) return;
      // 仅取在职员工，作为可分配的上机人员（管理员也可上机）
      const filteredEmployees = list.filter((emp: Employee) =>
        emp.is_active !== false
      );
      setEmployees(filteredEmployees);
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

  // 批量上机处理
  const handleBatchAssignClick = async () => {
    if (selectedMachineIds.size === 0) {
      Taro.showToast({ title: '请选择至少一台机器', icon: 'none' });
      return;
    }
    await fetchEmployees();
    setSelectedEmployeeId(null);
    setBatchAssignDialogOpen(true);
  };

  const handleConfirmBatchAssign = async () => {
    if (!selectedEmployeeId || selectedMachineIds.size === 0) return;
    
    setAssigning(true);
    try {
      const userInfo = Taro.getStorageSync('userInfo');
      const adminId = userInfo?.id || 7;
      
      // 逐个上机
      const machineIds = Array.from(selectedMachineIds);
      let successCount = 0;
      let failCount = 0;
      let failMsg = '';
      
      for (const machineId of machineIds) {
        try {
          const res = await Network.request({
            url: `/api/machines/${machineId}/assign-operator`,
            method: 'POST',
            data: { 
              employee_id: selectedEmployeeId,
              admin_id: adminId,
              skip_end_previous: true  // 批量上机时不结束之前的记录
            }
          });
          
          if (res.data?.code === 200) {
            successCount++;
          } else {
            failCount++;
            if (!failMsg) failMsg = res.data?.msg || '';
          }
        } catch (e: any) {
          failCount++;
          if (!failMsg) failMsg = e?.response?.data?.msg || e?.response?.data?.message || e?.message || '';
        }
      }
      
      if (successCount > 0) {
        Taro.showToast({ 
          title: `成功上机 ${successCount} 台${failCount > 0 ? `，失败 ${failCount} 台` : ''}`, 
          icon: 'none' 
        });
        setBatchAssignDialogOpen(false);
        setBatchMode(false);
        setSelectedMachineIds(new Set());
        fetchMachines();
      } else {
        // 全部失败时展示具体原因（如未打卡）
        Taro.showToast({ 
          title: failMsg || '上机失败', 
          icon: 'none',
          duration: 2500
        });
      }
    } catch (error) {
      console.error('批量上机失败:', error);
      Taro.showToast({ title: '上机失败', icon: 'error' });
    } finally {
      setAssigning(false);
    }
  };

  // 切换机器选择状态
  const toggleMachineSelection = (machineId: number) => {
    const newSelected = new Set(selectedMachineIds);
    if (newSelected.has(machineId)) {
      newSelected.delete(machineId);
    } else {
      newSelected.add(machineId);
    }
    setSelectedMachineIds(newSelected);
  };

  // 全选/取消全选空闲机器
  const toggleSelectAllIdle = () => {
    const idleMachineIds = machines.filter(m => !m.isRunning).map(m => m.id);
    if (selectedMachineIds.size === idleMachineIds.length) {
      setSelectedMachineIds(new Set());
    } else {
      setSelectedMachineIds(new Set(idleMachineIds));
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

  const getStatusBadge = (machine: Machine) => {
    if (machine.isRunning) {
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
      <View className="flex min-h-screen items-center justify-center bg-background">
        <Text className="text-gray-500">加载中...</Text>
      </View>
    );
  }

  return (
    <View className="min-h-screen bg-background p-4 pb-20">
      {/* 头部 */}
      <View className="flex items-center justify-between mb-4">
        <View className="flex items-center">
          <Power size={20} color="#1890ff" className="mr-2" />
          <Text className="text-lg font-semibold">机台状态管理</Text>
        </View>
        <View className="flex gap-2">
          <Button 
            size="sm" 
            variant={batchMode ? "default" : "outline"}
            onClick={() => {
              setBatchMode(!batchMode);
              setSelectedMachineIds(new Set());
            }}
          >
            <Text>{batchMode ? '取消批量' : '批量上机'}</Text>
          </Button>
          <Button size="sm" variant="outline" onClick={fetchMachines}>
            <RefreshCw size={16} color="#6B7280" className="mr-1" />
            <Text>刷新</Text>
          </Button>
        </View>
      </View>

      {/* 批量模式操作栏 */}
      {batchMode && (
        <View className="bg-blue-50 rounded-lg p-3 mb-4 border border-blue-200">
          <View className="flex items-center justify-between">
            <View className="flex items-center gap-3">
              <Button size="sm" variant="outline" onClick={toggleSelectAllIdle}>
                <Text>全选空闲</Text>
              </Button>
              <Text className="text-sm text-gray-600">
                已选 <Text className="text-blue-600 font-semibold">{selectedMachineIds.size}</Text> 台
              </Text>
            </View>
            <Button 
              size="sm" 
              disabled={selectedMachineIds.size === 0}
              onClick={handleBatchAssignClick}
            >
              <UserPlus size={14} color="#fff" className="mr-1" />
              <Text>分配操作员</Text>
            </Button>
          </View>
        </View>
      )}

      {/* 统计信息 */}
      <View className="flex gap-4 mb-4">
        <View className="flex items-center">
          <Badge className="bg-green-500 text-white mr-1">运行中</Badge>
          <Text className="text-sm">{machines.filter(m => m.isRunning).length}台</Text>
        </View>
        <View className="flex items-center">
          <Badge className="bg-gray-400 text-white mr-1">空闲</Badge>
          <Text className="text-sm">{machines.filter(m => !m.isRunning).length}台</Text>
        </View>
      </View>

      {/* 机器列表 */}
      <View className="space-y-3">
        {machines.map(machine => (
          <View 
            key={machine.id}
            className={`bg-white rounded-lg p-4 shadow-sm border ${
              batchMode && selectedMachineIds.has(machine.id) 
                ? 'border-blue-500 ring-2 ring-blue-200' 
                : 'border-gray-100'
            }`}
            onClick={() => batchMode && !machine.isRunning && toggleMachineSelection(machine.id)}
          >
            <View className="flex items-center justify-between">
              {/* 批量模式选择框 */}
              {batchMode && !machine.isRunning && (
                <View
                  className={`w-6 h-6 rounded border-2 flex items-center justify-center mr-3 ${
                    selectedMachineIds.has(machine.id)
                      ? 'bg-blue-500 border-blue-500'
                      : 'border-gray-300'
                  }`}
                >
                  {selectedMachineIds.has(machine.id) && (
                    <Check size={14} color="#fff" />
                  )}
                </View>
              )}
              {/* 左侧：机器信息 */}
              <View className="flex-1">
                <View className="flex items-center mb-2">
                  <Text className="text-base font-semibold mr-2">{machine.machine_no}</Text>
                  {getStatusBadge(machine)}
                </View>
                <Text className="text-sm text-gray-500">{machine.name || 'CNC加工中心'}</Text>
                
                {/* 操作员信息 */}
                {machine.currentOperator && (
                  <View className="mt-2 pt-2 border-t border-gray-100">
                    <Text className="text-xs text-gray-500">
                      操作员: {machine.currentOperator.employeeNo} {machine.currentOperator.employeeName}
                    </Text>
                    <Text className="text-xs text-gray-500">
                      上机时间: {formatTime(machine.currentOperator.startTime)}
                    </Text>
                  </View>
                )}
              </View>

              {/* 右侧：操作按钮 */}
              <View className="flex gap-2">
                {/* 空闲状态显示上机按钮 */}
                {!machine.isRunning && (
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
                  当前状态: {selectedMachine.isRunning ? '运行中' : '空闲'}
                </Text>
                {selectedMachine.currentOperator && (
                  <Text className="block text-sm text-red-600 mt-1">
                    操作员: {selectedMachine.currentOperator.employeeName}
                  </Text>
                )}
              </View>
              
              <Text className="block text-sm text-gray-600 mb-2">
                重置后将执行以下操作：
              </Text>
              <View className="text-sm text-gray-500 space-y-1">
                <Text className="block">• 结束当前所有操作记录</Text>
                <Text className="block">• 机台状态设为空闲</Text>
                {selectedMachine.isRunning && (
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

      {/* 批量上机弹窗 */}
      {batchAssignDialogOpen && (
        <Dialog open={batchAssignDialogOpen} onOpenChange={setBatchAssignDialogOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center">
                <UserPlus size={20} color="#3b82f6" className="mr-2" />
                <Text>批量上机 - 已选 {selectedMachineIds.size} 台</Text>
              </DialogTitle>
            </DialogHeader>
            
            <View className="py-4">
              <Text className="block text-sm text-gray-600 mb-3">
                选择操作员（将分配到所有选中的机器）：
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
                      className={`p-3 rounded-lg border-2 cursor-pointer ${
                        selectedEmployeeId === emp.id
                          ? 'border-blue-500 bg-blue-50'
                          : 'border-gray-200'
                      }`}
                      onClick={() => setSelectedEmployeeId(emp.id)}
                    >
                      <Text className="text-sm font-medium">{emp.name}</Text>
                      <Text className="text-xs text-gray-500 ml-2">{emp.employee_no}</Text>
                    </View>
                  ))
                )}
              </View>
            </View>

            <DialogFooter>
              <Button variant="outline" onClick={() => setBatchAssignDialogOpen(false)}>
                <Text>取消</Text>
              </Button>
              <Button 
                onClick={handleConfirmBatchAssign}
                disabled={assigning || !selectedEmployeeId}
              >
                <Text>{assigning ? '上机中...' : `确认上机 ${selectedMachineIds.size} 台`}</Text>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </View>
  );
}

function MachineManagementWithBoundary() {
  return (
    <PageErrorBoundary fallbackTitle="机台管理页面渲染出错">
      <MachineManagement />
    </PageErrorBoundary>
  )
}

export default MachineManagementWithBoundary;