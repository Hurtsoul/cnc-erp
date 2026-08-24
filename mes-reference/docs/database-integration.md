# 并入其他小程序数据库准备清单

本文档用于后续把 Factory Flow Suite 并入其他微信小程序或现有业务系统数据库前的准备。

## 先确认数据库归属

并库前先确定三件事：

- 主库是谁：继续使用 Factory Flow Suite PostgreSQL，还是迁入对方小程序现有数据库。
- 主数据谁为准：客户、供应商、用户、项目号、零件号、材料编号是否以现有系统为准。
- 文件谁托管：继续本地 `FILE_STORAGE_ROOT`，还是迁入对象存储、微信云开发、现有小程序文件系统。

## 必备资料

需要从对方小程序或现有系统拿到：

- 数据库类型、版本、字符集、时区。
- 表结构或 ER 图。
- 关键表清单：用户、角色、客户、供应商、订单、产品、零件、库存、仓库流水、品质、附件。
- 字段字典：字段名、类型、是否必填、枚举值、唯一约束。
- 主键规则：UUID、自增 ID、业务编号，是否允许外部编号。
- 现有小程序 AppID、登录用户 openid/unionid 绑定规则。
- 文件存储方式：本地路径、对象存储 key、云文件 ID、外链 URL。
- 历史数据量：项目数、零件数、库存流水数、图片/Excel 附件大小。
- 接口权限：能否直接连库，还是只能通过现有 API 同步。

## 字段映射

建议先建立一张映射表，至少覆盖：

- 用户：`users.id` 对应对方用户 ID / openid / unionid。
- 客户：`customers.id` 对应对方客户编号。
- 供应商：`suppliers.id` 对应对方供应商编号。
- 项目：`projects.id` 和 `projects.project_no` 对应对方订单号 / 项目号。
- 零件：`parts.id`、`parts.part_no` 对应对方产品 / SKU / 图号。
- 工序：`process_tasks.id` 对应对方工单 / 工序流转记录。
- 材料：`material_batches.id`、`batch_no` 对应对方批次号。
- 库存：`inventory_items.id` 对应对方库存对象。
- 品质：`quality_inspections.id`、`nonconformance_records.id` 对应对方检验单 / 异常单。
- 附件：`files.id`、`storage_path` 对应对方文件 ID / URL / 对象 key。

映射表可以先放在 Excel，正式迁移时建议落到数据库中的 `external_id_mappings` 或类似表。

## 枚举值对齐

需要提前对齐以下枚举：

- 项目状态：`DRAFT / ACTIVE / ON_HOLD / COMPLETED / CANCELLED`
- 零件状态：`PENDING / IN_PRODUCTION / OUTSOURCING / INSPECTION / STOCKED / SHIPPED / CANCELLED`
- 工序状态：`PENDING / IN_PROGRESS / PAUSED / COMPLETED / EXCEPTION / CANCELLED`
- 外发状态：`DRAFT / SENT / IN_PROGRESS / RETURNED / INSPECTED / CLOSED / CANCELLED`
- 检验结果：`PENDING / PASS / FAIL / PARTIAL_PASS`
- NCR 处理方式：`REWORK / RETURN_TO_SUPPLIER / CONCESSION_ACCEPT / SCRAP`
- 库存类型、出入库类型、通知渠道、审批状态。

如果对方系统枚举不同，先做映射，不要直接覆盖原值。

## 文件迁移准备

Factory Flow Suite 当前规则：

- 实际文件在 `FILE_STORAGE_ROOT` 下。
- 文件元数据在 `files` 表。
- 文件与业务实体关系在 `file_links` 表。
- 外发、品质等业务表中还会保存附件 `storagePath` 数组，方便快速展示。

迁移到其他小程序数据库时要准备：

- 文件根目录或对象存储 bucket。
- `storage_path` 到新文件 ID / URL 的映射。
- 文件校验：`checksum`、`size_bytes`、`mime_type`。
- 迁移后抽样下载验证。
- 老路径兼容策略：保留旧 `storage_path`，或批量更新成新路径。

## 同步策略选择

三种方式：

