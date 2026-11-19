import { useState, useEffect } from 'react'
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro, { useRouter, usePullDownRefresh, useShareAppMessage, useDidShow } from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Clock, LogOut, User, Plus } from 'lucide-react-taro'
import { Network } from '@/network'
import { withPageBoundary } from '@/components/common/with-page-boundary'
import { trackAction } from '@/utils/analytics'
import { formatTime } from '@/utils/time'
import { getCompanyLogo, resolveAvatarUrls, clearLogoCache, DEFAULT_LOGO } from '@/utils/avatar'

interface Employee {
  id: number
  name: string
  employee_no: string
  position: string
  avatar_key?: string | null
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

interface TodayStats {
  totalWorkHours: number
  totalOutput: number
  totalSetupHours: number
  machineCount: number
  machines: string[]
}

function Index() {
  const [employee, setEmployee] = useState<Employee | null>(null)
  const [todayData, setTodayData] = useState<TodayData | null>(null)
  const [todayStats, setTodayStats] = useState<TodayStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [companyLogo, setCompanyLogo] = useState(DEFAULT_LOGO)
  const [myAvatar, setMyAvatar] = useState('')

  useShareAppMessage(() => ({
    title: 'CNC 生产管理',
    path: '/pages/index/index',
  }))

  // 使用北京时间（UTC+8）
  const getTodayDate = () => {
    const now = new Date()
    // 转换为北京时间（UTC+8）
    const utcTime = now.getTime() + now.getTimezoneOffset() * 60000
    const beijingTime = new Date(utcTime + 8 * 3600000)
    const year = beijingTime.getFullYear()
    const month = String(beijingTime.getMonth() + 1).padStart(2, '0')
    const day = String(beijingTime.getDate()).padStart(2, '0')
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

  // 检查登录状态（仅首次挂载）
  useEffect(() => {
    // 正式 PC 网页端（H5_PC_ENTRY）不展示移动端打卡首页，直接进入 Web 管理后台；
    // 预览 / 开发态保持原样，方便预览小程序界面
    if (Taro.getEnv() === Taro.ENV_TYPE.WEB && H5_PC_ENTRY) {
      Taro.redirectTo({ url: '/pages/web-dashboard/index' })
      return
    }
    const emp = Taro.getStorageSync('userInfo')
    if (!emp) {
      Taro.redirectTo({ url: '/pages/login/index' })
      return
    }
    setEmployee(emp)
    fetchTodayData(emp.id)

    // 处理小程序码扫码进入的场景
    handleSceneParams(emp)
  }, [])

  // 每次页面显示时刷新身份、头像与公司 Logo（从「我的」页更换后切回即生效）
  useDidShow(() => {
    const emp = Taro.getStorageSync('userInfo')
    if (!emp) return
    setEmployee(emp)

    // 强制重新拉取公司 Logo（管理员可能已更换）
    clearLogoCache()
    getCompanyLogo(true).then(setCompanyLogo)

    // 重新解析本人头像（avatar_key 已随上传写入本地缓存）
    if (emp.avatar_key) {
      resolveAvatarUrls([emp.avatar_key]).then((m) => {
        const url = m[emp.avatar_key as string]
        if (url) setMyAvatar(url)
      })
    } else {
      setMyAvatar('')
    }
  })

  // 下拉刷新
  usePullDownRefresh(() => {
    if (employee) {
      fetchTodayData(employee.id)
    }
    Taro.stopPullDownRefresh()
  })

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
      const params = parseSceneParams(scene as string)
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
    } catch (error: any) {
      console.error('自动上机失败:', error)
      // 显示更具体的错误信息
      const errorMsg = error?.message || error?.data?.msg || '操作失败，请稍后重试'
      Taro.showToast({ title: errorMsg, icon: 'none', duration: 3000 })
    }
  }

  // 获取今日打卡数据
  const fetchTodayData = async (employeeId: number) => {
    try {
      const res = await Network.request({
        url: `/api/attendance/today?employee_id=${employeeId}&date=${today}`
      })
      if (res?.data?.data) {
        setTodayData(res.data.data)
      } else {
        setTodayData(null)
      }
      
      // 同时获取今日统计
      fetchTodayStats(employeeId)
    } catch (error) {
      console.error('获取打卡数据失败:', error)
      setTodayData(null)
    }
  }

