export default typeof definePageConfig === 'function'
  ? definePageConfig({ 
    navigationBarTitleText: '侯门卡诺打卡',
    enablePullDownRefresh: true
  })
  : { 
    navigationBarTitleText: '侯门卡诺打卡',
    enablePullDownRefresh: true
  }
