const { request } = require("../../utils/api");

function stamp(prefix) {
  const now = new Date();
  return `${prefix}-${now.getHours()}${now.getMinutes()}${now.getSeconds()}${now.getMilliseconds()}`;
}

Page({
  data: {
    loading: true,
    batches: [],
    inventoryItems: [],
    movements: [],
    projects: [],
    parts: [],
    tasks: [],
    users: []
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
      request("/api/material-batches"),
      request("/api/inventory-items"),
      request("/api/inventory-movements"),
      request("/api/projects"),
      request("/api/parts"),
      request("/api/process-tasks"),
      request("/api/users?isActive=true")
    ])
      .then(([batches, inventoryItems, movements, projects, parts, tasks, users]) => {
        this.setData({
          batches: batches.items || [],
          inventoryItems: inventoryItems.items || [],
          movements: movements.items || [],
          projects: projects.items || [],
          parts: parts.items || [],
          tasks: tasks.items || [],
          users: users.items || [],
          loading: false
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "仓库数据加载失败", icon: "none" });
      });
  },

  issueMaterial(event) {
    const batchId = event.currentTarget.dataset.id;
    const batch = this.data.batches.find((item) => item.id === batchId);
    const project = this.data.projects[0];
    const part = this.data.parts.find((item) => project && item.projectId === project.id) || this.data.parts[0];
    const task = this.data.tasks.find((item) => part && item.partId === part.id);
    const user = this.data.users[0];
    if (!batch || !project || !part) {
      wx.showToast({ title: "缺少领料关联数据", icon: "none" });
      return;
    }
    request(`/api/material-batches/${batchId}/use`, {
      method: "POST",
      data: {
        projectId: project.id,
        partId: part.id,
        processTaskId: task ? task.id : undefined,
        movementNo: stamp("ISSUE-MP"),
        quantity: Math.min(Number(batch.remainingQuantity || 1), 1),
        unit: batch.unit || "pcs",
        operatorUserId: user ? user.id : undefined,
        notes: "小程序移动端领料"
      }
    })
      .then(() => {
        wx.showToast({ title: "已领料", icon: "success" });
        return this.loadData();
      })
      .catch(() => wx.showToast({ title: "领料失败", icon: "none" }));
  }
});
