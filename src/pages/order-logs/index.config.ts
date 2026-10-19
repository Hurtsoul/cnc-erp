export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '订单操作记录' })
  : { navigationBarTitleText: '订单操作记录' }
