# 后端 API 清单

当前大部分接口仍为路由骨架阶段。以下链路已经接入 PostgreSQL 基础数据访问层：主数据、项目 / 零件 / 工序主链路、仓库材料、品质、外发、发货、通知队列、文件附件、二维码标签、报表和成本。审批、导入和部分高级动作仍为后续接入项。

## 基础

- `GET /api/health`: 服务和数据库健康检查
- `GET /api/catalog/bootstrap`: 前端启动所需角色、工序、库存、通知等枚举

## 数据与文件保存

数据库、附件、导入导出、运行日志保存路径见 `data-storage.md`。

- 后端通过 `DATABASE_URL` 连接 PostgreSQL。
- 实际文件根目录通过 `FILE_STORAGE_ROOT` 指定，默认 `./storage`。
- `files / file_links` 保存文件元数据和业务实体关联。
- 外发发出附件、回厂照片、品质检验照片当前以 URL/路径数组保存到对应业务表；接正式上传后应统一登记到 `files / file_links`。

## 主数据与权限

- `GET /api/users`
- `POST /api/users`
- `GET /api/users/:id`
- `PATCH /api/users/:id`
- `POST /api/users/:id/roles`
- `GET /api/customers`
- `POST /api/customers`
- `GET /api/customers/:id`
- `PATCH /api/customers/:id`
- `GET /api/customers/:id/users`
- `POST /api/customers/:id/users`
- `GET /api/suppliers`
- `POST /api/suppliers`
- `GET /api/suppliers/:id`
- `PATCH /api/suppliers/:id`
- `GET /api/suppliers/:id/users`
- `POST /api/suppliers/:id/users`

`users / customers / suppliers / machines / process-templates` 已接入 PostgreSQL。用户角色、客户联系人绑定、供应商联系人绑定、设备维护记录已可用。

## 项目、订单与零件

- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/:id`
- `PATCH /api/projects/:id`
- `GET /api/projects/:id/timeline`
- `GET /api/projects/:id/traceability`
- `POST /api/projects/:id/watchers`
- `GET /api/parts`
- `POST /api/parts`
- `GET /api/parts/:id`
- `PATCH /api/parts/:id`
- `GET /api/parts/:id/process-tasks`
- `POST /api/parts/:id/process-tasks`

## 生产流转与设备

- `GET /api/process-templates`
- `POST /api/process-templates`
- `GET /api/process-tasks`
- `POST /api/process-tasks`
- `GET /api/process-tasks/:id`
- `PATCH /api/process-tasks/:id`
- `POST /api/process-tasks/:id/start`
- `POST /api/process-tasks/:id/pause`
- `POST /api/process-tasks/:id/complete`
- `POST /api/process-tasks/:id/exception`
- `GET /api/process-tasks/:id/reports`
- `POST /api/process-tasks/:id/parameters`
- `GET /api/machines`
- `POST /api/machines`
- `GET /api/machines/:id`
- `PATCH /api/machines/:id`
- `POST /api/machines/:id/maintenance-records`

`process-templates / machines` 已接入 PostgreSQL。`process-tasks` 由项目主链路中的真实接口提供。

## 采购

- `GET /api/material-requirements`
- `POST /api/material-requirements`
- `GET /api/material-requirements/:id`
- `PATCH /api/material-requirements/:id`
- `POST /api/material-requirements/:id/create-purchase-request`
- `GET /api/purchase-requests`
- `POST /api/purchase-requests`
- `GET /api/purchase-requests/:id`
- `PATCH /api/purchase-requests/:id`
- `POST /api/purchase-requests/:id/quotes`
- `GET /api/purchase-orders`
- `POST /api/purchase-orders`
- `GET /api/purchase-orders/:id`
- `PATCH /api/purchase-orders/:id`
- `POST /api/purchase-orders/:id/receive`

`material-requirements` 和 `purchase-orders` 已接入 PostgreSQL 基础数据访问层；采购到货会生成材料批次、原材料库存和入库流水。

## 仓库与材料追溯

- `GET /api/material-batches`
- `POST /api/material-batches`
- `GET /api/material-batches/:id`
- `PATCH /api/material-batches/:id`
- `POST /api/material-batches/:id/inspect`
- `POST /api/material-batches/:id/remainders`
- `GET /api/inventory-items`
- `POST /api/inventory-items`
- `GET /api/inventory-items/:id`
- `PATCH /api/inventory-items/:id`
- `POST /api/inventory-items/:id/movements`
- `GET /api/inventory-movements`
- `POST /api/inventory-movements`
- `GET /api/inventory-movements/:id`
- `POST /api/material-batches/:id/use`
- `GET /api/material-usages`
- `POST /api/material-usages`
- `GET /api/material-usages/:id`

已接入 PostgreSQL 的仓库接口：`GET /api/material-batches`、`GET /api/material-batches/:id`、`POST /api/material-batches/:id/use`、`GET /api/inventory-items`、`GET /api/inventory-items/:id`、`POST /api/inventory-items/:id/movements`、`GET /api/inventory-movements`、`POST /api/inventory-movements`、`GET /api/inventory-movements/:id`、`GET /api/material-usages`、`POST /api/material-usages`、`GET /api/material-usages/:id`。创建 / 修改批次、余料和来料检验接口仍为后续接入项。

## 品质

- `GET /api/quality-inspections`
- `POST /api/quality-inspections`
- `GET /api/quality-inspections/:id`
- `PATCH /api/quality-inspections/:id`
- `POST /api/quality-inspections/:id/items`
- `POST /api/quality-inspections/:id/fail`
- `POST /api/quality-inspections/:id/disposition`
- `GET /api/nonconformances`
- `POST /api/nonconformances`
- `GET /api/nonconformances/:id`
- `PATCH /api/nonconformances/:id`
- `POST /api/nonconformances/:id/close`

`quality-inspections / quality-inspection-items / nonconformances` 已接入 PostgreSQL 基础数据访问层。检验单可以关联项目、零件、工序任务、材料批次和供应商；检验不合格会生成 NCR，并写入一条待发送的站内通知。来料批次检验 `PASS / PARTIAL_PASS` 会释放材料批次为 `AVAILABLE`，`FAIL` 会隔离为 `QUARANTINED`。

## 外发

- `GET /api/outsourcing-orders`
- `POST /api/outsourcing-orders`
- `GET /api/outsourcing-orders/:id`
- `PATCH /api/outsourcing-orders/:id`
- `POST /api/outsourcing-orders/:id/send`
- `POST /api/outsourcing-orders/:id/progress`
- `POST /api/outsourcing-orders/:id/return`
- `POST /api/outsourcing-orders/:id/inspect`

`outsourcing-orders` 已接入 PostgreSQL，并新增 `outsourcing_progress` 进度记录表。外发发出、供应商进度、回厂、回厂检验已可用；回厂检验会生成 `OUTSOURCING_RETURN` 类型检验单。

## 发货

- `GET /api/shipments`
- `POST /api/shipments`
- `GET /api/shipments/:id`
- `PATCH /api/shipments/:id`
- `POST /api/shipments/:id/items`
- `POST /api/shipments/:id/ship`

`shipments / shipment_items` 已接入 PostgreSQL。发货会扣减绑定成品库存、生成出库流水、更新零件发货状态，并写入一条待发送通知。

## 成本

- `GET /api/cost-entries`
- `POST /api/cost-entries`
- `GET /api/cost-entries/:id`
- `PATCH /api/cost-entries/:id`
- `GET /api/cost-entries/summary/by-project`

成本接口已接入 PostgreSQL，并通过 `x-role-codes` 请求头进行 `ADMIN / MANAGEMENT` 角色保护。创建和更新成本会写入 `audit_logs`。

## 扫码与标签

- `GET /api/qr-codes`
- `POST /api/qr-codes`
- `GET /api/qr-codes/:id`
- `PATCH /api/qr-codes/:id`
- `POST /api/qr-codes/resolve`
- `GET /api/label-templates`
- `POST /api/label-templates`
- `GET /api/label-templates/:id`
- `PATCH /api/label-templates/:id`
- `POST /api/label-templates/:id/preview`
- `POST /api/label-templates/:id/export-pdf`

`qr-codes / label-templates` 已接入 PostgreSQL。扫码解析、标签模板预览已可用；PDF 导出当前返回预览占位，后续接渲染器。

## 通知

- `GET /api/notification-rules`
- `POST /api/notification-rules`
- `GET /api/notification-rules/:id`
- `PATCH /api/notification-rules/:id`
- `GET /api/notifications`
- `POST /api/notifications`
- `GET /api/notifications/:id`
- `PATCH /api/notifications/:id`
- `POST /api/notifications/dispatch`
- `POST /api/notifications/:id/retry`

`notification-rules / notifications` 已接入 PostgreSQL。`dispatch` 第一版会把待发送通知标记为 `SENT`，后续接微信、邮件、企业微信、钉钉真实发送器。

## Excel 导入

- `GET /api/import-jobs`
- `POST /api/import-jobs`
- `GET /api/import-jobs/:id`
- `PATCH /api/import-jobs/:id`
- `POST /api/import-jobs/preview`
- `POST /api/import-jobs/:id/commit`

## 报表

- `GET /api/reports`
- `GET /api/reports/project-progress`
- `GET /api/reports/production-efficiency`
- `GET /api/reports/quality-analysis`
- `GET /api/reports/warehouse-analysis`
- `GET /api/reports/delivery-analysis`
- `GET /api/reports/workload`

报表统一支持筛选：时间范围、客户、项目 / 订单、产品 / 零件、项目负责人、工序、供应商、材料类型 / 批次、品质问题类型、部门 / 人员。

项目进度、生产效率、品质分析、仓库分析、交付分析、工作量报表已接入 PostgreSQL 聚合查询。筛选参数后续逐个补齐。

## 审批预留

- `GET /api/approval-requests`
- `POST /api/approval-requests`
- `GET /api/approval-requests/:id`
- `PATCH /api/approval-requests/:id`
- `POST /api/approval-requests/:id/approve`
- `POST /api/approval-requests/:id/reject`

## 文件附件

- `GET /api/files`
- `POST /api/files`
- `POST /api/files/upload`
- `GET /api/files/:id`
- `GET /api/files/:id/download`
- `PATCH /api/files/:id`
- `POST /api/files/:id/link`

`files / file_links` 已接入 PostgreSQL。`upload` 支持 `multipart/form-data` 上传图片、Excel、PDF 等文件，会按 `purpose` 自动保存到 `FILE_STORAGE_ROOT` 下的 `drawings / quality / outsourcing / warehouse / imports / exports / labels / temp` 目录，并登记文件元数据和业务实体关联。

## 外部系统只读同步

- `GET /api/external-systems`
- `POST /api/external-systems`
- `GET /api/external-id-mappings`
- `POST /api/external-id-mappings`
- `GET /api/external-sync-runs`
- `POST /api/external-sync-runs`
- `GET /api/external-sync-runs/:id/items`
- `POST /api/external-sync-runs/:id/items`
- `POST /api/external-sync-runs/:id/complete`

只读同步已接入 PostgreSQL，保存外部系统来源、外部 ID 映射、同步批次和批次预览明细。第一版仅允许 `READ_ONLY` 模式：可以拉取、预览、匹配和记录错误，不回写旧小程序数据库，也不自动覆盖核心业务表。
