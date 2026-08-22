export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '设备运行状态报表', enablePullDownRefresh: true })
  : { navigationBarTitleText: '设备运行状态报表', enablePullDownRefresh: true }