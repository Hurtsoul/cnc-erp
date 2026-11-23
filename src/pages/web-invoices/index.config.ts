export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '开票回款',
    })
  : { navigationBarTitleText: '开票回款' };
