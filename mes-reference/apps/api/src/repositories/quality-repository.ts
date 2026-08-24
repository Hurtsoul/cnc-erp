import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";
import { createManagementApprovalForSecondaryNcr, isNcrManagementApprovalApproved } from "./approval-repository";

type QualityInspectionInput = {
  inspectionNo: string;
  inspectionType: string;
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  materialBatchId?: string;
  supplierId?: string;
  result?: string;
  sampleQuantity?: number;
  defectiveQuantity?: number;
  disposition?: string;
  inspectorUserId?: string;
  inspectedAt?: string;
  inspectionAttachmentUrls?: string[];
  notes?: string;
  items?: QualityInspectionItemInput[];
};

type QualityInspectionUpdateInput = Partial<Omit<QualityInspectionInput, "inspectionNo" | "items">>;

type QualityInspectionItemInput = {
  itemName: string;
  standard?: string;
  tolerance?: string;
  measuredValue?: string;
  sampleQuantity?: number;
  defectiveQuantity?: number;
  result?: string;
  defectReason?: string;
  notes?: string;
  sortOrder?: number;
};

type QualityFailInput = {
  ncrNo: string;
  severity?: string;
  defectReason: string;
  disposition: string;
  ownerUserId?: string;
  defectiveQuantity?: number;
  notes?: string;
};

type NonconformanceInput = {
  ncrNo: string;
  inspectionId?: string;
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  severity?: string;
  defectReason: string;
  disposition: string;
  ownerUserId?: string;
  confirmedByUserId?: string;
  confirmedAt?: string;
  rootCauseAnalysis?: string;
  correctiveActions?: string;
  completedAt?: string;
  closedByUserId?: string;
  closeConfirmation?: string;
  status?: string;
};

type NonconformanceUpdateInput = Partial<Omit<NonconformanceInput, "ncrNo">>;

function toNumber(value: unknown) {
  if (value === null || value === undefined) return value;
  return Number(value);
}

async function ensureExists(client: DbClient, table: string, id: string, label: string) {
  const result = await client.query(`select id from ${table} where id = $1`, [id]);
  if (result.rowCount === 0) throw new HttpError(404, `${label} not found`);
}

async function ensurePartBelongsToProject(client: DbClient, partId: string, projectId: string) {
  const part = await client.query("select project_id from parts where id = $1", [partId]);
  if (part.rowCount === 0) throw new HttpError(404, "Part not found");
  if (part.rows[0].project_id !== projectId) {
    throw new HttpError(400, "partId does not belong to projectId");
  }
}

async function ensureProcessTaskBelongsToPart(client: DbClient, processTaskId: string, partId: string) {
  const task = await client.query("select part_id from process_tasks where id = $1", [processTaskId]);
  if (task.rowCount === 0) throw new HttpError(404, "Process task not found");
  if (task.rows[0].part_id !== partId) {
    throw new HttpError(400, "processTaskId does not belong to partId");
  }
}

async function validateQualityLinks(client: DbClient, input: {
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  materialBatchId?: string;
  supplierId?: string;
  inspectorUserId?: string;
  ownerUserId?: string;
}) {
  if (input.projectId) await ensureExists(client, "projects", input.projectId, "Project");
  if (input.partId && input.projectId) {
    await ensurePartBelongsToProject(client, input.partId, input.projectId);
  } else if (input.partId) {
    await ensureExists(client, "parts", input.partId, "Part");
  }
  if (input.processTaskId && input.partId) {
    await ensureProcessTaskBelongsToPart(client, input.processTaskId, input.partId);
  } else if (input.processTaskId) {
    await ensureExists(client, "process_tasks", input.processTaskId, "Process task");
  }
  if (input.materialBatchId) await ensureExists(client, "material_batches", input.materialBatchId, "Material batch");
  if (input.supplierId) await ensureExists(client, "suppliers", input.supplierId, "Supplier");
  if (input.inspectorUserId) await ensureExists(client, "users", input.inspectorUserId, "Inspector");
  if (input.ownerUserId) await ensureExists(client, "users", input.ownerUserId, "Owner");
}

