export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '机台二维码'
    })
  : {
      navigationBarTitleText: '机台二维码'
    };