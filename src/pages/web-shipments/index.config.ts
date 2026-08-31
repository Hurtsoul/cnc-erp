export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '出货管理' })
  : { navigationBarTitleText: '出货管理' }
