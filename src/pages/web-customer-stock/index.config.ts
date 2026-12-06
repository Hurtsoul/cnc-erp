export default typeof definePageConfig === 'function'
  ? definePageConfig({ navigationBarTitleText: '客户在库对账' })
  : { navigationBarTitleText: '客户在库对账' }
