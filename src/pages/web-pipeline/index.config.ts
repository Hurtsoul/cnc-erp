export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '全流程预览' })
  : { navigationBarTitleText: '全流程预览' }
