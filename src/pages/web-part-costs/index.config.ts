export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '成本归集',
    })
  : { navigationBarTitleText: '成本归集' };
