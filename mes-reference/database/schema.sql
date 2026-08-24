begin;

create extension if not exists pgcrypto;

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  is_system boolean not null default true
);

create table users (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id),
  display_name text not null,
  username text unique,
  password_hash text,
  wechat_openid text unique,
  email text,
  phone text,
  avatar_url text,
  is_active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table user_roles (
  user_id uuid not null references users(id) on delete cascade,
  role_id uuid not null references roles(id) on delete cascade,
  primary key (user_id, role_id)
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  customer_no text unique,
  name text not null,
  contact_name text,
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  supplier_no text unique,
  name text not null,
  supplier_type text not null default 'GENERAL',
  contact_name text,
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table customer_users (
  customer_id uuid not null references customers(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  can_confirm boolean not null default true,
  primary key (customer_id, user_id)
);

create table supplier_users (
  supplier_id uuid not null references suppliers(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  can_update_progress boolean not null default true,
  primary key (supplier_id, user_id)
);

create table files (
  id uuid primary key default gen_random_uuid(),
  original_name text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  checksum text,
  uploaded_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table file_links (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references files(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  category text not null default 'GENERAL',
  is_public_to_customer boolean not null default false,
  is_public_to_supplier boolean not null default false,
  created_at timestamptz not null default now()
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  project_no text not null unique,
  order_no text,
  customer_id uuid references customers(id),
  name text not null,
  status text not null default 'DRAFT',
  priority text not null default 'NORMAL',
  due_date date,
  owner_user_id uuid references users(id),
  customer_visible boolean not null default true,
  remark text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CLOSED', 'CANCELLED')),
  check (priority in ('LOW', 'NORMAL', 'HIGH', 'URGENT'))
);

create table project_watchers (
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  watcher_role text not null default 'FOLLOWER',
  primary key (project_id, user_id)
);

create table parts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  part_no text,
  name text not null,
  drawing_no text,
  specification text,
  quantity numeric(14, 3) not null default 0,
  unit text not null default 'pcs',
  material_requirement text,
  process_notes text,
  tolerance_notes text,
  surface_treatment text,
  status text not null default 'PENDING',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, part_no),
  check (quantity >= 0),
  check (status in ('PENDING', 'IN_PRODUCTION', 'OUTSOURCING', 'INSPECTION', 'STOCKED', 'SHIPPED', 'CANCELLED'))
);

create table process_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  process_type text not null default 'INTERNAL',
  is_outsourcing boolean not null default false,
  requires_inspection_by_default boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

create table machines (
  id uuid primary key default gen_random_uuid(),
  machine_no text not null unique,
  name text not null,
  machine_type text not null,
  status text not null default 'IDLE',
  location text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('IDLE', 'RUNNING', 'MAINTENANCE', 'DISABLED'))
);

create table machine_maintenance_records (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references machines(id) on delete cascade,
  maintenance_type text not null,
  status text not null default 'PLANNED',
  planned_at timestamptz,
  completed_at timestamptz,
  handled_by uuid references users(id),
  notes text,
  created_at timestamptz not null default now()
);

create table process_tasks (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references parts(id) on delete cascade,
  process_template_id uuid references process_templates(id),
  name text not null,
  sequence_no integer not null,
  status text not null default 'PENDING',
  planned_start_at timestamptz,
  planned_finish_at timestamptz,
  actual_start_at timestamptz,
  actual_finish_at timestamptz,
  assigned_user_id uuid references users(id),
  machine_id uuid references machines(id),
  completed_quantity numeric(14, 3) not null default 0,
  defective_quantity numeric(14, 3) not null default 0,
  labor_hours numeric(12, 2) not null default 0,
  requires_inspection boolean not null default false,
  trigger_next_notification boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (part_id, sequence_no),
  check (status in ('PENDING', 'IN_PROGRESS', 'PAUSED', 'COMPLETED', 'EXCEPTION', 'CANCELLED')),
  check (completed_quantity >= 0),
  check (defective_quantity >= 0),
  check (labor_hours >= 0)
);

create table process_reports (
  id uuid primary key default gen_random_uuid(),
  process_task_id uuid not null references process_tasks(id) on delete cascade,
  reporter_user_id uuid references users(id),
  report_type text not null,
  quantity numeric(14, 3) not null default 0,
  defective_quantity numeric(14, 3) not null default 0,
  labor_hours numeric(12, 2) not null default 0,
  reported_at timestamptz not null default now(),
  notes text,
  check (report_type in ('START', 'PAUSE', 'RESUME', 'COMPLETE', 'EXCEPTION', 'ADJUSTMENT'))
);

create table process_parameters (
  id uuid primary key default gen_random_uuid(),
  process_task_id uuid not null references process_tasks(id) on delete cascade,
  parameter_name text not null,
  parameter_value text not null,
  unit text,
  sort_order integer not null default 0
);

create table material_requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  part_id uuid references parts(id) on delete cascade,
  requirement_no text not null unique,
  material_name text not null,
  specification text,
  required_quantity numeric(14, 3) not null,
  unit text not null,
  status text not null default 'PENDING',
  needed_by date,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (required_quantity > 0),
  check (status in ('PENDING', 'PURCHASING', 'PARTIAL_RECEIVED', 'RECEIVED', 'CANCELLED'))
);

create table purchase_requests (
  id uuid primary key default gen_random_uuid(),
  request_no text not null unique,
  project_id uuid references projects(id),
  status text not null default 'DRAFT',
  requester_user_id uuid references users(id),
  requested_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  check (status in ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED'))
);

create table purchase_request_items (
  id uuid primary key default gen_random_uuid(),
  purchase_request_id uuid not null references purchase_requests(id) on delete cascade,
  material_requirement_id uuid references material_requirements(id),
  material_name text not null,
  specification text,
  quantity numeric(14, 3) not null,
  unit text not null,
  target_price numeric(14, 4),
  check (quantity > 0)
);

create table supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  quote_no text not null unique,
  supplier_id uuid not null references suppliers(id),
  purchase_request_id uuid references purchase_requests(id),
  quoted_at timestamptz,
  status text not null default 'RECEIVED',
  notes text,
  created_at timestamptz not null default now()
);

create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  purchase_no text not null unique,
  supplier_id uuid references suppliers(id),
  status text not null default 'DRAFT',
  expected_arrival_date date,
  actual_arrival_date date,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('DRAFT', 'SENT', 'PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'))
);

