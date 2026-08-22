export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '工序管理', enablePullDownRefresh: true })
  : { navigationBarTitleText: '工序管理', enablePullDownRefresh: true }
