export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '物料进销存日报' })
  : { navigationBarTitleText: '物料进销存日报' }