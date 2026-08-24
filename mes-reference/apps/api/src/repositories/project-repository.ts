import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type ProjectCreateInput = {
  projectNo: string;
  orderNo?: string;
  customerId?: string;
  name: string;
  status?: string;
  priority?: string;
  dueDate?: string;
  ownerUserId?: string;
  remark?: string;
  createdBy?: string;
  parts?: PartCreateInput[];
};

type PartCreateInput = {
  projectId?: string;
  partNo?: string;
  name: string;
  drawingNo?: string;
  specification?: string;
  quantity?: number;
  unit?: string;
  materialRequirement?: string;
  processNotes?: string;
  toleranceNotes?: string;
  surfaceTreatment?: string;
  processTasks?: ProcessTaskCreateInput[];
};

type ProcessTaskCreateInput = {
  partId?: string;
  processTemplateId?: string;
  name: string;
  sequenceNo: number;
  status?: string;
  plannedStartAt?: string;
  plannedFinishAt?: string;
  assignedUserId?: string;
  machineId?: string;
  requiresInspection?: boolean;
  notes?: string;
};

type PartUpdateInput = Partial<Omit<PartCreateInput, "projectId" | "processTasks">> & {
  status?: string;
};

type ProcessTaskUpdateInput = Partial<Omit<ProcessTaskCreateInput, "partId">> & {
  actualStartAt?: string;
  actualFinishAt?: string;
  completedQuantity?: number;
  defectiveQuantity?: number;
  laborHours?: number;
  triggerNextNotification?: boolean;
};

function toNumber(value: unknown) {
  if (value === null || value === undefined) return value;
  return Number(value);
}

function toPositiveNumber(...values: unknown[]) {
  for (const value of values) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
  }
  return 1;
}

async function maybeCreateReturnReworkInspection(client: DbClient, processTaskId: string, payload?: {
  completedQuantity?: number;
  defectiveQuantity?: number;
  notes?: string;
}) {
  const result = await client.query(
    `
      select ncr.*, pt.name as process_name, pt.completed_quantity, pt.defective_quantity as task_defective_quantity,
        parts.quantity as part_quantity
      from nonconformance_records ncr
      join process_tasks pt on pt.id = ncr.generated_rework_task_id
      join parts on parts.id = pt.part_id
      where ncr.generated_rework_task_id = $1
        and ncr.generated_rework_inspection_id is null
      limit 1
    `,
    [processTaskId]
  );
  if (result.rowCount === 0) return;

  const row = result.rows[0];
  if (!row.project_id || !row.part_id) return;

  const sampleQuantity = toPositiveNumber(payload?.completedQuantity, row.completed_quantity, row.part_quantity);
  const defectiveQuantity = payload?.defectiveQuantity ?? row.task_defective_quantity ?? null;
  const inspectionNo = `RR-${row.ncr_no}`;
  const notes = [
    `返工工序完成后自动生成。NCR：${row.ncr_no}，返工工序：${row.process_name}。`,
    row.defect_reason ? `原不良原因：${row.defect_reason}` : "",
    row.corrective_actions ? `整改措施：${row.corrective_actions}` : "",
    payload?.notes ? `完工备注：${payload.notes}` : ""
  ].filter(Boolean).join("\n");

  const inspection = await client.query(
    `
      insert into quality_inspections (
        inspection_no, inspection_type, project_id, part_id, process_task_id,
        result, sample_quantity, defective_quantity, notes
      )
      values ($1, 'RETURN_REWORK', $2, $3, $4, 'PENDING', $5, $6, $7)
      on conflict (inspection_no) do update
      set notes = excluded.notes, updated_at = now()
      returning id
    `,
    [
      inspectionNo,
      row.project_id,
      row.part_id,
      processTaskId,
      sampleQuantity,
      defectiveQuantity,
      notes
    ]
  );
  const inspectionId = inspection.rows[0].id as string;

  const itemCount = await client.query("select count(*) as count from quality_inspection_items where inspection_id = $1", [inspectionId]);
  if (Number(itemCount.rows[0].count) === 0) {
    for (const [sortOrder, itemName] of ["返工内容确认", "外观复检", "尺寸/工艺复检", "关闭条件确认"].entries()) {
      await client.query(
        `
          insert into quality_inspection_items (inspection_id, item_name, standard, sample_quantity, result, sort_order)
          values ($1, $2, $3, $4, 'PENDING', $5)
        `,
        [
          inspectionId,
          itemName,
          itemName === "关闭条件确认" ? "确认返工结果满足 NCR 关闭要求" : "按 NCR 整改措施、图纸和工艺要求复检",
          sampleQuantity,
          sortOrder + 1
        ]
      );
    }
  }

  await client.query(
    "update nonconformance_records set generated_rework_inspection_id = $2 where id = $1 and generated_rework_inspection_id is null",
    [row.id, inspectionId]
  );

  await client.query(
    `
      insert into notifications (event_code, title, content, channel_code, entity_type, entity_id)
      values ('RETURN_REWORK_INSPECTION_CREATED', $1, $2, 'IN_APP', 'QUALITY_INSPECTION', $3)
    `,
    [
      `待复检：${inspectionNo}`,
      `返工工序 ${row.process_name} 已完成，系统已生成返工复检单，请品质人员处理。`,
      inspectionId
    ]
  );
}