create table purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references purchase_orders(id) on delete cascade,
  material_requirement_id uuid references material_requirements(id),
  material_name text not null,
  specification text,
  quantity numeric(14, 3) not null,
  received_quantity numeric(14, 3) not null default 0,
  unit text not null,
  unit_price numeric(14, 4),
  tax_rate numeric(6, 4),
  check (quantity > 0),
  check (received_quantity >= 0)
);

create table material_batches (
  id uuid primary key default gen_random_uuid(),
  batch_no text not null unique,
  material_name text not null,
  specification text,
  supplier_id uuid references suppliers(id),
  purchase_order_item_id uuid references purchase_order_items(id),
  heat_no text,
  quantity numeric(14, 3) not null,
  remaining_quantity numeric(14, 3) not null default 0,
  unit text not null,
  unit_cost numeric(14, 4),
  received_at timestamptz,
  location text,
  status text not null default 'PENDING_INSPECTION',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quantity >= 0),
  check (remaining_quantity >= 0),
  check (status in ('PENDING_INSPECTION', 'AVAILABLE', 'QUARANTINED', 'CONSUMED', 'RETURNED'))
);

create table material_remainders (
  id uuid primary key default gen_random_uuid(),
  remainder_no text not null unique,
  material_batch_id uuid not null references material_batches(id),
  quantity numeric(14, 3) not null,
  unit text not null,
  size_description text,
  location text,
  status text not null default 'AVAILABLE',
  created_at timestamptz not null default now(),
  check (quantity >= 0)
);

create table inventory_items (
  id uuid primary key default gen_random_uuid(),
  inventory_code text not null unique,
  inventory_type text not null,
  material_batch_id uuid references material_batches(id),
  part_id uuid references parts(id),
  project_id uuid references projects(id),
  name text not null,
  specification text,
  quantity numeric(14, 3) not null default 0,
  unit text not null,
  location text,
  status text not null default 'AVAILABLE',
  min_quantity numeric(14, 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quantity >= 0),
  check (inventory_type in ('RAW_MATERIAL', 'WIP', 'FINISHED_GOODS', 'OUTSOURCING_IN_TRANSIT', 'CONSUMABLE', 'DEFECTIVE_PENDING')),
  check (status in ('AVAILABLE', 'RESERVED', 'IN_USE', 'QUARANTINED', 'SHIPPED', 'SCRAPPED'))
);

