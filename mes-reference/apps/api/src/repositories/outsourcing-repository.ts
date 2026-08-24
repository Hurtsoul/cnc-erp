import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type OutsourcingOrderInput = {
  outsourcingNo: string;
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  supplierId?: string;
  quantity: number;
  unit?: string;
  sentAt?: string;
  contactName?: string;
  contactPhone?: string;
  logisticsNo?: string;
  attachmentUrls?: string[];
  expectedReturnAt?: string;
  actualReturnAt?: string;
  status?: string;
  unitPrice?: number;
  notes?: string;
};

type OutsourcingOrderUpdateInput = Partial<Omit<OutsourcingOrderInput, "outsourcingNo">>;

type OutsourcingProgressInput = {
  status: string;
  progressPercent?: number;
  reportedBy?: string;
  notes?: string;
};

type OutsourcingReturnInput = {
  actualReturnAt: string;
  returnedQuantity: number;
  goodQuantity: number;
  defectiveQuantity: number;
  receivedByName: string;
  returnAttachmentUrls?: string[];
  notes?: string;
};

type OutsourcingInspectionInput = {
  inspectionNo: string;
  result?: string;
  sampleQuantity?: number;
  defectiveQuantity?: number;
  disposition?: string;
  inspectorUserId?: string;
  inspectedAt?: string;
  notes?: string;
};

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
  if (part.rows[0].project_id !== projectId) throw new HttpError(400, "partId does not belong to projectId");
}

async function ensureProcessTaskBelongsToPart(client: DbClient, processTaskId: string, partId: string) {
  const task = await client.query("select part_id from process_tasks where id = $1", [processTaskId]);
  if (task.rowCount === 0) throw new HttpError(404, "Process task not found");
  if (task.rows[0].part_id !== partId) throw new HttpError(400, "processTaskId does not belong to partId");
}

