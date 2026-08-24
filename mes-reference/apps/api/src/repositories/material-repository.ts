import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type MaterialRequirementInput = {
  projectId: string;
  partId?: string;
  requirementNo: string;
  materialName: string;
  specification?: string;
  requiredQuantity: number;
  unit: string;
  neededBy?: string;
  createdBy?: string;
};

type PurchaseOrderInput = {
  purchaseNo: string;
  supplierId?: string;
  status?: string;
  expectedArrivalDate?: string;
  createdBy?: string;
  items?: PurchaseOrderItemInput[];
};

type PurchaseOrderItemInput = {
  materialRequirementId?: string;
  materialName: string;
  specification?: string;
  quantity: number;
  unit: string;
  unitPrice?: number;
  taxRate?: number;
};

type PurchaseReceiveInput = {
  actualArrivalDate?: string;
  batches: Array<{
    purchaseOrderItemId: string;
    batchNo: string;
    materialName?: string;
    specification?: string;
    heatNo?: string;
    quantity: number;
    unit?: string;
    unitCost?: number;
    location?: string;
    status?: string;
  }>;
};

type InventoryMovementInput = {
  inventoryItemId?: string;
  materialBatchId?: string;
  movementNo: string;
  movementType: string;
  quantity: number;
  unit: string;
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  fromLocation?: string;
  toLocation?: string;
  operatorUserId?: string;
  notes?: string;
};

type MaterialUsageInput = {
  materialBatchId: string;
  projectId: string;
  partId: string;
  processTaskId?: string;
  movementNo: string;
  quantity: number;
  unit: string;
  operatorUserId?: string;
  notes?: string;
};

function toNumber(value: unknown) {
  if (value === null || value === undefined) return value;
  return Number(value);
}

