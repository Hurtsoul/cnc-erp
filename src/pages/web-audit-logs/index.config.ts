export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '操作留痕' })
  : { navigationBarTitleText: '操作留痕' }
