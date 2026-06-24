import { useState, useRef } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LogIn, User, Lock, Phone, Briefcase } from 'lucide-react-taro'
import { Network } from '@/network'

// 简单防抖函数
function debounce<T extends (...args: any[]) => void>(fn: T, delay: number): T {
  let timer: ReturnType<typeof setTimeout> | null = null
  return ((...args: any[]) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => fn(...args), delay)
  }) as T
}

export default function LoginPage() {
  const [employeeNo, setEmployeeNo] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [showRegister, setShowRegister] = useState(false)
  
  // 注册表单（简化版，只需要姓名）
  const [regName, setRegName] = useState('')
  const [regPhone, setRegPhone] = useState('')
  const [regPosition, setRegPosition] = useState('')
  
  // 注册成功后显示的信息
  const [registerResult, setRegisterResult] = useState<{employee_no: string, password: string} | null>(null)

  // 使用 ref 存储输入值，避免快速输入时丢字
  const loginRef = useRef({ employeeNo: '', password: '' })
  const regRef = useRef({ name: '', phone: '', position: '' })

  // 防抖更新 state（登录表单）
  const updateLoginFieldDebounced = debounce((field: 'employeeNo' | 'password', value: string) => {
    if (field === 'employeeNo') setEmployeeNo(value)
    else setPassword(value)
  }, 50)

  // 防抖更新 state（注册表单）
  const updateRegFieldDebounced = debounce((field: 'name' | 'phone' | 'position', value: string) => {
    if (field === 'name') setRegName(value)
    else if (field === 'phone') setRegPhone(value)
    else setRegPosition(value)
  }, 50)

  // 检查是否已登录
  useState(() => {
    const checkLogin = async () => {
      const userInfo = Taro.getStorageSync('userInfo')
      if (userInfo && userInfo.id) {
        Taro.switchTab({ url: '/pages/index/index' })
      }
    }
    checkLogin()
  })

  const handleLogin = async () => {
    if (!employeeNo.trim()) {
      Taro.showToast({ title: '请输入工号', icon: 'none' })
      return
    }
    if (!password.trim()) {
      Taro.showToast({ title: '请输入密码', icon: 'none' })
      return
    }

    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/auth/login',
        method: 'POST',
        data: { employee_no: employeeNo, password },
      })

      console.log('[登录响应]', res.data)

      if (res.data?.code === 200 && res.data?.data?.employee) {
        const { employee } = res.data.data
        
        // 保存登录信息到本地
        Taro.setStorageSync('userInfo', employee)
        Taro.setStorageSync('token', res.data.data.token)
        
        Taro.showToast({ title: '登录成功', icon: 'success' })
        
        // 跳转到首页
        setTimeout(() => {
          Taro.switchTab({ url: '/pages/index/index' })
        }, 1000)
      } else {
        Taro.showToast({ title: res.data?.msg || '登录失败', icon: 'none' })
      }
    } catch (error: any) {
      console.error('[登录错误]', error)
      Taro.showToast({ title: error.message || '登录失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async () => {
    if (!regName.trim()) {
      Taro.showToast({ title: '请输入姓名', icon: 'none' })
      return
    }

    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/auth/register-auto',
        method: 'POST',
        data: {
          name: regName.trim(),
          phone: regPhone.trim() || undefined,
          position: regPosition.trim() || undefined,
        },
      })

      console.log('[注册响应]', res.data)

      if (res.data?.code === 200 && res.data?.data?.employee) {
        const { employee_no, password: generatedPassword } = res.data.data
        
        // 显示生成的工号和密码
        setRegisterResult({ employee_no, password: generatedPassword })
        
        Taro.showToast({ title: '注册成功', icon: 'success' })
      } else {
        Taro.showToast({ title: res.data?.msg || '注册失败', icon: 'none' })
      }
    } catch (error: any) {
      console.error('[注册错误]', error)
      Taro.showToast({ title: error.message || '注册失败', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }
  
  // 确认注册结果，保存登录信息并跳转
  const handleConfirmRegister = () => {
    if (registerResult) {
      // 清空表单
      setRegName('')
      setRegPhone('')
      setRegPosition('')
      setRegisterResult(null)
      setShowRegister(false)
      
      // 提示用户去登录
      Taro.showToast({ title: '请使用工号密码登录', icon: 'none', duration: 2000 })
    }
  }

  return (
    <View className="flex flex-col min-h-screen bg-gradient-to-b from-blue-50 to-white">
      {/* 头部Logo区域 */}
      <View className="flex flex-col items-center pt-16 pb-8">
        <View className="w-16 h-16 bg-blue-600 rounded-full flex items-center justify-center mb-3">
          <LogIn size={32} color="#ffffff" />
        </View>
        <Text className="block text-xl font-bold text-gray-800">CNC工厂排程系统</Text>
        <Text className="block text-sm text-gray-500 mt-1">{showRegister ? '员工注册' : '员工登录'}</Text>
      </View>

      {!showRegister ? (
        // 登录表单
        <View className="px-6">
          {/* 工号输入 */}
          <View className="mb-3">
            <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
              <User size={20} color="#6B7280" />
              <Input
                className="flex-1 ml-3 bg-transparent text-base"
                placeholder="请输入工号"
                value={loginRef.current.employeeNo}
                onInput={(e) => { loginRef.current.employeeNo = e.detail.value; updateLoginFieldDebounced('employeeNo', e.detail.value); }}
              />
            </View>
          </View>

          {/* 密码输入 */}
          <View className="mb-4">
            <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
              <Lock size={20} color="#6B7280" />
              <Input
                className="flex-1 ml-3 bg-transparent text-base"
                placeholder="请输入密码"
                password
                value={loginRef.current.password}
                onInput={(e) => { loginRef.current.password = e.detail.value; updateLoginFieldDebounced('password', e.detail.value); }}
              />
            </View>
          </View>

          {/* 登录按钮 */}
          <Button
            className="w-full bg-blue-600 text-white rounded-xl py-3 text-base font-medium"
            onClick={handleLogin}
            disabled={loading}
          >
            {loading ? '登录中...' : '登录'}
          </Button>

          {/* 注册入口 */}
          <View className="mt-4 flex justify-center">
            <Text 
              className="text-blue-600 text-sm"
              onClick={() => setShowRegister(true)}
            >
              没有账号？点击注册
            </Text>
          </View>
        </View>
      ) : (
        // 注册表单
        <View className="px-6">
          {/* 注册成功显示 */}
          {registerResult ? (
            <View className="bg-green-50 rounded-xl p-4 mb-4">
              <Text className="block text-lg font-bold text-green-700 text-center mb-4">注册成功！</Text>
              <View className="bg-white rounded-lg p-4 mb-4">
                <View className="flex justify-between items-center mb-3 pb-3 border-b border-gray-100">
                  <Text className="text-gray-500">工号</Text>
                  <Text className="text-xl font-bold text-blue-600">{registerResult.employee_no}</Text>
                </View>
                <View className="flex justify-between items-center">
                  <Text className="text-gray-500">密码</Text>
                  <Text className="text-xl font-bold text-blue-600">{registerResult.password}</Text>
                </View>
              </View>
              <Text className="block text-sm text-gray-500 text-center mb-4">请记住您的工号和密码，用于登录系统</Text>
              <Button
                className="w-full bg-blue-600 text-white rounded-xl py-3"
                onClick={handleConfirmRegister}
              >
                知道了，去登录
              </Button>
            </View>
          ) : (
            <>
              {/* 姓名输入 */}
              <View className="mb-3">
                <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
                  <User size={20} color="#6B7280" />
                  <Input
                    className="flex-1 ml-3 bg-transparent text-base"
                    placeholder="请输入姓名 *"
                    value={regRef.current.name}
                    onInput={(e) => { regRef.current.name = e.detail.value; updateRegFieldDebounced('name', e.detail.value); }}
                  />
                </View>
              </View>

              {/* 手机号输入 */}
              <View className="mb-3">
                <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
                  <Phone size={20} color="#6B7280" />
                  <Input
                    className="flex-1 ml-3 bg-transparent text-base"
                    placeholder="手机号（选填）"
                    value={regRef.current.phone}
                    onInput={(e) => { regRef.current.phone = e.detail.value; updateRegFieldDebounced('phone', e.detail.value); }}
                  />
                </View>
              </View>

              {/* 职位输入 */}
              <View className="mb-4">
                <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
                  <Briefcase size={20} color="#6B7280" />
                  <Input
                    className="flex-1 ml-3 bg-transparent text-base"
                    placeholder="职位（选填，默认操作员）"
                    value={regRef.current.position}
                    onInput={(e) => { regRef.current.position = e.detail.value; updateRegFieldDebounced('position', e.detail.value); }}
                  />
                </View>
              </View>

              {/* 提示信息 */}
              <View className="bg-blue-50 rounded-lg p-3 mb-4">
                <Text className="block text-xs text-blue-600 text-center">
                  工号和密码将自动生成，注册成功后请妥善保管
                </Text>
              </View>

              {/* 注册按钮 */}
              <Button
                className="w-full bg-blue-600 text-white rounded-xl py-3 text-base font-medium"
                onClick={handleRegister}
                disabled={loading}
              >
                {loading ? '注册中...' : '注册'}
              </Button>
            </>
          )}

          {/* 返回登录 */}
          <View className="mt-4 flex justify-center">
            <Text 
              className="text-blue-600 text-sm"
              onClick={() => {
                setRegisterResult(null)
                setShowRegister(false)
              }}
            >
              已有账号？返回登录
            </Text>
          </View>
        </View>
      )}

      {/* 底部信息 */}
      <View className="flex-1 flex flex-col justify-end pb-8">
        <Text className="block text-center text-xs text-gray-300">CNC工厂管理系统 v1.0</Text>
      </View>
    </View>
  )
}
