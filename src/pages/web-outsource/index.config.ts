export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '外发管理',
    })
  : { navigationBarTitleText: '外发管理' };