function mapProject(row: Record<string, unknown>) {
  return {
    id: row.id,
    projectNo: row.project_no,
    orderNo: row.order_no,
    customerId: row.customer_id,
    customerNo: row.customer_no,
    customerName: row.customer_name,
    name: row.name,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    customerVisible: row.customer_visible,
    remark: row.remark,
    partsCount: toNumber(row.parts_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapPart(row: Record<string, unknown>) {
  return {
    id: row.id,
    projectId: row.project_id,
    projectNo: row.project_no,
    partNo: row.part_no,
    name: row.name,
    drawingNo: row.drawing_no,
    specification: row.specification,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    materialRequirement: row.material_requirement,
    processNotes: row.process_notes,
    toleranceNotes: row.tolerance_notes,
    surfaceTreatment: row.surface_treatment,
    status: row.status,
    processTasksCount: toNumber(row.process_tasks_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapProcessTask(row: Record<string, unknown>) {
  return {
    id: row.id,
    partId: row.part_id,
    projectId: row.project_id,
    projectNo: row.project_no,
    partNo: row.part_no,
    processTemplateId: row.process_template_id,
    processTemplateName: row.process_template_name,
    name: row.name,
    sequenceNo: row.sequence_no,
    status: row.status,
    plannedStartAt: row.planned_start_at,
    plannedFinishAt: row.planned_finish_at,
    actualStartAt: row.actual_start_at,
    actualFinishAt: row.actual_finish_at,
    assignedUserId: row.assigned_user_id,
    assignedUserName: row.assigned_user_name,
    machineId: row.machine_id,
    machineNo: row.machine_no,
    machineName: row.machine_name,
    completedQuantity: toNumber(row.completed_quantity),
    defectiveQuantity: toNumber(row.defective_quantity),
    laborHours: toNumber(row.labor_hours),
    requiresInspection: row.requires_inspection,
    triggerNextNotification: row.trigger_next_notification,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function ensureExists(client: DbClient, table: string, id: string, label: string) {
  const result = await client.query(`select id from ${table} where id = $1`, [id]);
  if (result.rowCount === 0) {
    throw new HttpError(404, `${label} not found`);
  }
}

export async function listProjects(filters: {
  status?: string;
  customerId?: string;
  ownerUserId?: string;
  q?: string;
}) {
  const values: unknown[] = [];
  const where: string[] = [];

  if (filters.status) {
    values.push(filters.status);
    where.push(`p.status = $${values.length}`);
  }
  if (filters.customerId) {
    values.push(filters.customerId);
    where.push(`p.customer_id = $${values.length}`);
  }
  if (filters.ownerUserId) {
    values.push(filters.ownerUserId);
    where.push(`p.owner_user_id = $${values.length}`);
  }
  if (filters.q) {
    values.push(`%${filters.q}%`);
    where.push(`(p.project_no ilike $${values.length} or p.order_no ilike $${values.length} or p.name ilike $${values.length})`);
  }

  const result = await pool.query(
    `
      select
        p.*,
        c.customer_no,
        c.name as customer_name,
        u.display_name as owner_name,
        count(distinct parts.id) as parts_count
      from projects p
      left join customers c on c.id = p.customer_id
      left join users u on u.id = p.owner_user_id
      left join parts on parts.project_id = p.id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      group by p.id, c.customer_no, c.name, u.display_name
      order by p.created_at desc
      limit 100
    `,
    values
  );

  return result.rows.map(mapProject);
}

export async function getProjectById(id: string) {
  const result = await pool.query(
    `
      select
        p.*,
        c.customer_no,
        c.name as customer_name,
        u.display_name as owner_name,
        count(distinct parts.id) as parts_count
      from projects p
      left join customers c on c.id = p.customer_id
      left join users u on u.id = p.owner_user_id
      left join parts on parts.project_id = p.id
      where p.id = $1
      group by p.id, c.customer_no, c.name, u.display_name
    `,
    [id]
  );

  if (result.rowCount === 0) {
    throw new HttpError(404, "Project not found");
  }

  const parts = await listParts({ projectId: id });
  return {
    ...mapProject(result.rows[0]),
    parts
  };
}

export async function createProject(input: ProjectCreateInput) {
  const projectId = await withTransaction(async (client) => {
    if (input.customerId) {
      await ensureExists(client, "customers", input.customerId, "Customer");
    }
    if (input.ownerUserId) {
      await ensureExists(client, "users", input.ownerUserId, "Owner user");
    }

    const projectResult = await client.query(
      `
        insert into projects (
          project_no, order_no, customer_id, name, status, priority, due_date,
          owner_user_id, remark, created_by
        )
        values ($1, $2, $3, $4, coalesce($5, 'DRAFT'), coalesce($6, 'NORMAL'), $7, $8, $9, $10)
        returning *
      `,
      [
        input.projectNo,
        input.orderNo ?? null,
        input.customerId ?? null,
        input.name,
        input.status ?? null,
        input.priority ?? null,
        input.dueDate ?? null,
        input.ownerUserId ?? null,
        input.remark ?? null,
        input.createdBy ?? null
      ]
    );

    const project = projectResult.rows[0];
    for (const part of input.parts ?? []) {
      await createPartWithClient(client, {
        ...part,
        projectId: project.id
      });
    }

    return project.id as string;
  });

  return getProjectById(projectId);
}

export async function listParts(filters: { projectId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];

  if (filters.projectId) {
    values.push(filters.projectId);
    where.push(`parts.project_id = $${values.length}`);
  }

  const result = await pool.query(
    `
      select
        parts.*,
        p.project_no,
        count(distinct pt.id) as process_tasks_count
      from parts
      join projects p on p.id = parts.project_id
      left join process_tasks pt on pt.part_id = parts.id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      group by parts.id, p.project_no
      order by parts.created_at desc
      limit 200
    `,
    values
  );

  return result.rows.map(mapPart);
}

export async function getPartById(id: string) {
  const result = await pool.query(
    `
      select
        parts.*,
        p.project_no,
        count(distinct pt.id) as process_tasks_count
      from parts
      join projects p on p.id = parts.project_id
      left join process_tasks pt on pt.part_id = parts.id
      where parts.id = $1
      group by parts.id, p.project_no
    `,
    [id]
  );

  if (result.rowCount === 0) {
    throw new HttpError(404, "Part not found");
  }

  const processTasks = await listProcessTasks({ partId: id });
  return {
    ...mapPart(result.rows[0]),
    processTasks
  };
}

async function createPartWithClient(client: DbClient, input: PartCreateInput) {
  if (!input.projectId) {
    throw new HttpError(400, "projectId is required");
  }
  await ensureExists(client, "projects", input.projectId, "Project");

  const result = await client.query(
    `
      insert into parts (
        project_id, part_no, name, drawing_no, specification, quantity, unit,
        material_requirement, process_notes, tolerance_notes, surface_treatment
      )
      values ($1, $2, $3, $4, $5, coalesce($6, 0), coalesce($7, 'pcs'), $8, $9, $10, $11)
      returning *
    `,
    [
      input.projectId,
      input.partNo ?? null,
      input.name,
      input.drawingNo ?? null,
      input.specification ?? null,
      input.quantity ?? null,
      input.unit ?? null,
      input.materialRequirement ?? null,
      input.processNotes ?? null,
      input.toleranceNotes ?? null,
      input.surfaceTreatment ?? null
    ]
  );

  const part = result.rows[0];
  for (const task of input.processTasks ?? []) {
    await createProcessTaskWithClient(client, {
      ...task,
      partId: part.id
    });
  }

  return part;
}

export async function createPart(input: PartCreateInput) {
  const partId = await withTransaction(async (client) => {
    const part = await createPartWithClient(client, input);
    return part.id as string;
  });

  return getPartById(partId);
}

export async function updatePart(id: string, input: PartUpdateInput) {
  const result = await pool.query(
    `
      update parts
      set
        part_no = coalesce($2, part_no),
        name = coalesce($3, name),
        drawing_no = coalesce($4, drawing_no),
        specification = coalesce($5, specification),
        quantity = coalesce($6, quantity),
        unit = coalesce($7, unit),
        material_requirement = coalesce($8, material_requirement),
        process_notes = coalesce($9, process_notes),
        tolerance_notes = coalesce($10, tolerance_notes),
        surface_treatment = coalesce($11, surface_treatment),
        status = coalesce($12, status),
        updated_at = now()
      where id = $1
      returning id
    `,
    [
      id,
      input.partNo ?? null,
      input.name ?? null,
      input.drawingNo ?? null,
      input.specification ?? null,
      input.quantity ?? null,
      input.unit ?? null,
      input.materialRequirement ?? null,
      input.processNotes ?? null,
      input.toleranceNotes ?? null,
      input.surfaceTreatment ?? null,
      input.status ?? null
    ]
  );

  if (result.rowCount === 0) {
    throw new HttpError(404, "Part not found");
  }

  return getPartById(id);
}

export async function listProcessTasks(filters: { partId?: string; projectId?: string; status?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];

  if (filters.partId) {
    values.push(filters.partId);
    where.push(`pt.part_id = $${values.length}`);
  }
  if (filters.projectId) {
    values.push(filters.projectId);
    where.push(`parts.project_id = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    where.push(`pt.status = $${values.length}`);
  }

  const result = await pool.query(
    `
      select
        pt.*,
        p.id as project_id,
        p.project_no,
        parts.part_no,
        tmpl.name as process_template_name,
        u.display_name as assigned_user_name,
        m.machine_no,
        m.name as machine_name
      from process_tasks pt
      join parts on parts.id = pt.part_id
      join projects p on p.id = parts.project_id
      left join process_templates tmpl on tmpl.id = pt.process_template_id
      left join users u on u.id = pt.assigned_user_id
      left join machines m on m.id = pt.machine_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by p.project_no asc, parts.part_no asc, pt.sequence_no asc
      limit 300
    `,
    values
  );

  return result.rows.map(mapProcessTask);
}

export async function getProcessTaskById(id: string) {
  const result = await pool.query(
    `
      select
        pt.*,
        p.id as project_id,
        p.project_no,
        parts.part_no,
        tmpl.name as process_template_name,
        u.display_name as assigned_user_name,
        m.machine_no,
        m.name as machine_name
      from process_tasks pt
      join parts on parts.id = pt.part_id
      join projects p on p.id = parts.project_id
      left join process_templates tmpl on tmpl.id = pt.process_template_id
      left join users u on u.id = pt.assigned_user_id
      left join machines m on m.id = pt.machine_id
      where pt.id = $1
    `,
    [id]
  );

  if (result.rowCount === 0) {
    throw new HttpError(404, "Process task not found");
  }

  return mapProcessTask(result.rows[0]);
}

async function createProcessTaskWithClient(client: DbClient, input: ProcessTaskCreateInput) {
  if (!input.partId) {
    throw new HttpError(400, "partId is required");
  }
  await ensureExists(client, "parts", input.partId, "Part");

  const result = await client.query(
    `
      insert into process_tasks (
        part_id, process_template_id, name, sequence_no, status,
        planned_start_at, planned_finish_at, assigned_user_id, machine_id,
        requires_inspection, notes
      )
      values ($1, $2, $3, $4, coalesce($5, 'PENDING'), $6, $7, $8, $9, coalesce($10, false), $11)
      returning id
    `,
    [
      input.partId,
      input.processTemplateId ?? null,
      input.name,
      input.sequenceNo,
      input.status ?? null,
      input.plannedStartAt ?? null,
      input.plannedFinishAt ?? null,
      input.assignedUserId ?? null,
      input.machineId ?? null,
      input.requiresInspection ?? null,
      input.notes ?? null
    ]
  );

  return result.rows[0];
}

export async function createProcessTask(input: ProcessTaskCreateInput) {
  const processTaskId = await withTransaction(async (client) => {
    const task = await createProcessTaskWithClient(client, input);
    return task.id as string;
  });

  return getProcessTaskById(processTaskId);
}

export async function updateProcessTask(id: string, input: ProcessTaskUpdateInput) {
  await withTransaction(async (client) => {
    const result = await client.query(
      `
        update process_tasks
        set
          process_template_id = coalesce($2, process_template_id),
          name = coalesce($3, name),
          sequence_no = coalesce($4, sequence_no),
          status = coalesce($5, status),
          planned_start_at = coalesce($6, planned_start_at),
          planned_finish_at = coalesce($7, planned_finish_at),
          actual_start_at = coalesce($8, actual_start_at),
          actual_finish_at = case when $5 = 'COMPLETED' then coalesce(actual_finish_at, now()) else coalesce($9, actual_finish_at) end,
          assigned_user_id = coalesce($10, assigned_user_id),
          machine_id = coalesce($11, machine_id),
          completed_quantity = coalesce($12, completed_quantity),
          defective_quantity = coalesce($13, defective_quantity),
          labor_hours = coalesce($14, labor_hours),
          requires_inspection = coalesce($15, requires_inspection),
          trigger_next_notification = coalesce($16, trigger_next_notification),
          notes = coalesce($17, notes),
          updated_at = now()
        where id = $1
        returning id
      `,
      [
        id,
        input.processTemplateId ?? null,
        input.name ?? null,
        input.sequenceNo ?? null,
        input.status ?? null,
        input.plannedStartAt ?? null,
        input.plannedFinishAt ?? null,
        input.actualStartAt ?? null,
        input.actualFinishAt ?? null,
        input.assignedUserId ?? null,
        input.machineId ?? null,
        input.completedQuantity ?? null,
        input.defectiveQuantity ?? null,
        input.laborHours ?? null,
        input.requiresInspection ?? null,
        input.triggerNextNotification ?? null,
        input.notes ?? null
      ]
    );

    if (result.rowCount === 0) {
      throw new HttpError(404, "Process task not found");
    }
    if (input.status === "COMPLETED") {
      await maybeCreateReturnReworkInspection(client, id, input);
    }
  });

  return getProcessTaskById(id);
}

export async function transitionProcessTask(
  id: string,
  status: "IN_PROGRESS" | "PAUSED" | "COMPLETED" | "EXCEPTION",
  payload: {
    reporterUserId?: string;
    completedQuantity?: number;
    defectiveQuantity?: number;
    laborHours?: number;
    notes?: string;
  }
) {
  await withTransaction(async (client) => {
    const current = await client.query("select id from process_tasks where id = $1", [id]);
    if (current.rowCount === 0) {
      throw new HttpError(404, "Process task not found");
    }

    const nowColumn =
      status === "IN_PROGRESS"
        ? "actual_start_at = coalesce(actual_start_at, now()),"
        : status === "COMPLETED"
          ? "actual_finish_at = coalesce(actual_finish_at, now()),"
          : "";

    await client.query(
      `
        update process_tasks
        set
          status = $2,
          ${nowColumn}
          completed_quantity = coalesce($3, completed_quantity),
          defective_quantity = coalesce($4, defective_quantity),
          labor_hours = coalesce($5, labor_hours),
          notes = coalesce($6, notes),
          updated_at = now()
        where id = $1
      `,
      [
        id,
        status,
        payload.completedQuantity ?? null,
        payload.defectiveQuantity ?? null,
        payload.laborHours ?? null,
        payload.notes ?? null
      ]
    );

    const reportType =
      status === "IN_PROGRESS"
        ? "START"
        : status === "PAUSED"
          ? "PAUSE"
          : status === "COMPLETED"
            ? "COMPLETE"
            : "EXCEPTION";

    await client.query(
      `
        insert into process_reports (
          process_task_id, reporter_user_id, report_type, quantity,
          defective_quantity, labor_hours, notes
        )
        values ($1, $2, $3, coalesce($4, 0::numeric), coalesce($5, 0::numeric), coalesce($6, 0::numeric), $7)
      `,
      [
        id,
        payload.reporterUserId ?? null,
        reportType,
        payload.completedQuantity ?? null,
        payload.defectiveQuantity ?? null,
        payload.laborHours ?? null,
        payload.notes ?? null
      ]
    );

    if (status === "COMPLETED") {
      await maybeCreateReturnReworkInspection(client, id, payload);
    }

    return null;
  });

  return getProcessTaskById(id);
}

export async function getProjectTimeline(id: string) {
  await getProjectById(id);
  const result = await pool.query(
    `
      select 'PROJECT_CREATED' as event_type, p.created_at as occurred_at, p.project_no as title, p.status as status
      from projects p
      where p.id = $1
      union all
      select 'PART_CREATED', parts.created_at, parts.name, parts.status
      from parts
      where parts.project_id = $1
      union all
      select 'PROCESS_TASK', pt.created_at, pt.name, pt.status
      from process_tasks pt
      join parts on parts.id = pt.part_id
      where parts.project_id = $1
      order by occurred_at asc
    `,
    [id]
  );

  return result.rows.map((row) => ({
    eventType: row.event_type,
    occurredAt: row.occurred_at,
    title: row.title,
    status: row.status
  }));
}

export async function getProjectTraceability(id: string) {
  const project = await getProjectById(id);
  const processTasks = await listProcessTasks({ projectId: id });
  const materialUsages = await pool.query(
    `
      select
        mu.id,
        mb.batch_no,
        mb.material_name,
        mu.quantity,
        mu.unit,
        mu.used_at,
        parts.part_no
      from material_usages mu
      join material_batches mb on mb.id = mu.material_batch_id
      join parts on parts.id = mu.part_id
      where mu.project_id = $1
      order by mu.used_at desc
    `,
    [id]
  );
  const inspections = await pool.query(
    `
      select inspection_no, inspection_type, result, inspected_at, part_id, process_task_id
      from quality_inspections
      where project_id = $1
      order by created_at desc
    `,
    [id]
  );

  return {
    project,
    processTasks,
    materialUsages: materialUsages.rows.map((row) => ({
      id: row.id,
      batchNo: row.batch_no,
      materialName: row.material_name,
      quantity: toNumber(row.quantity),
      unit: row.unit,
      usedAt: row.used_at,
      partNo: row.part_no
    })),
    inspections: inspections.rows.map((row) => ({
      inspectionNo: row.inspection_no,
      inspectionType: row.inspection_type,
      result: row.result,
      inspectedAt: row.inspected_at,
      partId: row.part_id,
      processTaskId: row.process_task_id
    }))
  };
}