create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  movement_no text not null unique,
  inventory_item_id uuid references inventory_items(id),
  material_batch_id uuid references material_batches(id),
  movement_type text not null,
  quantity numeric(14, 3) not null,
  unit text not null,
  project_id uuid references projects(id),
  part_id uuid references parts(id),
  process_task_id uuid references process_tasks(id),
  from_location text,
  to_location text,
  operator_user_id uuid references users(id),
  occurred_at timestamptz not null default now(),
  notes text,
  check (quantity > 0),
  check (movement_type in ('INBOUND', 'OUTBOUND', 'ISSUE_TO_PRODUCTION', 'RETURN', 'TRANSFER', 'ADJUSTMENT', 'SCRAP'))
);

create table material_usages (
  id uuid primary key default gen_random_uuid(),
  material_batch_id uuid not null references material_batches(id),
  project_id uuid not null references projects(id),
  part_id uuid not null references parts(id),
  process_task_id uuid references process_tasks(id),
  quantity numeric(14, 3) not null,
  unit text not null,
  used_at timestamptz not null default now(),
  operator_user_id uuid references users(id),
  notes text,
  check (quantity > 0)
);

create table quality_inspections (
  id uuid primary key default gen_random_uuid(),
  inspection_no text not null unique,
  inspection_type text not null,
  project_id uuid references projects(id),
  part_id uuid references parts(id),
  process_task_id uuid references process_tasks(id),
  material_batch_id uuid references material_batches(id),
  supplier_id uuid references suppliers(id),
  result text not null default 'PENDING',
  sample_quantity numeric(14, 3),
  defective_quantity numeric(14, 3),
  disposition text,
  inspector_user_id uuid references users(id),
  inspected_at timestamptz,
  inspection_attachment_urls text[],
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (inspection_type in ('MATERIAL_INBOUND', 'FIRST_ARTICLE', 'PROCESS', 'OUTSOURCING_RETURN', 'FINAL', 'OUTBOUND', 'CUSTOMER_COMPLAINT', 'RETURN_REWORK')),
  check (result in ('PENDING', 'PASS', 'FAIL', 'PARTIAL_PASS')),
  check (disposition is null or disposition in ('ACCEPT', 'CONCESSION_ACCEPT', 'REWORK', 'SCRAP', 'RETURN_TO_SUPPLIER'))
);

create table quality_inspection_items (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references quality_inspections(id) on delete cascade,
  item_name text not null,
  standard text,
  tolerance text,
  measured_value text,
  sample_quantity numeric(14, 3),
  defective_quantity numeric(14, 3),
  result text not null default 'PENDING',
  defect_reason text,
  notes text,
  sort_order integer not null default 0,
  check (result in ('PENDING', 'PASS', 'FAIL', 'NA'))
);

create table nonconformance_records (
  id uuid primary key default gen_random_uuid(),
  ncr_no text not null unique,
  parent_ncr_id uuid references nonconformance_records(id),
  ncr_level integer not null default 1,
  inspection_id uuid references quality_inspections(id),
  project_id uuid references projects(id),
  part_id uuid references parts(id),
  process_task_id uuid references process_tasks(id),
  severity text not null default 'NORMAL',
  defect_reason text not null,
  disposition text not null,
  owner_user_id uuid references users(id),
  confirmed_by_user_id uuid references users(id),
  confirmed_at timestamptz,
  root_cause_analysis text,
  corrective_actions text,
  completed_at timestamptz,
  closed_by_user_id uuid references users(id),
  close_confirmation text,
  generated_rework_task_id uuid references process_tasks(id),
  generated_rework_inspection_id uuid references quality_inspections(id),
  generated_return_outsourcing_order_id uuid,
  status text not null default 'OPEN',
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  check (severity in ('MINOR', 'NORMAL', 'MAJOR', 'CRITICAL')),
  check (ncr_level >= 1),
  check (disposition in ('CONCESSION_ACCEPT', 'REWORK', 'SCRAP', 'RETURN_TO_SUPPLIER')),
  check (status in ('OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELLED'))
);