  // 获取今日工作统计
  const fetchTodayStats = async (employeeId: number) => {
    try {
      const res = await Network.request({
        url: `/api/attendance/today-stats?employee_id=${employeeId}&date=${today}`
      })
      if (res?.data?.data) {
        setTodayStats(res.data.data)
      } else {
        setTodayStats(null)
      }
    } catch (error) {
      console.error('获取今日统计失败:', error)
      setTodayStats(null)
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
      if (res.data.code === 200) {
        trackAction('clock_in')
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
      if (res.data.code === 200) {
        trackAction('clock_out')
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

  // 结束操作机器
  const handleRemoveMachine = async (recordId: number, machineName: string) => {
    try {
      const res = await Network.request({
        url: '/api/attendance/remove-machine',
        method: 'POST',
        data: { record_id: recordId }
      })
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
              src={companyLogo}
              className="h-20 w-auto"
              mode="heightFix"
            />
          </View>
          <View className="flex items-center justify-between">
            <View className="flex items-center">
              {myAvatar ? (
                <Image src={myAvatar} className="w-12 h-12 rounded-full bg-blue-50 mr-3" mode="aspectFill" />
              ) : (
                <View className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mr-3">
                  <User size={24} color="#1E40AF" />
                </View>
              )}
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
          <Text className="block text-sm text-blue-600">
            提示：下班打卡时会自动结束所有机器操作
          </Text>
          <Text className="block text-sm text-blue-600 mt-1">
            支持多次上下班打卡，每次打卡都会生成新记录
          </Text>
        </View>

        {/* 今日工作统计 */}
        {todayStats && (
          <Card className="mb-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">今日工作统计</CardTitle>
            </CardHeader>
            <CardContent>
              <View className="grid grid-cols-2 gap-3">
                <View className="bg-green-50 rounded-lg p-3 text-center">
                  <Text className="block text-xs text-gray-500 mb-1">总工时</Text>
                  <Text className="block text-xl font-bold text-green-600">{todayStats.totalWorkHours}</Text>
                  <Text className="block text-xs text-gray-400">小时</Text>
                </View>
                <View className="bg-blue-50 rounded-lg p-3 text-center">
                  <Text className="block text-xs text-gray-500 mb-1">产量</Text>
                  <Text className="block text-xl font-bold text-blue-600">{todayStats.totalOutput}</Text>
                  <Text className="block text-xs text-gray-400">件</Text>
                </View>
                <View className="bg-orange-50 rounded-lg p-3 text-center">
                  <Text className="block text-xs text-gray-500 mb-1">装夹时间</Text>
                  <Text className="block text-xl font-bold text-orange-600">{todayStats.totalSetupHours}</Text>
                  <Text className="block text-xs text-gray-400">小时</Text>
                </View>
                <View className="bg-purple-50 rounded-lg p-3 text-center">
                  <Text className="block text-xs text-gray-500 mb-1">机台数</Text>
                  <Text className="block text-xl font-bold text-purple-600">{todayStats.machineCount}</Text>
                  <Text className="block text-xs text-gray-400">台</Text>
                </View>
              </View>
              {todayStats.machines.length > 0 && (
                <View className="mt-3 pt-3 border-t border-gray-100">
                  <Text className="block text-xs text-gray-500 mb-2">操作的机台</Text>
                  <View className="flex flex-wrap gap-1">
                    {todayStats.machines.slice(0, 10).map((machine, index) => (
                      <Badge key={index} variant="secondary" className="text-xs">
                        {machine}
                      </Badge>
                    ))}
                    {todayStats.machines.length > 10 && (
                      <Badge variant="secondary" className="text-xs">
                        +{todayStats.machines.length - 10}
                      </Badge>
                    )}
                  </View>
                </View>
              )}
            </CardContent>
          </Card>
        )}
      </ScrollView>
    </View>
  )
}

export default withPageBoundary(Index, '打卡首页渲染出错')
