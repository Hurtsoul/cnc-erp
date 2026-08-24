import type { DbClient } from "../db";
import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

type ShipmentInput = {
  shipmentNo: string;
  projectId?: string;
  customerId?: string;
  status?: string;
  plannedShipDate?: string;
  shippedAt?: string;
  logisticsCompany?: string;
  trackingNo?: string;
  createdBy?: string;
  items?: ShipmentItemInput[];
};

type ShipmentUpdateInput = Partial<Omit<ShipmentInput, "shipmentNo" | "items">>;

type ShipmentItemInput = {
  partId?: string;
  inventoryItemId?: string;
  quantity: number;
  unit?: string;
};

type ShipInput = {
  shippedAt?: string;
  logisticsCompany?: string;
  trackingNo?: string;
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

function mapShipment(row: Record<string, unknown>) {
  return {
    id: row.id,
    shipmentNo: row.shipment_no,
    projectId: row.project_id,
    projectNo: row.project_no,
    customerId: row.customer_id,
    customerName: row.customer_name,
    status: row.status,
    plannedShipDate: row.planned_ship_date,
    shippedAt: row.shipped_at,
    logisticsCompany: row.logistics_company,
    trackingNo: row.tracking_no,
    createdBy: row.created_by,
    creatorName: row.creator_name,
    itemsCount: toNumber(row.items_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapShipmentItem(row: Record<string, unknown>) {
  return {
    id: row.id,
    shipmentId: row.shipment_id,
    partId: row.part_id,
    partNo: row.part_no,
    inventoryItemId: row.inventory_item_id,
    inventoryCode: row.inventory_code,
    quantity: toNumber(row.quantity),
    unit: row.unit
  };
}

async function insertShipmentItem(client: DbClient, shipmentId: string, projectId: string | null | undefined, item: ShipmentItemInput) {
  if (item.partId && projectId) {
    await ensurePartBelongsToProject(client, item.partId, projectId);
  } else if (item.partId) {
    await ensureExists(client, "parts", item.partId, "Part");
  }
  if (item.inventoryItemId) await ensureExists(client, "inventory_items", item.inventoryItemId, "Inventory item");

  await client.query(
    `
      insert into shipment_items (shipment_id, part_id, inventory_item_id, quantity, unit)
      values ($1, $2, $3, $4, coalesce($5, 'pcs'))
    `,
    [shipmentId, item.partId ?? null, item.inventoryItemId ?? null, item.quantity, item.unit ?? null]
  );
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
      values ($1, $2, $3, $4, 'IN_APP', 'SHIPMENT', $5)
    `,
    [input.eventCode, input.title, input.content, input.recipientUserId ?? null, input.entityId]
  );
}

async function getProjectOwner(client: DbClient, projectId: string | null | undefined) {
  if (!projectId) return undefined;
  const result = await client.query("select owner_user_id from projects where id = $1", [projectId]);
  return result.rows[0]?.owner_user_id as string | undefined;
}

export async function listShipments(filters: { projectId?: string; customerId?: string; status?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["sh.project_id", filters.projectId],
    ["sh.customer_id", filters.customerId],
    ["sh.status", filters.status]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }

  const result = await pool.query(
    `
      select sh.*, p.project_no, c.name as customer_name, u.display_name as creator_name, count(si.id) as items_count
      from shipments sh
      left join projects p on p.id = sh.project_id
      left join customers c on c.id = sh.customer_id
      left join users u on u.id = sh.created_by
      left join shipment_items si on si.shipment_id = sh.id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      group by sh.id, p.project_no, c.name, u.display_name
      order by sh.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapShipment);
}

export async function getShipmentById(id: string) {
  const result = await pool.query(
    `
      select sh.*, p.project_no, c.name as customer_name, u.display_name as creator_name, count(si.id) as items_count
      from shipments sh
      left join projects p on p.id = sh.project_id
      left join customers c on c.id = sh.customer_id
      left join users u on u.id = sh.created_by
      left join shipment_items si on si.shipment_id = sh.id
      where sh.id = $1
      group by sh.id, p.project_no, c.name, u.display_name
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Shipment not found");

  const items = await pool.query(
    `
      select si.*, parts.part_no, ii.inventory_code
      from shipment_items si
      left join parts on parts.id = si.part_id
      left join inventory_items ii on ii.id = si.inventory_item_id
      where si.shipment_id = $1
      order by si.id
    `,
    [id]
  );
  return {
    ...mapShipment(result.rows[0]),
    items: items.rows.map(mapShipmentItem)
  };
}

export async function createShipment(input: ShipmentInput) {
  const shipmentId = await withTransaction(async (client) => {
    if (input.projectId) await ensureExists(client, "projects", input.projectId, "Project");
    if (input.customerId) await ensureExists(client, "customers", input.customerId, "Customer");
    if (input.createdBy) await ensureExists(client, "users", input.createdBy, "Creator");

    const result = await client.query(
      `
        insert into shipments (
          shipment_no, project_id, customer_id, status, planned_ship_date,
          shipped_at, logistics_company, tracking_no, created_by
        )
        values ($1, $2, $3, coalesce($4, 'DRAFT'), $5, $6, $7, $8, $9)
        returning id
      `,
      [
        input.shipmentNo,
        input.projectId ?? null,
        input.customerId ?? null,
        input.status ?? null,
        input.plannedShipDate ?? null,
        input.shippedAt ?? null,
        input.logisticsCompany ?? null,
        input.trackingNo ?? null,
        input.createdBy ?? null
      ]
    );
    for (const item of input.items ?? []) {
      await insertShipmentItem(client, result.rows[0].id, input.projectId, item);
    }
    return result.rows[0].id as string;
  });
  return getShipmentById(shipmentId);
}

export async function updateShipment(id: string, input: ShipmentUpdateInput) {
  await withTransaction(async (client) => {
    await ensureExists(client, "shipments", id, "Shipment");
    if (input.projectId) await ensureExists(client, "projects", input.projectId, "Project");
    if (input.customerId) await ensureExists(client, "customers", input.customerId, "Customer");
    if (input.createdBy) await ensureExists(client, "users", input.createdBy, "Creator");
    await client.query(
      `
        update shipments
        set
          project_id = coalesce($2, project_id),
          customer_id = coalesce($3, customer_id),
          status = coalesce($4, status),
          planned_ship_date = coalesce($5, planned_ship_date),
          shipped_at = coalesce($6, shipped_at),
          logistics_company = coalesce($7, logistics_company),
          tracking_no = coalesce($8, tracking_no),
          created_by = coalesce($9, created_by),
          updated_at = now()
        where id = $1
      `,
      [
        id,
        input.projectId ?? null,
        input.customerId ?? null,
        input.status ?? null,
        input.plannedShipDate ?? null,
        input.shippedAt ?? null,
        input.logisticsCompany ?? null,
        input.trackingNo ?? null,
        input.createdBy ?? null
      ]
    );
  });
  return getShipmentById(id);
}

export async function replaceShipmentItems(id: string, items: ShipmentItemInput[]) {
  await withTransaction(async (client) => {
    const shipment = await client.query("select project_id from shipments where id = $1", [id]);
    if (shipment.rowCount === 0) throw new HttpError(404, "Shipment not found");
    await client.query("delete from shipment_items where shipment_id = $1", [id]);
    for (const item of items) {
      await insertShipmentItem(client, id, shipment.rows[0].project_id, item);
    }
    await client.query("update shipments set status = 'READY', updated_at = now() where id = $1 and status = 'DRAFT'", [id]);
  });
  return getShipmentById(id);
}

export async function shipShipment(id: string, input: ShipInput) {
  await withTransaction(async (client) => {
    const shipment = await client.query("select * from shipments where id = $1", [id]);
    if (shipment.rowCount === 0) throw new HttpError(404, "Shipment not found");
    const items = await client.query("select * from shipment_items where shipment_id = $1", [id]);
    if (items.rowCount === 0) throw new HttpError(400, "Shipment has no items");

    for (const item of items.rows) {
      if (item.inventory_item_id) {
        const inventory = await client.query("select quantity, unit, location from inventory_items where id = $1", [item.inventory_item_id]);
        if (inventory.rowCount === 0) throw new HttpError(404, "Inventory item not found");
        if (Number(inventory.rows[0].quantity) < Number(item.quantity)) {
          throw new HttpError(400, "Inventory quantity is not enough for shipment");
        }
        await client.query("update inventory_items set quantity = quantity - $2, status = case when quantity - $2 <= 0 then 'SHIPPED' else status end, updated_at = now() where id = $1", [
          item.inventory_item_id,
          item.quantity
        ]);
        await client.query(
          `
            insert into inventory_movements (
              movement_no, inventory_item_id, movement_type, quantity, unit,
              project_id, part_id, from_location, notes
            )
            values ($1, $2, 'OUTBOUND', $3, $4, $5, $6, $7, '发货自动出库')
          `,
          [
            `MV-SHP-${shipment.rows[0].shipment_no}-${item.id}`,
            item.inventory_item_id,
            item.quantity,
            item.unit,
            shipment.rows[0].project_id,
            item.part_id,
            inventory.rows[0].location
          ]
        );
      }
      if (item.part_id) {
        await client.query("update parts set status = 'SHIPPED', updated_at = now() where id = $1", [item.part_id]);
      }
    }

    await client.query(
      `
        update shipments
        set status = 'SHIPPED', shipped_at = coalesce($2, now()),
          logistics_company = coalesce($3, logistics_company),
          tracking_no = coalesce($4, tracking_no),
          updated_at = now()
        where id = $1
      `,
      [id, input.shippedAt ?? null, input.logisticsCompany ?? null, input.trackingNo ?? null]
    );

    await insertNotification(client, {
      eventCode: "SHIPMENT_SENT",
      title: `发货完成 ${shipment.rows[0].shipment_no}`,
      content: input.trackingNo ? `发货已完成，物流单号：${input.trackingNo}` : "发货已完成。",
      entityId: id,
      recipientUserId: await getProjectOwner(client, shipment.rows[0].project_id)
    });
  });
  return getShipmentById(id);
}
