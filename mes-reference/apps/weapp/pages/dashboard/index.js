const { request } = require("../../utils/api");
const { goFactoryFlowPage } = require("../../utils/navigation");

Page({
  data: {
    loading: true,
    metrics: [
      { label: "进行中", value: 0 },
      { label: "待检验", value: 0 },
      { label: "外发", value: 0 },
      { label: "待审批", value: 0 }
    ],
    syncStatus: "未同步",
    roleLabel: "全权限管理",
    todos: []
  },

  onLoad() {
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  loadData() {
    this.setData({ loading: true, syncStatus: "同步中" });
    return Promise.all([
      request("/api/projects"),
      request("/api/quality-inspections"),
      request("/api/outsourcing-orders"),
      request("/api/notifications?status=PENDING"),
      request("/api/approval-requests?status=PENDING")
    ])
      .then(([projects, inspections, outsourcing, notifications, approvals]) => {
        const projectItems = projects.items || [];
        const inspectionItems = inspections.items || [];
        const outsourcingItems = outsourcing.items || [];
        const notificationItems = notifications.items || [];
        const approvalItems = approvals.items || [];
        this.setData({
          metrics: [
            { label: "进行中", value: projectItems.filter((item) => item.status === "ACTIVE").length },
            { label: "待检验", value: inspectionItems.filter((item) => item.result === "PENDING").length },
            { label: "外发", value: outsourcingItems.filter((item) => ["SENT", "IN_PROGRESS"].includes(item.status)).length },
            { label: "待审批", value: approvalItems.length }
          ],
          todos: notificationItems.slice(0, 5),
          syncStatus: `已同步 ${this.formatTime(new Date())}`,
          loading: false
        });
        return true;
      })
      .catch(() => {
        this.setData({ loading: false, syncStatus: "同步失败" });
        wx.showToast({ title: "后端未连接", icon: "none" });
        return false;
      });
  },

  formatTime(date) {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  },

  refreshSync() {
    this.loadData().then((ok) => {
      if (ok) {
        wx.showToast({ title: "同步完成", icon: "success" });
      }
    });
  },

  goOrders() {
    goFactoryFlowPage("orders");
  },

  goTasks() {
    goFactoryFlowPage("tasks");
  },

  goQuality() {
    goFactoryFlowPage("quality");
  },

  goOutsourcing() {
    goFactoryFlowPage("outsourcing");
  },

  goWarehouse() {
    goFactoryFlowPage("warehouse");
  },

  goMaster() {
    goFactoryFlowPage("master");
  },

  goApprovals() {
    goFactoryFlowPage("profile");
  }
});
