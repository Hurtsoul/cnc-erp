export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '排程管理' })
  : { navigationBarTitleText: '排程管理' }
