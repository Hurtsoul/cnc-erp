const { request, uploadFile } = require("../../utils/api");

function stamp(prefix) {
  const now = new Date();
  return `${prefix}-${now.getHours()}${now.getMinutes()}${now.getSeconds()}${now.getMilliseconds()}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function dateAfter(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

function splitAttachments(value) {
  return String(value || "")
    .split(/[,\n，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function isStoredOrRemotePath(value) {
  if (/^https?:\/\/tmp\//i.test(value) || /^wxfile:\/\//i.test(value) || /^file:\/\//i.test(value)) return false;
  return /^(drawings|project-attachments|quality|outsourcing|warehouse|imports|exports|labels|temp)\//.test(value) || /^https?:\/\//i.test(value);
}

function mergeUnique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function createOrderForm() {
  return {
    outsourcingNo: stamp("OS-MP"),
    projectIndex: 0,
    partIndex: 0,
    taskIndex: 0,
    supplierIndex: 0,
    quantity: "1",
    unit: "pcs",
    expectedReturnAt: dateAfter(7),
    notes: ""
  };
}

Page({
  data: {
    loading: true,
    orders: [],
    projects: [],
    parts: [],
    tasks: [],
    suppliers: [],
    projectOptions: [],
    partOptions: [],
    taskOptions: [],
    supplierOptions: [],
    createFormVisible: true,
    createForm: createOrderForm(),
    sendForm: {
      orderId: "",
      orderNo: "",
      sentAt: today(),
      contactName: "",
      contactPhone: "",
      logisticsNo: "",
      attachmentUrls: [],
      attachmentText: "",
      notes: ""
    },
    returnForm: {
      orderId: "",
      orderNo: "",
      actualReturnAt: today(),
      returnedQuantity: "1",
      goodQuantity: "1",
      defectiveQuantity: "0",
      receivedByName: "",
      returnAttachmentUrls: [],
      attachmentText: "",
      notes: ""
    }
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
      request("/api/outsourcing-orders"),
      request("/api/projects"),
      request("/api/parts"),
      request("/api/process-tasks"),
      request("/api/suppliers")
    ])
      .then(([orders, projects, parts, tasks, suppliers]) => {
        const source = {
          orders: orders.items || [],
          projects: projects.items || [],
          parts: parts.items || [],
          tasks: tasks.items || [],
          suppliers: suppliers.items || []
        };
        this.setData({
          ...source,
          ...this.buildCreateSelection(source, this.data.createForm),
          loading: false
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: "外发数据加载失败", icon: "none" });
      });
  },

  buildCreateSelection(source, form) {
    const projects = source.projects || [];
    const parts = source.parts || [];
    const tasks = source.tasks || [];
    const suppliers = source.suppliers || [];
    const projectIndex = Math.min(Number(form.projectIndex) || 0, Math.max(projects.length - 1, 0));
    const project = projects[projectIndex];
    const partCandidates = parts.filter((item) => project && item.projectId === project.id);
    const partIndex = Math.min(Number(form.partIndex) || 0, Math.max(partCandidates.length - 1, 0));
    const part = partCandidates[partIndex];
    const taskCandidates = tasks.filter((item) => part && item.partId === part.id);
    const taskIndex = Math.min(Number(form.taskIndex) || 0, Math.max(taskCandidates.length - 1, 0));
    const supplierCandidates = suppliers.filter((item) => item.supplierType === "OUTSOURCING");
    const usableSuppliers = supplierCandidates.length > 0 ? supplierCandidates : suppliers;
    const supplierIndex = Math.min(Number(form.supplierIndex) || 0, Math.max(usableSuppliers.length - 1, 0));
    return {
      createForm: {
        ...form,
        projectIndex,
        partIndex,
        taskIndex,
        supplierIndex
      },
      projectOptions: projects.map((item) => item.projectNo || item.name || "-"),
      partOptions: partCandidates.map((item) => `${item.partNo || "-"} ${item.name || ""}`),
      taskOptions: taskCandidates.map((item) => `${item.sequenceNo || ""} ${item.name || "-"}`),
      supplierOptions: usableSuppliers.map((item) => `${item.supplierNo || "-"} ${item.name || ""}`)
    };
  },

  refreshCreateSelection(nextForm) {
    this.setData(this.buildCreateSelection(this.data, { ...this.data.createForm, ...nextForm }));
  },

  toggleCreateForm() {
    this.setData({ createFormVisible: !this.data.createFormVisible });
  },

  onCreateInput(event) {
    this.refreshCreateSelection({ [event.currentTarget.dataset.field]: event.detail.value });
  },

  onProjectChange(event) {
    this.refreshCreateSelection({ projectIndex: Number(event.detail.value), partIndex: 0, taskIndex: 0 });
  },

  onPartChange(event) {
    this.refreshCreateSelection({ partIndex: Number(event.detail.value), taskIndex: 0 });
  },

  onTaskChange(event) {
    this.refreshCreateSelection({ taskIndex: Number(event.detail.value) });
  },

  onSupplierChange(event) {
    this.refreshCreateSelection({ supplierIndex: Number(event.detail.value) });
  },

  onExpectedReturnChange(event) {
    this.refreshCreateSelection({ expectedReturnAt: event.detail.value });
  },

  getCreateSelection() {
    const form = this.data.createForm;
    const project = this.data.projects[form.projectIndex];
    const partCandidates = this.data.parts.filter((item) => project && item.projectId === project.id);
    const part = partCandidates[form.partIndex];
    const taskCandidates = this.data.tasks.filter((item) => part && item.partId === part.id);
    const task = taskCandidates[form.taskIndex];
    const supplierCandidates = this.data.suppliers.filter((item) => item.supplierType === "OUTSOURCING");
    const suppliers = supplierCandidates.length > 0 ? supplierCandidates : this.data.suppliers;
    const supplier = suppliers[form.supplierIndex];
    return { project, part, task, supplier };
  },

  createOrder() {
    const form = this.data.createForm;
    const { project, part, task, supplier } = this.getCreateSelection();
    if (!project || !part || !task || !supplier) {
      wx.showToast({ title: "缺少项目/零件/工序/供应商", icon: "none" });
      return;
    }
    if (!form.outsourcingNo.trim() || !form.expectedReturnAt || Number(form.quantity) <= 0) {
      wx.showToast({ title: "外发单号/数量/日期必填", icon: "none" });
      return;
    }
    request("/api/outsourcing-orders", {
      method: "POST",
      data: {
        outsourcingNo: form.outsourcingNo.trim(),
        projectId: project.id,
        partId: part.id,
        processTaskId: task.id,
        supplierId: supplier.id,
        quantity: Number(form.quantity),
        unit: form.unit.trim() || "pcs",
        expectedReturnAt: form.expectedReturnAt,
        notes: form.notes.trim()
      }
    })
      .then(() => {
        wx.showToast({ title: "已创建", icon: "success" });
        this.setData({ createForm: createOrderForm() });
        return this.loadData();
      })
      .catch(() => wx.showToast({ title: "创建失败", icon: "none" }));
  },

  openSendForm(event) {
    const id = event.currentTarget.dataset.id;
    const order = this.data.orders.find((item) => item.id === id);
    if (!order) return;
    this.setData({
      sendForm: {
        orderId: id,
        orderNo: order.outsourcingNo,
        sentAt: today(),
        contactName: order.contactName || "",
        contactPhone: order.contactPhone || "",
        logisticsNo: order.logisticsNo || stamp("LOG"),
        attachmentUrls: order.attachmentUrls || [],
        attachmentText: (order.attachmentUrls || []).join("\n"),
        notes: order.notes || ""
      },
      returnForm: { ...this.data.returnForm, orderId: "" }
    });
  },

  cancelSendForm() {
    this.setData({ sendForm: { ...this.data.sendForm, orderId: "", orderNo: "" } });
  },

  onSendInput(event) {
    this.setData({ [`sendForm.${event.currentTarget.dataset.field}`]: event.detail.value });
  },

  onSentAtChange(event) {
    this.setData({ "sendForm.sentAt": event.detail.value });
  },

  chooseSendAttachment() {
    const addPaths = (paths) => {
      const attachmentUrls = this.data.sendForm.attachmentUrls.concat(paths);
      this.setData({
        "sendForm.attachmentUrls": attachmentUrls,
        "sendForm.attachmentText": attachmentUrls.join("\n")
      });
    };
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 3,
        mediaType: ["image"],
        success: (res) => addPaths((res.tempFiles || []).map((item) => item.tempFilePath))
      });
      return;
    }
    wx.chooseImage({
      count: 3,
      success: (res) => addPaths(res.tempFilePaths || [])
    });
  },

  uploadAttachments(paths, formData) {
    const uploadTasks = paths.map((filePath) => {
      if (isStoredOrRemotePath(filePath)) return Promise.resolve(filePath);
      return uploadFile(filePath, formData).then((data) => data.item.storagePath);
    });
    return Promise.all(uploadTasks);
  },

  submitSendOrder() {
    const form = this.data.sendForm;
    if (!form.orderId || !form.sentAt || !form.contactName.trim() || !form.contactPhone.trim() || !form.logisticsNo.trim()) {
      wx.showToast({ title: "发出字段未完整", icon: "none" });
      return;
    }
    if (splitAttachments(form.attachmentText).length === 0 && !form.notes.trim()) {
      wx.showToast({ title: "附件或备注必填", icon: "none" });
      return;
    }
    wx.showLoading({ title: "上传附件" });
    this.uploadAttachments(splitAttachments(form.attachmentText), {
      purpose: "OUTSOURCING",
      entityType: "OUTSOURCING_ORDER",
      entityId: form.orderId,
      category: "SEND_ATTACHMENT"
    })
      .then((attachmentUrls) => request(`/api/outsourcing-orders/${form.orderId}/send`, {
        method: "POST",
        data: {
          sentAt: form.sentAt,
          contactName: form.contactName.trim(),
          contactPhone: form.contactPhone.trim(),
          logisticsNo: form.logisticsNo.trim(),
          attachmentUrls: mergeUnique(attachmentUrls),
          notes: form.notes.trim()
        }
      }))
      .then(() => {
        wx.hideLoading();
        wx.showToast({ title: "已发出", icon: "success" });
        this.cancelSendForm();
        return this.loadData();
      })
      .catch(() => {
        wx.hideLoading();
        wx.showToast({ title: "发出失败", icon: "none" });
      });
  },

  openReturnForm(event) {
    const id = event.currentTarget.dataset.id;
    const order = this.data.orders.find((item) => item.id === id);
    if (!order) return;
    const quantity = String(order.quantity || 1);
    this.setData({
      returnForm: {
        orderId: id,
        orderNo: order.outsourcingNo,
        actualReturnAt: today(),
        returnedQuantity: String(order.returnedQuantity || quantity),
        goodQuantity: String(order.returnGoodQuantity || quantity),
        defectiveQuantity: String(order.returnDefectiveQuantity || 0),
        receivedByName: order.receivedByName || "",
        returnAttachmentUrls: order.returnAttachmentUrls || [],
        attachmentText: (order.returnAttachmentUrls || []).join("\n"),
        notes: order.notes || ""
      },
      sendForm: { ...this.data.sendForm, orderId: "" }
    });
  },

  cancelReturnForm() {
    this.setData({ returnForm: { ...this.data.returnForm, orderId: "", orderNo: "" } });
  },

  onReturnInput(event) {
    this.setData({ [`returnForm.${event.currentTarget.dataset.field}`]: event.detail.value });
  },

  onActualReturnChange(event) {
    this.setData({ "returnForm.actualReturnAt": event.detail.value });
  },

  chooseReturnAttachment() {
    const addPaths = (paths) => {
      const returnAttachmentUrls = this.data.returnForm.returnAttachmentUrls.concat(paths);
      this.setData({
        "returnForm.returnAttachmentUrls": returnAttachmentUrls,
        "returnForm.attachmentText": returnAttachmentUrls.join("\n")
      });
    };
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 3,
        mediaType: ["image"],
        success: (res) => addPaths((res.tempFiles || []).map((item) => item.tempFilePath))
      });
      return;
    }
    wx.chooseImage({
      count: 3,
      success: (res) => addPaths(res.tempFilePaths || [])
    });
  },

  submitReturnOrder() {
    const form = this.data.returnForm;
    const returnedQuantity = Number(form.returnedQuantity);
    const goodQuantity = Number(form.goodQuantity);
    const defectiveQuantity = Number(form.defectiveQuantity);
    if (!form.orderId || !form.actualReturnAt || !form.receivedByName.trim()) {
      wx.showToast({ title: "回厂字段未完整", icon: "none" });
      return;
    }
    if (Math.abs(returnedQuantity - goodQuantity - defectiveQuantity) > 0.0001) {
      wx.showToast({ title: "回厂数需等于良品+不良", icon: "none" });
      return;
    }
    if (splitAttachments(form.attachmentText).length === 0 && !form.notes.trim()) {
      wx.showToast({ title: "照片或备注必填", icon: "none" });
      return;
    }
    wx.showLoading({ title: "上传照片" });
    this.uploadAttachments(splitAttachments(form.attachmentText), {
      purpose: "OUTSOURCING",
      entityType: "OUTSOURCING_ORDER",
      entityId: form.orderId,
      category: "RETURN_ATTACHMENT"
    })
      .then((returnAttachmentUrls) => request(`/api/outsourcing-orders/${form.orderId}/return`, {
        method: "POST",
        data: {
          actualReturnAt: form.actualReturnAt,
          returnedQuantity,
          goodQuantity,
          defectiveQuantity,
          receivedByName: form.receivedByName.trim(),
          returnAttachmentUrls: mergeUnique(returnAttachmentUrls),
          notes: form.notes.trim()
        }
      }))
      .then(() => {
        wx.hideLoading();
        wx.showToast({ title: "已回厂", icon: "success" });
        this.cancelReturnForm();
        return this.loadData();
      })
      .catch(() => {
        wx.hideLoading();
        wx.showToast({ title: "回厂失败", icon: "none" });
      });
  }
});
