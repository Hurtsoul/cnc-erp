export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '生产日报', enablePullDownRefresh: true })
  : { navigationBarTitleText: '生产日报', enablePullDownRefresh: true }