function mapQualityInspection(row: Record<string, unknown>) {
  return {
    id: row.id,
    inspectionNo: row.inspection_no,
    inspectionType: row.inspection_type,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    processTaskId: row.process_task_id,
    processName: row.process_name,
    materialBatchId: row.material_batch_id,
    batchNo: row.batch_no,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    result: row.result,
    sampleQuantity: toNumber(row.sample_quantity),
    defectiveQuantity: toNumber(row.defective_quantity),
    disposition: row.disposition,
    inspectorUserId: row.inspector_user_id,
    inspectorName: row.inspector_name,
    inspectedAt: row.inspected_at,
    inspectionAttachmentUrls: row.inspection_attachment_urls ?? [],
    notes: row.notes,
    itemsCount: toNumber(row.items_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapQualityInspectionItem(row: Record<string, unknown>) {
  return {
    id: row.id,
    inspectionId: row.inspection_id,
    itemName: row.item_name,
    standard: row.standard,
    tolerance: row.tolerance,
    measuredValue: row.measured_value,
    sampleQuantity: toNumber(row.sample_quantity),
    defectiveQuantity: toNumber(row.defective_quantity),
    result: row.result,
    defectReason: row.defect_reason,
    notes: row.notes,
    sortOrder: row.sort_order
  };
}

function mapNonconformance(row: Record<string, unknown>) {
  return {
    id: row.id,
    ncrNo: row.ncr_no,
    parentNcrId: row.parent_ncr_id,
    parentNcrNo: row.parent_ncr_no,
    ncrLevel: toNumber(row.ncr_level),
    inspectionId: row.inspection_id,
    inspectionNo: row.inspection_no,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    processTaskId: row.process_task_id,
    processName: row.process_name,
    severity: row.severity,
    defectReason: row.defect_reason,
    disposition: row.disposition,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    confirmedByUserId: row.confirmed_by_user_id,
    confirmedByName: row.confirmed_by_name,
    confirmedAt: row.confirmed_at,
    rootCauseAnalysis: row.root_cause_analysis,
    correctiveActions: row.corrective_actions,
    completedAt: row.completed_at,
    closedByUserId: row.closed_by_user_id,
    closedByName: row.closed_by_name,
    closeConfirmation: row.close_confirmation,
    generatedReworkTaskId: row.generated_rework_task_id,
    generatedReworkTaskName: row.generated_rework_task_name,
    generatedReworkInspectionId: row.generated_rework_inspection_id,
    generatedReworkInspectionNo: row.generated_rework_inspection_no,
    generatedReturnOutsourcingOrderId: row.generated_return_outsourcing_order_id,
    generatedReturnOutsourcingNo: row.generated_return_outsourcing_no,
    status: row.status,
    closedAt: row.closed_at,
    createdAt: row.created_at
  };
}

function toPositiveNumber(...values: unknown[]) {
  for (const value of values) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
  }
  return 1;
}

function ncrAutomationNotes(row: Record<string, unknown>) {
  return [
    `由 NCR ${row.ncr_no} 自动生成。`,
    row.defect_reason ? `不良原因：${row.defect_reason}` : "",
    row.root_cause_analysis ? `原因分析：${row.root_cause_analysis}` : "",
    row.corrective_actions ? `整改措施：${row.corrective_actions}` : ""
  ].filter(Boolean).join("\n");
}

async function maybeGenerateNcrDispositionFollowUp(client: DbClient, ncrId: string) {
  const result = await client.query(
    `
      select ncr.*, qi.supplier_id, qi.sample_quantity, qi.defective_quantity as inspection_defective_quantity,
        parts.quantity as part_quantity
      from nonconformance_records ncr
      left join quality_inspections qi on qi.id = ncr.inspection_id
      left join parts on parts.id = ncr.part_id
      where ncr.id = $1
    `,
    [ncrId]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Nonconformance not found");
  const row = result.rows[0];
  if (!row.project_id || !row.part_id) return;
  if (Number(row.ncr_level ?? 1) > 1 && !(await isNcrManagementApprovalApproved(client, ncrId))) {
    throw new HttpError(400, "二次 NCR 需要管理层审批通过后才能继续生成返工工序或退供应商外发单");
  }

  if (row.disposition === "REWORK" && !row.generated_rework_task_id) {
    const sequence = await client.query("select coalesce(max(sequence_no), 0) + 10 as next_sequence from process_tasks where part_id = $1", [
      row.part_id
    ]);
    const task = await client.query(
      `
        insert into process_tasks (
          part_id, name, sequence_no, status, assigned_user_id, requires_inspection, notes
        )
        values ($1, $2, $3, 'PENDING', $4, true, $5)
        returning id
      `,
      [
        row.part_id,
        `返工 - ${row.ncr_no}`,
        sequence.rows[0].next_sequence,
        row.owner_user_id ?? null,
        ncrAutomationNotes(row)
      ]
    );
    await client.query(
      "update nonconformance_records set generated_rework_task_id = $2 where id = $1 and generated_rework_task_id is null",
      [ncrId, task.rows[0].id]
    );
  }

  if (row.disposition === "RETURN_TO_SUPPLIER" && !row.generated_return_outsourcing_order_id) {
    const quantity = toPositiveNumber(row.inspection_defective_quantity, row.sample_quantity, row.part_quantity);
    const order = await client.query(
      `
        insert into outsourcing_orders (
          outsourcing_no, project_id, part_id, process_task_id, supplier_id,
          quantity, unit, expected_return_at, status, notes
        )
        values ($1, $2, $3, $4, $5, $6, 'pcs', $7, 'DRAFT', $8)
        on conflict (outsourcing_no) do update
        set notes = excluded.notes, updated_at = now()
        returning id
      `,
      [
        `RTS-${row.ncr_no}`,
        row.project_id,
        row.part_id,
        row.process_task_id ?? null,
        row.supplier_id ?? null,
        quantity,
        row.completed_at ?? null,
        ncrAutomationNotes(row)
      ]
    );
    await client.query(
      "update nonconformance_records set generated_return_outsourcing_order_id = $2 where id = $1 and generated_return_outsourcing_order_id is null",
      [ncrId, order.rows[0].id]
    );
  }
}

async function insertInspectionItem(client: DbClient, inspectionId: string, item: QualityInspectionItemInput) {
  await client.query(
    `
      insert into quality_inspection_items (
        inspection_id, item_name, standard, tolerance, measured_value,
        sample_quantity, defective_quantity, result, defect_reason, notes, sort_order
      )
      values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, 'PENDING'), $9, $10, coalesce($11, 0))
    `,
    [
      inspectionId,
      item.itemName,
      item.standard ?? null,
      item.tolerance ?? null,
      item.measuredValue ?? null,
      item.sampleQuantity ?? null,
      item.defectiveQuantity ?? null,
      item.result ?? null,
      item.defectReason ?? null,
      item.notes ?? null,
      item.sortOrder ?? null
    ]
  );
}

async function createQualityNotification(client: DbClient, input: {
  inspectionId?: string;
  ncrId?: string;
  title: string;
  content: string;
  recipientUserId?: string;
}) {
  await client.query(
    `
      insert into notifications (
        event_code, title, content, recipient_user_id, channel_code, entity_type, entity_id
      )
      values ('QUALITY_EXCEPTION', $1, $2, $3, 'IN_APP', $4, $5)
    `,
    [
      input.title,
      input.content,
      input.recipientUserId ?? null,
      input.ncrId ? "NONCONFORMANCE" : "QUALITY_INSPECTION",
      input.ncrId ?? input.inspectionId ?? null
    ]
  );
}

async function getActiveUserIdsByRoleCodes(client: DbClient, roleCodes: string[]) {
  const result = await client.query(
    `
      select distinct u.id
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles r on r.id = ur.role_id
      where u.is_active = true and r.code = any($1)
    `,
    [roleCodes]
  );
  return result.rows.map((row) => row.id as string);
}

async function insertQualityFailureNotification(client: DbClient, input: {
  title: string;
  content: string;
  ncrId: string;
  recipientUserId: string;
}) {
  await client.query(
    `
      insert into notifications (
        event_code, title, content, recipient_user_id, channel_code, entity_type, entity_id
      )
      values ('QUALITY_FAILED', $1, $2, $3, 'IN_APP', 'NONCONFORMANCE', $4)
    `,
    [input.title, input.content, input.recipientUserId, input.ncrId]
  );
}

function extractDefectReason(notes?: string) {
  const text = notes?.trim();
  if (!text) return "回厂检验不合格";
  const matched = text.match(/不良原因[:：]\s*([^\n\r]+)/);
  return matched?.[1]?.trim() || text.split(/\r?\n/)[0]?.trim() || "回厂检验不合格";
}

async function createNcrAndNotifyForFailedInspection(client: DbClient, inspectionId: string, input: QualityInspectionUpdateInput) {
  if (input.result !== "FAIL" && input.result !== "PARTIAL_PASS") return;
  const inspection = await client.query(
    `
      select qi.*, p.owner_user_id, p.project_no, parts.part_no,
        parent_ncr.id as parent_ncr_id,
        parent_ncr.ncr_no as parent_ncr_no,
        parent_ncr.ncr_level as parent_ncr_level
      from quality_inspections qi
      left join projects p on p.id = qi.project_id
      left join parts on parts.id = qi.part_id
      left join nonconformance_records parent_ncr on parent_ncr.generated_rework_inspection_id = qi.id
      where qi.id = $1
    `,
    [inspectionId]
  );
  if (inspection.rowCount === 0) throw new HttpError(404, "Quality inspection not found");
  const row = inspection.rows[0];
  const existing = await client.query("select id from nonconformance_records where inspection_id = $1 limit 1", [inspectionId]);
  const ncrLevel = row.parent_ncr_id ? Number(row.parent_ncr_level ?? 1) + 1 : 1;
  const ncrNo = row.parent_ncr_id ? `NCR${ncrLevel}-${row.inspection_no}` : `NCR-${row.inspection_no}`;
  const defectReason = extractDefectReason(input.notes);
  const disposition = input.disposition ?? (input.result === "PARTIAL_PASS" ? "REWORK" : "RETURN_TO_SUPPLIER");

  let ncrId = existing.rows[0]?.id as string | undefined;
  if (ncrId) {
    await client.query(
      `
        update nonconformance_records
        set defect_reason = $2, disposition = $3, owner_user_id = coalesce($4, owner_user_id), status = 'OPEN'
        where id = $1
      `,
      [ncrId, defectReason, disposition, row.owner_user_id ?? null]
    );
    return;
  }

  const created = await client.query(
    `
      insert into nonconformance_records (
        ncr_no, parent_ncr_id, ncr_level, inspection_id, project_id, part_id, process_task_id,
        severity, defect_reason, disposition, owner_user_id, status
      )
      values ($1, $2, $3, $4, $5, $6, $7, 'NORMAL', $8, $9, $10, 'OPEN')
      returning id
    `,
    [
      ncrNo,
      row.parent_ncr_id ?? null,
      ncrLevel,
      inspectionId,
      row.project_id,
      row.part_id,
      row.process_task_id,
      defectReason,
      disposition,
      row.owner_user_id ?? null
    ]
  );
  ncrId = created.rows[0].id as string;

  const recipientIds = new Set<string>();
  for (const userId of await getActiveUserIdsByRoleCodes(client, ["QUALITY_STAFF", "PROJECT_MANAGER", "MANAGEMENT", "SUPER_ADMIN"])) {
    recipientIds.add(userId);
  }
  if (row.owner_user_id) recipientIds.add(row.owner_user_id as string);

  const title = row.parent_ncr_id ? `二次品质异常 ${ncrNo}` : `品质异常 ${ncrNo}`;
  const content = row.parent_ncr_id
    ? `返工复检单 ${row.inspection_no} ${input.result === "PARTIAL_PASS" ? "部分合格" : "不合格"}，已基于 ${row.parent_ncr_no} 生成二次 NCR：${defectReason}`
    : `检验单 ${row.inspection_no} ${input.result === "PARTIAL_PASS" ? "部分合格" : "不合格"}：${defectReason}`;
  for (const recipientUserId of recipientIds) {
    await insertQualityFailureNotification(client, { title, content, ncrId, recipientUserId });
  }
  if (row.parent_ncr_id) {
    await createManagementApprovalForSecondaryNcr(client, ncrId);
  }
}

async function syncMaterialBatchInspectionStatus(client: DbClient, materialBatchId: string | null | undefined, result: string | null | undefined) {
  if (!materialBatchId || !result) return;
  if (result === "PASS" || result === "PARTIAL_PASS") {
    await client.query("update material_batches set status = 'AVAILABLE', updated_at = now() where id = $1", [materialBatchId]);
  }
  if (result === "FAIL") {
    await client.query("update material_batches set status = 'QUARANTINED', updated_at = now() where id = $1", [materialBatchId]);
  }
}

export async function listQualityInspections(filters: {
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  materialBatchId?: string;
  result?: string;
  inspectionType?: string;
}) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["qi.project_id", filters.projectId],
    ["qi.part_id", filters.partId],
    ["qi.process_task_id", filters.processTaskId],
    ["qi.material_batch_id", filters.materialBatchId],
    ["qi.result", filters.result],
    ["qi.inspection_type", filters.inspectionType]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }

  const result = await pool.query(
    `
      select qi.*, p.project_no, parts.part_no, pt.name as process_name, mb.batch_no,
        s.name as supplier_name, u.display_name as inspector_name, count(qii.id) as items_count
      from quality_inspections qi
      left join projects p on p.id = qi.project_id
      left join parts on parts.id = qi.part_id
      left join process_tasks pt on pt.id = qi.process_task_id
      left join material_batches mb on mb.id = qi.material_batch_id
      left join suppliers s on s.id = qi.supplier_id
      left join users u on u.id = qi.inspector_user_id
      left join quality_inspection_items qii on qii.inspection_id = qi.id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      group by qi.id, p.project_no, parts.part_no, pt.name, mb.batch_no, s.name, u.display_name
      order by qi.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapQualityInspection);
}

export async function getQualityInspectionById(id: string) {
  const result = await pool.query(
    `
      select qi.*, p.project_no, parts.part_no, pt.name as process_name, mb.batch_no,
        s.name as supplier_name, u.display_name as inspector_name, count(qii.id) as items_count
      from quality_inspections qi
      left join projects p on p.id = qi.project_id
      left join parts on parts.id = qi.part_id
      left join process_tasks pt on pt.id = qi.process_task_id
      left join material_batches mb on mb.id = qi.material_batch_id
      left join suppliers s on s.id = qi.supplier_id
      left join users u on u.id = qi.inspector_user_id
      left join quality_inspection_items qii on qii.inspection_id = qi.id
      where qi.id = $1
      group by qi.id, p.project_no, parts.part_no, pt.name, mb.batch_no, s.name, u.display_name
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Quality inspection not found");

  const items = await pool.query("select * from quality_inspection_items where inspection_id = $1 order by sort_order, id", [id]);
  return {
    ...mapQualityInspection(result.rows[0]),
    items: items.rows.map(mapQualityInspectionItem)
  };
}

export async function createQualityInspection(input: QualityInspectionInput) {
  const inspectionId = await withTransaction(async (client) => {
    await validateQualityLinks(client, input);
    const result = await client.query(
      `
        insert into quality_inspections (
          inspection_no, inspection_type, project_id, part_id, process_task_id, material_batch_id,
          supplier_id, result, sample_quantity, defective_quantity, disposition,
          inspector_user_id, inspected_at, inspection_attachment_urls, notes
        )
        values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, 'PENDING'), $9, $10, $11, $12, $13, $14, $15)
        returning id
      `,
      [
        input.inspectionNo,
        input.inspectionType,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.materialBatchId ?? null,
        input.supplierId ?? null,
        input.result ?? null,
        input.sampleQuantity ?? null,
        input.defectiveQuantity ?? null,
        input.disposition ?? null,
        input.inspectorUserId ?? null,
        input.inspectedAt ?? null,
        input.inspectionAttachmentUrls ?? null,
        input.notes ?? null
      ]
    );
    for (const item of input.items ?? []) {
      await insertInspectionItem(client, result.rows[0].id, item);
    }
    await syncMaterialBatchInspectionStatus(client, input.materialBatchId, input.result);
    return result.rows[0].id as string;
  });
  return getQualityInspectionById(inspectionId);
}

export async function updateQualityInspection(id: string, input: QualityInspectionUpdateInput) {
  const inspectionId = await withTransaction(async (client) => {
    const inspection = await client.query("select material_batch_id from quality_inspections where id = $1", [id]);
    if (inspection.rowCount === 0) throw new HttpError(404, "Quality inspection not found");
    await validateQualityLinks(client, input);
    await client.query(
      `
        update quality_inspections
        set
          inspection_type = coalesce($2, inspection_type),
          project_id = coalesce($3, project_id),
          part_id = coalesce($4, part_id),
          process_task_id = coalesce($5, process_task_id),
          material_batch_id = coalesce($6, material_batch_id),
          supplier_id = coalesce($7, supplier_id),
          result = coalesce($8, result),
          sample_quantity = coalesce($9, sample_quantity),
          defective_quantity = coalesce($10, defective_quantity),
          disposition = coalesce($11, disposition),
          inspector_user_id = coalesce($12, inspector_user_id),
          inspected_at = coalesce($13, inspected_at),
          inspection_attachment_urls = coalesce($14::text[], inspection_attachment_urls),
          notes = coalesce($15, notes),
          updated_at = now()
        where id = $1
      `,
      [
        id,
        input.inspectionType ?? null,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.materialBatchId ?? null,
        input.supplierId ?? null,
        input.result ?? null,
        input.sampleQuantity ?? null,
        input.defectiveQuantity ?? null,
        input.disposition ?? null,
        input.inspectorUserId ?? null,
        input.inspectedAt ?? null,
        input.inspectionAttachmentUrls ?? null,
        input.notes ?? null
      ]
    );
    await syncMaterialBatchInspectionStatus(
      client,
      input.materialBatchId ?? inspection.rows[0].material_batch_id,
      input.result
    );
    await createNcrAndNotifyForFailedInspection(client, id, input);
    return id;
  });
  return getQualityInspectionById(inspectionId);
}

export async function replaceQualityInspectionItems(id: string, items: QualityInspectionItemInput[]) {
  await withTransaction(async (client) => {
    await ensureExists(client, "quality_inspections", id, "Quality inspection");
    await client.query("delete from quality_inspection_items where inspection_id = $1", [id]);
    for (const item of items) {
      await insertInspectionItem(client, id, item);
    }
  });
  return getQualityInspectionById(id);
}

export async function failQualityInspection(id: string, input: QualityFailInput) {
  const ncrId = await withTransaction(async (client) => {
    if (input.ownerUserId) await ensureExists(client, "users", input.ownerUserId, "Owner");
    const inspection = await client.query("select * from quality_inspections where id = $1", [id]);
    if (inspection.rowCount === 0) throw new HttpError(404, "Quality inspection not found");
    const row = inspection.rows[0];

    await client.query(
      `
        update quality_inspections
        set result = 'FAIL', defective_quantity = coalesce($2, defective_quantity), notes = coalesce($3, notes), updated_at = now()
        where id = $1
      `,
      [id, input.defectiveQuantity ?? null, input.notes ?? null]
    );

    const result = await client.query(
      `
        insert into nonconformance_records (
          ncr_no, inspection_id, project_id, part_id, process_task_id,
          severity, defect_reason, disposition, owner_user_id
        )
        values ($1, $2, $3, $4, $5, coalesce($6, 'NORMAL'), $7, $8, $9)
        returning id
      `,
      [
        input.ncrNo,
        id,
        row.project_id,
        row.part_id,
        row.process_task_id,
        input.severity ?? null,
        input.defectReason,
        input.disposition,
        input.ownerUserId ?? null
      ]
    );

    await syncMaterialBatchInspectionStatus(client, row.material_batch_id, "FAIL");

    const title = `品质异常 ${input.ncrNo}`;
    const content = `检验单 ${row.inspection_no} 不合格：${input.defectReason}`;
    await createQualityNotification(client, {
      inspectionId: id,
      ncrId: result.rows[0].id,
      title,
      content,
      recipientUserId: input.ownerUserId
    });

    return result.rows[0].id as string;
  });

  return getNonconformanceById(ncrId);
}

export async function setInspectionDisposition(id: string, input: { disposition: string; result?: string; notes?: string }) {
  await withTransaction(async (client) => {
    const inspection = await client.query("select material_batch_id from quality_inspections where id = $1", [id]);
    if (inspection.rowCount === 0) throw new HttpError(404, "Quality inspection not found");
    await client.query(
      `
        update quality_inspections
        set disposition = $2, result = coalesce($3, result), notes = coalesce($4, notes), updated_at = now()
        where id = $1
      `,
      [id, input.disposition, input.result ?? null, input.notes ?? null]
    );
    await syncMaterialBatchInspectionStatus(client, inspection.rows[0].material_batch_id, input.result);
  });
  return getQualityInspectionById(id);
}

export async function listNonconformances(filters: {
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  status?: string;
  severity?: string;
}) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["ncr.project_id", filters.projectId],
    ["ncr.part_id", filters.partId],
    ["ncr.process_task_id", filters.processTaskId],
    ["ncr.status", filters.status],
    ["ncr.severity", filters.severity]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }

  const result = await pool.query(
    `
      select ncr.*, qi.inspection_no, p.project_no, parts.part_no, pt.name as process_name,
        parent.ncr_no as parent_ncr_no,
        u.display_name as owner_name,
        confirmed.display_name as confirmed_by_name,
        closed.display_name as closed_by_name,
        generated_task.name as generated_rework_task_name,
        generated_inspection.inspection_no as generated_rework_inspection_no,
        generated_order.outsourcing_no as generated_return_outsourcing_no
      from nonconformance_records ncr
      left join quality_inspections qi on qi.id = ncr.inspection_id
      left join nonconformance_records parent on parent.id = ncr.parent_ncr_id
      left join projects p on p.id = ncr.project_id
      left join parts on parts.id = ncr.part_id
      left join process_tasks pt on pt.id = ncr.process_task_id
      left join users u on u.id = ncr.owner_user_id
      left join users confirmed on confirmed.id = ncr.confirmed_by_user_id
      left join users closed on closed.id = ncr.closed_by_user_id
      left join process_tasks generated_task on generated_task.id = ncr.generated_rework_task_id
      left join quality_inspections generated_inspection on generated_inspection.id = ncr.generated_rework_inspection_id
      left join outsourcing_orders generated_order on generated_order.id = ncr.generated_return_outsourcing_order_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by ncr.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapNonconformance);
}

export async function getNonconformanceById(id: string) {
  const result = await pool.query(
    `
      select ncr.*, qi.inspection_no, p.project_no, parts.part_no, pt.name as process_name,
        parent.ncr_no as parent_ncr_no,
        u.display_name as owner_name,
        confirmed.display_name as confirmed_by_name,
        closed.display_name as closed_by_name,
        generated_task.name as generated_rework_task_name,
        generated_inspection.inspection_no as generated_rework_inspection_no,
        generated_order.outsourcing_no as generated_return_outsourcing_no
      from nonconformance_records ncr
      left join quality_inspections qi on qi.id = ncr.inspection_id
      left join nonconformance_records parent on parent.id = ncr.parent_ncr_id
      left join projects p on p.id = ncr.project_id
      left join parts on parts.id = ncr.part_id
      left join process_tasks pt on pt.id = ncr.process_task_id
      left join users u on u.id = ncr.owner_user_id
      left join users confirmed on confirmed.id = ncr.confirmed_by_user_id
      left join users closed on closed.id = ncr.closed_by_user_id
      left join process_tasks generated_task on generated_task.id = ncr.generated_rework_task_id
      left join quality_inspections generated_inspection on generated_inspection.id = ncr.generated_rework_inspection_id
      left join outsourcing_orders generated_order on generated_order.id = ncr.generated_return_outsourcing_order_id
      where ncr.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Nonconformance not found");
  return mapNonconformance(result.rows[0]);
}

export async function createNonconformance(input: NonconformanceInput) {
  const ncrId = await withTransaction(async (client) => {
    await validateQualityLinks(client, input);
    if (input.inspectionId) await ensureExists(client, "quality_inspections", input.inspectionId, "Quality inspection");
    if (input.confirmedByUserId) await ensureExists(client, "users", input.confirmedByUserId, "Confirmed by user");
    if (input.closedByUserId) await ensureExists(client, "users", input.closedByUserId, "Closed by user");

    const result = await client.query(
      `
        insert into nonconformance_records (
          ncr_no, inspection_id, project_id, part_id, process_task_id,
          severity, defect_reason, disposition, owner_user_id,
          confirmed_by_user_id, confirmed_at, root_cause_analysis,
          corrective_actions, completed_at, closed_by_user_id, close_confirmation,
          status, closed_at
        )
        values (
          $1, $2, $3, $4, $5, coalesce($6, 'NORMAL'), $7, $8, $9,
          $10, $11, $12, $13, $14, $15, $16, coalesce($17, 'OPEN'),
          case when $17 = 'CLOSED' then now() else null end
        )
        returning id
      `,
      [
        input.ncrNo,
        input.inspectionId ?? null,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.severity ?? null,
        input.defectReason,
        input.disposition,
        input.ownerUserId ?? null,
        input.confirmedByUserId ?? null,
        input.confirmedAt ?? null,
        input.rootCauseAnalysis ?? null,
        input.correctiveActions ?? null,
        input.completedAt ?? null,
        input.closedByUserId ?? null,
        input.closeConfirmation ?? null,
        input.status ?? null
      ]
    );
    await maybeGenerateNcrDispositionFollowUp(client, result.rows[0].id);
    return result.rows[0].id as string;
  });
  return getNonconformanceById(ncrId);
}

export async function updateNonconformance(id: string, input: NonconformanceUpdateInput) {
  await withTransaction(async (client) => {
    await ensureExists(client, "nonconformance_records", id, "Nonconformance");
    await validateQualityLinks(client, input);
    if (input.inspectionId) await ensureExists(client, "quality_inspections", input.inspectionId, "Quality inspection");
    if (input.confirmedByUserId) await ensureExists(client, "users", input.confirmedByUserId, "Confirmed by user");
    if (input.closedByUserId) await ensureExists(client, "users", input.closedByUserId, "Closed by user");
    await client.query(
      `
        update nonconformance_records
        set
          inspection_id = coalesce($2, inspection_id),
          project_id = coalesce($3, project_id),
          part_id = coalesce($4, part_id),
          process_task_id = coalesce($5, process_task_id),
          severity = coalesce($6, severity),
          defect_reason = coalesce($7, defect_reason),
          disposition = coalesce($8, disposition),
          owner_user_id = coalesce($9, owner_user_id),
          confirmed_by_user_id = coalesce($10, confirmed_by_user_id),
          confirmed_at = coalesce($11, confirmed_at),
          root_cause_analysis = coalesce($12, root_cause_analysis),
          corrective_actions = coalesce($13, corrective_actions),
          completed_at = coalesce($14, completed_at),
          closed_by_user_id = coalesce($15, closed_by_user_id),
          close_confirmation = coalesce($16, close_confirmation),
          status = coalesce($17, status),
          closed_at = case when $17 = 'CLOSED' then coalesce(closed_at, now()) else closed_at end
        where id = $1
      `,
      [
        id,
        input.inspectionId ?? null,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.severity ?? null,
        input.defectReason ?? null,
        input.disposition ?? null,
        input.ownerUserId ?? null,
        input.confirmedByUserId ?? null,
        input.confirmedAt ?? null,
        input.rootCauseAnalysis ?? null,
        input.correctiveActions ?? null,
        input.completedAt ?? null,
        input.closedByUserId ?? null,
        input.closeConfirmation ?? null,
        input.status ?? null
      ]
    );
    await maybeGenerateNcrDispositionFollowUp(client, id);
  });
  return getNonconformanceById(id);
}

export async function closeNonconformance(id: string) {
  await withTransaction(async (client) => {
    await ensureExists(client, "nonconformance_records", id, "Nonconformance");
    await client.query("update nonconformance_records set status = 'CLOSED', closed_at = now() where id = $1", [id]);
    await maybeGenerateNcrDispositionFollowUp(client, id);
  });
  return getNonconformanceById(id);
}
