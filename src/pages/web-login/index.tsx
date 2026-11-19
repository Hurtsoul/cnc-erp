import { useState, useEffect } from 'react'
import { withPageBoundary } from '@/components/common/with-page-boundary'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Factory, LogIn, User, Lock } from 'lucide-react-taro'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Network } from '@/network'

function WebLoginPage() {
  const [employeeNo, setEmployeeNo] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const userInfo = Taro.getStorageSync('userInfo')
    if (userInfo?.id) {
      Taro.redirectTo({ url: '/pages/web-dashboard/index' })
    }
  }, [])

  const handleLogin = async () => {
    if (!employeeNo.trim()) {
      setError('请输入工号')
      return
    }
    if (!password.trim()) {
      setError('请输入密码')
      return
    }
    setError('')
    setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/auth/login',
        method: 'POST',
        data: { employee_no: employeeNo, password },
      })
      if (res.data?.code === 200 && res.data?.data?.employee) {
        const { employee } = res.data.data
        Taro.setStorageSync('userInfo', employee)
        Taro.setStorageSync('token', res.data.data.token)
        Taro.redirectTo({ url: '/pages/web-dashboard/index' })
      } else {
        setError(res.data?.msg || '登录失败，请检查工号和密码')
      }
    } catch (err) {
      console.error('[Web登录错误]', err)
      setError('网络错误，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <View
      style={{
        minHeight: '100vh',
        backgroundColor: '#F6F8FB',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
    >
      <View style={{ width: '100%', maxWidth: '420px' }}>
        {/* Brand header */}
        <View
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            marginBottom: '32px',
          }}
        >
          <View
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '12px',
              backgroundColor: '#2F6BFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px',
            }}
          >
            <Factory size={32} color="#FFFFFF" />
          </View>
          <Text style={{ fontSize: '24px', fontWeight: 700, color: '#152033' }}>CNC 工厂管理</Text>
          <Text style={{ fontSize: '14px', color: '#637089', marginTop: '4px' }}>PC 管理后台</Text>
        </View>

        {/* Login card */}
        <Card>
          <CardContent style={{ padding: '32px' }}>
            <View style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* Employee No */}
              <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>工号</Text>
                <View
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#F6F8FB',
                    borderRadius: '8px',
                    padding: '0 12px',
                    border: '1px solid #E6EAF2',
                  }}
                >
                  <User size={16} color="#637089" />
                  <Input
                    className="w-full bg-transparent border-none"
                    style={{ width: '100%', fontSize: '14px' }}
                    placeholder="请输入工号"
                    value={employeeNo}
                    onInput={(e) => setEmployeeNo(e.detail.value)}
                    onConfirm={handleLogin}
                  />
                </View>
              </View>

              {/* Password */}
              <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <Text style={{ fontSize: '13px', fontWeight: 500, color: '#152033' }}>密码</Text>
                <View
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#F6F8FB',
                    borderRadius: '8px',
                    padding: '0 12px',
                    border: '1px solid #E6EAF2',
                  }}
                >
                  <Lock size={16} color="#637089" />
                  <Input
                    className="w-full bg-transparent border-none"
                    style={{ width: '100%', fontSize: '14px' }}
                    placeholder="请输入密码"
                    password
                    value={password}
                    onInput={(e) => setPassword(e.detail.value)}
                    onConfirm={handleLogin}
                  />
                </View>
              </View>

              {/* Error message */}
              {error ? (
                <Text style={{ fontSize: '13px', color: '#EF4444' }}>{error}</Text>
              ) : null}

              {/* Login button */}
              <Button
                className="w-full"
                style={{ height: '40px', fontSize: '14px', fontWeight: 600 }}
                onClick={handleLogin}
                disabled={loading}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <LogIn size={16} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF' }}>{loading ? '登录中...' : '登 录'}</Text>
                </View>
              </Button>
            </View>
          </CardContent>
        </Card>

        {/* Footer */}
        <View style={{ textAlign: 'center', marginTop: '24px' }}>
          <Text style={{ fontSize: '12px', color: '#637089' }}>
            如需注册账号，请联系管理员
          </Text>
        </View>
      </View>
    </View>
  )
}

export default withPageBoundary(WebLoginPage, '登录页面渲染出错')
