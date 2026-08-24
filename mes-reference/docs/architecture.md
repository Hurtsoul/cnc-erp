# 系统架构草案

## 应用组成

- 后台管理网页：用于订单、仓库、品质、采购、成本、报表、权限和导入导出。
- 微信小程序：用于现场扫码、工序报工、品质拍照、仓库操作、客户和供应商确认。
- 后端 API：统一处理权限、业务流转、通知、文件、报表和外部系统对接。
- PostgreSQL：保存核心业务数据。
- 本地文件存储：试用阶段保存图纸、质保书、检验照片、Excel 文件和标签 PDF。
- 外部系统只读同步：用于接旧小程序、ERP、WMS 或 Excel 来源，先做拉取、预览和 ID 映射，不回写旧系统。

## 数据保存路径

统一说明见 `data-storage.md`。

- PostgreSQL 保存项目、零件、工序、仓库、品质、外发、审批、通知、审计、文件元数据等核心业务数据。
- `external_systems / external_id_mappings / external_sync_runs / external_sync_run_items` 保存外部只读同步来源、映射、批次和预览明细。
- `FILE_STORAGE_ROOT` 保存实际文件，默认 `./storage`，建议按 `drawings / quality / outsourcing / warehouse / imports / exports / labels` 分目录。
- `files / file_links` 只保存文件元数据、存储路径和业务实体关联，不保存文件二进制内容。
- 本地预览副本位于 `C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run`，长期源码仍以 `C:\Users\liuji\Documents\coding\factory-flow-suite` 为准。

## 核心追溯链路

`order -> part -> process_task -> inventory_movement -> quality_inspection -> shipment`

材料链路：

`material_requirement -> purchase_order -> material_batch -> inventory_movement -> part_usage`

外发链路：

`process_task -> outsourcing_order -> supplier -> return_inspection`

外部只读同步链路：

`external_system -> sync_run -> sync_run_item -> external_id_mapping -> internal_entity`

## 权限原则

- 角色控制功能入口。
- 数据范围控制客户、供应商、项目负责人可见范围。
- 成本字段单独授权。
- 所有关键业务动作写入审计日志。
