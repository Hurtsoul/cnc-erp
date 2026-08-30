export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '物料跟踪' })
  : { navigationBarTitleText: '物料跟踪' }