async function ensureExists(client: DbClient, table: string, id: string, label: string) {
  const result = await client.query(`select id from ${table} where id = $1`, [id]);
  if (result.rowCount === 0) {
    throw new HttpError(404, `${label} not found`);
  }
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

function mapMaterialRequirement(row: Record<string, unknown>) {
  return {
    id: row.id,
    requirementNo: row.requirement_no,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    materialName: row.material_name,
    specification: row.specification,
    requiredQuantity: toNumber(row.required_quantity),
    unit: row.unit,
    status: row.status,
    neededBy: row.needed_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapPurchaseOrder(row: Record<string, unknown>) {
  return {
    id: row.id,
    purchaseNo: row.purchase_no,
    supplierId: row.supplier_id,
    supplierNo: row.supplier_no,
    supplierName: row.supplier_name,
    status: row.status,
    expectedArrivalDate: row.expected_arrival_date,
    actualArrivalDate: row.actual_arrival_date,
    itemsCount: toNumber(row.items_count),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapPurchaseOrderItem(row: Record<string, unknown>) {
  return {
    id: row.id,
    purchaseOrderId: row.purchase_order_id,
    materialRequirementId: row.material_requirement_id,
    materialName: row.material_name,
    specification: row.specification,
    quantity: toNumber(row.quantity),
    receivedQuantity: toNumber(row.received_quantity),
    unit: row.unit,
    unitPrice: toNumber(row.unit_price),
    taxRate: toNumber(row.tax_rate)
  };
}

function mapMaterialBatch(row: Record<string, unknown>) {
  return {
    id: row.id,
    batchNo: row.batch_no,
    materialName: row.material_name,
    specification: row.specification,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    purchaseOrderItemId: row.purchase_order_item_id,
    purchaseNo: row.purchase_no,
    heatNo: row.heat_no,
    quantity: toNumber(row.quantity),
    remainingQuantity: toNumber(row.remaining_quantity),
    unit: row.unit,
    unitCost: toNumber(row.unit_cost),
    receivedAt: row.received_at,
    location: row.location,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapInventoryItem(row: Record<string, unknown>) {
  return {
    id: row.id,
    inventoryCode: row.inventory_code,
    inventoryType: row.inventory_type,
    materialBatchId: row.material_batch_id,
    batchNo: row.batch_no,
    partId: row.part_id,
    partNo: row.part_no,
    projectId: row.project_id,
    projectNo: row.project_no,
    name: row.name,
    specification: row.specification,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    location: row.location,
    status: row.status,
    minQuantity: toNumber(row.min_quantity),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapInventoryMovement(row: Record<string, unknown>) {
  return {
    id: row.id,
    movementNo: row.movement_no,
    inventoryItemId: row.inventory_item_id,
    inventoryCode: row.inventory_code,
    materialBatchId: row.material_batch_id,
    batchNo: row.batch_no,
    movementType: row.movement_type,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    processTaskId: row.process_task_id,
    fromLocation: row.from_location,
    toLocation: row.to_location,
    operatorUserId: row.operator_user_id,
    occurredAt: row.occurred_at,
    notes: row.notes
  };
}

function mapMaterialUsage(row: Record<string, unknown>) {
  return {
    id: row.id,
    materialBatchId: row.material_batch_id,
    batchNo: row.batch_no,
    materialName: row.material_name,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    processTaskId: row.process_task_id,
    processName: row.process_name,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    usedAt: row.used_at,
    operatorUserId: row.operator_user_id,
    notes: row.notes
  };
}

export async function listMaterialRequirements(filters: { projectId?: string; partId?: string; status?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.projectId) {
    values.push(filters.projectId);
    where.push(`mr.project_id = $${values.length}`);
  }
  if (filters.partId) {
    values.push(filters.partId);
    where.push(`mr.part_id = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    where.push(`mr.status = $${values.length}`);
  }

  const result = await pool.query(
    `
      select mr.*, p.project_no, parts.part_no
      from material_requirements mr
      join projects p on p.id = mr.project_id
      left join parts on parts.id = mr.part_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by mr.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapMaterialRequirement);
}

export async function getMaterialRequirementById(id: string) {
  const result = await pool.query(
    `
      select mr.*, p.project_no, parts.part_no
      from material_requirements mr
      join projects p on p.id = mr.project_id
      left join parts on parts.id = mr.part_id
      where mr.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Material requirement not found");
  return mapMaterialRequirement(result.rows[0]);
}

export async function createMaterialRequirement(input: MaterialRequirementInput) {
  if (input.partId) {
    await ensurePartBelongsToProject(pool, input.partId, input.projectId);
  } else {
    await ensureExists(pool, "projects", input.projectId, "Project");
  }

  const result = await pool.query(
    `
      insert into material_requirements (
        project_id, part_id, requirement_no, material_name, specification,
        required_quantity, unit, needed_by, created_by
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      returning id
    `,
    [
      input.projectId,
      input.partId ?? null,
      input.requirementNo,
      input.materialName,
      input.specification ?? null,
      input.requiredQuantity,
      input.unit,
      input.neededBy ?? null,
      input.createdBy ?? null
    ]
  );
  return getMaterialRequirementById(result.rows[0].id);
}

export async function listPurchaseOrders(filters: { supplierId?: string; status?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.supplierId) {
    values.push(filters.supplierId);
    where.push(`po.supplier_id = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    where.push(`po.status = $${values.length}`);
  }

  const result = await pool.query(
    `
      select po.*, s.supplier_no, s.name as supplier_name, count(poi.id) as items_count
      from purchase_orders po
      left join suppliers s on s.id = po.supplier_id
      left join purchase_order_items poi on poi.purchase_order_id = po.id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      group by po.id, s.supplier_no, s.name
      order by po.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapPurchaseOrder);
}

export async function getPurchaseOrderById(id: string) {
  const result = await pool.query(
    `
      select po.*, s.supplier_no, s.name as supplier_name, count(poi.id) as items_count
      from purchase_orders po
      left join suppliers s on s.id = po.supplier_id
      left join purchase_order_items poi on poi.purchase_order_id = po.id
      where po.id = $1
      group by po.id, s.supplier_no, s.name
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Purchase order not found");

  const items = await pool.query(
    "select * from purchase_order_items where purchase_order_id = $1 order by id",
    [id]
  );
  return {
    ...mapPurchaseOrder(result.rows[0]),
    items: items.rows.map(mapPurchaseOrderItem)
  };
}

async function createPurchaseOrderItem(client: DbClient, purchaseOrderId: string, item: PurchaseOrderItemInput) {
  if (item.materialRequirementId) {
    await ensureExists(client, "material_requirements", item.materialRequirementId, "Material requirement");
  }
  await client.query(
    `
      insert into purchase_order_items (
        purchase_order_id, material_requirement_id, material_name, specification,
        quantity, unit, unit_price, tax_rate
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8)
    `,
    [
      purchaseOrderId,
      item.materialRequirementId ?? null,
      item.materialName,
      item.specification ?? null,
      item.quantity,
      item.unit,
      item.unitPrice ?? null,
      item.taxRate ?? null
    ]
  );
}

export async function createPurchaseOrder(input: PurchaseOrderInput) {
  const purchaseOrderId = await withTransaction(async (client) => {
    if (input.supplierId) await ensureExists(client, "suppliers", input.supplierId, "Supplier");
    const po = await client.query(
      `
        insert into purchase_orders (
          purchase_no, supplier_id, status, expected_arrival_date, created_by
        )
        values ($1, $2, coalesce($3, 'DRAFT'), $4, $5)
        returning id
      `,
      [
        input.purchaseNo,
        input.supplierId ?? null,
        input.status ?? null,
        input.expectedArrivalDate ?? null,
        input.createdBy ?? null
      ]
    );
    for (const item of input.items ?? []) {
      await createPurchaseOrderItem(client, po.rows[0].id, item);
      if (item.materialRequirementId) {
        await client.query("update material_requirements set status = 'PURCHASING', updated_at = now() where id = $1", [
          item.materialRequirementId
        ]);
      }
    }
    return po.rows[0].id as string;
  });
  return getPurchaseOrderById(purchaseOrderId);
}

export async function receivePurchaseOrder(id: string, input: PurchaseReceiveInput) {
  await withTransaction(async (client) => {
    const po = await client.query("select id, supplier_id from purchase_orders where id = $1", [id]);
    if (po.rowCount === 0) throw new HttpError(404, "Purchase order not found");

    for (const batch of input.batches) {
      const item = await client.query(
        "select * from purchase_order_items where id = $1 and purchase_order_id = $2",
        [batch.purchaseOrderItemId, id]
      );
      if (item.rowCount === 0) throw new HttpError(404, "Purchase order item not found");
      const orderItem = item.rows[0];
      const materialName = batch.materialName ?? orderItem.material_name;
      const specification = batch.specification ?? orderItem.specification;
      const unit = batch.unit ?? orderItem.unit;
      const unitCost = batch.unitCost ?? orderItem.unit_price;

      const materialBatch = await client.query(
        `
          insert into material_batches (
            batch_no, material_name, specification, supplier_id, purchase_order_item_id,
            heat_no, quantity, remaining_quantity, unit, unit_cost, received_at, location, status
          )
          values ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, coalesce($10, now()), $11, coalesce($12, 'AVAILABLE'))
          returning id
        `,
        [
          batch.batchNo,
          materialName,
          specification,
          po.rows[0].supplier_id,
          batch.purchaseOrderItemId,
          batch.heatNo ?? null,
          batch.quantity,
          unit,
          unitCost ?? null,
          input.actualArrivalDate ?? null,
          batch.location ?? null,
          batch.status ?? null
        ]
      );

      const inventory = await client.query(
        `
          insert into inventory_items (
            inventory_code, inventory_type, material_batch_id, name, specification,
            quantity, unit, location, status
          )
          values ($1, 'RAW_MATERIAL', $2, $3, $4, $5, $6, $7, 'AVAILABLE')
          returning id
        `,
        [
          `INV-${batch.batchNo}`,
          materialBatch.rows[0].id,
          materialName,
          specification,
          batch.quantity,
          unit,
          batch.location ?? null
        ]
      );

      await client.query(
        `
          insert into inventory_movements (
            movement_no, inventory_item_id, material_batch_id, movement_type, quantity, unit, to_location, notes
          )
          values ($1, $2, $3, 'INBOUND', $4, $5, $6, '采购到货自动入库')
        `,
        [
          `MV-IN-${batch.batchNo}`,
          inventory.rows[0].id,
          materialBatch.rows[0].id,
          batch.quantity,
          unit,
          batch.location ?? null
        ]
      );

      await client.query(
        `
          update purchase_order_items
          set received_quantity = received_quantity + $2
          where id = $1
        `,
        [batch.purchaseOrderItemId, batch.quantity]
      );
    }

    await client.query(
      `
        update purchase_orders
        set
          actual_arrival_date = coalesce($2, current_date),
          status = case
            when exists (
              select 1 from purchase_order_items
              where purchase_order_id = $1 and received_quantity < quantity
            )
            then 'PARTIAL_RECEIVED'
            else 'RECEIVED'
          end,
          updated_at = now()
        where id = $1
      `,
      [id, input.actualArrivalDate ?? null]
    );

    await client.query(
      `
        update material_requirements mr
        set
          status = case
            when poi.received_quantity >= poi.quantity then 'RECEIVED'
            when poi.received_quantity > 0 then 'PARTIAL_RECEIVED'
            else mr.status
          end,
          updated_at = now()
        from purchase_order_items poi
        where poi.material_requirement_id = mr.id and poi.purchase_order_id = $1
      `,
      [id]
    );
  });

  return getPurchaseOrderById(id);
}

export async function listMaterialBatches(filters: { status?: string; supplierId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.status) {
    values.push(filters.status);
    where.push(`mb.status = $${values.length}`);
  }
  if (filters.supplierId) {
    values.push(filters.supplierId);
    where.push(`mb.supplier_id = $${values.length}`);
  }
  const result = await pool.query(
    `
      select mb.*, s.name as supplier_name, po.purchase_no
      from material_batches mb
      left join suppliers s on s.id = mb.supplier_id
      left join purchase_order_items poi on poi.id = mb.purchase_order_item_id
      left join purchase_orders po on po.id = poi.purchase_order_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by mb.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapMaterialBatch);
}

export async function getMaterialBatchById(id: string) {
  const result = await pool.query(
    `
      select mb.*, s.name as supplier_name, po.purchase_no
      from material_batches mb
      left join suppliers s on s.id = mb.supplier_id
      left join purchase_order_items poi on poi.id = mb.purchase_order_item_id
      left join purchase_orders po on po.id = poi.purchase_order_id
      where mb.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Material batch not found");
  return mapMaterialBatch(result.rows[0]);
}

export async function listInventoryItems(filters: { inventoryType?: string; status?: string; projectId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.inventoryType) {
    values.push(filters.inventoryType);
    where.push(`ii.inventory_type = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    where.push(`ii.status = $${values.length}`);
  }
  if (filters.projectId) {
    values.push(filters.projectId);
    where.push(`ii.project_id = $${values.length}`);
  }
  const result = await pool.query(
    `
      select ii.*, mb.batch_no, parts.part_no, p.project_no
      from inventory_items ii
      left join material_batches mb on mb.id = ii.material_batch_id
      left join parts on parts.id = ii.part_id
      left join projects p on p.id = ii.project_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by ii.created_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapInventoryItem);
}

export async function getInventoryItemById(id: string) {
  const result = await pool.query(
    `
      select ii.*, mb.batch_no, parts.part_no, p.project_no
      from inventory_items ii
      left join material_batches mb on mb.id = ii.material_batch_id
      left join parts on parts.id = ii.part_id
      left join projects p on p.id = ii.project_id
      where ii.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Inventory item not found");
  return mapInventoryItem(result.rows[0]);
}

export async function createInventoryMovement(input: InventoryMovementInput) {
  const movementId = await withTransaction(async (client) => {
    if (input.inventoryItemId) await ensureExists(client, "inventory_items", input.inventoryItemId, "Inventory item");
    if (input.materialBatchId) await ensureExists(client, "material_batches", input.materialBatchId, "Material batch");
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
    const result = await client.query(
      `
        insert into inventory_movements (
          movement_no, inventory_item_id, material_batch_id, movement_type, quantity, unit,
          project_id, part_id, process_task_id, from_location, to_location, operator_user_id, notes
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        returning id
      `,
      [
        input.movementNo,
        input.inventoryItemId ?? null,
        input.materialBatchId ?? null,
        input.movementType,
        input.quantity,
        input.unit,
        input.projectId ?? null,
        input.partId ?? null,
        input.processTaskId ?? null,
        input.fromLocation ?? null,
        input.toLocation ?? null,
        input.operatorUserId ?? null,
        input.notes ?? null
      ]
    );
    return result.rows[0].id as string;
  });
  return getInventoryMovementById(movementId);
}

export async function listInventoryMovements(filters: { inventoryItemId?: string; materialBatchId?: string; projectId?: string; partId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["im.inventory_item_id", filters.inventoryItemId],
    ["im.material_batch_id", filters.materialBatchId],
    ["im.project_id", filters.projectId],
    ["im.part_id", filters.partId]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }
  const result = await pool.query(
    `
      select im.*, ii.inventory_code, mb.batch_no, p.project_no, parts.part_no
      from inventory_movements im
      left join inventory_items ii on ii.id = im.inventory_item_id
      left join material_batches mb on mb.id = im.material_batch_id
      left join projects p on p.id = im.project_id
      left join parts on parts.id = im.part_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by im.occurred_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapInventoryMovement);
}

export async function getInventoryMovementById(id: string) {
  const result = await pool.query(
    `
      select im.*, ii.inventory_code, mb.batch_no, p.project_no, parts.part_no
      from inventory_movements im
      left join inventory_items ii on ii.id = im.inventory_item_id
      left join material_batches mb on mb.id = im.material_batch_id
      left join projects p on p.id = im.project_id
      left join parts on parts.id = im.part_id
      where im.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Inventory movement not found");
  return mapInventoryMovement(result.rows[0]);
}

export async function useMaterialBatch(input: MaterialUsageInput) {
  const usageId = await withTransaction(async (client) => {
    const batch = await client.query("select remaining_quantity, unit, location, status from material_batches where id = $1", [
      input.materialBatchId
    ]);
    if (batch.rowCount === 0) throw new HttpError(404, "Material batch not found");
    if (batch.rows[0].status !== "AVAILABLE") {
      throw new HttpError(400, "Material batch is not available for production issue");
    }
    if (Number(batch.rows[0].remaining_quantity) < input.quantity) {
      throw new HttpError(400, "Material batch remaining quantity is not enough");
    }

    await ensurePartBelongsToProject(client, input.partId, input.projectId);
    if (input.processTaskId) await ensureProcessTaskBelongsToPart(client, input.processTaskId, input.partId);

    const usage = await client.query(
      `
        insert into material_usages (
          material_batch_id, project_id, part_id, process_task_id, quantity, unit, operator_user_id, notes
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8)
        returning id
      `,
      [
        input.materialBatchId,
        input.projectId,
        input.partId,
        input.processTaskId ?? null,
        input.quantity,
        input.unit,
        input.operatorUserId ?? null,
        input.notes ?? null
      ]
    );

    await client.query(
      `
        update material_batches
        set
          remaining_quantity = remaining_quantity - $2,
          status = case when remaining_quantity - $2 <= 0 then 'CONSUMED' else status end,
          updated_at = now()
        where id = $1
      `,
      [input.materialBatchId, input.quantity]
    );

    await client.query(
      `
        update inventory_items
        set quantity = greatest(quantity - $2, 0), updated_at = now()
        where material_batch_id = $1 and inventory_type = 'RAW_MATERIAL'
      `,
      [input.materialBatchId, input.quantity]
    );

    await client.query(
      `
        insert into inventory_movements (
          movement_no, material_batch_id, movement_type, quantity, unit, project_id,
          part_id, process_task_id, from_location, operator_user_id, notes
        )
        values ($1, $2, 'ISSUE_TO_PRODUCTION', $3, $4, $5, $6, $7, $8, $9, $10)
      `,
      [
        input.movementNo,
        input.materialBatchId,
        input.quantity,
        input.unit,
        input.projectId,
        input.partId,
        input.processTaskId ?? null,
        batch.rows[0].location,
        input.operatorUserId ?? null,
        input.notes ?? null
      ]
    );

    return usage.rows[0].id as string;
  });
  return getMaterialUsageById(usageId);
}

export async function listMaterialUsages(filters: { projectId?: string; partId?: string; materialBatchId?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["mu.project_id", filters.projectId],
    ["mu.part_id", filters.partId],
    ["mu.material_batch_id", filters.materialBatchId]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }
  const result = await pool.query(
    `
      select mu.*, mb.batch_no, mb.material_name, p.project_no, parts.part_no, pt.name as process_name
      from material_usages mu
      join material_batches mb on mb.id = mu.material_batch_id
      join projects p on p.id = mu.project_id
      join parts on parts.id = mu.part_id
      left join process_tasks pt on pt.id = mu.process_task_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by mu.used_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapMaterialUsage);
}

export async function getMaterialUsageById(id: string) {
  const result = await pool.query(
    `
      select mu.*, mb.batch_no, mb.material_name, p.project_no, parts.part_no, pt.name as process_name
      from material_usages mu
      join material_batches mb on mb.id = mu.material_batch_id
      join projects p on p.id = mu.project_id
      join parts on parts.id = mu.part_id
      left join process_tasks pt on pt.id = mu.process_task_id
      where mu.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Material usage not found");
  return mapMaterialUsage(result.rows[0]);
}
