export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '统计报表',
    })
  : { navigationBarTitleText: '统计报表' };