- 一次性迁移：适合系统切换上线前，把历史数据导入新库。
- 双写同步：适合过渡期，Factory Flow Suite 和旧系统同时写入。
- 只读同步：适合先接旧系统数据做查询和追踪，Factory Flow Suite 暂不回写。

当前已选择第一版先做“只读同步”：Factory Flow Suite 只拉取、预览、保存映射关系和同步日志，不回写旧小程序数据库，也不直接覆盖项目、仓库、品质等核心业务表。确认字段和业务口径无误后，再评估是否需要一次性迁移或双写。

## 只读同步已落库对象

只读同步链路新增四张表：

- `external_systems`：外部系统来源，例如旧小程序、ERP、WMS、Excel。
- `external_id_mappings`：外部 ID 与 Factory Flow 内部实体 ID 的对照关系。
- `external_sync_runs`：每次只读同步批次，记录范围、状态、行数统计和错误摘要。
- `external_sync_run_items`：批次内的候选数据、匹配结果、跳过记录和错误明细。

第一版默认种子数据：

- `system_code=LEGACY_WEAPP`
- `sync_mode=READ_ONLY`
- 用于旧微信小程序数据库或接口的只读来源占位。

后台网页已增加“只读同步”模块，可先手工录入来源、创建批次、建立映射和添加预览明细。

## 只读同步接口边界

已提供 API：

- `GET /api/external-systems`
- `POST /api/external-systems`
- `GET /api/external-id-mappings`
- `POST /api/external-id-mappings`
- `GET /api/external-sync-runs`
- `POST /api/external-sync-runs`
- `GET /api/external-sync-runs/:id/items`
- `POST /api/external-sync-runs/:id/items`
- `POST /api/external-sync-runs/:id/complete`

这些接口只写同步配置、映射、批次和预览明细，不会写回旧系统，也不会自动写入 `projects / parts / material_batches / quality_inspections` 等核心业务表。

## 并入其他小程序数据库前还需要准备

只读同步正式对接旧小程序前，建议先准备：

- 旧小程序数据读取方式：数据库直连、只读账号、API token、云开发导出，或 Excel 定期导出。
- 旧系统字段字典：项目、零件、材料、库存、品质、附件、用户、客户、供应商。
- 外部唯一键：每类数据必须有稳定外部 ID，不能只靠名称匹配。
- 增量依据：`updated_at`、流水号、自增 ID 或导出批次号。
- 删除/作废规则：旧系统删除或作废的数据在新系统里如何展示。
- 附件读取方式：文件 URL、云文件 ID、对象 key 或本地路径。
- 权限边界：只读账号不能有写入、删除、审批、发通知权限。

## 迁移步骤

1. 导出现有数据库结构和字段字典。
2. 对齐业务编号规则和枚举值。
3. 建立外部 ID 映射表。
4. 先迁主数据：用户、客户、供应商、工序模板、材料。
5. 再迁业务链路：项目、零件、工序、仓库、品质、外发、审批、通知。
6. 最后迁文件：复制实体文件，写入 `files / file_links` 或对方文件表。
7. 做试迁移，不影响正式库。
8. 抽样核对项目追溯链、库存数量、品质异常、外发回厂、附件下载。
9. 冻结旧系统写入窗口，执行正式迁移。
10. 保留回滚备份。

## 风险点

- 业务编号重复：项目号、零件号、外发单号、批次号需要唯一性规则。
- 用户身份不一致：手机号、openid、unionid、内部用户 ID 需要统一。
- 文件路径失效：不能只迁数据库，不迁实际文件。
- 库存数量不平：库存快照和流水需要一起核对。
- 时间和时区偏差：统一按 `Asia/Shanghai` 展示，数据库保存 `timestamptz`。
- 权限泄露：客户/供应商第一版只能查看、上传、确认，不能看到内部流程。
- 直接并库污染：不建议一开始就写生产库，先用临时库试迁。

## 并库前验收条件

- 能从一个外部项目号追到项目、零件、工序、材料、品质、外发、附件。
- 用户、客户、供应商身份映射没有孤儿记录。
- 文件表里每条 `storage_path` 都能打开或下载。
- 库存批次数量和外部系统汇总一致。
- NCR 和审批链路能完整保留历史状态。
- 新小程序登录用户能按角色看到正确范围的数据。
