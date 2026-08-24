function getNavigationConfig() {
  const app = getApp();
  const config = (app.globalData || {}).factoryFlow || {};
  return {
    pageRoot: config.pageRoot || "/pages",
    useTabNavigation: config.useTabNavigation !== false,
    tabPages: config.tabPages || ["dashboard", "orders", "scan", "tasks", "profile"]
  };
}

function pageUrl(pageKey) {
  const config = getNavigationConfig();
  return `${config.pageRoot}/${pageKey}/index`;
}

function goFactoryFlowPage(pageKey) {
  const config = getNavigationConfig();
  const url = pageUrl(pageKey);
  if (config.useTabNavigation && config.tabPages.includes(pageKey)) {
    wx.switchTab({
      url,
      fail: () => wx.navigateTo({ url })
    });
    return;
  }
  wx.navigateTo({ url });
}

module.exports = {
  goFactoryFlowPage,
  pageUrl
};
