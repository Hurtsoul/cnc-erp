export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '个人中心', enablePullDownRefresh: true })
  : { navigationBarTitleText: '个人中心', enablePullDownRefresh: true }