create table outsourcing_orders (
  id uuid primary key default gen_random_uuid(),
  outsourcing_no text not null unique,
  project_id uuid references projects(id),
  part_id uuid references parts(id),
  process_task_id uuid references process_tasks(id),
  supplier_id uuid references suppliers(id),
  quantity numeric(14, 3) not null,
  unit text not null default 'pcs',
  sent_at timestamptz,
  sent_contact_name text,
  sent_contact_phone text,
  logistics_no text,
  attachment_urls text[],
  expected_return_at timestamptz,
  actual_return_at timestamptz,
  returned_quantity numeric(14, 3),
  return_good_quantity numeric(14, 3),
  return_defective_quantity numeric(14, 3),
  received_by_name text,
  return_attachment_urls text[],
  status text not null default 'DRAFT',
  unit_price numeric(14, 4),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quantity > 0),
  check (returned_quantity is null or returned_quantity >= 0),
  check (return_good_quantity is null or return_good_quantity >= 0),
  check (return_defective_quantity is null or return_defective_quantity >= 0),
  check (status in ('DRAFT', 'SENT', 'IN_PROGRESS', 'RETURNED', 'INSPECTED', 'CLOSED', 'CANCELLED'))
);

create table outsourcing_progress (
  id uuid primary key default gen_random_uuid(),
  outsourcing_order_id uuid not null references outsourcing_orders(id) on delete cascade,
  status text not null,
  progress_percent numeric(5, 2),
  reported_by uuid references users(id),
  reported_at timestamptz not null default now(),
  notes text,
  check (progress_percent is null or (progress_percent >= 0 and progress_percent <= 100))
);

create table shipments (
  id uuid primary key default gen_random_uuid(),
  shipment_no text not null unique,
  project_id uuid references projects(id),
  customer_id uuid references customers(id),
  status text not null default 'DRAFT',
  planned_ship_date date,
  shipped_at timestamptz,
  logistics_company text,
  tracking_no text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('DRAFT', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED'))
);

create table shipment_items (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references shipments(id) on delete cascade,
  part_id uuid references parts(id),
  inventory_item_id uuid references inventory_items(id),
  quantity numeric(14, 3) not null,
  unit text not null default 'pcs',
  check (quantity > 0)
);

create table cost_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id),
  part_id uuid references parts(id),
  process_task_id uuid references process_tasks(id),
  source_entity_type text,
  source_entity_id uuid,
  cost_type text not null,
  amount numeric(14, 4) not null,
  currency text not null default 'CNY',
  visible_to_project_manager boolean not null default false,
  recorded_by uuid references users(id),
  recorded_at timestamptz not null default now(),
  notes text,
  check (amount >= 0),
  check (cost_type in ('MATERIAL', 'PURCHASE', 'OUTSOURCING', 'LABOR', 'MACHINE', 'REWORK', 'SCRAP', 'OTHER'))
);

