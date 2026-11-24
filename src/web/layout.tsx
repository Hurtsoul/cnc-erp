import { useState, useEffect, type ReactNode, lazy, Suspense } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { LayoutDashboard, ClipboardList, CalendarDays, ChartColumn, LogOut, Factory, Users, UserCog, Workflow, Send, Package, FileText, Coins, PackagePlus, Warehouse, Route } from 'lucide-react-taro'
import { Separator } from '@/components/ui/separator'
import { PageErrorBoundary } from '@/components/common/page-error-boundary'

// 懒加载各页面内容组件（不带 WebLayout）
const WebDashboardContent = lazy(() => import('@/pages/web-dashboard/index').then(m => ({ default: m.WebDashboardContent })))
const WebPipelineContent = lazy(() => import('@/pages/web-pipeline/index').then(m => ({ default: m.WebPipelineContent })))
const WebOrdersContent = lazy(() => import('@/pages/web-orders/index').then(m => ({ default: m.WebOrdersContent })))
const WebScheduleContent = lazy(() => import('@/pages/web-schedule/index').then(m => ({ default: m.WebScheduleContent })))
const WebCustomersContent = lazy(() => import('@/pages/web-customers/index').then(m => ({ default: m.WebCustomersContent })))
const WebReportsContent = lazy(() => import('@/pages/web-reports/index').then(m => ({ default: m.WebReportsContent })))
const WebEmployeesContent = lazy(() => import('@/pages/web-employees/index').then(m => ({ default: m.WebEmployeesContent })))
const WebWarehouseContent = lazy(() => import('@/pages/web-warehouse/index').then(m => ({ default: m.WebWarehouseContent })))
const WebProcessRoutesContent = lazy(() => import('@/pages/web-process-routes/index').then(m => ({ default: m.WebProcessRoutesContent })))
const WebOutsourceContent = lazy(() => import('@/pages/web-outsource/index').then(m => ({ default: m.WebOutsourceContent })))
const WebDeliveriesContent = lazy(() => import('@/pages/web-deliveries/index').then(m => ({ default: m.WebDeliveriesContent })))
const WebInvoicesContent = lazy(() => import('@/pages/web-invoices/index').then(m => ({ default: m.WebInvoicesContent })))
const WebPartCostsContent = lazy(() => import('@/pages/web-part-costs/index').then(m => ({ default: m.WebPartCostsContent })))
const WebPartsContent = lazy(() => import('@/pages/web-parts/index').then(m => ({ default: m.WebPartsContent })))
const WebSuppliersContent = lazy(() => import('@/pages/web-suppliers/index').then(m => ({ default: m.WebSuppliersContent })))
const WebPurchaseContent = lazy(() => import('@/pages/web-purchase/index').then(m => ({ default: m.WebPurchaseContent })))

interface NavItem {
  label: string
  key: string
  icon: typeof LayoutDashboard
  adminOnly?: boolean
  component: React.LazyExoticComponent<() => ReactNode>
}

const NAV_ITEMS: NavItem[] = [
  // 核心功能
  { label: '看板', key: 'dashboard', icon: LayoutDashboard, component: WebDashboardContent },
  { label: '全流程', key: 'pipeline', icon: Workflow, component: WebPipelineContent },
  { label: '订单管理', key: 'orders', icon: ClipboardList, component: WebOrdersContent },
  { label: '排程管理', key: 'schedule', icon: CalendarDays, component: WebScheduleContent },
  { label: '客户管理', key: 'customers', icon: Users, component: WebCustomersContent },
  { label: '报表统计', key: 'reports', icon: ChartColumn, component: WebReportsContent },
  { label: '员工管理', key: 'employees', icon: UserCog, adminOnly: true, component: WebEmployeesContent },
  
  // 闭环生产管理
  { label: '仓库管理', key: 'warehouse', icon: Warehouse, component: WebWarehouseContent },
  { label: '工艺路线', key: 'process-routes', icon: Route, component: WebProcessRoutesContent },
  { label: '外发管理', key: 'outsource', icon: Send, component: WebOutsourceContent },
  { label: '包装发货', key: 'deliveries', icon: Package, component: WebDeliveriesContent },
  { label: '开票回款', key: 'invoices', icon: FileText, component: WebInvoicesContent },
  { label: '成本归集', key: 'part-costs', icon: Coins, component: WebPartCostsContent },
  { label: '零件管理', key: 'parts', icon: PackagePlus, component: WebPartsContent },
  { label: '供应商管理', key: 'suppliers', icon: Users, component: WebSuppliersContent },
  { label: '采购管理', key: 'purchase', icon: PackagePlus, component: WebPurchaseContent },
]

