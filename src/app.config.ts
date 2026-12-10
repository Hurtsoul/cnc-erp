// 小程序端页面顺序（第一个是打卡首页，对应 tabBar 第一项）
const MINI_APP_PAGES = [
  'pages/index/index',
  'pages/login/index',
  'pages/schedule/index',
  'pages/orders/index',
  'pages/order-logs/index',
  'pages/process-management/index',
  'pages/profile/index',
  'pages/help-feedback/index',
  'pages/qrcode/index',
  'pages/machine-management/index',
  'pages/reports/index',
  'pages/production-report/index',
  'pages/attendance-report/index',
  'pages/material-report/index',
  'pages/equipment-report/index',
  'pages/warehouse/index',
  // Web 管理后台页面
  'pages/web-login/index',
  'pages/web-dashboard/index',
  'pages/web-orders/index',
  'pages/web-schedule/index',
  'pages/web-process/index',
  'pages/web-reports/index',
  'pages/web-customers/index',
  'pages/web-employees/index',
  'pages/web-pipeline/index',
  'pages/web-tracking/index',
  'pages/web-shipments/index',
  'pages/web-costing/index',
    'pages/web-finance/index',
  'pages/web-parts/index',
  'pages/web-suppliers/index',
  'pages/web-purchase/index',
  'pages/web-warehouse/index',
  'pages/web-process-routes/index',
  'pages/web-outsource/index',
  'pages/web-deliveries/index',
  'pages/web-invoices/index',
  'pages/web-part-costs/index',
  'pages/web-customer-stock/index',
  'pages/web-audit-logs/index',
]

// H5 端把 Web 管理后台放到首位：访问根路径直接进入看板（未登录会自动跳登录页），
// 避免 H5 打开后落在小程序打卡首页。
const WEB_ENTRY_PAGES = [
  'pages/web-dashboard/index',
  'pages/web-login/index',
  ...MINI_APP_PAGES.filter(
    (p) => p !== 'pages/web-dashboard/index' && p !== 'pages/web-login/index',
  ),
]

// 只有「正式 PC 网页端」构建（H5_PC_ENTRY=1）才把 Web 管理后台放到首位；
// 预览 / 开发态（pnpm dev）保持小程序打卡首页，方便预览小程序界面。
// TARO_ENV 与 H5_PC_ENTRY 都是编译期常量，不含任何域名或密钥。
// eslint-disable-next-line no-restricted-syntax
const isPcWeb = process.env.TARO_ENV === 'h5' && process.env.H5_PC_ENTRY === '1'

// 小程序端（微信 / 抖音）不需要 PC 管理后台页面：这些页面只服务于 H5/PC 网页端，
// 从小程序包中剔除可显著缩减主包体积（xlsx 等大依赖只在后台页面使用）。
// eslint-disable-next-line no-restricted-syntax
const isMiniProgram = process.env.TARO_ENV === 'weapp' || process.env.TARO_ENV === 'tt'
const MINI_ONLY_PAGES = MINI_APP_PAGES.filter((page) => !page.startsWith('pages/web-'))

export default defineAppConfig({
  pages: isPcWeb ? WEB_ENTRY_PAGES : isMiniProgram ? MINI_ONLY_PAGES : MINI_APP_PAGES,
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#fff',
    navigationBarTitleText: 'CNC工厂管理',
    navigationBarTextStyle: 'black'
  },
  tabBar: {
    color: '#6B7280',
    selectedColor: '#1E40AF',
    backgroundColor: '#ffffff',
    borderStyle: 'black',
    list: [
      {
        pagePath: 'pages/index/index',
        text: '打卡',
        iconPath: './assets/tabbar/clock.png',
        selectedIconPath: './assets/tabbar/clock-active.png'
      },
      {
        pagePath: 'pages/schedule/index',
        text: '排程',
        iconPath: './assets/tabbar/gantt-chart.png',
        selectedIconPath: './assets/tabbar/gantt-chart-active.png'
      },
      {
        pagePath: 'pages/orders/index',
        text: '订单管理',
        iconPath: './assets/tabbar/clipboard-list.png',
        selectedIconPath: './assets/tabbar/clipboard-list-active.png'
      },
      {
        pagePath: 'pages/profile/index',
        text: '我的',
        iconPath: './assets/tabbar/user.png',
        selectedIconPath: './assets/tabbar/user-active.png'
      }
    ]
  }
})