create table qr_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  entity_type text not null,
  entity_id uuid not null,
  label_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table label_templates (
  id uuid primary key default gen_random_uuid(),
  template_code text not null unique,
  name text not null,
  entity_type text not null,
  template_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table notification_rules (
  id uuid primary key default gen_random_uuid(),
  event_code text not null,
  role_code text not null,
  channel_code text not null,
  is_enabled boolean not null default true,
  unique (event_code, role_code, channel_code)
);

create table notification_overrides (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  event_code text not null,
  user_id uuid references users(id),
  role_code text,
  channel_code text not null,
  is_enabled boolean not null default true
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  event_code text not null,
  title text not null,
  content text not null,
  recipient_user_id uuid references users(id),
  channel_code text not null,
  status text not null default 'PENDING',
  entity_type text,
  entity_id uuid,
  error_message text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check (status in ('PENDING', 'SENT', 'FAILED', 'CANCELLED'))
);

create table approval_requests (
  id uuid primary key default gen_random_uuid(),
  approval_no text not null unique,
  approval_type text not null,
  entity_type text not null,
  entity_id uuid not null,
  status text not null default 'DRAFT',
  requester_user_id uuid references users(id),
  requested_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  check (status in ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'))
);

create table approval_steps (
  id uuid primary key default gen_random_uuid(),
  approval_request_id uuid not null references approval_requests(id) on delete cascade,
  step_no integer not null,
  approver_user_id uuid references users(id),
  approver_role_code text,
  status text not null default 'PENDING',
  comment text,
  acted_at timestamptz,
  unique (approval_request_id, step_no),
  check (status in ('PENDING', 'APPROVED', 'REJECTED', 'SKIPPED'))
);

create table import_jobs (
  id uuid primary key default gen_random_uuid(),
  import_type text not null,
  source_name text,
  file_id uuid references files(id),
  status text not null default 'UPLOADED',
  total_rows integer not null default 0,
  success_rows integer not null default 0,
  failed_rows integer not null default 0,
  field_mapping jsonb not null default '{}'::jsonb,
  error_summary text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (status in ('UPLOADED', 'PREVIEWED', 'IMPORTED', 'FAILED', 'CANCELLED'))
);

create table import_job_rows (
  id uuid primary key default gen_random_uuid(),
  import_job_id uuid not null references import_jobs(id) on delete cascade,
  row_no integer not null,
  raw_data jsonb not null,
  normalized_data jsonb,
  status text not null default 'PENDING',
  error_message text,
  check (status in ('PENDING', 'VALID', 'IMPORTED', 'FAILED', 'SKIPPED'))
);

create table external_systems (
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

create table external_id_mappings (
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

create table external_sync_runs (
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

create table external_sync_run_items (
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

create table customer_confirmations (
  id uuid primary key default gen_random_uuid(),
  confirmation_no text not null unique,
  customer_id uuid references customers(id),
  project_id uuid references projects(id),
  entity_type text not null,
  entity_id uuid not null,
  confirmation_type text not null,
  status text not null default 'PENDING',
  confirmed_by uuid references users(id),
  confirmed_at timestamptz,
  comment text,
  created_at timestamptz not null default now(),
  check (status in ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED'))
);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create index idx_users_organization_id on users(organization_id);
create index idx_customer_users_user_id on customer_users(user_id);
create index idx_supplier_users_user_id on supplier_users(user_id);
create index idx_file_links_entity on file_links(entity_type, entity_id);
create index idx_projects_customer_status on projects(customer_id, status);
create index idx_projects_due_date on projects(due_date);
create index idx_parts_project_id on parts(project_id);
create index idx_process_tasks_part_status on process_tasks(part_id, status);
create index idx_process_tasks_assignee on process_tasks(assigned_user_id, status);
create index idx_material_requirements_project_status on material_requirements(project_id, status);
create index idx_purchase_orders_supplier_status on purchase_orders(supplier_id, status);
create index idx_material_batches_supplier on material_batches(supplier_id);
create index idx_inventory_items_type_status on inventory_items(inventory_type, status);
create index idx_inventory_movements_project_part on inventory_movements(project_id, part_id);
create index idx_material_usages_project_part on material_usages(project_id, part_id);
create index idx_quality_inspections_project_part on quality_inspections(project_id, part_id);
create index idx_quality_inspections_type_result on quality_inspections(inspection_type, result);
create index idx_outsourcing_orders_supplier_status on outsourcing_orders(supplier_id, status);
create index idx_outsourcing_progress_order_reported on outsourcing_progress(outsourcing_order_id, reported_at);
create index idx_shipments_project_status on shipments(project_id, status);
create index idx_cost_entries_project_type on cost_entries(project_id, cost_type);
create index idx_qr_codes_entity on qr_codes(entity_type, entity_id);
create index idx_notifications_recipient_status on notifications(recipient_user_id, status);
create index idx_import_job_rows_job_status on import_job_rows(import_job_id, status);
create index idx_external_systems_active on external_systems(is_active);
create index idx_external_id_mappings_internal on external_id_mappings(entity_type, internal_entity_id);
create index idx_external_sync_runs_system_status on external_sync_runs(external_system_id, status, created_at desc);
create index idx_external_sync_run_items_run_status on external_sync_run_items(sync_run_id, status);
create index idx_audit_logs_entity on audit_logs(entity_type, entity_id);

commit;