// 加载占位组件
function LoadingPlaceholder() {
  return (
    <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '200px' }}>
      <Text style={{ color: '#637089', fontSize: '14px' }}>加载中...</Text>
    </View>
  )
}

interface WebLayoutProps {
  children?: ReactNode
  title?: string
}

export default function WebLayout({ children, title }: WebLayoutProps) {
  const [activeKey, setActiveKey] = useState(() => {
    // 依据当前路由推导激活项，保证直接访问子路由时高亮正确
    const route = Taro.getCurrentInstance()?.router?.path || ''
    const matched = NAV_ITEMS.find((item) => route.includes(`web-${item.key}`))
    return matched?.key || 'dashboard'
  })
  const [userName, setUserName] = useState('')
  const [userRole, setUserRole] = useState('')

  useEffect(() => {
    const userInfo = Taro.getStorageSync('userInfo')
    if (!userInfo?.id) {
      Taro.redirectTo({ url: '/pages/web-login/index' })
    } else {
      setUserName(userInfo.name || '')
      setUserRole(userInfo.role || 'employee')
    }
    
    // 从 URL hash 读取初始页面
    const hash = window.location.hash
    if (hash) {
      const pageKey = hash.replace('#/', '')
      const found = NAV_ITEMS.find(item => item.key === pageKey)
      if (found) {
        setActiveKey(pageKey)
      }
    }
  }, [])

  const isAdmin = userRole === 'admin'
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin)

  const handleNav = (key: string) => {
    if (key === activeKey) return
    if (children) {
      // 旧版页面（自带内容，通过路由承载）：走路由跳转
      Taro.redirectTo({ url: `/pages/web-${key}/index` })
      return
    }
    // 新版外壳：原地切换内容，不刷新整页
    setActiveKey(key)
    if (typeof window !== 'undefined') {
      window.location.hash = `#/${key}`
    }
  }

  const handleLogout = () => {
    Taro.removeStorageSync('userInfo')
    Taro.removeStorageSync('token')
    Taro.redirectTo({ url: '/pages/web-login/index' })
  }

  // 当前激活的页面组件
  const ActiveComponent = NAV_ITEMS.find(item => item.key === activeKey)?.component || WebDashboardContent
  const activeLabel = title || NAV_ITEMS.find(item => item.key === activeKey)?.label || '看板'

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
        <View style={{ flex: 1, padding: '8px', display: 'flex', flexDirection: 'column', gap: '2px', overflowY: 'auto' }}>
          {visibleNavItems.map((item) => {
            const isActive = activeKey === item.key
            return (
              <View
                key={item.key}
                onClick={() => handleNav(item.key)}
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
            {activeLabel}
          </Text>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
            <Text style={{ fontSize: '13px', color: '#637089' }}>
              {new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}
            </Text>
          </View>
        </View>

        {/* Page content */}
        <View style={{ flex: 1, padding: '24px' }}>
          <PageErrorBoundary>
            {children ? (
              children
            ) : (
              <Suspense fallback={<LoadingPlaceholder />}>
                <ActiveComponent />
              </Suspense>
            )}
          </PageErrorBoundary>
        </View>
      </View>
    </View>
  )
}
