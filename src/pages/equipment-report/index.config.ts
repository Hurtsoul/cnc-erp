export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '设备运行状态报表' })
  : { navigationBarTitleText: '设备运行状态报表' }