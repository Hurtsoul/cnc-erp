export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '机台管理' })
  : { navigationBarTitleText: '机台管理' }