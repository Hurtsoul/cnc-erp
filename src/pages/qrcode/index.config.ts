export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '机台二维码',
      enablePullDownRefresh: true
    })
  : {
      navigationBarTitleText: '机台二维码',
      enablePullDownRefresh: true
    };