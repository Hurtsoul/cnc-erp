export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '包装发货',
    })
  : { navigationBarTitleText: '包装发货' };
