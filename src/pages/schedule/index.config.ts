export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#1e293b',
    navigationBarTextStyle: 'white'
  })
  : { 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#1e293b',
    navigationBarTextStyle: 'white'
  }
