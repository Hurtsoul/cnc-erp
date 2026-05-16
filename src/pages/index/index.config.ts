export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: 'CNC工厂打卡' })
  : { navigationBarTitleText: 'CNC工厂打卡' }
