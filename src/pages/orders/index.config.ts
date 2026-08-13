export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '订单管理',
    enablePullDownRefresh: true
  })
  : { 
    navigationBarTitleText: '订单管理',
    enablePullDownRefresh: true
  }
