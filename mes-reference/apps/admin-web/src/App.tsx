import {
  AlertTriangle,
  BarChart3,
  Boxes,
  ClipboardCheck,
  Factory,
  PackageCheck,
  Plus,
  QrCode,
  RefreshCcw,
  Trash2,
  Truck,
  Upload
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";

const modules = [
  { key: "projects", name: "项目订单", icon: ClipboardCheck, desc: "订单、零件、交期、负责人" },
  { key: "production", name: "生产流转", icon: Factory, desc: "工艺路线、工序状态、设备工时" },
  { key: "warehouse", name: "仓库库存", icon: Boxes, desc: "原材料、在制品、成品、出入库" },
  { key: "quality", name: "品质检验", icon: PackageCheck, desc: "检验单、不良、返工、追溯" },
  { key: "outsourcing", name: "外发采购", icon: Truck, desc: "采购需求、外发、回厂、供应商" },
  { key: "labels", name: "扫码标签", icon: QrCode, desc: "二维码、PDF、流转标签" },
  { key: "files", name: "文件附件", icon: Upload, desc: "图片、图纸、Excel、标签文件" },
  { key: "sync", name: "只读同步", icon: RefreshCcw, desc: "旧小程序数据拉取、映射、预览" },
  { key: "notifications", name: "异常通知", icon: AlertTriangle, desc: "延期、不合格、到期提醒" },
  { key: "reports", name: "数据报表", icon: BarChart3, desc: "进度、品质、库存、交付分析" }
] as const;

const BASE_PROCESS_ROUTE = [
  { name: "开料", sequenceNo: 10 },
  { name: "CNC", sequenceNo: 20, requiresInspection: true },
  { name: "检验", sequenceNo: 50, requiresInspection: true }
] as const;

const OPTIONAL_PROCESS_STEPS = [
  { key: "heatTreatment", name: "热处理", sequenceNo: 30, requiresInspection: true },
  { key: "surfaceTreatment", name: "表面处理", sequenceNo: 40, requiresInspection: true }
] as const;

type ModuleKey = (typeof modules)[number]["key"];
type OptionalProcessStepKey = (typeof OPTIONAL_PROCESS_STEPS)[number]["key"];
type AnyRow = Record<string, any>;

type PartDraft = {
  id: string;
  name: string;
  quantity: string;
  materialRequirement: string;
  processNotes: string;
};

type ApiState = {
  customers: AnyRow[];
  users: AnyRow[];
  suppliers: AnyRow[];
  projects: AnyRow[];
  parts: AnyRow[];
  processTasks: AnyRow[];
  materialBatches: AnyRow[];
  inspections: AnyRow[];
  nonconformances: AnyRow[];
  outsourcingOrders: AnyRow[];
  files: AnyRow[];
  externalSystems: AnyRow[];
  externalMappings: AnyRow[];
  externalSyncRuns: AnyRow[];
  shipments: AnyRow[];
  notifications: AnyRow[];
  approvalRequests: AnyRow[];
  projectProgress?: AnyRow;
  qualityAnalysis?: AnyRow;
  warehouseAnalysis?: AnyRow;
  deliveryAnalysis?: AnyRow;
};

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:4000";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "草稿/待发出",
  SENT: "已外发",
  IN_PROGRESS: "外协加工中",
  RETURNED: "已回厂",
  INSPECTED: "已检验",
  OPEN: "待处理",
  CLOSED: "已关闭",
  CANCELLED: "已取消",
  PENDING: "待处理",
  ACTIVE: "进行中",
  DONE: "已完成",
  PASS: "合格",
  PARTIAL_PASS: "部分合格",
  FAIL: "不合格"
};

const TYPE_LABELS: Record<string, string> = {
  OUTSOURCING_RETURN: "回厂检验",
  MATERIAL_INBOUND: "来料检验",
  FIRST_ARTICLE: "首件检验",
  PROCESS: "过程检验",
  FINAL: "终检",
  OUTBOUND: "出货检验",
  CUSTOMER_COMPLAINT: "客诉",
  RETURN_REWORK: "返工复检"
};

async function requestJson(path: string, options: RequestInit = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message ?? `${path} ${response.status}`);
  return data;
}

async function uploadFiles(files: File[], fields: Record<string, string>) {
  if (files.length === 0) return [];
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value) formData.append(key, value);
  }
  for (const file of files) formData.append("file", file);
  const response = await fetch(`${API_BASE}/api/files/upload`, {
    method: "POST",
    body: formData
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message ?? `文件上传失败 ${response.status}`);
  return data.items ?? [];
}

function filesFromForm(form: FormData, fieldName: string) {
  return form
    .getAll(fieldName)
    .filter((item): item is File => item instanceof File && item.size > 0);
}

