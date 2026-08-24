const { request } = require("../../utils/api");

Page({
  data: {
    loading: true,
    approvals: [],
    secondaryNcrs: [],
    users: []
  },

  onLoad() {
    this.loadApprovals();
  },

  onPullDownRefresh() {
    this.loadApprovals().finally(() => wx.stopPullDownRefresh());
  },

  loadApprovals() {
    this.setData({ loading: true });
    return Promise.all([
      request("/api/approval-requests"),
      request("/api/nonconformances"),
      request("/api/users?isActive=true")
    ])
      .then(([approvals, ncrs, users]) => {
        this.setData({
          approvals: (approvals.items || []).filter((item) => item.status === "PENDING"),
          secondaryNcrs: (ncrs.items || []).filter((item) => Number(item.ncrLevel) > 1),
          users: users.items || [],
          loading: false
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "审批加载失败", icon: "none" });
      });
  },

  approve(event) {
    this.submitApproval(event.currentTarget.dataset.id, "approve");
  },

  reject(event) {
    this.submitApproval(event.currentTarget.dataset.id, "reject");
  },

  submitApproval(id, action) {
    const user = this.data.users[0];
    request(`/api/approval-requests/${id}/${action}`, {
      method: "POST",
      data: {
        approverUserId: user ? user.id : undefined,
        comment: action === "approve" ? "小程序预览审批通过" : "小程序预览审批拒绝"
      }
    })
      .then(() => {
        wx.showToast({ title: action === "approve" ? "已通过" : "已拒绝", icon: "success" });
        return this.loadApprovals();
      })
      .catch(() => wx.showToast({ title: "审批失败", icon: "none" }));
  }
});
