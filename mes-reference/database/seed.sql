begin;

insert into organizations (name, short_name)
values ('示例工程公司', '示例工程')
on conflict do nothing;

insert into roles (code, name, description, is_system) values
  ('SUPER_ADMIN', '超级管理员', '系统配置、用户、权限、接口和全部数据管理', true),
  ('MANAGEMENT', '管理层', '查看全部业务数据、报表、异常和成本', true),
  ('PROJECT_MANAGER', '项目经理', '创建项目、维护进度、协调通知，可按授权查看成本', true),
  ('WAREHOUSE_STAFF', '仓库人员', '入库、出库、库存、批次资料', true),
  ('QUALITY_STAFF', '品质人员', '检验、异常、不良处理', true),
  ('PRODUCTION_LEAD', '生产负责人', '安排和更新工序进度', true),
  ('PRODUCTION_OPERATOR', '生产员工', '查看任务、提交工序状态', true),
  ('PURCHASING_OUTSOURCING', '采购 / 外协', '采购需求、外发、供应商跟进', true),
  ('CUSTOMER', '客户', '查看自己的订单、上传资料、确认事项', true),
  ('SUPPLIER', '供应商', '查看外发任务、上传回厂资料、更新进度', true)
on conflict (code) do update set
  name = excluded.name,
  description = excluded.description,
  is_system = excluded.is_system;

insert into process_templates (name, process_type, is_outsourcing, requires_inspection_by_default, sort_order) values
  ('开料', 'INTERNAL', false, false, 10),
  ('CNC', 'INTERNAL', false, true, 20),
  ('车床', 'INTERNAL', false, true, 30),
  ('铣床', 'INTERNAL', false, true, 40),
  ('磨床', 'INTERNAL', false, true, 50),
  ('钳工', 'INTERNAL', false, false, 60),
  ('焊接', 'INTERNAL', false, true, 70),
  ('热处理', 'OUTSOURCING', true, true, 80),
  ('表面处理', 'OUTSOURCING', true, true, 90),
  ('组装', 'INTERNAL', false, true, 100),
  ('包装', 'INTERNAL', false, false, 110),
  ('外发', 'OUTSOURCING', true, true, 120),
  ('检验', 'INTERNAL', false, true, 130)
on conflict (name) do update set
  process_type = excluded.process_type,
  is_outsourcing = excluded.is_outsourcing,
  requires_inspection_by_default = excluded.requires_inspection_by_default,
  sort_order = excluded.sort_order;

insert into notification_rules (event_code, role_code, channel_code, is_enabled) values
  ('ORDER_CREATED', 'PROJECT_MANAGER', 'IN_APP', true),
  ('ORDER_CREATED', 'MANAGEMENT', 'IN_APP', true),
  ('MATERIAL_REQUIREMENT_CREATED', 'PURCHASING_OUTSOURCING', 'IN_APP', true),
  ('MATERIAL_INBOUND', 'WAREHOUSE_STAFF', 'IN_APP', true),
  ('MATERIAL_INBOUND', 'QUALITY_STAFF', 'IN_APP', true),
  ('PROCESS_STARTED', 'PRODUCTION_LEAD', 'IN_APP', true),
  ('PROCESS_COMPLETED', 'QUALITY_STAFF', 'IN_APP', true),
  ('PROCESS_DELAYED', 'PROJECT_MANAGER', 'IN_APP', true),
  ('PROCESS_DELAYED', 'MANAGEMENT', 'IN_APP', true),
  ('OUTSOURCING_SENT', 'PURCHASING_OUTSOURCING', 'IN_APP', true),
  ('OUTSOURCING_DUE_SOON', 'PURCHASING_OUTSOURCING', 'IN_APP', true),
  ('OUTSOURCING_RETURNED', 'QUALITY_STAFF', 'IN_APP', true),
  ('QUALITY_FAILED', 'QUALITY_STAFF', 'IN_APP', true),
  ('QUALITY_FAILED', 'PROJECT_MANAGER', 'IN_APP', true),
  ('QUALITY_FAILED', 'MANAGEMENT', 'IN_APP', true),
  ('REWORK_CREATED', 'PRODUCTION_LEAD', 'IN_APP', true),
  ('SCRAP_CREATED', 'MANAGEMENT', 'IN_APP', true),
  ('CONCESSION_ACCEPTED', 'PROJECT_MANAGER', 'IN_APP', true),
  ('FINISHED_GOODS_INBOUND', 'WAREHOUSE_STAFF', 'IN_APP', true),
  ('SHIPMENT_SENT', 'CUSTOMER', 'WECHAT_SUBSCRIBE', true),
  ('CUSTOMER_COMPLAINT', 'QUALITY_STAFF', 'IN_APP', true),
  ('CUSTOMER_RETURN', 'PROJECT_MANAGER', 'IN_APP', true)
