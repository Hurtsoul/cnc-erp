import { useState, useEffect, type ReactNode } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { LayoutDashboard, ClipboardList, CalendarDays, ChartColumn, LogOut, Factory, Users, UserCog, Workflow, Send, Package, FileText, Coins, PackagePlus, Warehouse, Route, Download, CloudDownload } from 'lucide-react-taro'
import { Separator } from '@/components/ui/separator'
import { PageErrorBoundary } from '@/components/common/page-error-boundary'

interface NavItem {
  label: string
  path: string
  icon: typeof LayoutDashboard
  adminOnly?: boolean
}

const NAV_ITEMS: NavItem[] = [
  // 核心功能
  { label: '看板', path: '/pages/web-dashboard/index', icon: LayoutDashboard },
  { label: '全流程', path: '/pages/web-pipeline/index', icon: Workflow },
  { label: '订单管理', path: '/pages/web-orders/index', icon: ClipboardList },
  { label: '排程管理', path: '/pages/web-schedule/index', icon: CalendarDays },
  { label: '客户管理', path: '/pages/web-customers/index', icon: Users },
  { label: '报表统计', path: '/pages/web-reports/index', icon: ChartColumn },
  { label: '员工管理', path: '/pages/web-employees/index', icon: UserCog, adminOnly: true },
  
  // 闭环生产管理
  { label: '仓库管理', path: '/pages/web-warehouse/index', icon: Warehouse },
  { label: '工艺路线', path: '/pages/web-process-routes/index', icon: Route },
  { label: '外发管理', path: '/pages/web-outsource/index', icon: Send },
  { label: '包装发货', path: '/pages/web-deliveries/index', icon: Package },
  { label: '开票回款', path: '/pages/web-invoices/index', icon: FileText },
  { label: '客户在库对账', path: '/pages/web-customer-stock/index', icon: CloudDownload },
  { label: '成本归集', path: '/pages/web-part-costs/index', icon: Coins },
  { label: '零件管理', path: '/pages/web-parts/index', icon: PackagePlus },
  { label: '供应商管理', path: '/pages/web-suppliers/index', icon: Users },
  { label: '采购管理', path: '/pages/web-purchase/index', icon: PackagePlus },
]

/** 页面路由 → 导出实体（后端 /api/export/data/:entity） */
const EXPORT_MAP: Record<string, { entity: string; label: string }> = {
  '/pages/web-dashboard/index': { entity: 'orders', label: '订单' },
  '/pages/web-pipeline/index': { entity: 'orders', label: '订单' },
  '/pages/web-orders/index': { entity: 'orders', label: '订单' },
  '/pages/web-schedule/index': { entity: 'schedules', label: '排程' },
  '/pages/web-customers/index': { entity: 'customers', label: '客户' },
  '/pages/web-reports/index': { entity: 'orders', label: '订单' },
  '/pages/web-employees/index': { entity: 'employees', label: '员工' },
  '/pages/web-warehouse/index': { entity: 'purchase-lines', label: '入库明细' },
  '/pages/web-process-routes/index': { entity: 'parts', label: '零件' },
  '/pages/web-outsource/index': { entity: 'outsource', label: '外发单' },
  '/pages/web-deliveries/index': { entity: 'deliveries', label: '发货单' },
  '/pages/web-invoices/index': { entity: 'invoices', label: '开票记录' },
  '/pages/web-part-costs/index': { entity: 'part-costs', label: '成本归集' },
  '/pages/web-parts/index': { entity: 'parts', label: '零件' },
  '/pages/web-suppliers/index': { entity: 'suppliers', label: '供应商' },
  '/pages/web-purchase/index': { entity: 'purchase', label: '采购单' },
}

/** 页面附带的其它可导出数据 */
const EXTRA_EXPORT_MAP: Record<string, Array<{ entity: string; label: string }>> = {
  '/pages/web-orders/index': [{ entity: 'order-items', label: '订单明细' }],
  '/pages/web-pipeline/index': [{ entity: 'order-items', label: '订单明细' }],
  '/pages/web-purchase/index': [{ entity: 'purchase-lines', label: '采购明细' }],
  '/pages/web-warehouse/index': [{ entity: 'suppliers', label: '供应商' }],
  '/pages/web-reports/index': [
    { entity: 'production-records', label: '报工记录' },
    { entity: 'status-logs', label: '状态留痕' },
  ],
  '/pages/web-part-costs/index': [{ entity: 'order-items', label: '订单明细' }],
}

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

  const exportTarget = EXPORT_MAP[activePath]

  const extraExports = EXTRA_EXPORT_MAP[activePath] || []

  const handleExport = (entity?: string, label?: string) => {
    const finalEntity = entity || exportTarget?.entity
    const finalLabel = label || exportTarget?.label || '数据'
    if (!finalEntity) {
      Taro.showToast({ title: '当前页面暂不支持导出', icon: 'none' })
      return
    }
    const url = `/api/export/data/${finalEntity}`
    if (Taro.getEnv() === Taro.ENV_TYPE.WEB && typeof document !== 'undefined') {
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', '')
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      Taro.showToast({ title: `正在导出${finalLabel}`, icon: 'none' })
      return
    }
    Taro.setClipboardData({
      data: url,
      success: () => Taro.showToast({ title: '导出链接已复制，请在浏览器打开', icon: 'none' }),
    })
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

        {/* 导出当前模块 */}
        {exportTarget ? (
          <View style={{ padding: '8px 12px' }}>
            <View
              onClick={() => handleExport()}
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #E6EAF2',
                cursor: 'pointer',
                backgroundColor: '#F8FAFD',
              }}
            >
              <Download size={16} color="#2F6BFF" />
              <Text style={{ fontSize: '13px', color: '#2F6BFF', fontWeight: 500 }}>
                导出{exportTarget.label}
              </Text>
            </View>
            {extraExports.map((item) => (
              <View
                key={item.entity}
                onClick={() => handleExport(item.entity, item.label)}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 12px',
                  marginTop: '6px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                }}
              >
                <Download size={14} color="#6B7A90" />
                <Text style={{ fontSize: '12px', color: '#6B7A90' }}>导出{item.label}</Text>
              </View>
            ))}
          </View>
        ) : null}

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
