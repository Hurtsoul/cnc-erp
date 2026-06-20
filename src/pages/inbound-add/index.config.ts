/**
 * 原材料入库新增页面配置
 */
export default typeof definePageConfig === 'function'
  ? definePageConfig({
      navigationBarTitleText: '原材料入库',
      enablePullDownRefresh: false
    })
  : {
      navigationBarTitleText: '原材料入库',
      enablePullDownRefresh: false
    };
