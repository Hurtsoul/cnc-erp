// 小程序端（微信/抖音）页面与 Web 管理后台页面入口通过编译期 TARO_ENV 区分，
// 避免小程序打包进 web-* 页面、web 打包进小程序页面，控制包体积与路由边界。
const isWeb = TARO_ENV === 'h5';

// 小程序端页面
const miniappPages = [
  'pages/index/index',
  'pages/login/index',
  'pages/schedule/index',
  'pages/orders/index',
  'pages/process-management/index',
  'pages/profile/index',
  'pages/qrcode/index',
  'pages/machine-management/index',
  'pages/reports/index',
  'pages/production-report/index',
  'pages/attendance-report/index',
  'pages/material-report/index',
  'pages/equipment-report/index',
];

// Web 管理后台页面
const webPages = [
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
];

export default defineAppConfig({
  pages: isWeb ? webPages : miniappPages,
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#fff',
    navigationBarTitleText: 'CNC工厂管理',
    navigationBarTextStyle: 'black'
  },
  // tabBar 为小程序专属配置，Web 端不注册（否则会因页面不存在而报错）
  ...(isWeb
    ? {}
    : {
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
              text: '订单',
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
})