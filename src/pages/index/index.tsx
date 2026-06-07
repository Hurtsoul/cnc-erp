import { useState, useEffect } from 'react'
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { QrCode, Clock, LogOut, User, Plus } from 'lucide-react-taro'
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

interface AttendanceRecord {
  id: number
  employee_id: number
  date: string
  clock_in_time: string
  clock_out_time: string | null
  note: string | null
  employees: {
    id: number
    name: string
    employee_no: string
    position: string
  }
}

interface TodayData {
  records: AttendanceRecord[]
  machines: EmployeeMachine[]
  hasActiveRecord: boolean
}

export default function Index() {
  const [employee, setEmployee] = useState<Employee | null>(null)
  const [todayData, setTodayData] = useState<TodayData | null>(null)
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)

  const today = new Date().toISOString().split('T')[0]
  const router = useRouter()

  // 解析 scene 参数
  const parseSceneParams = (scene: string): Record<string, string> => {
    const params: Record<string, string> = {}
    if (!scene) return params
    
    try {
      // scene 可能是 base64 编码的，需要解码
      const decoded = decodeURIComponent(atob(scene))
      const searchParams = new URLSearchParams(decoded)
      searchParams.forEach((value, key) => {
        params[key] = value
      })
    } catch {
      // 如果解码失败，直接解析
      const searchParams = new URLSearchParams(scene)
      searchParams.forEach((value, key) => {
        params[key] = value
      })
    }
    return params
  }

  // 检查登录状态
  useEffect(() => {
    const emp = Taro.getStorageSync('userInfo')
    if (!emp) {
      Taro.redirectTo({ url: '/pages/login/index' })
    } else {
      setEmployee(emp)
      fetchTodayData(emp.id)
      
      // 处理小程序码扫码进入的场景
      handleSceneParams(emp)
    }
  }, [])

  // 处理小程序码扫码进入的场景参数
  const handleSceneParams = async (emp: Employee) => {
    // 获取参数 - 支持多种方式
    const instance = Taro.getCurrentInstance()
    const routerParams = instance.router?.params || router.params || {}
    
    // 方式1: 直接 URL 参数（从小程序内扫码跳转）
    let machineId = routerParams.machine_id ? parseInt(routerParams.machine_id as string) : null
    
    // 方式2: scene 参数（从外部扫描小程序码进入）
    const scene = routerParams.scene
    if (!machineId && scene) {
      console.log('收到场景值:', scene)
      const params = parseSceneParams(scene as string)
      console.log('解析后的参数:', params)
      if (params.machine_id) {
        machineId = parseInt(params.machine_id)
      }
    }
    
    // 如果有有效的 machine_id，自动执行上机操作
    if (machineId && !Number.isNaN(machineId) && machineId > 0) {
      // 查询机器信息用于显示
      try {
        const machineRes = await Network.request({
          url: `/api/machines/${machineId}`
        })
        const machineName = machineRes.data?.data?.name || `机台${machineId}`
        const machineNo = machineRes.data?.data?.machine_no || `ID:${machineId}`
        
        Taro.showModal({
          title: '扫码上下机',
          content: `检测到扫码请求\n机台: ${machineNo} ${machineName}\n\n${emp.name}，确认操作？`,
          success: (res) => {
            if (res.confirm) {
              autoAddMachine(emp.id, machineId as number)
            }
          }
        })
      } catch (error) {
        // 如果查询失败，仍然显示确认框
        Taro.showModal({
          title: '扫码上下机',
          content: `检测到扫码请求，是否立即操作机台？`,
          success: (res) => {
            if (res.confirm) {
              autoAddMachine(emp.id, machineId as number)
            }
          }
        })
      }
    }
  }

  // 自动添加机器（扫码上机）
  const autoAddMachine = async (employeeId: number, machineId: number) => {
    try {
      const res = await Network.request({
        url: '/api/attendance/add-machine',
        method: 'POST',
        data: {
          employee_id: employeeId,
          machine_id: machineId,
          date: today
        }
      })
      
      console.log('自动上机结果:', res.data)
      
      if (res.data.code === 200) {
        const result = res.data.data
        const isClockOut = result.action === 'clock_out' || res.data.action === 'clock_out'
        Taro.showToast({ title: `${isClockOut ? '已下机' : '已上机'} ${result.machine_no || ''}`, icon: 'success' })
        fetchTodayData(employeeId)
      } else if (res.data.code === 400 && res.data.data?.current_operator) {
        // 机器被其他人占用
        Taro.showModal({
          title: '机器仍在运行中',
          content: `机台: ${res.data.data.machine_no} ${res.data.data.machine_name}\n当前操作员: ${res.data.data.current_operator}\n\n请等待其下机后再操作`,
          showCancel: false,
          confirmText: '知道了'
        })
      } else {
        Taro.showToast({ title: res.data.msg || '操作失败', icon: 'none' })
      }
    } catch (error) {
      console.error('自动上机失败:', error)
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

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

  // 下班打卡（针对最新的未下班记录）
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

  // 从二维码内容中解析machine_id
  const parseMachineIdFromQrCode = (content: string): number | null => {
    console.log('解析二维码内容:', content)
    
    // 1. 尝试匹配原有格式: cnc://clock-in?machine_id=1
    const cncMatch = content.match(/cnc:\/\/clock-in\?machine_id=(\d+)/)
    if (cncMatch) {
      return parseInt(cncMatch[1])
    }
    
    // 2. 尝试匹配微信小程序码的scene参数格式
    // 格式可能是: machine_id=1 或 m=1 或包含在路径中
    
    // 解码URL编码的内容
    let decodedContent = content
    try {
      decodedContent = decodeURIComponent(content)
    } catch (e) {
      // 解码失败，使用原始内容
    }
    console.log('解码后内容:', decodedContent)
    
    // 3. 尝试从scene参数中提取: s=machine_id=1 或 scene=machine_id=1
    const sceneMatch = decodedContent.match(/(?:s|scene)=(?:machine_id%3D|machine_id=)?(\d+)/i)
    if (sceneMatch) {
      return parseInt(sceneMatch[1])
    }
    
    // 4. 尝试直接匹配 machine_id=1 格式
    const directMatch = decodedContent.match(/machine_id=(\d+)/)
    if (directMatch) {
      return parseInt(directMatch[1])
    }
    
    // 5. 尝试匹配 m=1 格式（简写）
    const shortMatch = decodedContent.match(/m=(\d+)/)
    if (shortMatch) {
      return parseInt(shortMatch[1])
    }
    
    // 6. 尝试从小程序路径中提取: pages/index/index?machine_id=1
    const pathMatch = decodedContent.match(/machine_id=(\d+)/)
    if (pathMatch) {
      return parseInt(pathMatch[1])
    }
    
    // 7. 尝试匹配纯数字（假设二维码内容直接是机器ID）
    const numberMatch = decodedContent.match(/^(\d+)$/)
    if (numberMatch) {
      const id = parseInt(numberMatch[1])
      // 验证ID是否在合理范围内（机器ID通常是3-42，对应CNC-01到CNC-40）
      if (id >= 3 && id <= 42) {
        return id
      }
    }
    
    return null
  }

  // 扫码添加机器（或下机）
  const handleScanQrCode = async () => {
    if (!employee) return
    setScanning(true)
    try {
      const result = await Taro.scanCode({})
      console.log('扫码结果:', result)
      
      // 解析二维码内容，提取machine_id
      const content = result.result
      const machineId = parseMachineIdFromQrCode(content)
      
      if (machineId) {
        console.log('解析到机器ID:', machineId)
        const res = await Network.request({
          url: '/api/attendance/add-machine',
          method: 'POST',
          data: {
            employee_id: employee.id,
            machine_id: machineId,
            date: today
          }
        })
        console.log('扫码操作结果:', res.data)
        if (res.data.code === 200) {
          // 根据 action 判断是上机还是下机
          const scanData = res.data.data || {}
          const isClockOut = scanData.action === 'clock_out' || res.data.action === 'clock_out'
          Taro.showToast({ 
            title: scanData.machine_no ? `${isClockOut ? '已下机' : '已上机'} ${scanData.machine_no}` : (isClockOut ? '下机成功' : '上机成功'), 
            icon: 'success' 
          })
          fetchTodayData(employee.id)
        } else if (res.data.code === 400 && res.data.data?.current_operator) {
          // 机器被其他人占用
          Taro.showModal({
            title: '机器仍在运行中',
            content: `机台: ${res.data.data.machine_no} ${res.data.data.machine_name}\n当前操作员: ${res.data.data.current_operator}\n\n请等待其下机后再操作`,
            showCancel: false,
            confirmText: '知道了'
          })
        } else {
          Taro.showToast({ title: res.data.msg || '操作失败', icon: 'none' })
        }
      } else {
        // 解析失败，显示详细调试信息
        console.log('解析失败，原始内容:', content)
        // 尝试解码显示
        let displayContent = content
        try {
          displayContent = decodeURIComponent(content)
        } catch (e) {}
        
        Taro.showModal({
          title: '无法识别二维码',
          content: `原始: ${content}\n解码: ${displayContent}\n\n请截图反馈给管理员`,
          showCancel: false
        })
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

  // 判断当前状态
  const hasActiveRecord = todayData?.hasActiveRecord || false
  const records = todayData?.records || []
  const activeMachines = todayData?.machines?.filter(m => m.status === 'active') || []

  return (
    <View className="flex flex-col h-full bg-gray-50">
      {/* 顶部Logo和员工信息 */}
      <Card className="mx-4 mt-4 mb-2">
        <CardContent className="p-4">
          {/* 公司Logo */}
          <View className="flex items-center justify-center mb-3">
            <Image 
              src="https://code.coze.cn/api/sandbox/coze_coding/file/proxy?expire_time=-1&file_path=assets%2Flogohumcolor.png&nonce=08ff2509-8bf0-419c-bab3-7e546f3da335&project_id=7640453239866982454&sign=3fee1db69844434785875b0f40ebbdb0a5323e4c1b2f899edebfa4b43a06292f" 
              className="h-20 w-auto"
              mode="heightFix"
            />
          </View>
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
            <Badge variant={records.length > 0 ? 'default' : 'secondary'}>
              {hasActiveRecord ? '工作中' : (records.length > 0 ? '已下班' : '未打卡')}
            </Badge>
          </View>
        </CardContent>
      </Card>

      <ScrollView className="flex-1 px-4" scrollY>
        {/* 最新打卡记录 */}
        <Card className="mb-4">
          <CardHeader className="pb-2">
            <View className="flex items-center justify-between">
              <CardTitle className="text-base">当前打卡状态</CardTitle>
              {records.length > 1 && (
                <Text className="text-xs text-gray-400">今日共 {records.length} 次</Text>
              )}
            </View>
          </CardHeader>
          <CardContent>
            {records.length === 0 ? (
              <View className="text-center py-6">
                <Text className="text-gray-400">今日暂无打卡记录</Text>
              </View>
            ) : (
              <View className="bg-gray-50 rounded-lg p-3">
                <View className="flex items-center justify-between mb-2">
                  <Text className="text-sm text-gray-500">最新记录</Text>
                  <Badge variant={records[0].clock_out_time ? 'secondary' : 'default'} className="text-xs">
                    {records[0].clock_out_time ? '已完成' : '进行中'}
                  </Badge>
                </View>
                <View className="flex justify-around">
                  <View className="text-center">
                    <View className="flex items-center justify-center mb-1">
                      <Clock size={14} className="mr-1" color="#10B981" />
                      <Text className="text-xs text-gray-500">上班</Text>
                    </View>
                    <Text className="block text-base font-bold text-green-600">
                      {formatTime(records[0].clock_in_time)}
                    </Text>
                  </View>
                  <View className="w-px bg-gray-200" />
                  <View className="text-center">
                    <View className="flex items-center justify-center mb-1">
                      <Clock size={14} className="mr-1" color="#EF4444" />
                      <Text className="text-xs text-gray-500">下班</Text>
                    </View>
                    <Text className="block text-base font-bold text-red-600">
                      {formatTime(records[0].clock_out_time)}
                    </Text>
                  </View>
                </View>
              </View>
            )}
          </CardContent>
        </Card>

        {/* 打卡按钮 */}
        {!hasActiveRecord ? (
          // 没有进行中的记录，可以上班打卡
          <Button
            className="w-full mb-4 h-32 text-3xl"
            onClick={handleClockIn}
            disabled={loading}
          >
            <Plus className="mr-2" size={48} color="white" />
            上班打卡
          </Button>
        ) : (
          // 有进行中的记录，显示扫码和下班按钮（分两行）
          <View className="flex flex-col gap-4 mb-4">
            <Button
              className="w-full h-32 text-3xl"
              variant="outline"
              onClick={handleScanQrCode}
              disabled={scanning}
            >
              <QrCode className="mr-3" size={48} color="#1E40AF" />
              扫码上下机
            </Button>
            <Button
              className="w-full h-32 text-3xl bg-red-500 hover:bg-red-600"
              onClick={handleClockOut}
              disabled={loading}
            >
              <LogOut className="mr-3" size={48} color="white" />
              下班打卡
            </Button>
          </View>
        )}

        {/* 当前操作的机器 */}
        {hasActiveRecord && (
          <Card className="mb-4">
            <CardHeader className="pb-2">
              <View className="flex items-center justify-between">
                <CardTitle className="text-base">
                  正在操作的机器 ({activeMachines.length})
                </CardTitle>
              </View>
            </CardHeader>
            <CardContent>
              {activeMachines.length === 0 ? (
                <View className="text-center py-6">
                  <Text className="text-gray-400">暂未关联机器</Text>
                  <Text className="block text-sm text-gray-400 mt-1">扫码或选择常用机台</Text>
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
                        className="bg-red-500 hover:bg-red-600"
                        onClick={() => handleRemoveMachine(em.id, em.machines.machine_no)}
                      >
                        <Text className="text-white text-sm">结束</Text>
                      </Button>
                    </View>
                  ))}
                </View>
              )}
            </CardContent>
          </Card>
        )}

        {/* 提示信息 */}
        <View className="bg-blue-50 rounded-lg p-3 mb-4">
          <Text className="block text-sm text-blue-600">
            提示：下班打卡时会自动结束所有机器操作
          </Text>
          <Text className="block text-sm text-blue-600 mt-1">
            支持多次上下班打卡，每次打卡都会生成新记录
          </Text>
        </View>
      </ScrollView>
    </View>
  )
}
