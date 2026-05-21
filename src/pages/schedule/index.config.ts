export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#000000',
    navigationBarTextStyle: 'white'
  })
  : { 
    navigationBarTitleText: '排程管理',
    navigationBarBackgroundColor: '#000000',
    navigationBarTextStyle: 'white'
  }
