export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#1e293b',
    navigationBarTextStyle: 'white',
    enablePullDownRefresh: true
  })
  : { 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#1e293b',
    navigationBarTextStyle: 'white',
    enablePullDownRefresh: true
  }