on conflict (event_code, role_code, channel_code) do update set
  is_enabled = excluded.is_enabled;

insert into label_templates (template_code, name, entity_type, template_json) values
  ('MATERIAL_BATCH_LABEL', '原材料批次标签', 'MATERIAL_BATCH', '{"fields":["qr","batch_no","material_name","specification","quantity","heat_no","supplier","location"]}'::jsonb),
  ('PROCESS_TASK_LABEL', '零件 / 工单流转标签', 'PROCESS_TASK', '{"fields":["qr","project_no","part_no","part_name","process_name","quantity","due_date","owner"]}'::jsonb),
  ('FINISHED_GOODS_LABEL', '成品标签', 'INVENTORY_ITEM', '{"fields":["qr","inventory_code","project_no","part_no","part_name","quantity","inspection_status"]}'::jsonb),
  ('OUTSOURCING_LABEL', '外发随货标签', 'OUTSOURCING_ORDER', '{"fields":["qr","outsourcing_no","supplier","part_name","process_name","quantity","expected_return_at"]}'::jsonb),
  ('INSPECTION_LABEL', '检验单标签', 'QUALITY_INSPECTION', '{"fields":["qr","inspection_no","inspection_type","result","project_no","part_no","inspector"]}'::jsonb)
on conflict (template_code) do update set
  name = excluded.name,
  entity_type = excluded.entity_type,
  template_json = excluded.template_json;

insert into external_systems (system_code, name, system_type, sync_mode, database_type, notes)
values ('LEGACY_WEAPP', 'Legacy WeChat mini program read-only source', 'MINI_PROGRAM', 'READ_ONLY', 'UNKNOWN', 'Read-only sync: pull, preview and map records without writing back.')
on conflict (system_code) do update set
  name = excluded.name,
  system_type = excluded.system_type,
  sync_mode = excluded.sync_mode,
  database_type = excluded.database_type,
  notes = excluded.notes,
  updated_at = now();

with org as (
  select id from organizations where name = '示例工程公司' limit 1
)
insert into users (organization_id, display_name, username, email)
select org.id, item.display_name, item.username, item.email
from org
cross join (
  values
    ('系统管理员', 'admin', 'admin@example.com'),
    ('项目经理', 'pm', 'pm@example.com'),
    ('仓库人员', 'warehouse', 'warehouse@example.com'),
    ('品质人员', 'quality', 'quality@example.com'),
    ('生产负责人', 'production', 'production@example.com'),
    ('采购外协', 'purchasing', 'purchasing@example.com')
) as item(display_name, username, email)
on conflict (username) do update set
  display_name = excluded.display_name,
  email = excluded.email;

insert into user_roles (user_id, role_id)
select u.id, r.id
from users u
join roles r on (
  (u.username = 'admin' and r.code = 'SUPER_ADMIN') or
  (u.username = 'admin' and r.code = 'MANAGEMENT') or
  (u.username = 'pm' and r.code = 'PROJECT_MANAGER') or
  (u.username = 'warehouse' and r.code = 'WAREHOUSE_STAFF') or
  (u.username = 'quality' and r.code = 'QUALITY_STAFF') or
  (u.username = 'production' and r.code = 'PRODUCTION_LEAD') or
  (u.username = 'purchasing' and r.code = 'PURCHASING_OUTSOURCING')
)
on conflict do nothing;

insert into customers (customer_no, name, contact_name, phone, email)
values ('CUS-0001', '示例客户', '客户联系人', '13800000000', 'customer@example.com')
on conflict (customer_no) do update set
  name = excluded.name,
  contact_name = excluded.contact_name,
  phone = excluded.phone,
  email = excluded.email;

insert into suppliers (supplier_no, name, supplier_type, contact_name, phone, email)
values
  ('SUP-0001', '示例材料供应商', 'MATERIAL', '材料联系人', '13900000000', 'material-supplier@example.com'),
  ('SUP-0002', '示例外发表面处理厂', 'OUTSOURCING', '外协联系人', '13700000000', 'outsourcing@example.com')
on conflict (supplier_no) do update set
  name = excluded.name,
  supplier_type = excluded.supplier_type,
  contact_name = excluded.contact_name,
  phone = excluded.phone,
  email = excluded.email;

insert into machines (machine_no, name, machine_type, status, location)
values
  ('CNC-001', 'CNC 1 号机', 'CNC', 'IDLE', '一车间'),
  ('LATHE-001', '车床 1 号机', '车床', 'IDLE', '一车间')
on conflict (machine_no) do update set
  name = excluded.name,
  machine_type = excluded.machine_type,
  status = excluded.status,
  location = excluded.location;

commit;
