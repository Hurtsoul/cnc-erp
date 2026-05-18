import { useState, useEffect } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Clock, User } from 'lucide-react-taro'

interface Schedule {
  id: number
  order_id: number
  machine_id: number
  process_name: string
  start_time: string
  end_time: string
  status: string
  progress: number
  order_no?: string
  machine_name?: string
}

interface Machine {
  id: number
  name: string
  machine_no: string
  status: string
  currentOperator?: {
    employeeId: number
    employeeName: string
    employeeNo: string
    startTime: string
  } | null
  isRunning: boolean
  totalProduced?: number
}

export default function SchedulePage() {
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [machines, setMachines] = useState<Machine[]>([])
  const [selectedDate] = useState(new Date().toISOString().split('T')[0])
  const [isLoading, setIsLoading] = useState(false)
  const [reportingMachine, setReportingMachine] = useState<number | null>(null)
  const [reportQuantity, setReportQuantity] = useState('')

  useEffect(() => {
    loadData()
  }, [selectedDate])

  const handleReportProduction = async (machineId: number) => {
    if (!reportQuantity || Number(reportQuantity) <= 0) {
      Taro.showToast({ title: '请输入有效数量', icon: 'none' })
      return
    }

    const employeeInfo = Taro.getStorageSync('userInfo')
    const employeeId = employeeInfo?.id

    if (!employeeId) {
      Taro.showToast({ title: '请先登录', icon: 'none' })
      return
    }

    try {
      await Network.request({
        url: '/api/production/report',
        method: 'POST',
        data: {
          machine_id: machineId,
          employee_id: employeeId,
          quantity: Number(reportQuantity),
        },
      })

      Taro.showToast({ title: '报告成功', icon: 'success' })
      setReportingMachine(null)
      setReportQuantity('')
      loadData()
    } catch (error) {
      console.error('报告生产数量失败:', error)
      Taro.showToast({ title: '报告失败', icon: 'error' })
    }
  }

  const loadData = async () => {
    setIsLoading(true)
    try {
      // 加载设备列表（包含当前操作员工和生产数量）
      const machinesRes = await Network.request({
        url: '/api/machines/status/operators',
        method: 'GET'
      })
      
      console.log('Machines response:', machinesRes.data)
      
      if (machinesRes.data?.data) {
        setMachines(machinesRes.data.data as Machine[])
      }

      // 加载排程数据
      const schedulesRes = await Network.request({
        url: '/api/schedules',
        method: 'GET',
        data: { date: selectedDate }
      })
      
      if (schedulesRes.data?.data) {
        setSchedules(schedulesRes.data.data as Schedule[])
      }
    } catch (error) {
      console.error('加载数据失败:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const formatTime = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <Badge className="bg-green-100 text-green-700">已完成</Badge>
      case 'in_progress':
        return <Badge className="bg-blue-100 text-blue-700">进行中</Badge>
      case 'pending':
        return <Badge variant="outline">待开始</Badge>
      default:
        return <Badge variant="outline">未知</Badge>
    }
  }

  return (
    <View className="min-h-screen bg-gray-50 pb-4">
      {/* 标题栏 */}
      <View className="bg-blue-600 px-4 py-4">
        <Text className="block text-white text-xl font-bold">排程管理</Text>
        <Text className="block text-blue-100 text-sm mt-1">{selectedDate}</Text>
      </View>

      {/* 设备状态列表 */}
      <View className="p-4">
        <Text className="block text-lg font-semibold text-gray-800 mb-3">设备状态</Text>
        
        {isLoading ? (
          <View className="text-center py-8">
            <Text className="text-gray-500">加载中...</Text>
          </View>
        ) : (
          <View className="space-y-3">
            {machines.map((machine) => (
              <Card key={machine.id}>
                <CardContent className="p-4">
                  <View className="flex flex-row items-center justify-between">
                    <View className="flex-1">
                      <View className="flex flex-row items-center">
                        <Text className="font-semibold text-gray-800">{machine.machine_no}</Text>
                        <Text className="text-gray-500 text-sm ml-2">{machine.name}</Text>
                      </View>
                      
                      {/* 操作员工信息 */}
                      {machine.currentOperator ? (
                        <View className="mt-2 flex flex-row items-center">
                          <User size={14} color="#10B981" className="mr-1" />
                          <Text className="text-green-600 text-sm font-medium">
                            {machine.currentOperator.employeeName}
                          </Text>
                          <Text className="text-gray-400 text-xs ml-2">
                            {formatTime(machine.currentOperator.startTime)} 上机
                          </Text>
                        </View>
                      ) : (
                        <View className="mt-2">
                          <Text className="text-gray-400 text-sm">空闲</Text>
                        </View>
                      )}

                      {/* 生产数量 */}
                      {machine.totalProduced && machine.totalProduced > 0 && (
                        <View className="mt-2">
                          <Text className="text-orange-600 text-sm">
                            已生产: {machine.totalProduced} 件
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* 状态指示 */}
                    <View className="flex flex-col items-end">
                      {machine.isRunning ? (
                        <View className="flex flex-row items-center">
                          <View className="w-2 h-2 rounded-full bg-green-500 mr-2" />
                          <Text className="text-green-600 text-sm">运行中</Text>
                        </View>
                      ) : (
                        <View className="flex flex-row items-center">
                          <View className="w-2 h-2 rounded-full bg-gray-400 mr-2" />
                          <Text className="text-gray-500 text-sm">空闲</Text>
                        </View>
                      )}

                      {/* 报告产量按钮 */}
                      {machine.isRunning && (
                        <View className="mt-2">
                          {reportingMachine === machine.id ? (
                            <View className="flex flex-row items-center">
                              <View className="w-16 mr-2">
                                <Input
                                  type="number"
                                  placeholder="数量"
                                  value={reportQuantity}
                                  onInput={(e) => setReportQuantity(e.detail.value)}
                                />
                              </View>
                              <Button 
                                size="sm" 
                                onClick={() => handleReportProduction(machine.id)}
                              >
                                确认
                              </Button>
                            </View>
                          ) : (
                            <Button 
                              size="sm" 
                              variant="outline"
                              onClick={() => setReportingMachine(machine.id)}
                            >
                              报告产量
                            </Button>
                          )}
                        </View>
                      )}
                    </View>
                  </View>
                </CardContent>
              </Card>
            ))}
          </View>
        )}
      </View>

      {/* 今日排程 */}
      <View className="p-4">
        <Text className="block text-lg font-semibold text-gray-800 mb-3">今日排程</Text>
        
        {schedules.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center">
              <Text className="text-gray-500">暂无排程数据</Text>
            </CardContent>
          </Card>
        ) : (
          <View className="space-y-2">
            {schedules.map((schedule) => (
              <Card key={schedule.id}>
                <CardContent className="p-3">
                  <View className="flex flex-row items-center justify-between">
                    <View className="flex-1">
                      <Text className="font-medium text-gray-800">{schedule.process_name}</Text>
                      <View className="flex flex-row items-center mt-1">
                        <Clock size={12} color="#6B7280" className="mr-1" />
                        <Text className="text-gray-500 text-xs">
                          {formatTime(schedule.start_time)} - {formatTime(schedule.end_time)}
                        </Text>
                      </View>
                    </View>
                    {getStatusBadge(schedule.status)}
                  </View>
                </CardContent>
              </Card>
            ))}
          </View>
        )}
      </View>
    </View>
  )
}
