export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '人员考勤统计表', enablePullDownRefresh: true })
  : { navigationBarTitleText: '人员考勤统计表', enablePullDownRefresh: true }