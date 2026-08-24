import { pool } from "../db";
import { HttpError } from "../http";

type ProcessTemplateInput = {
  name: string;
  processType?: string;
  isOutsourcing?: boolean;
  requiresInspectionByDefault?: boolean;
  sortOrder?: number;
  isActive?: boolean;
};

type MachineInput = {
  machineNo: string;
  name: string;
  machineType: string;
  status?: string;
  location?: string;
  notes?: string;
};

type MaintenanceInput = {
  maintenanceType: string;
  status?: string;
  plannedAt?: string;
  completedAt?: string;
  handledBy?: string;
  notes?: string;
};

function mapProcessTemplate(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    processType: row.process_type,
    isOutsourcing: row.is_outsourcing,
    requiresInspectionByDefault: row.requires_inspection_by_default,
    sortOrder: row.sort_order,
    isActive: row.is_active
  };
}

function mapMachine(row: Record<string, unknown>) {
  return {
    id: row.id,
    machineNo: row.machine_no,
    name: row.name,
    machineType: row.machine_type,
    status: row.status,
    location: row.location,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapMaintenance(row: Record<string, unknown>) {
  return {
    id: row.id,
    machineId: row.machine_id,
    maintenanceType: row.maintenance_type,
    status: row.status,
    plannedAt: row.planned_at,
    completedAt: row.completed_at,
    handledBy: row.handled_by,
    handlerName: row.handler_name,
    notes: row.notes,
    createdAt: row.created_at
  };
}

export async function listProcessTemplates(filters: { isActive?: boolean }) {
  const result = await pool.query(
    `
      select * from process_templates
      ${filters.isActive === undefined ? "" : "where is_active = $1"}
      order by sort_order, name
    `,
    filters.isActive === undefined ? [] : [filters.isActive]
  );
  return result.rows.map(mapProcessTemplate);
}

export async function createProcessTemplate(input: ProcessTemplateInput) {
  const result = await pool.query(
    `
      insert into process_templates (name, process_type, is_outsourcing, requires_inspection_by_default, sort_order, is_active)
      values ($1, coalesce($2, 'INTERNAL'), coalesce($3, false), coalesce($4, false), coalesce($5, 0), coalesce($6, true))
      returning *
    `,
    [
      input.name,
      input.processType ?? null,
      input.isOutsourcing ?? null,
      input.requiresInspectionByDefault ?? null,
      input.sortOrder ?? null,
      input.isActive ?? null
    ]
  );
  return mapProcessTemplate(result.rows[0]);
}

export async function listMachines(filters: { status?: string; machineType?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.status) {
    values.push(filters.status);
    where.push(`status = $${values.length}`);
  }
  if (filters.machineType) {
    values.push(filters.machineType);
    where.push(`machine_type = $${values.length}`);
  }
  const result = await pool.query(
    `
      select * from machines
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by machine_no
      limit 300
    `,
    values
  );
  return result.rows.map(mapMachine);
}

export async function getMachineById(id: string) {
  const result = await pool.query("select * from machines where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "Machine not found");
  const maintenance = await pool.query(
    `
      select mmr.*, u.display_name as handler_name
      from machine_maintenance_records mmr
      left join users u on u.id = mmr.handled_by
      where mmr.machine_id = $1
      order by mmr.created_at desc
    `,
    [id]
  );
  return { ...mapMachine(result.rows[0]), maintenanceRecords: maintenance.rows.map(mapMaintenance) };
}

export async function createMachine(input: MachineInput) {
  const result = await pool.query(
    `
      insert into machines (machine_no, name, machine_type, status, location, notes)
      values ($1, $2, $3, coalesce($4, 'IDLE'), $5, $6)
      returning id
    `,
    [input.machineNo, input.name, input.machineType, input.status ?? null, input.location ?? null, input.notes ?? null]
  );
  return getMachineById(result.rows[0].id);
}

export async function updateMachine(id: string, input: Partial<MachineInput>) {
  await pool.query(
    `
      update machines
      set machine_no = coalesce($2, machine_no), name = coalesce($3, name),
        machine_type = coalesce($4, machine_type), status = coalesce($5, status),
        location = coalesce($6, location), notes = coalesce($7, notes), updated_at = now()
      where id = $1
    `,
    [id, input.machineNo ?? null, input.name ?? null, input.machineType ?? null, input.status ?? null, input.location ?? null, input.notes ?? null]
  );
  return getMachineById(id);
}

export async function createMaintenanceRecord(machineId: string, input: MaintenanceInput) {
  const machine = await pool.query("select id from machines where id = $1", [machineId]);
  if (machine.rowCount === 0) throw new HttpError(404, "Machine not found");
  const result = await pool.query(
    `
      insert into machine_maintenance_records (machine_id, maintenance_type, status, planned_at, completed_at, handled_by, notes)
      values ($1, $2, coalesce($3, 'PLANNED'), $4, $5, $6, $7)
      returning id
    `,
    [
      machineId,
      input.maintenanceType,
      input.status ?? null,
      input.plannedAt ?? null,
      input.completedAt ?? null,
      input.handledBy ?? null,
      input.notes ?? null
    ]
  );
  return getMachineById(machineId);
}
