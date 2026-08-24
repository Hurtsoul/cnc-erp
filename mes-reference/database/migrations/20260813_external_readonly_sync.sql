begin;

create table if not exists external_systems (
  id uuid primary key default gen_random_uuid(),
  system_code text not null unique,
  name text not null,
  system_type text not null default 'MINI_PROGRAM',
  sync_mode text not null default 'READ_ONLY',
  base_url text,
  database_type text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (system_type in ('MINI_PROGRAM', 'ERP', 'WMS', 'EXCEL', 'OTHER')),
  check (sync_mode in ('READ_ONLY', 'TWO_WAY'))
);

create table if not exists external_id_mappings (
  id uuid primary key default gen_random_uuid(),
  external_system_id uuid not null references external_systems(id) on delete cascade,
  entity_type text not null,
  internal_entity_id uuid,
  external_entity_id text not null,
  external_entity_no text,
  sync_direction text not null default 'INBOUND',
  last_seen_at timestamptz,
  raw_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (external_system_id, entity_type, external_entity_id),
  check (sync_direction in ('INBOUND', 'OUTBOUND', 'BOTH'))
);

create table if not exists external_sync_runs (
  id uuid primary key default gen_random_uuid(),
  external_system_id uuid not null references external_systems(id) on delete restrict,
  run_no text not null unique,
  scope text not null default 'ALL',
  status text not null default 'DRAFT',
  mode text not null default 'READ_ONLY',
  started_at timestamptz,
  finished_at timestamptz,
  pulled_rows integer not null default 0,
  matched_rows integer not null default 0,
  created_rows integer not null default 0,
  updated_rows integer not null default 0,
  skipped_rows integer not null default 0,
  error_rows integer not null default 0,
  error_summary text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  check (status in ('DRAFT', 'RUNNING', 'PREVIEWED', 'COMPLETED', 'FAILED', 'CANCELLED')),
  check (mode in ('READ_ONLY'))
);

create table if not exists external_sync_run_items (
  id uuid primary key default gen_random_uuid(),
  sync_run_id uuid not null references external_sync_runs(id) on delete cascade,
  entity_type text not null,
  external_entity_id text not null,
  internal_entity_id uuid,
  action text not null,
  status text not null default 'PENDING',
  raw_data jsonb not null default '{}'::jsonb,
  normalized_data jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  check (action in ('MATCH', 'CREATE_CANDIDATE', 'UPDATE_CANDIDATE', 'SKIP', 'ERROR')),
  check (status in ('PENDING', 'VALID', 'APPLIED', 'FAILED', 'SKIPPED'))
);

create index if not exists idx_external_systems_active on external_systems(is_active);
create index if not exists idx_external_id_mappings_internal on external_id_mappings(entity_type, internal_entity_id);
create index if not exists idx_external_sync_runs_system_status on external_sync_runs(external_system_id, status, created_at desc);
create index if not exists idx_external_sync_run_items_run_status on external_sync_run_items(sync_run_id, status);

insert into external_systems (system_code, name, system_type, sync_mode, database_type, notes)
values ('LEGACY_WEAPP', 'Legacy WeChat mini program read-only source', 'MINI_PROGRAM', 'READ_ONLY', 'UNKNOWN', 'Read-only sync: pull, preview and map records without writing back.')
on conflict (system_code) do update set
  name = excluded.name,
  system_type = excluded.system_type,
  sync_mode = excluded.sync_mode,
  database_type = excluded.database_type,
  notes = excluded.notes,
  updated_at = now();

commit;
