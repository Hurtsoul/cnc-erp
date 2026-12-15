import { useState, useEffect, type ReactNode } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { LayoutDashboard, ClipboardList, CalendarDays, ChartColumn, LogOut, Factory, Users, UserCog, Workflow, Send, Package, FileText, Coins, PackagePlus, Warehouse, Route, Download, CloudDownload, Wrench, ScanSearch, Truck, Wallet, Calculator, History, ShoppingCart, ChevronDown, ChevronRight } from 'lucide-react-taro'
import { Separator } from '@/components/ui/separator'
import { PageErrorBoundary } from '@/components/common/page-error-boundary'
import { ProcessLinkBar } from '@/components/business/process-link-bar'
import { apiUrl } from '@/utils/api-base'

interface NavItem {
  label: string
  path: string
  icon: typeof LayoutDashboard
  adminOnly?: boolean
}

interface NavGroup {
  key: string
  label: string
  items: NavItem[]
}

/** 侧边栏按业务阶段分组，避免页面无入口 */
const NAV_GROUPS: NavGroup[] = [
  {
    key: 'production',
    label: '生产执行',
    items: [
      { label: '看板', path: '/pages/web-dashboard/index', icon: LayoutDashboard },
      { label: '全流程', path: '/pages/web-pipeline/index', icon: Workflow },
      { label: '订单管理', path: '/pages/web-orders/index', icon: ClipboardList },
      { label: '排程管理', path: '/pages/web-schedule/index', icon: CalendarDays },
      { label: '工艺管理', path: '/pages/web-process/index', icon: Wrench },
      { label: '生产追溯', path: '/pages/web-tracking/index', icon: ScanSearch },
    ],
  },
  {
    key: 'material',
    label: '物料与供应',
    items: [
      { label: '仓库管理', path: '/pages/web-warehouse/index', icon: Warehouse },
      { label: '零件管理', path: '/pages/web-parts/index', icon: PackagePlus },
      { label: '工艺路线', path: '/pages/web-process-routes/index', icon: Route },
      { label: '采购管理', path: '/pages/web-purchase/index', icon: ShoppingCart },
      { label: '供应商管理', path: '/pages/web-suppliers/index', icon: Users },
    ],
  },
  {
    key: 'delivery',
    label: '外协与交付',
    items: [
      { label: '外发管理', path: '/pages/web-outsource/index', icon: Send },
      { label: '包装发货', path: '/pages/web-deliveries/index', icon: Package },
      { label: '出货管理', path: '/pages/web-shipments/index', icon: Truck },
    ],
  },
  {
    key: 'finance',
    label: '财务与对账',
    items: [
      { label: '开票回款', path: '/pages/web-invoices/index', icon: FileText },
      { label: '财务对账', path: '/pages/web-finance/index', icon: Wallet },
      { label: '成本归集', path: '/pages/web-part-costs/index', icon: Coins },
      { label: '成本核算', path: '/pages/web-costing/index', icon: Calculator },
      { label: '客户在库对账', path: '/pages/web-customer-stock/index', icon: CloudDownload },
    ],
  },
  {
    key: 'org',
    label: '组织与审计',
    items: [
      { label: '客户管理', path: '/pages/web-customers/index', icon: Users },
      { label: '报表统计', path: '/pages/web-reports/index', icon: ChartColumn },
      { label: '操作留痕', path: '/pages/web-audit-logs/index', icon: History },
      { label: '员工管理', path: '/pages/web-employees/index', icon: UserCog, adminOnly: true },
    ],
  },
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
  '/pages/web-process/index': { entity: 'processes', label: '工序' },
  '/pages/web-tracking/index': { entity: 'orders', label: '订单' },
  '/pages/web-shipments/index': { entity: 'shipments', label: '出货单' },
  '/pages/web-finance/index': { entity: 'invoices', label: '开票记录' },
  '/pages/web-costing/index': { entity: 'order-items', label: '订单明细' },
  '/pages/web-customer-stock/index': { entity: 'customer-stock', label: '在库明细' },
  '/pages/web-audit-logs/index': { entity: 'operation-logs', label: '操作留痕' },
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
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggleGroup = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))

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
    const url = apiUrl(`/api/export/data/${finalEntity}`)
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
    <View
      style={{
        display: 'flex',
        minHeight: '100vh',
        backgroundColor: '#F6F8FB',
        // 侧边栏是 position:fixed（脱离文档流），所以这里用 paddingLeft 让出位置，
        // 而不是给主内容加 marginLeft —— 后者会让整页宽度 = 100% + 220px，
        // 右侧 220px 被挤出视口，表格操作列/按钮就被裁掉了。
        paddingLeft: '220px',
        boxSizing: 'border-box',
        overflowX: 'hidden',
      }}
    >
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
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((item) => !item.adminOnly || isAdmin)
            if (!items.length) return null
            const isCollapsed = !!collapsed[group.key]
            return (
              <View key={group.key} style={{ display: 'flex', flexDirection: 'column' }}>
                <View
                  onClick={() => toggleGroup(group.key)}
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px 4px',
                    cursor: 'pointer',
                  }}
                >
                  <Text style={{ fontSize: '11px', fontWeight: 600, color: '#9AA7BC', letterSpacing: '0.5px' }}>
                    {group.label}
                  </Text>
                  {isCollapsed ? <ChevronRight size={12} color="#9AA7BC" /> : <ChevronDown size={12} color="#9AA7BC" />}
                </View>
                {!isCollapsed &&
                  items.map((item) => {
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
                          padding: '9px 12px',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          backgroundColor: isActive ? '#E8F0FF' : 'transparent',
                          color: isActive ? '#2F6BFF' : '#637089',
                          fontWeight: isActive ? 600 : 400,
                          fontSize: '14px',
                          transition: 'all 0.15s',
                        }}
                      >
                        <item.icon size={18} color={isActive ? '#2F6BFF' : '#637089'} />
                        <Text style={{ fontSize: '14px', color: isActive ? '#2F6BFF' : '#637089', fontWeight: isActive ? 600 : 400 }}>
                          {item.label}
                        </Text>
                      </View>
                    )
                  })}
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
      <View style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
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
            {title ||
              NAV_GROUPS.flatMap((g) => g.items).find((i) => i.path === activePath)?.label ||
              'CNC 工厂管理'}
          </Text>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
            <Text style={{ fontSize: '13px', color: '#637089' }}>
              {new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}
            </Text>
          </View>
        </View>

        {/* 主干链路导航：避免上下游环节断链 */}
        <ProcessLinkBar activePath={activePath} />

        {/* Page content */}
        <View style={{ flex: 1, minWidth: 0, padding: '24px', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box' }}>
          <PageErrorBoundary fallbackTitle="页面渲染出错">{children}</PageErrorBoundary>
        </View>
      </View>
    </View>
  )
}
