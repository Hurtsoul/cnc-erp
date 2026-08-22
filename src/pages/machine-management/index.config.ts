export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '机台管理', enablePullDownRefresh: true })
  : { navigationBarTitleText: '机台管理', enablePullDownRefresh: true }