export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '人员考勤统计表' })
  : { navigationBarTitleText: '人员考勤统计表' }