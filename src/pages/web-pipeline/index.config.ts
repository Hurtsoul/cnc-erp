export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '全流程看板' })
  : { navigationBarTitleText: '全流程看板' }
