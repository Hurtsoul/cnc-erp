export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '员工管理' })
  : { navigationBarTitleText: '员工管理' }
