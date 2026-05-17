import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LogIn, User, Lock } from 'lucide-react-taro'
import { Network } from '@/network'

export default function LoginPage() {
  const [employeeNo, setEmployeeNo] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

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

  return (
    <View className="flex flex-col min-h-screen bg-gradient-to-b from-blue-50 to-white">
      {/* 头部Logo区域 */}
      <View className="flex flex-col items-center pt-20 pb-10">
        <View className="w-20 h-20 bg-blue-600 rounded-full flex items-center justify-center mb-4">
          <LogIn size={40} color="#ffffff" />
        </View>
        <Text className="block text-2xl font-bold text-gray-800">CNC工厂排程系统</Text>
        <Text className="block text-sm text-gray-500 mt-2">员工登录</Text>
      </View>

      {/* 登录表单 */}
      <View className="px-8">
        {/* 工号输入 */}
        <View className="mb-4">
          <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
            <User size={20} color="#6B7280" />
            <Input
              className="flex-1 ml-3 bg-transparent text-base"
              placeholder="请输入工号"
              value={employeeNo}
              onInput={(e) => setEmployeeNo(e.detail.value)}
            />
          </View>
        </View>

        {/* 密码输入 */}
        <View className="mb-6">
          <View className="flex items-center bg-gray-50 rounded-xl px-4 py-3">
            <Lock size={20} color="#6B7280" />
            <Input
              className="flex-1 ml-3 bg-transparent text-base"
              placeholder="请输入密码"
              password
              value={password}
              onInput={(e) => setPassword(e.detail.value)}
            />
          </View>
        </View>

        {/* 登录按钮 */}
        <Button
          className="w-full bg-blue-600 text-white rounded-xl py-4 text-lg font-medium"
          onClick={handleLogin}
          disabled={loading}
        >
          {loading ? '登录中...' : '登录'}
        </Button>

        {/* 提示信息 */}
        <View className="mt-6 text-center">
          <Text className="block text-xs text-gray-400">默认密码: 123456</Text>
          <Text className="block text-xs text-gray-400 mt-1">首次登录后请及时修改密码</Text>
        </View>
      </View>

      {/* 底部信息 */}
      <View className="flex-1 flex flex-col justify-end pb-10">
        <Text className="block text-center text-xs text-gray-300">CNC工厂管理系统 v1.0</Text>
      </View>
    </View>
  )
}
