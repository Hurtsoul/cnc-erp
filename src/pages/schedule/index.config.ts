export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#4B5563',
    navigationBarTextStyle: 'white'
  })
  : { 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#4B5563',
    navigationBarTextStyle: 'white'
  }
