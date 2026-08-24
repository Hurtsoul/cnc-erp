const { request } = require("../../utils/api");

Page({
  data: {
    tasks: [],
    loading: true
  },

  onLoad() {
    this.loadTasks();
  },

  onPullDownRefresh() {
    this.loadTasks().finally(() => wx.stopPullDownRefresh());
  },

  loadTasks() {
    this.setData({ loading: true });
    return request("/api/process-tasks")
      .then((data) => {
        this.setData({ tasks: data.items || [], loading: false });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "任务加载失败", icon: "none" });
      });
  },

  startTask(event) {
    this.transitionTask(event.currentTarget.dataset.id, "start");
  },

  completeTask(event) {
    this.transitionTask(event.currentTarget.dataset.id, "complete");
  },

  transitionTask(id, action) {
    request(`/api/process-tasks/${id}/${action}`, {
      method: "POST",
      data: { notes: "小程序预览操作" }
    })
      .then(() => {
        wx.showToast({ title: "已更新", icon: "success" });
        return this.loadTasks();
      })
      .catch(() => wx.showToast({ title: "更新失败", icon: "none" }));
  }
});
