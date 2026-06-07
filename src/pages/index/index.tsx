import { useState, useEffect } from 'react'
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Clock, LogOut, User, Plus, ScanLine } from 'lucide-react-taro'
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

  // 使用本地时间格式，避免UTC时区偏差
  const getTodayDate = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  const today = getTodayDate()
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
        const machineData = machineRes.data?.data
        const machineName = machineData?.name || `机台${machineId}`
        const machineNo = machineData?.machine_no || `ID:${machineId}`
        // 使用真实数据库ID（简化ID查询返回的是真实ID）
        const realMachineId = machineData?.id || machineId
        
        Taro.showModal({
          title: '扫码上下机',
          content: `检测到扫码请求\n机台: ${machineNo} ${machineName}\n\n${emp.name}，确认操作？`,
          success: (res) => {
            if (res.confirm) {
              autoAddMachine(emp.id, realMachineId as number)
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
        const autoClockIn = res.data.auto_clock_in
        
        // 显示操作结果，包含自动上班打卡信息
        Taro.showToast({ 
          title: res.data.msg || `${isClockOut ? '已下机' : '已上机'} ${result.machine_no || ''}`, 
          icon: 'success',
          duration: 2000
        })
        
        // 如果自动上班打卡，额外提示
        if (autoClockIn) {
          setTimeout(() => {
            Taro.showToast({ title: '已自动上班打卡', icon: 'success' })
          }, 2100)
        }
        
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

  // 扫码上下机（小程序内扫码）
  const handleScanCode = async () => {
    if (!employee) return
    
    // 检测是否在小程序环境
    const env = Taro.getEnv()
    const isMiniApp = env === Taro.ENV_TYPE.WEAPP || env === Taro.ENV_TYPE.TT
    if (!isMiniApp) {
      Taro.showToast({ title: '扫码功能仅在小程序中可用', icon: 'none' })
      return
    }
    
    try {
      const res = await Taro.scanCode({
        onlyFromCamera: false,
        scanType: ['qrCode']
      })
      
      console.log('扫码结果:', res)
      console.log('二维码原始内容:', res.result)
      
      // 解析二维码内容
      const qrContent = res.result
      let machineId: number | null = null
      
      // 支持多种格式：
      // 1. 自定义协议格式: cnc://clock-in?machine_id=3
      // 2. URL参数格式: machine_id=3 或 https://xxx?machine_id=3
      // 3. URL编码格式: machine_id%3D3（%3D是=的编码）
      // 4. 纯数字格式: 3
      
      // 先尝试URL解码（处理微信小程序码的编码格式）
      let decodedContent = qrContent
      try {
        // 如果包含%编码，尝试解码
        if (qrContent.includes('%')) {
          decodedContent = decodeURIComponent(qrContent)
          console.log('URL解码后:', decodedContent)
        }
      } catch (e) {
        console.log('URL解码失败，使用原始内容')
      }
      
      // 格式1: 自定义协议 cnc://clock-in?machine_id=xxx
      if (decodedContent.includes('cnc://clock-in') || decodedContent.includes('cnc://')) {
        const match = decodedContent.match(/machine_id=(\d+)/)
        if (match) {
          machineId = parseInt(match[1])
          console.log('从自定义协议提取machineId:', machineId)
        }
      }
      
      // 格式2: URL参数格式 machine_id=xxx
      if (!machineId && decodedContent.includes('machine_id=')) {
        const match = decodedContent.match(/machine_id=(\d+)/)
        if (match) {
          machineId = parseInt(match[1])
          console.log('从URL参数提取machineId:', machineId)
        }
      }
      
      // 格式3: 微信小程序码可能返回的格式（包含scene参数）
      if (!machineId && qrContent.includes('scene')) {
        // 尝试从scene中提取
        const sceneMatch = qrContent.match(/scene[=:]([^&]+)/)
        if (sceneMatch) {
          let sceneValue = sceneMatch[1]
          // scene可能是base64编码
          try {
            sceneValue = decodeURIComponent(atob(sceneValue))
            console.log('scene解码后:', sceneValue)
          } catch (e) {
            // 不是base64，直接使用
          }
          const machineMatch = sceneValue.match(/machine_id=(\d+)/)
          if (machineMatch) {
            machineId = parseInt(machineMatch[1])
            console.log('从scene参数提取machineId:', machineId)
          }
        }
      }
      
      // 格式4: 纯数字格式
      if (!machineId && /^\d+$/.test(decodedContent.trim())) {
        machineId = parseInt(decodedContent.trim())
        console.log('纯数字格式machineId:', machineId)
      }
      
      // 格式5: 微信小程序路径格式 /pages/index/index?machine_id=xxx
      if (!machineId && decodedContent.includes('/pages/')) {
        const match = decodedContent.match(/machine_id=(\d+)/)
        if (match) {
          machineId = parseInt(match[1])
          console.log('从小程序路径提取machineId:', machineId)
        }
      }
      
      if (machineId && !Number.isNaN(machineId) && machineId > 0) {
        // 查询机器信息
        try {
          const machineRes = await Network.request({
            url: `/api/machines/${machineId}`
          })
          console.log('机器信息响应:', machineRes.data)
          const machineData = machineRes.data?.data
          const machineName = machineData?.name || `机台${machineId}`
          const machineNo = machineData?.machine_no || `ID:${machineId}`
          const realMachineId = machineData?.id || machineId
          
          Taro.showModal({
            title: '扫码上下机',
            content: `机台: ${machineNo} ${machineName}\n\n${employee.name}，确认操作？`,
            success: (modalRes) => {
              if (modalRes.confirm) {
                autoAddMachine(employee.id, realMachineId as number)
              }
            }
          })
        } catch (error) {
          console.error('查询机器失败:', error)
          Taro.showModal({
            title: '扫码上下机',
            content: `检测到机台ID: ${machineId}\n确认操作？`,
            success: (modalRes) => {
              if (modalRes.confirm) {
                autoAddMachine(employee.id, machineId as number)
              }
            }
          })
        }
      } else {
        console.error('无法识别的二维码内容:', qrContent)
        Taro.showModal({
          title: '无法识别',
          content: `二维码内容: ${qrContent.substring(0, 50)}...\n\n请扫描正确的机台二维码`,
          showCancel: false
        })
      }
    } catch (error) {
      console.error('扫码失败:', error)
      Taro.showToast({ title: '扫码失败', icon: 'none' })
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

        {/* 扫码上下机按钮 */}
        <Button
          className="w-full mb-4 h-32 text-3xl bg-orange-500 hover:bg-orange-600"
          onClick={handleScanCode}
        >
          <ScanLine className="mr-2" size={48} color="white" />
          扫码上下机
        </Button>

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
          // 有进行中的记录，显示下班按钮
          <Button
            className="w-full mb-4 h-32 text-3xl bg-red-500 hover:bg-red-600"
            onClick={handleClockOut}
            disabled={loading}
          >
            <LogOut className="mr-3" size={48} color="white" />
            下班打卡
          </Button>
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
          <Text className="block text-sm text-blue-600 font-medium mb-1">
            扫码上下机：扫描机台二维码即可快速上机/下机
          </Text>
          <Text className="block text-sm text-blue-600">
            下班打卡时会自动结束所有机器操作
          </Text>
          <Text className="block text-sm text-blue-600 mt-1">
            支持多次上下班打卡，每次打卡都会生成新记录
          </Text>
        </View>
      </ScrollView>
    </View>
  )
}
