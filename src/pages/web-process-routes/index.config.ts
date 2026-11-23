export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '工艺路线管理',
    })
  : { navigationBarTitleText: '工艺路线管理' };
