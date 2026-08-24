import { pool, withTransaction } from "../db";
import { HttpError } from "../http";

export type ExternalSystemInput = {
  systemCode: string;
  name: string;
  systemType?: string;
  syncMode?: string;
  baseUrl?: string;
  databaseType?: string;
  notes?: string;
  isActive?: boolean;
};

export type ExternalIdMappingInput = {
  externalSystemId: string;
  entityType: string;
  internalEntityId?: string;
  externalEntityId: string;
  externalEntityNo?: string;
  syncDirection?: string;
  rawSnapshot?: unknown;
};

export type ExternalSyncRunInput = {
  externalSystemId: string;
  scope?: string;
  createdBy?: string;
};

export type ExternalSyncRunCompleteInput = {
  status: "PREVIEWED" | "COMPLETED" | "FAILED" | "CANCELLED";
  pulledRows?: number;
  matchedRows?: number;
  createdRows?: number;
  updatedRows?: number;
  skippedRows?: number;
  errorRows?: number;
  errorSummary?: string;
};

export type ExternalSyncRunItemInput = {
  entityType: string;
  externalEntityId: string;
  internalEntityId?: string;
  action: "MATCH" | "CREATE_CANDIDATE" | "UPDATE_CANDIDATE" | "SKIP" | "ERROR";
  status?: "PENDING" | "VALID" | "APPLIED" | "FAILED" | "SKIPPED";
  rawData?: unknown;
  normalizedData?: unknown;
  errorMessage?: string;
};

function toNumber(value: unknown) {
  return value === null || value === undefined ? value : Number(value);
}

