const { request } = require("../../utils/api");

function stamp(prefix) {
  const now = new Date();
  return `${prefix}-${now.getHours()}${now.getMinutes()}${now.getSeconds()}${now.getMilliseconds()}`;
}

Page({
  data: {
    loading: true,
    users: [],
    customers: [],
    suppliers: []
  },

  onLoad() {
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  loadData() {
    this.setData({ loading: true });
    return Promise.all([
      request("/api/users"),
      request("/api/customers"),
      request("/api/suppliers")
    ])
      .then(([users, customers, suppliers]) => {
        this.setData({
          users: (users.items || []).map((item) => ({
            ...item,
            activeLabel: item.isActive ? "启用" : "停用"
          })),
          customers: customers.items || [],
          suppliers: suppliers.items || [],
          loading: false
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "主数据加载失败", icon: "none" });
      });
  },

  createUser() {
    const code = stamp("mp-user");
    request("/api/users", {
      method: "POST",
      data: {
        displayName: "小程序用户",
        username: code,
        isActive: true
      }
    }).then(() => this.loadData()).then(() => wx.showToast({ title: "已新增用户", icon: "success" }))
      .catch(() => wx.showToast({ title: "新增失败", icon: "none" }));
  },

  createCustomer() {
    request("/api/customers", {
      method: "POST",
      data: {
        customerNo: stamp("C-MP"),
        name: "小程序客户",
        contactName: "移动端联系人",
        phone: "13800000000"
      }
    }).then(() => this.loadData()).then(() => wx.showToast({ title: "已新增客户", icon: "success" }))
      .catch(() => wx.showToast({ title: "新增失败", icon: "none" }));
  },

  createSupplier() {
    request("/api/suppliers", {
      method: "POST",
      data: {
        supplierNo: stamp("S-MP"),
        name: "小程序供应商",
        supplierType: "OUTSOURCING",
        contactName: "移动端联系人",
        phone: "13800000000"
      }
    }).then(() => this.loadData()).then(() => wx.showToast({ title: "已新增供应商", icon: "success" }))
      .catch(() => wx.showToast({ title: "新增失败", icon: "none" }));
  }
});
