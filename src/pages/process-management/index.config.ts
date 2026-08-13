export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '工序管理' })
  : { navigationBarTitleText: '工序管理' }