async function validateOutsourcingLinks(client: DbClient, input: {
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  supplierId?: string;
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
  if (input.supplierId) await ensureExists(client, "suppliers", input.supplierId, "Supplier");
}

function mapOutsourcingOrder(row: Record<string, unknown>) {
  return {
    id: row.id,
    outsourcingNo: row.outsourcing_no,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    processTaskId: row.process_task_id,
    processName: row.process_name,
    supplierId: row.supplier_id,
    supplierNo: row.supplier_no,
    supplierName: row.supplier_name,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    sentAt: row.sent_at,
    contactName: row.sent_contact_name,
    contactPhone: row.sent_contact_phone,
    logisticsNo: row.logistics_no,
    attachmentUrls: row.attachment_urls ?? [],
    expectedReturnAt: row.expected_return_at,
    actualReturnAt: row.actual_return_at,
    returnedQuantity: toNumber(row.returned_quantity),
    returnGoodQuantity: toNumber(row.return_good_quantity),
    returnDefectiveQuantity: toNumber(row.return_defective_quantity),
    receivedByName: row.received_by_name,
    returnAttachmentUrls: row.return_attachment_urls ?? [],
    status: row.status,
    unitPrice: toNumber(row.unit_price),
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapOutsourcingProgress(row: Record<string, unknown>) {
  return {
    id: row.id,
    outsourcingOrderId: row.outsourcing_order_id,
    status: row.status,
    progressPercent: toNumber(row.progress_percent),
    reportedBy: row.reported_by,
    reporterName: row.reporter_name,
    reportedAt: row.reported_at,
    notes: row.notes
  };
}

async function insertNotification(client: DbClient, input: {
  eventCode: string;
  title: string;
  content: string;
  entityId: string;
  recipientUserId?: string;
}) {
  await client.query(
    `
      insert into notifications (event_code, title, content, recipient_user_id, channel_code, entity_type, entity_id)
      values ($1, $2, $3, $4, 'IN_APP', 'OUTSOURCING_ORDER', $5)
    `,
    [input.eventCode, input.title, input.content, input.recipientUserId ?? null, input.entityId]
  );
}

async function getProjectOwner(client: DbClient, projectId: string | null | undefined) {
  if (!projectId) return undefined;
  const result = await client.query("select owner_user_id from projects where id = $1", [projectId]);
  return result.rows[0]?.owner_user_id as string | undefined;
}

export async function listOutsourcingOrders(filters: { supplierId?: string; status?: string; projectId?: string; partId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["oo.supplier_id", filters.supplierId],
    ["oo.status", filters.status],
    ["oo.project_id", filters.projectId],
    ["oo.part_id", filters.partId]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }
  const result = await pool.query(
    `
      select oo.*, p.project_no, parts.part_no, pt.name as process_name, s.supplier_no, s.name as supplier_name
      from outsourcing_orders oo
      left join projects p on p.id = oo.project_id
      left join parts on parts.id = oo.part_id
      left join process_tasks pt on pt.id = oo.process_task_id
      left join suppliers s on s.id = oo.supplier_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by oo.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapOutsourcingOrder);
}

export async function getOutsourcingOrderById(id: string) {
  const result = await pool.query(
    `
      select oo.*, p.project_no, parts.part_no, pt.name as process_name, s.supplier_no, s.name as supplier_name
      from outsourcing_orders oo
      left join projects p on p.id = oo.project_id
      left join parts on parts.id = oo.part_id
      left join process_tasks pt on pt.id = oo.process_task_id
      left join suppliers s on s.id = oo.supplier_id
      where oo.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Outsourcing order not found");

  const progress = await pool.query(
    `
      select op.*, u.display_name as reporter_name
      from outsourcing_progress op
      left join users u on u.id = op.reported_by
      where op.outsourcing_order_id = $1
      order by op.reported_at desc
    `,
    [id]
  );

  return {
    ...mapOutsourcingOrder(result.rows[0]),
    progress: progress.rows.map(mapOutsourcingProgress)
  };
}

export async function createOutsourcingOrder(input: OutsourcingOrderInput) {
  const orderId = await withTransaction(async (client) => {
    await validateOutsourcingLinks(client, input);
    const result = await client.query(
      `
        insert into outsourcing_orders (
          outsourcing_no, project_id, part_id, process_task_id, supplier_id,
          quantity, unit, sent_at, expected_return_at, actual_return_at,
          status, unit_price, notes
        )
        values ($1, $2, $3, $4, $5, $6, coalesce($7, 'pcs'), $8, $9, $10, coalesce($11, 'DRAFT'), $12, $13)
        returning id
      `,
      [
        input.outsourcingNo,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.supplierId ?? null,
        input.quantity,
        input.unit ?? null,
        input.sentAt ?? null,
        input.expectedReturnAt ?? null,
        input.actualReturnAt ?? null,
        input.status ?? null,
        input.unitPrice ?? null,
        input.notes ?? null
      ]
    );
    if (input.processTaskId) {
      await client.query("update process_tasks set status = 'IN_PROGRESS', updated_at = now() where id = $1", [input.processTaskId]);
    }
    return result.rows[0].id as string;
  });
  return getOutsourcingOrderById(orderId);
}

export async function updateOutsourcingOrder(id: string, input: OutsourcingOrderUpdateInput) {
  await withTransaction(async (client) => {
    await ensureExists(client, "outsourcing_orders", id, "Outsourcing order");
    await validateOutsourcingLinks(client, input);
    await client.query(
      `
        update outsourcing_orders
        set
          project_id = coalesce($2, project_id),
          part_id = coalesce($3, part_id),
          process_task_id = coalesce($4, process_task_id),
          supplier_id = coalesce($5, supplier_id),
          quantity = coalesce($6, quantity),
          unit = coalesce($7, unit),
          sent_at = coalesce($8, sent_at),
          expected_return_at = coalesce($9, expected_return_at),
          actual_return_at = coalesce($10, actual_return_at),
          status = coalesce($11, status),
          unit_price = coalesce($12, unit_price),
          notes = coalesce($13, notes),
          updated_at = now()
        where id = $1
      `,
      [
        id,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.supplierId ?? null,
        input.quantity ?? null,
        input.unit ?? null,
        input.sentAt ?? null,
        input.expectedReturnAt ?? null,
        input.actualReturnAt ?? null,
        input.status ?? null,
        input.unitPrice ?? null,
        input.notes ?? null
      ]
    );
  });
  return getOutsourcingOrderById(id);
}

export async function sendOutsourcingOrder(id: string, input: {
  sentAt: string;
  contactName: string;
  contactPhone: string;
  logisticsNo: string;
  attachmentUrls?: string[];
  notes?: string;
}) {
  await withTransaction(async (client) => {
    const order = await client.query("select project_id, process_task_id, outsourcing_no from outsourcing_orders where id = $1", [id]);
    if (order.rowCount === 0) throw new HttpError(404, "Outsourcing order not found");
    await client.query(
      `
        update outsourcing_orders
        set
          status = 'SENT',
          sent_at = $2,
          sent_contact_name = $3,
          sent_contact_phone = $4,
          logistics_no = $5,
          attachment_urls = coalesce($6::text[], attachment_urls),
          notes = coalesce($7, notes),
          updated_at = now()
        where id = $1
      `,
      [id, input.sentAt, input.contactName, input.contactPhone, input.logisticsNo, input.attachmentUrls ?? null, input.notes ?? null]
    );
    if (order.rows[0].process_task_id) {
      await client.query("update process_tasks set status = 'IN_PROGRESS', updated_at = now() where id = $1", [
        order.rows[0].process_task_id
      ]);
    }
    await insertNotification(client, {
      eventCode: "OUTSOURCING_SENT",
      title: `外发已发出 ${order.rows[0].outsourcing_no}`,
      content: input.notes ?? `外发单已发出，联系人：${input.contactName}，物流/送货单号：${input.logisticsNo}。`,
      entityId: id,
      recipientUserId: await getProjectOwner(client, order.rows[0].project_id)
    });
  });
  return getOutsourcingOrderById(id);
}

export async function addOutsourcingProgress(id: string, input: OutsourcingProgressInput) {
  await withTransaction(async (client) => {
    await ensureExists(client, "outsourcing_orders", id, "Outsourcing order");
    if (input.reportedBy) await ensureExists(client, "users", input.reportedBy, "Reporter");
    await client.query(
      `
        insert into outsourcing_progress (outsourcing_order_id, status, progress_percent, reported_by, notes)
        values ($1, $2, $3, $4, $5)
      `,
      [id, input.status, input.progressPercent ?? null, input.reportedBy ?? null, input.notes ?? null]
    );
    await client.query(
      `
        update outsourcing_orders
        set status = case when $2 = 'RETURNED' then 'RETURNED' else 'IN_PROGRESS' end, updated_at = now()
        where id = $1 and status not in ('RETURNED', 'INSPECTED', 'CLOSED', 'CANCELLED')
      `,
      [id, input.status]
    );
  });
  return getOutsourcingOrderById(id);
}

export async function returnOutsourcingOrder(id: string, input: OutsourcingReturnInput) {
  await withTransaction(async (client) => {
    const order = await client.query(
      "select project_id, part_id, process_task_id, supplier_id, outsourcing_no from outsourcing_orders where id = $1",
      [id]
    );
    if (order.rowCount === 0) throw new HttpError(404, "Outsourcing order not found");
    const orderRow = order.rows[0];
    await client.query(
      `
        update outsourcing_orders
        set
          status = 'RETURNED',
          actual_return_at = $2,
          returned_quantity = $3,
          return_good_quantity = $4,
          return_defective_quantity = $5,
          received_by_name = $6,
          return_attachment_urls = coalesce($7::text[], return_attachment_urls),
          notes = coalesce($8, notes),
          updated_at = now()
        where id = $1
      `,
      [
        id,
        input.actualReturnAt,
        input.returnedQuantity,
        input.goodQuantity,
        input.defectiveQuantity,
        input.receivedByName,
        input.returnAttachmentUrls ?? null,
        input.notes ?? null
      ]
    );
    await client.query(
      "insert into outsourcing_progress (outsourcing_order_id, status, progress_percent, notes) values ($1, 'RETURNED', 100, $2)",
      [id, input.notes ?? `回厂数量 ${input.returnedQuantity}，良品 ${input.goodQuantity}，不良 ${input.defectiveQuantity}。`]
    );
    const inspectionNo = `IQC-${orderRow.outsourcing_no}`;
    const inspection = await client.query(
      `
        insert into quality_inspections (
          inspection_no, inspection_type, project_id, part_id, process_task_id,
          supplier_id, result, sample_quantity, defective_quantity, notes
        )
        values ($1, 'OUTSOURCING_RETURN', $2, $3, $4, $5, 'PENDING', $6, $7, $8)
        on conflict (inspection_no) do nothing
        returning id
      `,
      [
        inspectionNo,
        orderRow.project_id,
        orderRow.part_id,
        orderRow.process_task_id,
        orderRow.supplier_id,
        input.returnedQuantity,
        input.defectiveQuantity,
        `外发回厂自动生成。外发单：${orderRow.outsourcing_no}，签收人：${input.receivedByName}。${input.notes ?? ""}`.trim()
      ]
    );
    const createdInspectionId = inspection.rows[0]?.id as string | undefined;
    if (createdInspectionId) {
      for (const [sortOrder, itemName] of ["数量复核", "外观检查", "尺寸/工艺要求", "包装与标识"].entries()) {
        await client.query(
          `
            insert into quality_inspection_items (inspection_id, item_name, standard, sample_quantity, defective_quantity, result, sort_order)
            values ($1, $2, $3, $4, $5, 'PENDING', $6)
          `,
          [
            createdInspectionId,
            itemName,
            itemName === "数量复核" ? "回厂数量、良品数量、不良数量与外发单一致" : "按图纸、工艺要求和外发协议检查",
            input.returnedQuantity,
            itemName === "数量复核" ? input.defectiveQuantity : null,
            sortOrder + 1
          ]
        );
      }
      await client.query(
        `
          insert into notifications (event_code, title, content, channel_code, entity_type, entity_id)
          values ('QUALITY_INSPECTION_CREATED', $1, $2, 'IN_APP', 'QUALITY_INSPECTION', $3)
        `,
        [
          `待检验：外发回厂 ${inspectionNo}`,
          `外发单 ${orderRow.outsourcing_no} 已回厂，系统已生成回厂检验单，请品质人员处理。`,
          createdInspectionId
        ]
      );
    }
    await insertNotification(client, {
      eventCode: "OUTSOURCING_RETURNED",
      title: `外发已回厂 ${orderRow.outsourcing_no}`,
      content: input.notes ?? `外发订单已回厂，签收人：${input.receivedByName}，良品 ${input.goodQuantity}，不良 ${input.defectiveQuantity}。`,
      entityId: id,
      recipientUserId: await getProjectOwner(client, orderRow.project_id)
    });
  });
  return getOutsourcingOrderById(id);
}

export async function inspectOutsourcingReturn(id: string, input: OutsourcingInspectionInput) {
  const inspectionId = await withTransaction(async (client) => {
    const order = await client.query("select * from outsourcing_orders where id = $1", [id]);
    if (order.rowCount === 0) throw new HttpError(404, "Outsourcing order not found");
    const row = order.rows[0];
    if (input.inspectorUserId) await ensureExists(client, "users", input.inspectorUserId, "Inspector");

    const inspection = await client.query(
      `
        insert into quality_inspections (
          inspection_no, inspection_type, project_id, part_id, process_task_id, supplier_id,
          result, sample_quantity, defective_quantity, disposition, inspector_user_id, inspected_at, notes
        )
        values ($1, 'OUTSOURCING_RETURN', $2, $3, $4, $5, coalesce($6, 'PENDING'), $7, $8, $9, $10, coalesce($11, now()), $12)
        returning id
      `,
      [
        input.inspectionNo,
        row.project_id,
        row.part_id,
        row.process_task_id,
        row.supplier_id,
        input.result ?? null,
        input.sampleQuantity ?? row.quantity,
        input.defectiveQuantity ?? null,
        input.disposition ?? null,
        input.inspectorUserId ?? null,
        input.inspectedAt ?? null,
        input.notes ?? null
      ]
    );

    await client.query("update outsourcing_orders set status = 'INSPECTED', updated_at = now() where id = $1", [id]);
    if (row.process_task_id && (input.result === "PASS" || input.result === "PARTIAL_PASS")) {
      await client.query("update process_tasks set status = 'COMPLETED', actual_finish_at = coalesce(actual_finish_at, now()), updated_at = now() where id = $1", [
        row.process_task_id
      ]);
    }
    return inspection.rows[0].id as string;
  });

  return {
    outsourcingOrder: await getOutsourcingOrderById(id),
    inspectionId
  };
}
