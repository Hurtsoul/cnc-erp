const { request } = require("../../utils/api");

function firstUser(users) {
  return users && users[0] ? users[0].id : undefined;
}

Page({
  data: {
    loading: true,
    users: [],
    inspections: [],
    ncrs: [],
    pendingInspections: [],
    openNcrs: []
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
      request("/api/users?isActive=true"),
      request("/api/quality-inspections"),
      request("/api/nonconformances")
    ])
      .then(([users, inspections, ncrs]) => {
        const inspectionItems = inspections.items || [];
        const ncrItems = ncrs.items || [];
        this.setData({
          users: users.items || [],
          inspections: inspectionItems,
          ncrs: ncrItems,
          pendingInspections: inspectionItems.filter((item) => item.result === "PENDING"),
          openNcrs: ncrItems.filter((item) => !["CLOSED", "CANCELLED"].includes(item.status)),
          loading: false
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "品质数据加载失败", icon: "none" });
      });
  },

  passInspection(event) {
    this.updateInspection(event.currentTarget.dataset.id, "PASS", "ACCEPT");
  },

  failInspection(event) {
    this.updateInspection(event.currentTarget.dataset.id, "FAIL", "REWORK");
  },

  updateInspection(id, result, disposition) {
    request(`/api/quality-inspections/${id}`, {
      method: "PATCH",
      data: {
        result,
        disposition,
        inspectorUserId: firstUser(this.data.users),
        inspectedAt: new Date().toISOString(),
        notes: result === "FAIL" ? "不良原因：小程序移动端判定不合格" : "小程序移动端判定合格"
      }
    })
      .then(() => {
        wx.showToast({ title: "已保存", icon: "success" });
        return this.loadData();
      })
      .catch((error) => wx.showModal({ title: "保存失败", content: error.message || "请检查接口", showCancel: false }));
  },

  closeRework(event) {
    this.closeNcr(event.currentTarget.dataset.id, "REWORK");
  },

  closeReturn(event) {
    this.closeNcr(event.currentTarget.dataset.id, "RETURN_TO_SUPPLIER");
  },

  closeNcr(id, disposition) {
    request(`/api/nonconformances/${id}`, {
      method: "PATCH",
      data: {
        ownerUserId: firstUser(this.data.users),
        confirmedByUserId: firstUser(this.data.users),
        confirmedAt: new Date().toISOString(),
        rootCauseAnalysis: "小程序移动端确认原因分析",
        disposition,
        correctiveActions: disposition === "REWORK" ? "安排返工并复检" : "退供应商处理并回厂复检",
        completedAt: new Date().toISOString().slice(0, 10),
        closedByUserId: firstUser(this.data.users),
        closeConfirmation: "小程序移动端关闭确认",
        status: "CLOSED"
      }
    })
      .then(() => {
        wx.showToast({ title: "NCR已处理", icon: "success" });
        return this.loadData();
      })
      .catch((error) => wx.showModal({ title: "NCR处理失败", content: error.message || "可能需要先完成管理层审批", showCancel: false }));
  }
});
