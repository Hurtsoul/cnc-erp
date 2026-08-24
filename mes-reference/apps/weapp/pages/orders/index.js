const { request } = require("../../utils/api");

function stamp(prefix) {
  const now = new Date();
  return `${prefix}-${now.getHours()}${now.getMinutes()}${now.getSeconds()}${now.getMilliseconds()}`;
}

function dateAfter(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

function splitNames(value) {
  return String(value || "")
    .split(/[,\n，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildProcessOptions(processRouteText, selected) {
  const selectedNames = selected || [];
  return splitNames(processRouteText).map((name) => ({
    name,
    checked: selectedNames.includes(name)
  }));
}

function createPartForm(index) {
  const processRouteText = "开料,CNC,检验";
  return {
    key: `${Date.now()}-${index}`,
    partNo: `P-${String(index).padStart(3, "0")}`,
    name: "",
    quantity: "1",
    unit: "pcs",
    materialRequirement: "",
    processNotes: "",
    processRouteText,
    processOptions: buildProcessOptions(processRouteText),
    outsourcingProcesses: []
  };
}

Page({
  data: {
    projects: [],
    customers: [],
    users: [],
    customerOptions: [],
    userOptions: [],
    priorityOptions: ["LOW", "NORMAL", "URGENT"],
    formVisible: true,
    form: {
      projectNo: "",
      name: "",
      dueDate: dateAfter(7),
      customerIndex: 0,
      ownerIndex: 0,
      priorityIndex: 1,
      remark: "",
      parts: [createPartForm(1)]
    },
    selected: null,
    loading: true
  },

  onLoad() {
    this.loadProjects();
  },

  onPullDownRefresh() {
    this.loadProjects().finally(() => wx.stopPullDownRefresh());
  },

  loadProjects() {
    this.setData({ loading: true });
    return Promise.all([
      request("/api/projects"),
      request("/api/customers"),
      request("/api/users?isActive=true")
    ])
      .then(([projects, customers, users]) => {
        this.setData({
          projects: projects.items || [],
          customers: customers.items || [],
          users: users.items || [],
          customerOptions: (customers.items || []).map((item) => `${item.customerNo || "-"} ${item.name}`),
          userOptions: (users.items || []).map((item) => item.displayName || item.username || "-"),
          "form.projectNo": this.data.form.projectNo || stamp("MP"),
          loading: false
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "项目加载失败", icon: "none" });
      });
  },

  openProject(event) {
    const id = event.currentTarget.dataset.id;
    request(`/api/projects/${id}`)
      .then((data) => {
        this.setData({ selected: data.item });
      })
      .catch(() => wx.showToast({ title: "详情加载失败", icon: "none" }));
  },

  toggleForm() {
    this.setData({ formVisible: !this.data.formVisible });
  },

  onProjectInput(event) {
    this.setData({ [`form.${event.currentTarget.dataset.field}`]: event.detail.value });
  },

  onCustomerChange(event) {
    this.setData({ "form.customerIndex": Number(event.detail.value) });
  },

  onOwnerChange(event) {
    this.setData({ "form.ownerIndex": Number(event.detail.value) });
  },

  onPriorityChange(event) {
    this.setData({ "form.priorityIndex": Number(event.detail.value) });
  },

  onDueDateChange(event) {
    this.setData({ "form.dueDate": event.detail.value });
  },

  onPartInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const field = event.currentTarget.dataset.field;
    this.setData({ [`form.parts[${index}].${field}`]: event.detail.value });
  },

  onProcessRouteInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const processRouteText = event.detail.value;
    const routeNames = splitNames(processRouteText);
    const outsourcingProcesses = this.data.form.parts[index].outsourcingProcesses.filter((name) => routeNames.includes(name));
    this.setData({
      [`form.parts[${index}].processRouteText`]: processRouteText,
      [`form.parts[${index}].processOptions`]: buildProcessOptions(processRouteText, outsourcingProcesses),
      [`form.parts[${index}].outsourcingProcesses`]: outsourcingProcesses
    });
  },

  onOutsourcingProcessChange(event) {
    const index = Number(event.currentTarget.dataset.index);
    const outsourcingProcesses = event.detail.value;
    this.setData({
      [`form.parts[${index}].outsourcingProcesses`]: outsourcingProcesses,
      [`form.parts[${index}].processOptions`]: buildProcessOptions(this.data.form.parts[index].processRouteText, outsourcingProcesses)
    });
  },

  addPart() {
    const parts = this.data.form.parts.concat(createPartForm(this.data.form.parts.length + 1));
    this.setData({ "form.parts": parts });
  },

  removePart(event) {
    if (this.data.form.parts.length <= 1) {
      wx.showToast({ title: "至少保留一个零件", icon: "none" });
      return;
    }
    const index = Number(event.currentTarget.dataset.index);
    const parts = this.data.form.parts.filter((_, itemIndex) => itemIndex !== index);
    this.setData({ "form.parts": parts });
  },

  resetProjectForm() {
    this.setData({
      form: {
        projectNo: stamp("MP"),
        name: "",
        dueDate: dateAfter(7),
        customerIndex: 0,
        ownerIndex: 0,
        priorityIndex: 1,
        remark: "",
        parts: [createPartForm(1)]
      }
    });
  },

  buildProjectPayload() {
    const form = this.data.form;
    const customer = this.data.customers[form.customerIndex];
    const owner = this.data.users[form.ownerIndex];
    if (!customer || !owner) {
      wx.showToast({ title: "缺少客户或负责人", icon: "none" });
      return null;
    }
    if (!form.projectNo.trim() || !form.dueDate) {
      wx.showToast({ title: "项目号和交期必填", icon: "none" });
      return null;
    }
    const parts = form.parts.map((part, index) => {
      const route = splitNames(part.processRouteText);
      return {
        partNo: part.partNo.trim() || `P-${String(index + 1).padStart(3, "0")}`,
        name: part.name.trim(),
        quantity: Number(part.quantity),
        unit: part.unit.trim() || "pcs",
        materialRequirement: part.materialRequirement.trim(),
        processNotes: part.processNotes.trim(),
        processTasks: route.map((name, routeIndex) => {
          const isOutsourcing = part.outsourcingProcesses.includes(name);
          return {
            name,
            sequenceNo: (routeIndex + 1) * 10,
            requiresInspection: /检|验|QC|qc|IQC|OQC/.test(name),
            notes: isOutsourcing ? "项目创建勾选外发工序，待采购/外协人员后续创建外发单" : undefined
          };
        })
      };
    });
    const invalidPart = parts.find((part) => !part.name || !part.quantity || part.quantity <= 0 || !part.materialRequirement || !part.processNotes || part.processTasks.length === 0);
    if (invalidPart) {
      wx.showToast({ title: "零件必填项未完整", icon: "none" });
      return null;
    }
    return {
      projectNo: form.projectNo.trim(),
      customerId: customer.id,
      name: form.name.trim() || `${form.projectNo.trim()} / ${customer.name}`,
      dueDate: form.dueDate,
      ownerUserId: owner.id,
      status: "ACTIVE",
      priority: this.data.priorityOptions[form.priorityIndex],
      remark: form.remark.trim(),
      parts
    };
  },

  createProject() {
    const payload = this.buildProjectPayload();
    if (!payload) return;
    request("/api/projects", {
      method: "POST",
      data: payload
    })
      .then(() => {
        wx.showToast({ title: "已新建项目", icon: "success" });
        this.resetProjectForm();
        return this.loadProjects();
      })
      .catch(() => wx.showToast({ title: "新建失败", icon: "none" }));
  }
});
