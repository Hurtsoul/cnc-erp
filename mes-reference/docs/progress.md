# 项目进度记录

更新日期：2026-08-15

本文档记录 Factory Flow Suite 当前基础版完成情况、预览方式和下一步待确认问题。

## 当前阶段

当前版本处于“完整业务闭环基础版”本地试用阶段：

- 后端 API：Express + PostgreSQL。
- 后台网页：React + Vite。
- 微信小程序：基础页面与接口调用骨架。
- 小程序嵌入：已确认目标为原生微信小程序，建议作为功能页 / 分包模块接入。
- 文件存储：后端上传接口已接入 `FILE_STORAGE_ROOT`。
- 外部系统接入：第一版已按“只读同步”落库和接后台预览。

## 已完成主链路

- 项目创建：支持必填项目号、客户、交期、零件名称、数量、材料、加工要求、负责人。
- 多零件创建：项目创建时可一次添加多个零件。
- 工序生成：按项目创建时勾选的工序生成，不自动生成外发单。
- 项目 / 零件 / 工序：`projects / parts / process_tasks` 已接真实查询和创建接口。
- 仓库 / 材料：材料批次、库存对象、出入库流水、材料使用链路已接后端。
- 品质管理：检验单、检验明细、NCR、返工 / 退供应商 / 二次 NCR / 管理层审批链路已接基础后端。
- 外发管理：外发草稿、发出、回厂登记、回厂检验单、异常自动生成 NCR 已接基础后端。
- 文件附件：图片、Excel、PDF 等可通过 `POST /api/files/upload` 上传并登记到 `files / file_links`。
- 报表与通知：基础报表查询和通知队列表已接后端，真实微信 / 邮件 / 企业微信 / 钉钉发送器待后续接入。

## 只读同步已完成

外部小程序 / 旧系统第一版选择“只读同步”：

- 只拉取、预览、映射和记录同步结果。
- 不回写旧小程序数据库。
- 不自动覆盖 `projects / parts / material_batches / quality_inspections` 等核心业务表。
- 旧系统连接串、API token、云开发密钥只放环境变量或控制台，不写入文档和源码。

已新增数据库表：

- `external_systems`
- `external_id_mappings`
- `external_sync_runs`
- `external_sync_run_items`

已新增迁移脚本：

- `database/migrations/20260813_external_readonly_sync.sql`

已新增 API：

- `GET /api/external-systems`
- `POST /api/external-systems`
- `GET /api/external-id-mappings`
- `POST /api/external-id-mappings`
- `GET /api/external-sync-runs`
- `POST /api/external-sync-runs`
- `GET /api/external-sync-runs/:id/items`
- `POST /api/external-sync-runs/:id/items`
- `POST /api/external-sync-runs/:id/complete`

已新增后台页面：

- 菜单：`只读同步`
- 功能：查看来源、创建同步批次、维护外部 ID 映射、录入和查看批次预览明细。

## 上次验证结果

2026-08-13 已完成本地预览验证：

- API：`http://127.0.0.1:3001`
- 后台：`http://127.0.0.1:5174`
- 数据库迁移成功，默认来源 `LEGACY_WEAPP` 已创建。
- 已创建测试同步批次 `SYNC-20260813093516-258E`，状态 `PREVIEWED`。
- 后台“只读同步”页面可显示来源、批次、映射和预览明细。

2026-08-15 检查时，`3001 / 5174` 当前未监听，需要重新启动预览服务后查看。

## 本地预览启动方式

源码目录位于：

```text
C:\Users\liuji\Documents\coding\factory-flow-suite
```

由于 `Documents` 目录下直接运行 `pnpm` 可能触发 `_tmp_... ENOENT`，本机建议用运行副本脚本：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/run-local-temp.ps1 -Command typecheck
powershell -ExecutionPolicy Bypass -File scripts/run-local-temp.ps1 -Command dev-api
powershell -ExecutionPolicy Bypass -File scripts/run-local-temp.ps1 -Command dev-admin
```

预览副本目录：

```text
C:\Users\liuji\AppData\Local\Temp\factory-flow-suite-run
```

## 重要路径

- 数据库和文件路径说明：`docs/data-storage.md`
- 外部小程序并库准备：`docs/database-integration.md`
- 原生微信小程序集成说明：`docs/weapp-embedding.md`
- API 清单：`docs/api.md`
- 数据库结构：`database/schema.sql`
- 最新迁移脚本：`database/migrations/20260813_external_readonly_sync.sql`

## 下一步待确认

问题：旧小程序只读同步的数据来源，第一版优先接哪一种？

- 数据库直连：需要只读账号、数据库类型、主机、端口、库名、字段字典。
- 旧系统 API：需要接口文档、token 获取方式、分页规则、增量字段、调用频率限制。
- Excel 定期导入：需要固定模板、导出频率、字段映射规则。
