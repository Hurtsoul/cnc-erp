import { useState, useEffect, type ReactNode } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { LayoutDashboard, ClipboardList, CalendarDays, GitBranch, ChartColumn, LogOut, Factory, Users, UserCog, Workflow, PackageSearch, Truck, Calculator, Wallet, Warehouse, Route, Send, Package, FileText, Coins, PackagePlus } from 'lucide-react-taro'
import { Separator } from '@/components/ui/separator'
import { PageErrorBoundary } from '@/components/common/page-error-boundary'

interface NavItem {
  label: string
  path: string
  icon: typeof LayoutDashboard
  adminOnly?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { label: '看板', path: '/pages/web-dashboard/index', icon: LayoutDashboard },
  { label: '全流程', path: '/pages/web-pipeline/index', icon: Workflow },
  { label: '订单管理', path: '/pages/web-orders/index', icon: ClipboardList },
  { label: '排程管理', path: '/pages/web-schedule/index', icon: CalendarDays },
  { label: '工序管理', path: '/pages/web-process/index', icon: GitBranch },
  { label: '物料跟踪', path: '/pages/web-tracking/index', icon: PackageSearch },
  { label: '出货管理', path: '/pages/web-shipments/index', icon: Truck },
  { label: '采购核算', path: '/pages/web-costing/index', icon: Calculator },
  { label: '财务管理', path: '/pages/web-finance/index', icon: Wallet },
  { label: '客户管理', path: '/pages/web-customers/index', icon: Users },
  { label: '报表统计', path: '/pages/web-reports/index', icon: ChartColumn },
  { label: '员工管理', path: '/pages/web-employees/index', icon: UserCog, adminOnly: true },
  { label: '仓库管理', path: '/pages/web-warehouse/index', icon: Warehouse },
  { label: '工艺路线', path: '/pages/web-process-routes/index', icon: Route },
  { label: '外发管理', path: '/pages/web-outsource/index', icon: Send },
  { label: '包装发货', path: '/pages/web-deliveries/index', icon: Package },
  { label: '开票回款', path: '/pages/web-invoices/index', icon: FileText },
  { label: '成本归集', path: '/pages/web-part-costs/index', icon: Coins },
  { label: '零件管理', path: '/pages/web-parts/index', icon: PackagePlus },
  { label: '供应商管理', path: '/pages/web-suppliers/index', icon: Users },
  { label: '采购管理', path: '/pages/web-purchase/index', icon: PackageSearch },
]

interface WebLayoutProps {
  children: ReactNode
  title?: string
}

export function WebLayout({ children, title }: WebLayoutProps) {
  const [activePath, setActivePath] = useState('')
  const [userName, setUserName] = useState('')
  const [userRole, setUserRole] = useState('')

  useDidShow(() => {
    const pages = Taro.getCurrentPages()
    const currentPage = pages.length > 0 ? pages[pages.length - 1]?.route : ''
    setActivePath('/' + currentPage)
    const userInfo = Taro.getStorageSync('userInfo')
    setUserName(userInfo?.name || '')
    setUserRole(userInfo?.role || 'employee')
  })

  useEffect(() => {
    const userInfo = Taro.getStorageSync('userInfo')
    if (!userInfo?.id) {
      Taro.redirectTo({ url: '/pages/web-login/index' })
    } else {
      setUserName(userInfo.name || '')
      setUserRole(userInfo.role || 'employee')
    }
  }, [])

  const isAdmin = userRole === 'admin'
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin)

  const handleNav = (path: string) => {
    if (path === activePath) return
    Taro.redirectTo({ url: path })
  }

  const handleLogout = () => {
    Taro.removeStorageSync('userInfo')
    Taro.removeStorageSync('token')
    Taro.redirectTo({ url: '/pages/web-login/index' })
  }

  return (
    <View style={{ display: 'flex', minHeight: '100vh', backgroundColor: '#F6F8FB' }}>
      {/* Sidebar */}
      <View
        style={{
          width: '220px',
          minWidth: '220px',
          backgroundColor: '#FFFFFF',
          borderRight: '1px solid #E6EAF2',
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          position: 'fixed',
          left: 0,
          top: 0,
          zIndex: 50,
        }}
      >
        {/* Logo */}
        <View
          style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '10px', padding: '20px 16px' }}
        >
          <Factory size={28} color="#2F6BFF" />
          <Text style={{ fontSize: '16px', fontWeight: 700, color: '#152033' }}>CNC 工厂管理</Text>
        </View>

        <Separator />

        {/* Navigation */}
        <View style={{ flex: 1, padding: '8px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {visibleNavItems.map((item) => {
            const isActive = activePath === item.path
            return (
              <View
                key={item.path}
                onClick={() => handleNav(item.path)}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  backgroundColor: isActive ? '#F0F3F7' : 'transparent',
                  color: isActive ? '#152033' : '#637089',
                  fontWeight: isActive ? 600 : 400,
                  fontSize: '14px',
                  transition: 'all 0.15s',
                }}
              >
                <item.icon size={18} color={isActive ? '#152033' : '#637089'} />
                <Text>{item.label}</Text>
              </View>
            )
          })}
        </View>

        <Separator />

        {/* User section */}
        <View style={{ padding: '12px' }}>
          <View
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px',
              borderRadius: '8px',
            }}
          >
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
              <View
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor: '#E8F0FF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#2F6BFF' }}>
                  {userName.charAt(0)}
                </Text>
              </View>
              <Text style={{ fontSize: '13px', color: '#152033', fontWeight: 500 }}>{userName}</Text>
            </View>
            <View onClick={handleLogout} style={{ cursor: 'pointer', padding: '4px' }}>
              <LogOut size={16} color="#637089" />
            </View>
          </View>
        </View>
      </View>

      {/* Main content */}
      <View style={{ flex: 1, marginLeft: '220px', display: 'flex', flexDirection: 'column' }}>
        {/* Top bar */}
        <View
          style={{
            height: '56px',
            backgroundColor: '#FFFFFF',
            borderBottom: '1px solid #E6EAF2',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 24px',
            position: 'sticky',
            top: 0,
            zIndex: 40,
          }}
        >
          <Text style={{ fontSize: '16px', fontWeight: 600, color: '#152033' }}>
            {title || visibleNavItems.find((i) => i.path === activePath)?.label || 'CNC 工厂管理'}
          </Text>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
            <Text style={{ fontSize: '13px', color: '#637089' }}>
              {new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}
            </Text>
          </View>
        </View>

        {/* Page content */}
        <View style={{ flex: 1, padding: '24px', overflow: 'auto' }}>
          <PageErrorBoundary fallbackTitle="页面渲染出错">{children}</PageErrorBoundary>
        </View>
      </View>
    </View>
  )
}