function pathsFromText(value: string) {
  return value
    .split(/[\n,，]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatDate(value?: string) {
  if (!value) return "-";
  return value.slice(0, 10);
}

function StatusBadge({ value }: { value?: string }) {
  return <span className="badge">{value ?? "-"}</span>;
}

function createPartDraft(): PartDraft {
  return {
    id: `part-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name: "",
    quantity: "1",
    materialRequirement: "",
    processNotes: ""
  };
}

function buildProcessRoute(selectedOptionalSteps: OptionalProcessStepKey[]) {
  const optionalSteps = OPTIONAL_PROCESS_STEPS.filter((step) => selectedOptionalSteps.includes(step.key));
  return [...BASE_PROCESS_ROUTE.slice(0, 2), ...optionalSteps, BASE_PROCESS_ROUTE[2]];
}

export function App() {
  const [activeModule, setActiveModule] = useState<ModuleKey>("projects");
  const [data, setData] = useState<ApiState>({
    customers: [],
    users: [],
    suppliers: [],
    projects: [],
    parts: [],
    processTasks: [],
    materialBatches: [],
    inspections: [],
    nonconformances: [],
    outsourcingOrders: [],
    files: [],
    externalSystems: [],
    externalMappings: [],
    externalSyncRuns: [],
    shipments: [],
    notifications: [],
    approvalRequests: []
  });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [selectedProject, setSelectedProject] = useState<AnyRow | null>(null);
  const [projectDetail, setProjectDetail] = useState<AnyRow | null>(null);
  const [timeline, setTimeline] = useState<AnyRow[]>([]);
  const [message, setMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const [creatingOutsourcing, setCreatingOutsourcing] = useState(false);
  const [sendingOutsourcing, setSendingOutsourcing] = useState(false);
  const [returningOutsourcing, setReturningOutsourcing] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [creatingExternalSystem, setCreatingExternalSystem] = useState(false);
  const [creatingSyncRun, setCreatingSyncRun] = useState(false);
  const [addingExternalMapping, setAddingExternalMapping] = useState(false);
  const [addingSyncRunItem, setAddingSyncRunItem] = useState(false);
  const [updatingQualityInspection, setUpdatingQualityInspection] = useState(false);
  const [closingNcr, setClosingNcr] = useState(false);
  const [completingProcessTask, setCompletingProcessTask] = useState(false);
  const [updatingApproval, setUpdatingApproval] = useState(false);
  const [partDrafts, setPartDrafts] = useState<PartDraft[]>([createPartDraft()]);
  const [selectedOptionalSteps, setSelectedOptionalSteps] = useState<OptionalProcessStepKey[]>([]);
  const [outsourcingProjectId, setOutsourcingProjectId] = useState("");
  const [outsourcingPartId, setOutsourcingPartId] = useState("");
  const [selectedExternalSyncRunId, setSelectedExternalSyncRunId] = useState("");
  const [externalSyncRunItems, setExternalSyncRunItems] = useState<AnyRow[]>([]);
  const [selectedQualityInspectionId, setSelectedQualityInspectionId] = useState("");
  const [qualityInspectionDetail, setQualityInspectionDetail] = useState<AnyRow | null>(null);

  async function load() {
    setStatus("loading");
    setError("");
    try {
      const [
        projects,
        customers,
        users,
        suppliers,
        parts,
        processTasks,
        materialBatches,
        inspections,
        nonconformances,
        outsourcingOrders,
        files,
        externalSystems,
        externalMappings,
        externalSyncRuns,
        shipments,
        notifications,
        approvalRequests,
        projectProgress,
        qualityAnalysis,
        warehouseAnalysis,
        deliveryAnalysis
      ] = await Promise.all([
        requestJson("/api/projects"),
        requestJson("/api/customers"),
        requestJson("/api/users?isActive=true"),
        requestJson("/api/suppliers"),
        requestJson("/api/parts"),
        requestJson("/api/process-tasks"),
        requestJson("/api/material-batches"),
        requestJson("/api/quality-inspections"),
        requestJson("/api/nonconformances"),
        requestJson("/api/outsourcing-orders"),
        requestJson("/api/files"),
        requestJson("/api/external-systems"),
        requestJson("/api/external-id-mappings"),
        requestJson("/api/external-sync-runs"),
        requestJson("/api/shipments"),
        requestJson("/api/notifications?status=PENDING"),
        requestJson("/api/approval-requests"),
        requestJson("/api/reports/project-progress"),
        requestJson("/api/reports/quality-analysis"),
        requestJson("/api/reports/warehouse-analysis"),
        requestJson("/api/reports/delivery-analysis")
      ]);

      setData({
        customers: customers.items ?? [],
        users: users.items ?? [],
        suppliers: suppliers.items ?? [],
        projects: projects.items ?? [],
        parts: parts.items ?? [],
        processTasks: processTasks.items ?? [],
        materialBatches: materialBatches.items ?? [],
        inspections: inspections.items ?? [],
        nonconformances: nonconformances.items ?? [],
        outsourcingOrders: outsourcingOrders.items ?? [],
        files: files.items ?? [],
        externalSystems: externalSystems.items ?? [],
        externalMappings: externalMappings.items ?? [],
        externalSyncRuns: externalSyncRuns.items ?? [],
        shipments: shipments.items ?? [],
        notifications: notifications.items ?? [],
        approvalRequests: approvalRequests.items ?? [],
        projectProgress: projectProgress.data,
        qualityAnalysis: qualityAnalysis.data,
        warehouseAnalysis: warehouseAnalysis.data,
        deliveryAnalysis: deliveryAnalysis.data
      });
      setStatus("ready");
    } catch (loadError) {
      setStatus("error");
      setError(loadError instanceof Error ? loadError.message : "API unavailable");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (activeModule === "sync" && !selectedExternalSyncRunId && data.externalSyncRuns.length > 0) {
      void loadExternalSyncRunItems(data.externalSyncRuns[0].id);
    }
  }, [activeModule, data.externalSyncRuns, selectedExternalSyncRunId]);

  async function openProject(project: AnyRow) {
    setSelectedProject(project);
    setProjectDetail(null);
    setTimeline([]);
    setActiveModule("projects");
    const [detail, projectTimeline] = await Promise.all([
      requestJson(`/api/projects/${project.id}`),
      requestJson(`/api/projects/${project.id}/timeline`)
    ]);
    setProjectDetail(detail.item);
    setTimeline(projectTimeline.items ?? []);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const projectNo = String(form.get("projectNo") ?? "").trim();
    const customerId = String(form.get("customerId") ?? "").trim();
    const dueDate = String(form.get("dueDate") ?? "").trim();
    const ownerUserId = String(form.get("ownerUserId") ?? "").trim();
    const processRoute = buildProcessRoute(selectedOptionalSteps);
    const parts = partDrafts.map((part, index) => ({
      partNo: `P-${String(index + 1).padStart(3, "0")}`,
      name: part.name.trim(),
      quantity: Number(part.quantity),
      unit: "pcs",
      materialRequirement: part.materialRequirement.trim(),
      processNotes: part.processNotes.trim(),
      processTasks: processRoute
    }));
    const hasInvalidPart = parts.some(
      (part) => !part.name || !Number.isFinite(part.quantity) || part.quantity <= 0 || !part.materialRequirement || !part.processNotes
    );
    if (!projectNo || !customerId || !dueDate || !ownerUserId || parts.length === 0 || hasInvalidPart) {
      setMessage("项目号、客户、交期、零件名称、数量、材料、加工要求、负责人都必须填写");
      return;
    }
    setCreating(true);
    setMessage("");
    try {
      const created = await requestJson("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          projectNo,
          customerId,
          name: `${projectNo} / ${parts[0].name}${parts.length > 1 ? ` 等 ${parts.length} 个零件` : ""}`,
          dueDate,
          ownerUserId,
          status: "ACTIVE",
          priority: "NORMAL",
          parts
        })
      });
      event.currentTarget.reset();
      setPartDrafts([createPartDraft()]);
      setSelectedOptionalSteps([]);
      setMessage(`已创建项目 ${created.item.projectNo}`);
      await load();
      await openProject(created.item);
    } catch (createError) {
      setMessage(createError instanceof Error ? createError.message : "创建失败");
    } finally {
      setCreating(false);
    }
  }

  function updatePartDraft(id: string, field: keyof Omit<PartDraft, "id">, value: string) {
    setPartDrafts((current) => current.map((part) => (part.id === id ? { ...part, [field]: value } : part)));
  }

  function addPartDraft() {
    setPartDrafts((current) => [...current, createPartDraft()]);
  }

  function removePartDraft(id: string) {
    setPartDrafts((current) => (current.length > 1 ? current.filter((part) => part.id !== id) : current));
  }

  function toggleOptionalStep(key: OptionalProcessStepKey) {
    setSelectedOptionalSteps((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    );
  }

  async function createOutsourcing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const outsourcingNo = String(form.get("outsourcingNo") ?? "").trim();
    const projectId = String(form.get("projectId") ?? "").trim();
    const partId = String(form.get("partId") ?? "").trim();
    const processTaskId = String(form.get("processTaskId") ?? "").trim();
    const supplierId = String(form.get("supplierId") ?? "").trim();
    const quantity = Number(form.get("quantity"));
    const expectedReturnAt = String(form.get("expectedReturnAt") ?? "").trim();

    if (!outsourcingNo || !projectId || !partId || !processTaskId || !supplierId || !quantity || !expectedReturnAt) {
      setMessage("外发单号、项目、零件、对应工序、供应商、数量、预计回厂日期都必须填写");
      return;
    }

    setCreatingOutsourcing(true);
    setMessage("");
    try {
      const created = await requestJson("/api/outsourcing-orders", {
        method: "POST",
        body: JSON.stringify({
          outsourcingNo,
          projectId,
          partId,
          processTaskId,
          supplierId,
          quantity,
          unit: "pcs",
          expectedReturnAt,
          status: "DRAFT"
        })
      });
      event.currentTarget.reset();
      setOutsourcingProjectId("");
      setOutsourcingPartId("");
      setMessage(`已创建外发单 ${created.item.outsourcingNo}`);
      await load();
    } catch (createError) {
      setMessage(createError instanceof Error ? createError.message : "创建外发单失败");
    } finally {
      setCreatingOutsourcing(false);
    }
  }

  async function sendOutsourcing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const outsourcingOrderId = String(form.get("outsourcingOrderId") ?? "").trim();
    const sentAt = String(form.get("sentAt") ?? "").trim();
    const contactName = String(form.get("contactName") ?? "").trim();
    const contactPhone = String(form.get("contactPhone") ?? "").trim();
    const logisticsNo = String(form.get("logisticsNo") ?? "").trim();
    const attachmentText = String(form.get("attachmentUrls") ?? "").trim();
    const notes = String(form.get("notes") ?? "").trim();
    const selectedFiles = filesFromForm(form, "attachmentFiles");
    const manualAttachmentUrls = pathsFromText(attachmentText);

    if (!outsourcingOrderId || !sentAt || !contactName || !contactPhone || !logisticsNo || (selectedFiles.length === 0 && manualAttachmentUrls.length === 0 && !notes)) {
      setMessage("发出外发单时，外发日期、联系人、联系电话、送货/物流单号必填，附件图片或备注至少填写一项");
      return;
    }

    setSendingOutsourcing(true);
    setMessage("");
    try {
      const uploadedFiles = await uploadFiles(selectedFiles, {
        purpose: "OUTSOURCING",
        entityType: "OUTSOURCING_ORDER",
        entityId: outsourcingOrderId,
        category: "SEND_ATTACHMENT"
      });
      const attachmentUrls = [...manualAttachmentUrls, ...uploadedFiles.map((file: AnyRow) => file.storagePath)];
      const sent = await requestJson(`/api/outsourcing-orders/${outsourcingOrderId}/send`, {
        method: "POST",
        body: JSON.stringify({
          sentAt,
          contactName,
          contactPhone,
          logisticsNo,
          attachmentUrls: attachmentUrls.length > 0 ? attachmentUrls : undefined,
          notes: notes || undefined
        })
      });
      event.currentTarget.reset();
      setMessage(`已发出外发单 ${sent.item.outsourcingNo}`);
      await load();
    } catch (sendError) {
      setMessage(sendError instanceof Error ? sendError.message : "发出外发单失败");
    } finally {
      setSendingOutsourcing(false);
    }
  }

  async function returnOutsourcing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const outsourcingOrderId = String(form.get("outsourcingOrderId") ?? "").trim();
    const actualReturnAt = String(form.get("actualReturnAt") ?? "").trim();
    const returnedQuantity = Number(form.get("returnedQuantity"));
    const goodQuantity = Number(form.get("goodQuantity"));
    const defectiveQuantity = Number(form.get("defectiveQuantity"));
    const receivedByName = String(form.get("receivedByName") ?? "").trim();
    const attachmentText = String(form.get("returnAttachmentUrls") ?? "").trim();
    const notes = String(form.get("notes") ?? "").trim();
    const selectedFiles = filesFromForm(form, "returnAttachmentFiles");
    const manualReturnAttachmentUrls = pathsFromText(attachmentText);

    if (!outsourcingOrderId || !actualReturnAt || !receivedByName || !Number.isFinite(returnedQuantity) || !Number.isFinite(goodQuantity) || !Number.isFinite(defectiveQuantity)) {
      setMessage("回厂登记时，实际回厂日期、回厂数量、良品数量、不良数量、签收人都必须填写");
      return;
    }
    if (Math.abs(returnedQuantity - goodQuantity - defectiveQuantity) >= 0.0001) {
      setMessage("回厂数量必须等于良品数量 + 不良数量");
      return;
    }
    if (selectedFiles.length === 0 && manualReturnAttachmentUrls.length === 0 && !notes) {
      setMessage("回厂照片或备注至少填写一项");
      return;
    }

    setReturningOutsourcing(true);
    setMessage("");
    try {
      const uploadedFiles = await uploadFiles(selectedFiles, {
        purpose: "OUTSOURCING",
        entityType: "OUTSOURCING_ORDER",
        entityId: outsourcingOrderId,
        category: "RETURN_ATTACHMENT"
      });
      const returnAttachmentUrls = [...manualReturnAttachmentUrls, ...uploadedFiles.map((file: AnyRow) => file.storagePath)];
      const returned = await requestJson(`/api/outsourcing-orders/${outsourcingOrderId}/return`, {
        method: "POST",
        body: JSON.stringify({
          actualReturnAt,
          returnedQuantity,
          goodQuantity,
          defectiveQuantity,
          receivedByName,
          returnAttachmentUrls: returnAttachmentUrls.length > 0 ? returnAttachmentUrls : undefined,
          notes: notes || undefined
        })
      });
      event.currentTarget.reset();
      setMessage(`已登记回厂 ${returned.item.outsourcingNo}`);
      await load();
    } catch (returnError) {
      setMessage(returnError instanceof Error ? returnError.message : "登记回厂失败");
    } finally {
      setReturningOutsourcing(false);
    }
  }

  async function uploadAdminFiles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const purpose = String(form.get("purpose") ?? "GENERAL");
    const entityType = String(form.get("entityType") ?? "").trim();
    const entityId = String(form.get("entityId") ?? "").trim();
    const category = String(form.get("category") ?? "").trim() || purpose;
    const uploadedBy = String(form.get("uploadedBy") ?? "").trim();
    const selectedFiles = filesFromForm(form, "files");

    if (selectedFiles.length === 0) {
      setMessage("请选择要上传的图片、Excel 或附件文件");
      return;
    }
    if ((entityType && !entityId) || (!entityType && entityId)) {
      setMessage("关联业务实体时，实体类型和实体 ID 需要一起填写");
      return;
    }

    setUploadingFiles(true);
    setMessage("");
    try {
      const uploaded = await uploadFiles(selectedFiles, {
        purpose,
        entityType,
        entityId,
        category,
        uploadedBy
      });
      event.currentTarget.reset();
      setMessage(`已上传 ${uploaded.length} 个文件`);
      await load();
    } catch (uploadError) {
      setMessage(uploadError instanceof Error ? uploadError.message : "上传文件失败");
    } finally {
      setUploadingFiles(false);
    }
  }

  async function createExternalSystemForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const systemCode = String(form.get("systemCode") ?? "").trim();
    const name = String(form.get("name") ?? "").trim();
    const systemType = String(form.get("systemType") ?? "MINI_PROGRAM");
    const baseUrl = String(form.get("baseUrl") ?? "").trim();
    const databaseType = String(form.get("databaseType") ?? "").trim();
    const notes = String(form.get("notes") ?? "").trim();

    if (!systemCode || !name) {
      setMessage("外部系统编码和名称必须填写");
      return;
    }

    setCreatingExternalSystem(true);
    setMessage("");
    try {
      const created = await requestJson("/api/external-systems", {
        method: "POST",
        body: JSON.stringify({
          systemCode,
          name,
          systemType,
          syncMode: "READ_ONLY",
          baseUrl: baseUrl || undefined,
          databaseType: databaseType || undefined,
          notes: notes || undefined,
          isActive: true
        })
      });
      event.currentTarget.reset();
      setMessage(`已保存只读数据源 ${created.item.systemCode}`);
      await load();
    } catch (syncError) {
      setMessage(syncError instanceof Error ? syncError.message : "保存只读数据源失败");
    } finally {
      setCreatingExternalSystem(false);
    }
  }

  async function createExternalSyncRunForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const externalSystemId = String(form.get("externalSystemId") ?? "").trim();
    const scope = String(form.get("scope") ?? "ALL").trim() || "ALL";
    const createdBy = String(form.get("createdBy") ?? "").trim();

    if (!externalSystemId) {
      setMessage("请选择只读同步来源");
      return;
    }

    setCreatingSyncRun(true);
    setMessage("");
    try {
      const created = await requestJson("/api/external-sync-runs", {
        method: "POST",
        body: JSON.stringify({
          externalSystemId,
          scope,
          createdBy: createdBy || undefined
        })
      });
      event.currentTarget.reset();
      if (created.item?.id) setSelectedExternalSyncRunId(created.item.id);
      setMessage(`已创建只读同步批次 ${created.item?.runNo ?? ""}`);
      await load();
      if (created.item?.id) await loadExternalSyncRunItems(created.item.id);
    } catch (syncError) {
      setMessage(syncError instanceof Error ? syncError.message : "创建同步批次失败");
    } finally {
      setCreatingSyncRun(false);
    }
  }

  async function createExternalMappingForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const externalSystemId = String(form.get("externalSystemId") ?? "").trim();
    const entityType = String(form.get("entityType") ?? "").trim();
    const internalEntityId = String(form.get("internalEntityId") ?? "").trim();
    const externalEntityId = String(form.get("externalEntityId") ?? "").trim();
    const externalEntityNo = String(form.get("externalEntityNo") ?? "").trim();

    if (!externalSystemId || !entityType || !externalEntityId) {
      setMessage("映射必须填写来源、实体类型和外部实体 ID");
      return;
    }

    setAddingExternalMapping(true);
    setMessage("");
    try {
      const created = await requestJson("/api/external-id-mappings", {
        method: "POST",
        body: JSON.stringify({
          externalSystemId,
          entityType,
          internalEntityId: internalEntityId || undefined,
          externalEntityId,
          externalEntityNo: externalEntityNo || undefined,
          syncDirection: "INBOUND",
          rawSnapshot: {}
        })
      });
      event.currentTarget.reset();
      setMessage(`已保存外部映射 ${created.item.externalEntityId}`);
      await load();
    } catch (syncError) {
      setMessage(syncError instanceof Error ? syncError.message : "保存外部映射失败");
    } finally {
      setAddingExternalMapping(false);
    }
  }

  async function loadExternalSyncRunItems(syncRunId: string) {
    setSelectedExternalSyncRunId(syncRunId);
    if (!syncRunId) {
      setExternalSyncRunItems([]);
      return;
    }
    try {
      const result = await requestJson(`/api/external-sync-runs/${syncRunId}/items`);
      setExternalSyncRunItems(result.items ?? []);
    } catch (syncError) {
      setMessage(syncError instanceof Error ? syncError.message : "加载同步明细失败");
    }
  }

  async function createExternalSyncRunItemForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const syncRunId = String(form.get("syncRunId") ?? "").trim();
    const entityType = String(form.get("entityType") ?? "").trim();
    const externalEntityId = String(form.get("externalEntityId") ?? "").trim();
    const internalEntityId = String(form.get("internalEntityId") ?? "").trim();
    const action = String(form.get("action") ?? "MATCH");
    const statusValue = String(form.get("status") ?? "PENDING");
    const rawText = String(form.get("rawData") ?? "").trim();

    if (!syncRunId || !entityType || !externalEntityId || !action) {
      setMessage("同步预览明细必须填写批次、实体类型、外部实体 ID 和动作");
      return;
    }

    let rawData: unknown = {};
    if (rawText) {
      try {
        rawData = JSON.parse(rawText);
      } catch (_error) {
        setMessage("原始数据快照必须是合法 JSON");
        return;
      }
    }

    setAddingSyncRunItem(true);
    setMessage("");
    try {
      await requestJson(`/api/external-sync-runs/${syncRunId}/items`, {
        method: "POST",
        body: JSON.stringify({
          entityType,
          externalEntityId,
          internalEntityId: internalEntityId || undefined,
          action,
          status: statusValue,
          rawData
        })
      });
      event.currentTarget.reset();
      setMessage("已添加只读同步预览明细");
      await loadExternalSyncRunItems(syncRunId);
    } catch (syncError) {
      setMessage(syncError instanceof Error ? syncError.message : "添加同步预览明细失败");
    } finally {
      setAddingSyncRunItem(false);
    }
  }

  async function openQualityInspection(inspectionId: string) {
    setSelectedQualityInspectionId(inspectionId);
    setQualityInspectionDetail(null);
    if (!inspectionId) return;
    try {
      const detail = await requestJson(`/api/quality-inspections/${inspectionId}`);
      setQualityInspectionDetail(detail.item);
    } catch (detailError) {
      setMessage(detailError instanceof Error ? detailError.message : "加载检验单失败");
    }
  }

  async function updateReturnInspection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!qualityInspectionDetail) {
      setMessage("请先选择一张待检验的回厂检验单");
      return;
    }

    const form = new FormData(event.currentTarget);
    const inspectedAt = String(form.get("inspectedAt") ?? "").trim();
    const inspectorUserId = String(form.get("inspectorUserId") ?? "").trim();
    const result = String(form.get("result") ?? "").trim();
    const disposition = String(form.get("disposition") ?? "").trim();
    const defectReason = String(form.get("defectReason") ?? "").trim();
    const attachmentText = String(form.get("inspectionAttachmentUrls") ?? "").trim();
    const notes = String(form.get("notes") ?? "").trim();
    const selectedFiles = filesFromForm(form, "inspectionAttachmentFiles");
    const manualInspectionAttachmentUrls = pathsFromText(attachmentText);
    const items = (qualityInspectionDetail.items ?? []).map((item: AnyRow, index: number) => {
      const itemResult = String(form.get(`itemResult-${item.id}`) ?? "").trim();
      const itemDefectReason = String(form.get(`itemDefectReason-${item.id}`) ?? "").trim();
      const itemNotes = String(form.get(`itemNotes-${item.id}`) ?? "").trim();
      return {
        itemName: item.itemName,
        standard: item.standard,
        tolerance: item.tolerance,
        measuredValue: item.measuredValue,
        sampleQuantity: item.sampleQuantity,
        defectiveQuantity: item.defectiveQuantity,
        result: itemResult,
        defectReason: itemDefectReason || (itemResult === "FAIL" ? defectReason : undefined),
        notes: itemNotes || undefined,
        sortOrder: index + 1
      };
    });

    if (!inspectedAt || !inspectorUserId || !result || !disposition || items.some((item: AnyRow) => !item.result)) {
      setMessage("检验日期、检验员、检验结果、处理方式、各检验项结论都必须填写");
      return;
    }
    if (result !== "PASS" && !defectReason && !items.some((item: AnyRow) => item.defectReason)) {
      setMessage("检验结果不是合格时，必须填写不良原因");
      return;
    }
    if (selectedFiles.length === 0 && manualInspectionAttachmentUrls.length === 0 && !notes) {
      setMessage("检验照片或备注至少填写一项");
      return;
    }

    setUpdatingQualityInspection(true);
    setMessage("");
    try {
      const uploadedFiles = await uploadFiles(selectedFiles, {
        purpose: "QUALITY",
        entityType: "QUALITY_INSPECTION",
        entityId: qualityInspectionDetail.id,
        category: "INSPECTION_ATTACHMENT"
      });
      const inspectionAttachmentUrls = [...manualInspectionAttachmentUrls, ...uploadedFiles.map((file: AnyRow) => file.storagePath)];
      await requestJson(`/api/quality-inspections/${qualityInspectionDetail.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          result,
          disposition,
          inspectorUserId,
          inspectedAt,
          inspectionAttachmentUrls: inspectionAttachmentUrls.length > 0 ? inspectionAttachmentUrls : undefined,
          notes: [defectReason ? `不良原因：${defectReason}` : "", notes].filter(Boolean).join("\n") || undefined
        })
      });
      await requestJson(`/api/quality-inspections/${qualityInspectionDetail.id}/items`, {
        method: "POST",
        body: JSON.stringify({ items })
      });
      event.currentTarget.reset();
      setSelectedQualityInspectionId("");
      setQualityInspectionDetail(null);
      setMessage(`已录入检验结果 ${qualityInspectionDetail.inspectionNo}`);
      await load();
    } catch (updateError) {
      setMessage(updateError instanceof Error ? updateError.message : "录入检验结果失败");
    } finally {
      setUpdatingQualityInspection(false);
    }
  }

  async function closeNcr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ncrId = String(form.get("ncrId") ?? "").trim();
    const ownerUserId = String(form.get("ownerUserId") ?? "").trim();
    const confirmedByUserId = String(form.get("confirmedByUserId") ?? "").trim();
    const rootCauseAnalysis = String(form.get("rootCauseAnalysis") ?? "").trim();
    const disposition = String(form.get("disposition") ?? "").trim();
    const correctiveActions = String(form.get("correctiveActions") ?? "").trim();
    const completedAt = String(form.get("completedAt") ?? "").trim();
    const closedByUserId = String(form.get("closedByUserId") ?? "").trim();
    const closeConfirmation = String(form.get("closeConfirmation") ?? "").trim();

    if (
      !ncrId ||
      !ownerUserId ||
      !confirmedByUserId ||
      !rootCauseAnalysis ||
      !disposition ||
      !correctiveActions ||
      !completedAt ||
      !closedByUserId ||
      !closeConfirmation
    ) {
      setMessage("责任人确认、原因分析、处置方式、整改措施、完成日期、关闭确认都必须填写");
      return;
    }

    setClosingNcr(true);
    setMessage("");
    try {
      const updated = await requestJson(`/api/nonconformances/${ncrId}`, {
        method: "PATCH",
        body: JSON.stringify({
          ownerUserId,
          confirmedByUserId,
          confirmedAt: new Date().toISOString(),
          rootCauseAnalysis,
          disposition,
          correctiveActions,
          completedAt,
          closedByUserId,
          closeConfirmation,
          status: "CLOSED"
        })
      });
      event.currentTarget.reset();
      setMessage(`已关闭 NCR ${updated.item.ncrNo}`);
      await load();
    } catch (closeError) {
      setMessage(closeError instanceof Error ? closeError.message : "关闭 NCR 失败");
    } finally {
      setClosingNcr(false);
    }
  }

  async function completeProcessTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const processTaskId = String(form.get("processTaskId") ?? "").trim();
    const reporterUserId = String(form.get("reporterUserId") ?? "").trim();
    const completedQuantity = Number(form.get("completedQuantity"));
    const defectiveQuantity = Number(form.get("defectiveQuantity"));
    const laborHours = Number(form.get("laborHours"));
    const notes = String(form.get("notes") ?? "").trim();

    if (!processTaskId || !Number.isFinite(completedQuantity) || completedQuantity < 0 || !Number.isFinite(defectiveQuantity) || defectiveQuantity < 0) {
      setMessage("工序、完成数量、不良数量都必须填写，数量不能小于 0");
      return;
    }

    setCompletingProcessTask(true);
    setMessage("");
    try {
      const updated = await requestJson(`/api/process-tasks/${processTaskId}/complete`, {
        method: "POST",
        body: JSON.stringify({
          reporterUserId: reporterUserId || undefined,
          completedQuantity,
          defectiveQuantity,
          laborHours: Number.isFinite(laborHours) && laborHours >= 0 ? laborHours : undefined,
          notes: notes || undefined
        })
      });
      event.currentTarget.reset();
      setMessage(`已完成工序 ${updated.item.name}`);
      await load();
    } catch (completeError) {
      setMessage(completeError instanceof Error ? completeError.message : "工序完工失败");
    } finally {
      setCompletingProcessTask(false);
    }
  }

  async function submitApproval(event: FormEvent<HTMLFormElement>, action: "approve" | "reject") {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const approvalId = String(form.get("approvalId") ?? "").trim();
    const approverUserId = String(form.get("approverUserId") ?? "").trim();
    const comment = String(form.get("comment") ?? "").trim();
    if (!approvalId) {
      setMessage("请选择审批单");
      return;
    }

    setUpdatingApproval(true);
    setMessage("");
    try {
      const updated = await requestJson(`/api/approval-requests/${approvalId}/${action}`, {
        method: "POST",
        body: JSON.stringify({
          approverUserId: approverUserId || undefined,
          comment: comment || undefined
        })
      });
      event.currentTarget.reset();
      setMessage(`${action === "approve" ? "已审批通过" : "已审批拒绝"} ${updated.item.approvalNo}`);
      await load();
    } catch (approvalError) {
      setMessage(approvalError instanceof Error ? approvalError.message : "审批操作失败");
    } finally {
      setUpdatingApproval(false);
    }
  }

  const outsourcingParts = useMemo(
    () => data.parts.filter((part) => part.projectId === outsourcingProjectId),
    [data.parts, outsourcingProjectId]
  );

  const outsourcingTasks = useMemo(
    () => data.processTasks.filter((task) => task.partId === outsourcingPartId),
    [data.processTasks, outsourcingPartId]
  );

  const outsourcingSuppliers = useMemo(() => {
    const filtered = data.suppliers.filter((supplier) => supplier.supplierType === "OUTSOURCING");
    return filtered.length > 0 ? filtered : data.suppliers;
  }, [data.suppliers]);

  const draftOutsourcingOrders = useMemo(
    () => data.outsourcingOrders.filter((order) => order.status === "DRAFT"),
    [data.outsourcingOrders]
  );

  const returnableOutsourcingOrders = useMemo(
    () => data.outsourcingOrders.filter((order) => ["SENT", "IN_PROGRESS"].includes(order.status)),
    [data.outsourcingOrders]
  );

  const pendingQualityResultInspections = useMemo(
    () => data.inspections.filter((inspection) => ["OUTSOURCING_RETURN", "RETURN_REWORK"].includes(inspection.inspectionType) && inspection.result === "PENDING"),
    [data.inspections]
  );

  const openNcrs = useMemo(
    () => data.nonconformances.filter((ncr) => !["CLOSED", "CANCELLED"].includes(ncr.status)),
    [data.nonconformances]
  );

  const completableProcessTasks = useMemo(
    () => data.processTasks.filter((task) => !["COMPLETED", "CANCELLED"].includes(task.status)),
    [data.processTasks]
  );

  const pendingManagementApprovals = useMemo(
    () => data.approvalRequests.filter((approval) => approval.status === "PENDING" && approval.approvalType === "SECONDARY_NCR_MANAGEMENT"),
    [data.approvalRequests]
  );

  const metrics = useMemo(
    () => [
      { label: "进行中项目", value: data.projectProgress?.summary?.activeCount ?? data.projects.length },
      { label: "待处理通知", value: data.notifications.length },
      { label: "待审批", value: pendingManagementApprovals.length },
      {
        label: "外发在途",
        value: data.outsourcingOrders.filter((item) => ["SENT", "IN_PROGRESS"].includes(item.status)).length
      },
      { label: "库存批次", value: data.materialBatches.length }
    ],
    [data]
  );

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">工程管理</div>
        <nav>
          {modules.map((item) => (
            <button
              className={activeModule === item.key ? "active" : ""}
              key={item.key}
              type="button"
              onClick={() => setActiveModule(item.key)}
              title={item.desc}
            >
              <item.icon size={18} />
              <span>{item.name}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">完整业务闭环基础版</p>
            <h1>{modules.find((item) => item.key === activeModule)?.name}</h1>
          </div>
          <div className="toolbar">
            <button className="icon-button" type="button" onClick={() => void load()} title="刷新数据">
              <RefreshCcw size={17} />
              <span>刷新</span>
            </button>
            <span className={`status ${status}`}>
              {status === "ready" ? "API 已连接" : status === "loading" ? "加载中" : "API 未连接"}
            </span>
          </div>
        </header>

        {status === "error" && <div className="notice">后台 API 暂不可用：{error}</div>}
        {message && <div className="toast">{message}</div>}

        <section className="metrics">
          {metrics.map((item) => (
            <article key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </article>
          ))}
        </section>

        {activeModule === "projects" && (
          <section className="content-grid">
            <div className="panel wide">
              <div className="panel-title">
                <h2>项目流转</h2>
                <span>{data.projects.length} 项</span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>项目号</th>
                    <th>项目</th>
                    <th>状态</th>
                    <th>交期</th>
                    <th>负责人</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.projects.map((project) => (
                    <tr key={project.id}>
                      <td>{project.projectNo}</td>
                      <td>{project.name}</td>
                      <td><StatusBadge value={project.status} /></td>
                      <td>{formatDate(project.dueDate)}</td>
                      <td>{project.ownerName ?? "-"}</td>
                      <td>
                        <button className="text-button" type="button" onClick={() => void openProject(project)}>
                          查看详情
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.projects.length === 0 && (
                    <tr>
                      <td colSpan={6}>暂无项目数据</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="panel">
              <div className="panel-title">
                <h2>快速新建项目</h2>
              </div>
              <form className="form" onSubmit={(event) => void createProject(event)}>
                <label>
                  项目号 *
                  <input name="projectNo" placeholder="PRJ-2026-001" required />
                </label>
                <label>
                  客户 *
                  <select name="customerId" required defaultValue="">
                    <option value="" disabled>选择客户</option>
                    {data.customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>{customer.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  交期 *
                  <input name="dueDate" type="date" required />
                </label>
                <label>
                  负责人 *
                  <select name="ownerUserId" required defaultValue="">
                    <option value="" disabled>选择负责人</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <div className="part-editor">
                  <div className="part-editor-title">
                    <strong>零件明细 *</strong>
                    <button className="icon-button compact" type="button" onClick={addPartDraft}>
                      <Plus size={15} />
                      <span>添加零件</span>
                    </button>
                  </div>
                  <div className="route-hint">
                    共用工艺路线：{buildProcessRoute(selectedOptionalSteps).map((step) => step.name).join(" → ")}
                  </div>
                  <div className="option-group">
                    <span>可选外发 / 特殊环节</span>
                    <p>仅生成工序，不自动生成外发单；外发单由采购 / 外协人员后续创建。</p>
                    <div className="option-grid">
                      {OPTIONAL_PROCESS_STEPS.map((step) => (
                        <label className="check-option" key={step.key}>
                          <input
                            checked={selectedOptionalSteps.includes(step.key)}
                            type="checkbox"
                            onChange={() => toggleOptionalStep(step.key)}
                          />
                          <span>{step.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  {partDrafts.map((part, index) => (
                    <div className="part-draft" key={part.id}>
                      <div className="part-draft-head">
                        <strong>零件 {index + 1}</strong>
                        <button
                          className="icon-only"
                          disabled={partDrafts.length === 1}
                          type="button"
                          onClick={() => removePartDraft(part.id)}
                          title="删除零件"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <label>
                        零件名称 *
                        <input
                          placeholder="定位夹具底板"
                          required
                          value={part.name}
                          onChange={(event) => updatePartDraft(part.id, "name", event.target.value)}
                        />
                      </label>
                      <label>
                        数量 *
                        <input
                          min="0.001"
                          placeholder="1"
                          required
                          step="0.001"
                          type="number"
                          value={part.quantity}
                          onChange={(event) => updatePartDraft(part.id, "quantity", event.target.value)}
                        />
                      </label>
                      <label>
                        材料 *
                        <input
                          placeholder="AL6061-T6 板材"
                          required
                          value={part.materialRequirement}
                          onChange={(event) => updatePartDraft(part.id, "materialRequirement", event.target.value)}
                        />
                      </label>
                      <label>
                        加工要求 *
                        <textarea
                          placeholder="CNC 加工、表面处理、检验要求等"
                          required
                          value={part.processNotes}
                          onChange={(event) => updatePartDraft(part.id, "processNotes", event.target.value)}
                        />
                      </label>
                    </div>
                  ))}
                </div>
                <button className="primary-button" disabled={creating} type="submit">
                  {creating ? "创建中" : "创建项目"}
                </button>
              </form>
            </div>

            <div className="panel">
              <div className="panel-title">
                <h2>项目详情</h2>
                <span>{selectedProject?.projectNo ?? "未选择"}</span>
              </div>
              {projectDetail ? (
                <div className="detail-stack">
                  <div><span>客户</span><strong>{projectDetail.customerName ?? "-"}</strong></div>
                  <div><span>零件数</span><strong>{projectDetail.parts?.length ?? 0}</strong></div>
                  <div><span>备注</span><strong>{projectDetail.remark ?? "-"}</strong></div>
                  <div className="timeline">
                    {timeline.slice(0, 5).map((item, index) => (
                      <p key={`${item.eventType}-${item.occurredAt}-${index}`}>{item.eventType} · {item.title}</p>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="empty">点击项目行的“查看详情”</p>
              )}
            </div>
          </section>
        )}

        {activeModule === "production" && (
          <section className="content-grid">
            <DataPanel title="生产工序" rows={data.processTasks} columns={["projectNo", "partNo", "name", "status", "assignedUserName", "completedQuantity", "defectiveQuantity", "actualFinishAt"]} />
            <div className="panel">
              <div className="panel-title">
                <h2>工序完工登记</h2>
                <span>{completableProcessTasks.length} 道待完成</span>
              </div>
              <form className="form" onSubmit={(event) => void completeProcessTask(event)}>
                <label>
                  工序 *
                  <select name="processTaskId" required defaultValue="">
                    <option value="" disabled>选择工序</option>
                    {completableProcessTasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.projectNo} / {task.partNo} / {task.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  汇报人
                  <select name="reporterUserId" defaultValue="">
                    <option value="">不指定</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  完成数量 *
                  <input min="0" name="completedQuantity" placeholder="1" required step="0.001" type="number" />
                </label>
                <label>
                  不良数量 *
                  <input min="0" name="defectiveQuantity" placeholder="0" required step="0.001" type="number" />
                </label>
                <label>
                  工时
                  <input min="0" name="laborHours" placeholder="0" step="0.01" type="number" />
                </label>
                <label>
                  备注
                  <textarea name="notes" placeholder="完工情况、异常说明或交接备注" />
                </label>
                <button className="primary-button" disabled={completingProcessTask} type="submit">
                  {completingProcessTask ? "登记中" : "登记完工"}
                </button>
              </form>
            </div>
          </section>
        )}
        {activeModule === "warehouse" && (
          <DataPanel title="原材料批次" rows={data.materialBatches} columns={["batchNo", "materialName", "specification", "remainingQuantity", "location", "status"]} />
        )}
        {activeModule === "quality" && (
          <section className="content-grid">
            <DataPanel title="品质检验" rows={data.inspections} columns={["inspectionNo", "inspectionType", "projectNo", "partNo", "supplierName", "sampleQuantity", "defectiveQuantity", "result", "disposition"]} />
            <DataPanel title="品质异常单 / NCR" rows={data.nonconformances} columns={["ncrNo", "ncrLevel", "parentNcrNo", "inspectionNo", "projectNo", "partNo", "severity", "defectReason", "disposition", "ownerName", "rootCauseAnalysis", "correctiveActions", "generatedReworkTaskName", "generatedReworkInspectionNo", "generatedReturnOutsourcingNo", "completedAt", "closedByName", "status"]} />
            <DataPanel title="管理层审批" rows={data.approvalRequests} columns={["approvalNo", "approvalType", "entityNo", "status", "requesterName", "requestedAt", "completedAt"]} />
            <div className="panel">
              <div className="panel-title">
                <h2>录入检验结果</h2>
                <span>{pendingQualityResultInspections.length} 张待检</span>
              </div>
              <form className="form" onSubmit={(event) => void updateReturnInspection(event)}>
                <label>
                  检验单 *
                  <select
                    name="inspectionId"
                    required
                    value={selectedQualityInspectionId}
                    onChange={(event) => void openQualityInspection(event.target.value)}
                  >
                    <option value="" disabled>选择待检验单</option>
                    {pendingQualityResultInspections.map((inspection) => (
                      <option key={inspection.id} value={inspection.id}>
                        {TYPE_LABELS[inspection.inspectionType] ?? inspection.inspectionType} / {inspection.inspectionNo} / {inspection.projectNo} / {inspection.partNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  检验日期 *
                  <input name="inspectedAt" required type="date" />
                </label>
                <label>
                  检验员 *
                  <select name="inspectorUserId" required defaultValue="">
                    <option value="" disabled>选择检验员</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  检验结果 *
                  <select name="result" required defaultValue="">
                    <option value="" disabled>选择结果</option>
                    <option value="PASS">合格</option>
                    <option value="PARTIAL_PASS">部分合格</option>
                    <option value="FAIL">不合格</option>
                  </select>
                </label>
                <label>
                  处理方式 *
                  <select name="disposition" required defaultValue="">
                    <option value="" disabled>选择处理方式</option>
                    <option value="ACCEPT">接收</option>
                    <option value="CONCESSION_ACCEPT">让步接收</option>
                    <option value="REWORK">返工</option>
                    <option value="SCRAP">报废</option>
                    <option value="RETURN_TO_SUPPLIER">退供应商</option>
                  </select>
                </label>
                {qualityInspectionDetail && (
                  <div className="part-editor">
                    <div className="part-editor-title">
                      <strong>检验项结论 *</strong>
                    </div>
                    {(qualityInspectionDetail.items ?? []).map((item: AnyRow) => (
                      <div className="part-draft" key={item.id}>
                        <div className="part-draft-head">
                          <strong>{item.itemName}</strong>
                        </div>
                        <label>
                          结论 *
                          <select name={`itemResult-${item.id}`} required defaultValue="">
                            <option value="" disabled>选择结论</option>
                            <option value="PASS">合格</option>
                            <option value="FAIL">不合格</option>
                            <option value="NA">不适用</option>
                          </select>
                        </label>
                        <label>
                          不良原因
                          <input name={`itemDefectReason-${item.id}`} placeholder="该项不合格时填写" />
                        </label>
                        <label>
                          项目备注
                          <textarea name={`itemNotes-${item.id}`} placeholder={item.standard ?? "按要求检验"} />
                        </label>
                      </div>
                    ))}
                  </div>
                )}
                <label>
                  不良原因
                  <textarea name="defectReason" placeholder="不合格或部分合格时必填" />
                </label>
                <label>
                  检验照片
                  <input accept="image/*" multiple name="inspectionAttachmentFiles" type="file" />
                </label>
                <label>
                  已有照片路径
                  <textarea name="inspectionAttachmentUrls" placeholder="已有 storagePath 或外部链接，多个用逗号或换行分隔" />
                </label>
                <label>
                  备注
                  <textarea name="notes" placeholder="检验照片或备注至少填写一项" />
                </label>
                <button className="primary-button" disabled={updatingQualityInspection} type="submit">
                  {updatingQualityInspection ? "保存中" : "保存检验结果"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>NCR 处理闭环</h2>
                <span>{openNcrs.length} 张待关闭</span>
              </div>
              <form className="form" onSubmit={(event) => void closeNcr(event)}>
                <label>
                  品质异常单 *
                  <select name="ncrId" required defaultValue="">
                    <option value="" disabled>选择待关闭 NCR</option>
                    {openNcrs.map((ncr) => (
                      <option key={ncr.id} value={ncr.id}>
                        {ncr.ncrNo} / {ncr.projectNo} / {ncr.partNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  责任人 *
                  <select name="ownerUserId" required defaultValue="">
                    <option value="" disabled>选择责任人</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  责任人确认 *
                  <select name="confirmedByUserId" required defaultValue="">
                    <option value="" disabled>选择确认人</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  原因分析 *
                  <textarea name="rootCauseAnalysis" placeholder="填写发生原因、责任归属、影响范围" required />
                </label>
                <label>
                  处理方式 *
                  <select name="disposition" required defaultValue="">
                    <option value="" disabled>选择处理方式</option>
                    <option value="REWORK">返工</option>
                    <option value="RETURN_TO_SUPPLIER">退供应商</option>
                    <option value="CONCESSION_ACCEPT">让步接收</option>
                    <option value="SCRAP">报废</option>
                  </select>
                </label>
                <label>
                  整改措施 *
                  <textarea name="correctiveActions" placeholder="填写返工、退供应商、预防复发等措施" required />
                </label>
                <label>
                  完成日期 *
                  <input name="completedAt" required type="date" />
                </label>
                <label>
                  关闭确认人 *
                  <select name="closedByUserId" required defaultValue="">
                    <option value="" disabled>选择关闭确认人</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  关闭确认 *
                  <textarea name="closeConfirmation" placeholder="填写确认结果、验证记录或备注" required />
                </label>
                <button className="primary-button" disabled={closingNcr} type="submit">
                  {closingNcr ? "关闭中" : "关闭 NCR"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>二次 NCR 审批</h2>
                <span>{pendingManagementApprovals.length} 张待审</span>
              </div>
              <form
                className="form"
                onSubmit={(event) => {
                  const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
                  void submitApproval(event, submitter?.value === "reject" ? "reject" : "approve");
                }}
              >
                <label>
                  审批单 *
                  <select name="approvalId" required defaultValue="">
                    <option value="" disabled>选择待审批单</option>
                    {pendingManagementApprovals.map((approval) => (
                      <option key={approval.id} value={approval.id}>
                        {approval.approvalNo} / {approval.entityNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  审批人
                  <select name="approverUserId" defaultValue="">
                    <option value="">不指定</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  审批意见
                  <textarea name="comment" placeholder="管理层审批意见" />
                </label>
                <div className="action-row">
                  <button className="primary-button" disabled={updatingApproval} type="submit">
                    {updatingApproval ? "处理中" : "审批通过"}
                  </button>
                  <button className="ghost-button" disabled={updatingApproval} type="submit" value="reject">
                    拒绝
                  </button>
                </div>
              </form>
            </div>
          </section>
        )}
        {activeModule === "outsourcing" && (
          <section className="content-grid">
            <DataPanel title="外发订单" rows={data.outsourcingOrders} columns={["outsourcingNo", "projectNo", "partNo", "processName", "supplierName", "quantity", "status", "sentAt", "logisticsNo", "expectedReturnAt", "actualReturnAt", "returnedQuantity", "returnGoodQuantity", "returnDefectiveQuantity"]} />
            <div className="panel">
              <div className="panel-title">
                <h2>手动创建外发单</h2>
                <span>必填</span>
              </div>
              <form className="form" onSubmit={(event) => void createOutsourcing(event)}>
                <label>
                  外发单号 *
                  <input name="outsourcingNo" placeholder="OS-2026-001" required />
                </label>
                <label>
                  项目 *
                  <select
                    name="projectId"
                    required
                    value={outsourcingProjectId}
                    onChange={(event) => {
                      setOutsourcingProjectId(event.target.value);
                      setOutsourcingPartId("");
                    }}
                  >
                    <option value="" disabled>选择项目</option>
                    {data.projects.map((project) => (
                      <option key={project.id} value={project.id}>{project.projectNo} / {project.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  零件 *
                  <select
                    name="partId"
                    required
                    value={outsourcingPartId}
                    onChange={(event) => setOutsourcingPartId(event.target.value)}
                  >
                    <option value="" disabled>选择零件</option>
                    {outsourcingParts.map((part) => (
                      <option key={part.id} value={part.id}>{part.partNo} / {part.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  对应工序 *
                  <select name="processTaskId" required defaultValue="">
                    <option value="" disabled>选择工序</option>
                    {outsourcingTasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.sequenceNo} / {task.name} / {task.status}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  供应商 *
                  <select name="supplierId" required defaultValue="">
                    <option value="" disabled>选择供应商</option>
                    {outsourcingSuppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  数量 *
                  <input min="0.001" name="quantity" placeholder="1" required step="0.001" type="number" />
                </label>
                <label>
                  预计回厂日期 *
                  <input name="expectedReturnAt" required type="date" />
                </label>
                <button className="primary-button" disabled={creatingOutsourcing} type="submit">
                  {creatingOutsourcing ? "创建中" : "创建外发单"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>发出草稿外发单</h2>
                <span>{draftOutsourcingOrders.length} 张草稿</span>
              </div>
              <form className="form" onSubmit={(event) => void sendOutsourcing(event)}>
                <label>
                  外发单 *
                  <select name="outsourcingOrderId" required defaultValue="">
                    <option value="" disabled>选择草稿外发单</option>
                    {draftOutsourcingOrders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.outsourcingNo} / {order.projectNo} / {order.partNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  外发日期 *
                  <input name="sentAt" required type="date" />
                </label>
                <label>
                  联系人 *
                  <input name="contactName" placeholder="供应商联系人" required />
                </label>
                <label>
                  联系电话 *
                  <input name="contactPhone" placeholder="手机号或座机" required />
                </label>
                <label>
                  送货/物流单号 *
                  <input name="logisticsNo" placeholder="送货单号或物流单号" required />
                </label>
                <label>
                  附件图片
                  <input accept="image/*" multiple name="attachmentFiles" type="file" />
                </label>
                <label>
                  已有附件路径
                  <textarea name="attachmentUrls" placeholder="已有 storagePath 或外部链接，多个用逗号或换行分隔" />
                </label>
                <label>
                  备注
                  <textarea name="notes" placeholder="附件图片或备注至少填写一项" />
                </label>
                <button className="primary-button" disabled={sendingOutsourcing} type="submit">
                  {sendingOutsourcing ? "发出中" : "发出外发单"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>外发回厂登记</h2>
                <span>{returnableOutsourcingOrders.length} 张在途</span>
              </div>
              <form className="form" onSubmit={(event) => void returnOutsourcing(event)}>
                <label>
                  外发单 *
                  <select name="outsourcingOrderId" required defaultValue="">
                    <option value="" disabled>选择已外发单</option>
                    {returnableOutsourcingOrders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.outsourcingNo} / {order.projectNo} / {order.partNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  实际回厂日期 *
                  <input name="actualReturnAt" required type="date" />
                </label>
                <label>
                  回厂数量 *
                  <input min="0" name="returnedQuantity" placeholder="1" required step="0.001" type="number" />
                </label>
                <label>
                  良品数量 *
                  <input min="0" name="goodQuantity" placeholder="1" required step="0.001" type="number" />
                </label>
                <label>
                  不良数量 *
                  <input min="0" name="defectiveQuantity" placeholder="0" required step="0.001" type="number" />
                </label>
                <label>
                  签收人 *
                  <input name="receivedByName" placeholder="签收人姓名" required />
                </label>
                <label>
                  回厂照片
                  <input accept="image/*" multiple name="returnAttachmentFiles" type="file" />
                </label>
                <label>
                  已有照片路径
                  <textarea name="returnAttachmentUrls" placeholder="已有 storagePath 或外部链接，多个用逗号或换行分隔" />
                </label>
                <label>
                  备注
                  <textarea name="notes" placeholder="回厂照片或备注至少填写一项" />
                </label>
                <button className="primary-button" disabled={returningOutsourcing} type="submit">
                  {returningOutsourcing ? "登记中" : "登记回厂"}
                </button>
              </form>
            </div>
          </section>
        )}
        {activeModule === "labels" && (
          <section className="panel">
            <div className="panel-title"><h2>扫码标签</h2><span>基础版</span></div>
            <p className="empty">二维码生成和打印接口已建好，下一步接标签预览与打印按钮。</p>
          </section>
        )}
        {activeModule === "files" && (
          <section className="content-grid">
            <DataPanel title="文件附件" rows={data.files} columns={["originalName", "storagePath", "mimeType", "sizeBytes", "uploaderName", "createdAt"]} />
            <div className="panel">
              <div className="panel-title">
                <h2>上传文件</h2>
                <span>图片 / Excel</span>
              </div>
              <form className="form" onSubmit={(event) => void uploadAdminFiles(event)}>
                <label>
                  用途 *
                  <select name="purpose" required defaultValue="GENERAL">
                    <option value="DRAWING">图纸</option>
                    <option value="PROJECT_ATTACHMENT">项目附件</option>
                    <option value="QUALITY">品质附件</option>
                    <option value="OUTSOURCING">外发附件</option>
                    <option value="WAREHOUSE">仓库附件</option>
                    <option value="IMPORT">Excel 导入</option>
                    <option value="EXPORT">导出文件</option>
                    <option value="LABEL">标签文件</option>
                    <option value="GENERAL">其他</option>
                  </select>
                </label>
                <label>
                  分类
                  <input name="category" placeholder="DRAWING / SEND_ATTACHMENT / IMPORT_EXCEL" />
                </label>
                <label>
                  关联实体类型
                  <input name="entityType" placeholder="PROJECT / PART / QUALITY_INSPECTION / OUTSOURCING_ORDER" />
                </label>
                <label>
                  关联实体 ID
                  <input name="entityId" placeholder="UUID" />
                </label>
                <label>
                  上传人
                  <select name="uploadedBy" defaultValue="">
                    <option value="">不指定</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <label>
                  文件 *
                  <input accept="image/*,.xlsx,.xls,.csv,.pdf" multiple name="files" required type="file" />
                </label>
                <button className="primary-button" disabled={uploadingFiles} type="submit">
                  {uploadingFiles ? "上传中" : "上传文件"}
                </button>
              </form>
            </div>
          </section>
        )}
        {activeModule === "sync" && (
          <section className="content-grid">
            <DataPanel
              title="只读数据源"
              rows={data.externalSystems}
              columns={["systemCode", "name", "systemType", "syncMode", "databaseType", "baseUrl", "isActive"]}
            />
            <DataPanel
              title="同步批次"
              rows={data.externalSyncRuns}
              columns={["runNo", "systemName", "scope", "status", "mode", "pulledRows", "matchedRows", "createdRows", "updatedRows", "skippedRows", "errorRows", "createdAt"]}
            />
            <DataPanel
              title="外部 ID 映射"
              rows={data.externalMappings}
              columns={["systemCode", "entityType", "internalEntityId", "externalEntityId", "externalEntityNo", "syncDirection", "lastSeenAt"]}
            />
            <DataPanel
              title="当前批次预览明细"
              rows={externalSyncRunItems}
              columns={["entityType", "externalEntityId", "internalEntityId", "action", "status", "errorMessage", "createdAt"]}
            />
            <div className="panel">
              <div className="panel-title">
                <h2>配置只读来源</h2>
                <span>不回写</span>
              </div>
              <form className="form" onSubmit={(event) => void createExternalSystemForm(event)}>
                <label>
                  系统编码 *
                  <input name="systemCode" placeholder="LEGACY_WEAPP" required />
                </label>
                <label>
                  来源名称 *
                  <input name="name" placeholder="旧小程序数据库" required />
                </label>
                <label>
                  系统类型 *
                  <select name="systemType" required defaultValue="MINI_PROGRAM">
                    <option value="MINI_PROGRAM">微信小程序</option>
                    <option value="ERP">ERP</option>
                    <option value="WMS">WMS</option>
                    <option value="EXCEL">Excel</option>
                    <option value="OTHER">其他</option>
                  </select>
                </label>
                <label>
                  数据库类型
                  <input name="databaseType" placeholder="MySQL / PostgreSQL / CloudBase" />
                </label>
                <label>
                  API 或管理地址
                  <input name="baseUrl" placeholder="https://..." />
                </label>
                <label>
                  备注
                  <textarea name="notes" placeholder="连接方式、权限范围、同步注意事项" />
                </label>
                <button className="primary-button" disabled={creatingExternalSystem} type="submit">
                  {creatingExternalSystem ? "保存中" : "保存只读来源"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>创建同步批次</h2>
                <span>预览</span>
              </div>
              <form className="form" onSubmit={(event) => void createExternalSyncRunForm(event)}>
                <label>
                  数据源 *
                  <select name="externalSystemId" required defaultValue="">
                    <option value="" disabled>选择只读来源</option>
                    {data.externalSystems.map((system) => (
                      <option key={system.id} value={system.id}>{system.systemCode} / {system.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  同步范围
                  <select name="scope" defaultValue="ALL">
                    <option value="ALL">全部</option>
                    <option value="PROJECTS">项目</option>
                    <option value="PARTS">零件</option>
                    <option value="WAREHOUSE">仓库</option>
                    <option value="QUALITY">品质</option>
                    <option value="FILES">附件</option>
                  </select>
                </label>
                <label>
                  创建人
                  <select name="createdBy" defaultValue="">
                    <option value="">不指定</option>
                    {data.users.map((user) => (
                      <option key={user.id} value={user.id}>{user.displayName}</option>
                    ))}
                  </select>
                </label>
                <button className="primary-button" disabled={creatingSyncRun} type="submit">
                  {creatingSyncRun ? "创建中" : "创建只读批次"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>建立外部映射</h2>
                <span>ID 对照</span>
              </div>
              <form className="form" onSubmit={(event) => void createExternalMappingForm(event)}>
                <label>
                  数据源 *
                  <select name="externalSystemId" required defaultValue="">
                    <option value="" disabled>选择只读来源</option>
                    {data.externalSystems.map((system) => (
                      <option key={system.id} value={system.id}>{system.systemCode} / {system.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  实体类型 *
                  <select name="entityType" required defaultValue="PROJECT">
                    <option value="PROJECT">项目</option>
                    <option value="PART">零件</option>
                    <option value="PROCESS_TASK">工序</option>
                    <option value="MATERIAL_BATCH">材料批次</option>
                    <option value="INVENTORY_ITEM">库存</option>
                    <option value="QUALITY_INSPECTION">检验单</option>
                    <option value="NCR">品质异常</option>
                    <option value="FILE">附件</option>
                    <option value="USER">用户</option>
                    <option value="CUSTOMER">客户</option>
                    <option value="SUPPLIER">供应商</option>
                  </select>
                </label>
                <label>
                  内部实体 ID
                  <input name="internalEntityId" placeholder="Factory Flow UUID，可先留空" />
                </label>
                <label>
                  外部实体 ID *
                  <input name="externalEntityId" placeholder="旧系统主键 / openid / 文件 ID" required />
                </label>
                <label>
                  外部业务编号
                  <input name="externalEntityNo" placeholder="旧项目号 / SKU / 批次号" />
                </label>
                <button className="primary-button" disabled={addingExternalMapping} type="submit">
                  {addingExternalMapping ? "保存中" : "保存映射"}
                </button>
              </form>
            </div>
            <div className="panel">
              <div className="panel-title">
                <h2>录入预览明细</h2>
                <span>候选数据</span>
              </div>
              <form className="form" onSubmit={(event) => void createExternalSyncRunItemForm(event)}>
                <label>
                  同步批次 *
                  <select
                    name="syncRunId"
                    required
                    value={selectedExternalSyncRunId}
                    onChange={(event) => void loadExternalSyncRunItems(event.target.value)}
                  >
                    <option value="">选择同步批次</option>
                    {data.externalSyncRuns.map((run) => (
                      <option key={run.id} value={run.id}>{run.runNo} / {run.scope}</option>
                    ))}
                  </select>
                </label>
                <label>
                  实体类型 *
                  <select name="entityType" required defaultValue="PROJECT">
                    <option value="PROJECT">项目</option>
                    <option value="PART">零件</option>
                    <option value="MATERIAL_BATCH">材料批次</option>
                    <option value="QUALITY_INSPECTION">检验单</option>
                    <option value="FILE">附件</option>
                  </select>
                </label>
                <label>
                  外部实体 ID *
                  <input name="externalEntityId" placeholder="旧系统主键" required />
                </label>
                <label>
                  内部实体 ID
                  <input name="internalEntityId" placeholder="匹配到的内部 UUID，可留空" />
                </label>
                <label>
                  预览动作 *
                  <select name="action" required defaultValue="MATCH">
                    <option value="MATCH">匹配已有</option>
                    <option value="CREATE_CANDIDATE">待新建</option>
                    <option value="UPDATE_CANDIDATE">待更新</option>
                    <option value="SKIP">跳过</option>
                    <option value="ERROR">错误</option>
                  </select>
                </label>
                <label>
                  状态 *
                  <select name="status" required defaultValue="PENDING">
                    <option value="PENDING">待确认</option>
                    <option value="VALID">有效</option>
                    <option value="SKIPPED">已跳过</option>
                    <option value="FAILED">失败</option>
                  </select>
                </label>
                <label>
                  原始数据快照 JSON
                  <textarea name="rawData" placeholder='{"projectNo":"OLD-001","customer":"客户A"}' />
                </label>
                <button className="primary-button" disabled={addingSyncRunItem} type="submit">
                  {addingSyncRunItem ? "添加中" : "添加预览明细"}
                </button>
              </form>
            </div>
          </section>
        )}
        {activeModule === "notifications" && (
          <DataPanel title="待处理通知" rows={data.notifications} columns={["eventCode", "title", "recipientName", "channelCode", "status"]} />
        )}
        {activeModule === "reports" && (
          <section className="content-grid">
            <SummaryPanel title="项目进度" data={data.projectProgress?.summary} />
            <SummaryPanel title="品质分析" data={{ defectReasons: data.qualityAnalysis?.defectReasons?.length ?? 0, ncr: data.qualityAnalysis?.bySeverity?.length ?? 0 }} />
            <SummaryPanel title="仓库分析" data={{ stockTypes: data.warehouseAnalysis?.inventoryByType?.length ?? 0, movements: data.warehouseAnalysis?.movements?.length ?? 0 }} />
            <SummaryPanel title="交付分析" data={data.deliveryAnalysis?.onTimeSummary} />
          </section>
        )}
      </section>
    </main>
  );
}

function DataPanel({ title, rows, columns }: { title: string; rows: AnyRow[]; columns: string[] }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <h2>{title}</h2>
        <span>{rows.length} 条</span>
      </div>
      <table>
        <thead>
          <tr>
            {columns.map((column) => <th key={column}>{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((column) => <td key={column}>{formatCell(row[column])}</td>)}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length}>暂无数据</td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

function SummaryPanel({ title, data }: { title: string; data?: AnyRow }) {
  return (
    <section className="panel">
      <div className="panel-title"><h2>{title}</h2></div>
      <div className="detail-stack">
        {Object.entries(data ?? {}).map(([key, value]) => (
          <div key={key}>
            <span>{key}</span>
            <strong>{formatCell(value)}</strong>
          </div>
        ))}
        {Object.keys(data ?? {}).length === 0 && <p className="empty">暂无报表数据</p>}
      </div>
    </section>
  );
}

function formatCell(value: unknown) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "string" && STATUS_LABELS[value]) return STATUS_LABELS[value];
  if (typeof value === "string" && TYPE_LABELS[value]) return TYPE_LABELS[value];
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDate(value);
  return String(value);
}
