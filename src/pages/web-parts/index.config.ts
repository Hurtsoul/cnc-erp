export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '零件管理' })
  : { navigationBarTitleText: '零件管理' }
