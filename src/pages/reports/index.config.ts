export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '统计报表',
    enablePullDownRefresh: true
  })
  : { 
    navigationBarTitleText: '统计报表',
    enablePullDownRefresh: true
  }