function mapExternalSystem(row: Record<string, unknown>) {
  return {
    id: row.id,
    systemCode: row.system_code,
    name: row.name,
    systemType: row.system_type,
    syncMode: row.sync_mode,
    baseUrl: row.base_url,
    databaseType: row.database_type,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapExternalIdMapping(row: Record<string, unknown>) {
  return {
    id: row.id,
    externalSystemId: row.external_system_id,
    systemCode: row.system_code,
    systemName: row.system_name,
    entityType: row.entity_type,
    internalEntityId: row.internal_entity_id,
    externalEntityId: row.external_entity_id,
    externalEntityNo: row.external_entity_no,
    syncDirection: row.sync_direction,
    lastSeenAt: row.last_seen_at,
    rawSnapshot: row.raw_snapshot,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapExternalSyncRun(row: Record<string, unknown>) {
  return {
    id: row.id,
    externalSystemId: row.external_system_id,
    systemCode: row.system_code,
    systemName: row.system_name,
    runNo: row.run_no,
    scope: row.scope,
    status: row.status,
    mode: row.mode,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    pulledRows: toNumber(row.pulled_rows),
    matchedRows: toNumber(row.matched_rows),
    createdRows: toNumber(row.created_rows),
    updatedRows: toNumber(row.updated_rows),
    skippedRows: toNumber(row.skipped_rows),
    errorRows: toNumber(row.error_rows),
    errorSummary: row.error_summary,
    createdBy: row.created_by,
    createdAt: row.created_at
  };
}

function mapExternalSyncRunItem(row: Record<string, unknown>) {
  return {
    id: row.id,
    syncRunId: row.sync_run_id,
    entityType: row.entity_type,
    externalEntityId: row.external_entity_id,
    internalEntityId: row.internal_entity_id,
    action: row.action,
    status: row.status,
    rawData: row.raw_data,
    normalizedData: row.normalized_data,
    errorMessage: row.error_message,
    createdAt: row.created_at
  };
}

async function ensureExternalSystem(id: string) {
  const result = await pool.query("select id, sync_mode from external_systems where id = $1", [id]);
  if (result.rowCount === 0) throw new HttpError(404, "External system not found");
  return result.rows[0];
}

export async function listExternalSystems(filters: { isActive?: boolean } = {}) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (typeof filters.isActive === "boolean") {
    values.push(filters.isActive);
    where.push(`is_active = $${values.length}`);
  }
  const result = await pool.query(
    `
      select *
      from external_systems
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by is_active desc, created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapExternalSystem);
}

export async function createExternalSystem(input: ExternalSystemInput) {
  const result = await pool.query(
    `
      insert into external_systems (
        system_code, name, system_type, sync_mode, base_url, database_type, notes, is_active
      )
      values ($1, $2, coalesce($3, 'MINI_PROGRAM'), coalesce($4, 'READ_ONLY'), $5, $6, $7, coalesce($8, true))
      on conflict (system_code) do update set
        name = excluded.name,
        system_type = excluded.system_type,
        sync_mode = excluded.sync_mode,
        base_url = excluded.base_url,
        database_type = excluded.database_type,
        notes = excluded.notes,
        is_active = excluded.is_active,
        updated_at = now()
      returning *
    `,
    [
      input.systemCode,
      input.name,
      input.systemType ?? null,
      input.syncMode ?? "READ_ONLY",
      input.baseUrl ?? null,
      input.databaseType ?? null,
      input.notes ?? null,
      input.isActive ?? null
    ]
  );
  return mapExternalSystem(result.rows[0]);
}

export async function listExternalIdMappings(filters: {
  externalSystemId?: string;
  entityType?: string;
  externalEntityId?: string;
} = {}) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.externalSystemId) {
    values.push(filters.externalSystemId);
    where.push(`m.external_system_id = $${values.length}`);
  }
  if (filters.entityType) {
    values.push(filters.entityType);
    where.push(`m.entity_type = $${values.length}`);
  }
  if (filters.externalEntityId) {
    values.push(filters.externalEntityId);
    where.push(`m.external_entity_id = $${values.length}`);
  }
  const result = await pool.query(
    `
      select m.*, s.system_code, s.name as system_name
      from external_id_mappings m
      join external_systems s on s.id = m.external_system_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by m.updated_at desc, m.created_at desc
      limit 500
    `,
    values
  );
  return result.rows.map(mapExternalIdMapping);
}

export async function upsertExternalIdMapping(input: ExternalIdMappingInput) {
  await ensureExternalSystem(input.externalSystemId);
  const result = await pool.query(
    `
      insert into external_id_mappings (
        external_system_id, entity_type, internal_entity_id, external_entity_id,
        external_entity_no, sync_direction, last_seen_at, raw_snapshot
      )
      values ($1, $2, $3, $4, $5, coalesce($6, 'INBOUND'), now(), coalesce($7, '{}'::jsonb))
      on conflict (external_system_id, entity_type, external_entity_id) do update set
        internal_entity_id = excluded.internal_entity_id,
        external_entity_no = excluded.external_entity_no,
        sync_direction = excluded.sync_direction,
        last_seen_at = now(),
        raw_snapshot = excluded.raw_snapshot,
        updated_at = now()
      returning *
    `,
    [
      input.externalSystemId,
      input.entityType,
      input.internalEntityId ?? null,
      input.externalEntityId,
      input.externalEntityNo ?? null,
      input.syncDirection ?? "INBOUND",
      input.rawSnapshot ?? {}
    ]
  );
  return (await listExternalIdMappings({ externalSystemId: input.externalSystemId, entityType: input.entityType, externalEntityId: input.externalEntityId }))[0] ?? mapExternalIdMapping(result.rows[0]);
}

export async function listExternalSyncRuns(filters: { externalSystemId?: string; status?: string } = {}) {
  const values: unknown[] = [];
  const where: string[] = [];
  if (filters.externalSystemId) {
    values.push(filters.externalSystemId);
    where.push(`r.external_system_id = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    where.push(`r.status = $${values.length}`);
  }
  const result = await pool.query(
    `
      select r.*, s.system_code, s.name as system_name
      from external_sync_runs r
      join external_systems s on s.id = r.external_system_id
      ${where.length > 0 ? `where ${where.join(" and ")}` : ""}
      order by r.created_at desc
      limit 200
    `,
    values
  );
  return result.rows.map(mapExternalSyncRun);
}

export async function createExternalSyncRun(input: ExternalSyncRunInput) {
  const system = await ensureExternalSystem(input.externalSystemId);
  if (system.sync_mode !== "READ_ONLY") throw new HttpError(400, "Only READ_ONLY sync mode is enabled in this version");
  const runNo = `SYNC-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`;
  const result = await pool.query(
    `
      insert into external_sync_runs (
        external_system_id, run_no, scope, status, mode, started_at, created_by
      )
      values ($1, $2, coalesce($3, 'ALL'), 'RUNNING', 'READ_ONLY', now(), $4)
      returning id
    `,
    [input.externalSystemId, runNo, input.scope ?? null, input.createdBy ?? null]
  );
  return (await listExternalSyncRuns({ externalSystemId: input.externalSystemId })).find((item) => item.id === result.rows[0].id);
}

export async function listExternalSyncRunItems(syncRunId: string) {
  const result = await pool.query(
    `
      select *
      from external_sync_run_items
      where sync_run_id = $1
      order by created_at desc
      limit 1000
    `,
    [syncRunId]
  );
  return result.rows.map(mapExternalSyncRunItem);
}

export async function addExternalSyncRunItem(syncRunId: string, input: ExternalSyncRunItemInput) {
  const result = await withTransaction(async (client) => {
    const run = await client.query("select id from external_sync_runs where id = $1", [syncRunId]);
    if (run.rowCount === 0) throw new HttpError(404, "External sync run not found");
    return client.query(
      `
        insert into external_sync_run_items (
          sync_run_id, entity_type, external_entity_id, internal_entity_id,
          action, status, raw_data, normalized_data, error_message
        )
        values ($1, $2, $3, $4, $5, coalesce($6, 'PENDING'), coalesce($7, '{}'::jsonb), $8, $9)
        returning *
      `,
      [
        syncRunId,
        input.entityType,
        input.externalEntityId,
        input.internalEntityId ?? null,
        input.action,
        input.status ?? null,
        input.rawData ?? {},
        input.normalizedData ?? null,
        input.errorMessage ?? null
      ]
    );
  });
  return mapExternalSyncRunItem(result.rows[0]);
}

export async function completeExternalSyncRun(syncRunId: string, input: ExternalSyncRunCompleteInput) {
  const result = await pool.query(
    `
      update external_sync_runs
      set status = $2,
        finished_at = now(),
        pulled_rows = coalesce($3, pulled_rows),
        matched_rows = coalesce($4, matched_rows),
        created_rows = coalesce($5, created_rows),
        updated_rows = coalesce($6, updated_rows),
        skipped_rows = coalesce($7, skipped_rows),
        error_rows = coalesce($8, error_rows),
        error_summary = coalesce($9, error_summary)
      where id = $1
      returning id
    `,
    [
      syncRunId,
      input.status,
      input.pulledRows ?? null,
      input.matchedRows ?? null,
      input.createdRows ?? null,
      input.updatedRows ?? null,
      input.skippedRows ?? null,
      input.errorRows ?? null,
      input.errorSummary ?? null
    ]
  );
  if (result.rowCount === 0) throw new HttpError(404, "External sync run not found");
  return (await listExternalSyncRuns()).find((item) => item.id === syncRunId);
}
