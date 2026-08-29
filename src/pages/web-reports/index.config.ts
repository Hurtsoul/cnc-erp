export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '报表统计' })
  : { navigationBarTitleText: '报表统计' }
