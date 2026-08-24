const { request } = require("../../utils/api");

Page({
  data: {
    code: "",
    result: null
  },

  handleInput(event) {
    this.setData({ code: event.detail.value });
  },

  handleLookup() {
    const code = (this.data.code || "").trim();
    if (!code) {
      wx.showToast({ title: "请输入二维码", icon: "none" });
      return;
    }
    this.lookup(code);
  },

  handleScan() {
    wx.scanCode({
      success: (result) => {
        this.setData({ code: result.result });
        this.lookup(result.result);
      },
      fail: () => wx.showToast({ title: "扫码取消", icon: "none" })
    });
  },

  lookup(code) {
    request("/api/qr-codes/resolve", {
      method: "POST",
      data: { code }
    })
      .then((data) => {
        this.setData({ result: data.item });
      })
      .catch(() => {
        this.setData({ result: null });
        wx.showModal({
          title: "未找到标签",
          content: code,
          showCancel: false
        });
      });
  }
});
