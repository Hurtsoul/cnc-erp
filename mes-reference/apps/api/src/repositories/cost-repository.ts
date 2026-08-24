import { pool } from "../db";
import { HttpError } from "../http";

type CostEntryInput = {
  projectId?: string;
  partId?: string;
  processTaskId?: string;
  sourceEntityType?: string;
  sourceEntityId?: string;
  costType: string;
  amount: number;
  currency?: string;
  visibleToProjectManager?: boolean;
  recordedBy?: string;
  notes?: string;
};

function toNumber(value: unknown) {
  if (value === null || value === undefined) return value;
  return Number(value);
}

function mapCost(row: Record<string, unknown>) {
  return {
    id: row.id,
    projectId: row.project_id,
    projectNo: row.project_no,
    partId: row.part_id,
    partNo: row.part_no,
    processTaskId: row.process_task_id,
    sourceEntityType: row.source_entity_type,
    sourceEntityId: row.source_entity_id,
    costType: row.cost_type,
    amount: toNumber(row.amount),
    currency: row.currency,
    visibleToProjectManager: row.visible_to_project_manager,
    recordedBy: row.recorded_by,
    recorderName: row.recorder_name,
    recordedAt: row.recorded_at,
    notes: row.notes
  };
}

export async function listCostEntries(filters: { projectId?: string; partId?: string; costType?: string }) {
  const values: unknown[] = [];
  const where: string[] = [];
  for (const [column, value] of [
    ["ce.project_id", filters.projectId],
    ["ce.part_id", filters.partId],
    ["ce.cost_type", filters.costType]
  ] as const) {
    if (value) {
      values.push(value);
      where.push(`${column} = $${values.length}`);
    }
  }
  const result = await pool.query(
    `
      select ce.*, p.project_no, parts.part_no, u.display_name as recorder_name
      from cost_entries ce
      left join projects p on p.id = ce.project_id
      left join parts on parts.id = ce.part_id
      left join users u on u.id = ce.recorded_by
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by ce.recorded_at desc
      limit 300
    `,
    values
  );
  return result.rows.map(mapCost);
}

export async function getCostEntryById(id: string) {
  const result = await pool.query(
    `
      select ce.*, p.project_no, parts.part_no, u.display_name as recorder_name
      from cost_entries ce
      left join projects p on p.id = ce.project_id
      left join parts on parts.id = ce.part_id
      left join users u on u.id = ce.recorded_by
      where ce.id = $1
    `,
    [id]
  );
  if (result.rowCount === 0) throw new HttpError(404, "Cost entry not found");
  return mapCost(result.rows[0]);
}

export async function createCostEntry(input: CostEntryInput) {
  const result = await pool.query(
    `
      insert into cost_entries (
        project_id, part_id, process_task_id, source_entity_type, source_entity_id,
        cost_type, amount, currency, visible_to_project_manager, recorded_by, notes
      )
      values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, 'CNY'), coalesce($9, false), $10, $11)
      returning id
    `,
    [
      input.projectId ?? null,
      input.partId ?? null,
      input.processTaskId ?? null,
      input.sourceEntityType ?? null,
      input.sourceEntityId ?? null,
      input.costType,
      input.amount,
      input.currency ?? null,
      input.visibleToProjectManager ?? null,
      input.recordedBy ?? null,
      input.notes ?? null
    ]
  );
  return getCostEntryById(result.rows[0].id);
}

export async function updateCostEntry(id: string, input: Partial<CostEntryInput>) {
  await pool.query(
    `
      update cost_entries
      set project_id = coalesce($2, project_id), part_id = coalesce($3, part_id),
        process_task_id = coalesce($4, process_task_id), source_entity_type = coalesce($5, source_entity_type),
        source_entity_id = coalesce($6, source_entity_id), cost_type = coalesce($7, cost_type),
        amount = coalesce($8, amount), currency = coalesce($9, currency),
        visible_to_project_manager = coalesce($10, visible_to_project_manager),
        recorded_by = coalesce($11, recorded_by), notes = coalesce($12, notes)
      where id = $1
    `,
    [
      id,
      input.projectId ?? null,
      input.partId ?? null,
      input.processTaskId ?? null,
      input.sourceEntityType ?? null,
      input.sourceEntityId ?? null,
      input.costType ?? null,
      input.amount ?? null,
      input.currency ?? null,
      input.visibleToProjectManager ?? null,
      input.recordedBy ?? null,
      input.notes ?? null
    ]
  );
  return getCostEntryById(id);
}

export async function costSummaryByProject() {
  const result = await pool.query(
    `
      select p.id as project_id, p.project_no, p.name,
        ce.cost_type, sum(ce.amount) as amount, min(ce.currency) as currency
      from projects p
      left join cost_entries ce on ce.project_id = p.id
      group by p.id, ce.cost_type
      order by p.created_at desc, ce.cost_type
    `
  );
  return result.rows.map((row) => ({
    projectId: row.project_id,
    projectNo: row.project_no,
    name: row.name,
    costType: row.cost_type,
    amount: toNumber(row.amount),
    currency: row.currency
  }));
}
