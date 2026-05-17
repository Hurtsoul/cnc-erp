import { useState, useEffect } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { QrCode, Clock, LogOut, Minus, User } from 'lucide-react-taro'
import { Network } from '@/network'

interface Employee {
  id: number
  name: string
  employee_no: string
  position: string
}

interface Machine {
  id: number
  name: string
  machine_no: string
  status: string
}

interface EmployeeMachine {
  id: number
  machine_id: number
  start_time: string
  status: string
  machines: Machine
}

interface TodayData {
  record: {
    id: number
    clock_in_time: string
    clock_out_time: string | null
    date: string
  } | null
  machines: EmployeeMachine[]
}

export default function Index() {
  const [employee, setEmployee] = useState<Employee | null>(null)
  const [todayData, setTodayData] = useState<TodayData | null>(null)
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)

  const today = new Date().toISOString().split('T')[0]

  // 检查登录状态
  useEffect(() => {
    const emp = Taro.getStorageSync('currentEmployee')
    if (!emp) {
      Taro.redirectTo({ url: '/pages/login/index' })
    } else {
      setEmployee(emp)
      fetchTodayData(emp.id)
    }
  }, [])

  // 获取今日打卡数据
  const fetchTodayData = async (employeeId: number) => {
    try {
      const res = await Network.request({
        url: `/api/attendance/today?employee_id=${employeeId}&date=${today}`
      })
      console.log('今日打卡数据:', res.data)
      setTodayData(res.data.data)
    } catch (error) {
      console.error('获取打卡数据失败:', error)
    }
  }

  // 上班打卡
  const handleClockIn = async () => {
    if (!employee) return
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/attendance/clock-in',
        method: 'POST',
        data: {
          employee_id: employee.id,
          date: today
        }
      })
      console.log('上班打卡结果:', res.data)
      if (res.data.code === 200) {
        Taro.showToast({ title: '上班打卡成功', icon: 'success' })
        fetchTodayData(employee.id)
      } else {
        Taro.showToast({ title: res.data.msg || '打卡失败', icon: 'none' })
      }
    } catch (error) {
      console.error('上班打卡失败:', error)
      Taro.showToast({ title: '打卡失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 下班打卡
  const handleClockOut = async () => {
    if (!employee) return
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/attendance/clock-out',
        method: 'POST',
        data: {
          employee_id: employee.id,
          date: today
        }
      })
      console.log('下班打卡结果:', res.data)
      if (res.data.code === 200) {
        Taro.showToast({ title: '下班打卡成功', icon: 'success' })
        fetchTodayData(employee.id)
      } else {
        Taro.showToast({ title: res.data.msg || '打卡失败', icon: 'none' })
      }
    } catch (error) {
      console.error('下班打卡失败:', error)
      Taro.showToast({ title: '打卡失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // 扫码添加机器
  const handleScanQrCode = async () => {
    if (!employee) return
    setScanning(true)
    try {
      const result = await Taro.scanCode({})
      console.log('扫码结果:', result)
      
      // 解析二维码内容
      const content = result.result
      const match = content.match(/cnc:\/\/clock-in\?machine_id=(\d+)/)
      
      if (match) {
        const machineId = parseInt(match[1])
        const res = await Network.request({
          url: '/api/attendance/add-machine',
          method: 'POST',
          data: {
            employee_id: employee.id,
            machine_id: machineId,
            date: today
          }
        })
        console.log('添加机器结果:', res.data)
        if (res.data.code === 200) {
          Taro.showToast({ title: res.data.msg || '添加成功', icon: 'success' })
          fetchTodayData(employee.id)
        } else {
          Taro.showToast({ title: res.data.msg || '添加失败', icon: 'none' })
        }
      } else {
        Taro.showToast({ title: '无效的二维码', icon: 'none' })
      }
    } catch (error) {
      console.error('扫码失败:', error)
    } finally {
      setScanning(false)
    }
  }

  // 结束操作机器
  const handleRemoveMachine = async (recordId: number, machineName: string) => {
    try {
      const res = await Network.request({
        url: '/api/attendance/remove-machine',
        method: 'POST',
        data: { record_id: recordId }
      })
      console.log('结束操作结果:', res.data)
      if (res.data.code === 200) {
        Taro.showToast({ title: `已结束 ${machineName}`, icon: 'success' })
        if (employee) {
          fetchTodayData(employee.id)
        }
      } else {
        Taro.showToast({ title: res.data.msg || '操作失败', icon: 'none' })
      }
    } catch (error) {
      console.error('结束操作失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  // 格式化时间
  const formatTime = (timeStr: string | null | undefined) => {
    if (!timeStr) return '--:--'
    const date = new Date(timeStr)
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }

  // 判断是否已打卡
  const hasClockedIn = todayData?.record?.clock_in_time
  const hasClockedOut = todayData?.record?.clock_out_time

  // 当前正在操作的机器数量
  const activeMachines = todayData?.machines?.filter(m => m.status === 'active') || []

  return (
    <View className="flex flex-col h-full bg-gray-50">
      {/* 顶部员工信息 */}
      <Card className="mx-4 mt-4 mb-2">
        <CardContent className="p-4">
          <View className="flex items-center justify-between">
            <View className="flex items-center">
              <View className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mr-3">
                <User size={24} color="#1E40AF" />
              </View>
              <View>
                <Text className="block text-lg font-semibold">{employee?.name}</Text>
                <Text className="block text-sm text-gray-500">{employee?.employee_no} · {employee?.position}</Text>
              </View>
            </View>
            <Badge variant={hasClockedIn ? 'default' : 'secondary'}>
              {hasClockedIn ? (hasClockedOut ? '已下班' : '工作中') : '未打卡'}
            </Badge>
          </View>
        </CardContent>
      </Card>

      <ScrollView className="flex-1 px-4" scrollY>
        {/* 打卡时间卡片 */}
        <Card className="mb-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">今日打卡</CardTitle>
          </CardHeader>
          <CardContent>
            <View className="flex justify-around">
              <View className="text-center">
                <View className="flex items-center justify-center mb-1">
                  <Clock size={16} className="mr-1" color="#10B981" />
                  <Text className="text-sm text-gray-500">上班</Text>
                </View>
                <Text className="block text-xl font-bold text-green-600">
                  {formatTime(todayData?.record?.clock_in_time)}
                </Text>
              </View>
              <View className="w-px bg-gray-200" />
              <View className="text-center">
                <View className="flex items-center justify-center mb-1">
                  <Clock size={16} className="mr-1" color="#EF4444" />
                  <Text className="text-sm text-gray-500">下班</Text>
                </View>
                <Text className="block text-xl font-bold text-red-600">
                  {formatTime(todayData?.record?.clock_out_time)}
                </Text>
              </View>
            </View>
          </CardContent>
        </Card>

        {/* 打卡按钮 */}
        {!hasClockedIn ? (
          <Button
            className="w-full mb-4 h-14 text-lg"
            onClick={handleClockIn}
            disabled={loading}
          >
            <LogOut className="mr-2" size={20} color="white" />
            上班打卡
          </Button>
        ) : !hasClockedOut ? (
          <View className="flex gap-3 mb-4">
            <Button
              className="flex-1 h-14 text-lg"
              variant="outline"
              onClick={handleScanQrCode}
              disabled={scanning}
            >
              <QrCode className="mr-2" size={20} color="#1E40AF" />
              扫码添加机器
            </Button>
            <Button
              className="flex-1 h-14 text-lg bg-red-500 hover:bg-red-600"
              onClick={handleClockOut}
              disabled={loading}
            >
              <LogOut className="mr-2" size={20} color="white" />
              下班打卡
            </Button>
          </View>
        ) : (
          <View className="bg-gray-100 rounded-lg p-4 mb-4 text-center">
            <Text className="text-gray-500">今日打卡已完成</Text>
          </View>
        )}

        {/* 当前操作的机器 */}
        {hasClockedIn && !hasClockedOut && (
          <Card className="mb-4">
            <CardHeader className="pb-2">
              <View className="flex items-center justify-between">
                <CardTitle className="text-base">
                  正在操作的机器 ({activeMachines.length})
                </CardTitle>
                <Text className="text-sm text-gray-500">点击结束操作</Text>
              </View>
            </CardHeader>
            <CardContent>
              {activeMachines.length === 0 ? (
                <View className="text-center py-6">
                  <Text className="text-gray-400">暂未关联机器</Text>
                  <Text className="block text-sm text-gray-400 mt-1">扫码添加机台</Text>
                </View>
              ) : (
                <View className="space-y-2">
                  {activeMachines.map((em) => (
                    <View
                      key={em.id}
                      className="flex items-center justify-between bg-gray-50 rounded-lg p-3"
                    >
                      <View className="flex items-center flex-1">
                        <View className="w-2 h-2 bg-green-500 rounded-full mr-2" />
                        <View>
                          <Text className="block font-medium">
                            {em.machines.machine_no}
                          </Text>
                          <Text className="block text-sm text-gray-500">
                            {em.machines.name} · {formatTime(em.start_time)}开始
                          </Text>
                        </View>
                      </View>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-500"
                        onClick={() => handleRemoveMachine(em.id, em.machines.machine_no)}
                      >
                        <Minus size={16} color="#EF4444" />
                      </Button>
                    </View>
                  ))}
                </View>
              )}
            </CardContent>
          </Card>
        )}

        {/* 提示信息 */}
        {hasClockedIn && !hasClockedOut && activeMachines.length > 0 && (
          <View className="bg-blue-50 rounded-lg p-3 mb-4">
            <Text className="block text-sm text-blue-700">
              💡 下班打卡时会自动结束所有机器操作
            </Text>
          </View>
        )}
      </ScrollView>

      {/* 底部导航栏占位 */}
      <View className="h-14" />
    </View>
  )
}
