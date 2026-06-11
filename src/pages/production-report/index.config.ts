export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '生产日报' })
  : { navigationBarTitleText: '生产日报' }