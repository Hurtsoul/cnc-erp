export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '供应商管理' })
  : { navigationBarTitleText: '供应商管理' }
