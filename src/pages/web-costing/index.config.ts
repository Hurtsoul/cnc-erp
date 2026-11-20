export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '成本核算' })
  : { navigationBarTitleText: '成本核算' }
