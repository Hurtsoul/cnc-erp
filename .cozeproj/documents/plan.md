# 全站断链修复 + 数据打通 + 全流程留痕计划

## 概述

三件事一起做：① 修复 H5/PC 管理后台的"断链"——把 5 个有功能却无菜单入口的页面接回导航、按业务分组重组菜单、打通"订单 → 排程 → 工艺 → 外发 → 发货 → 出货 → 开票 → 在库对账 → 追溯"主干跳转、修复点了没反应的导出按钮与空态；② 用恩耐尔 ERP 的 67 个真实料号建立零件档案、隔离测试数据，让在库对账与零件/订单真正关联；③ 全流程留痕——**每个环节的修改人、领取人一律取登录账号（JWT 解析），记录操作前后值，可查询可追溯**。目标平台为 H5/PC 管理后台（web），移动端小程序 tabBar 不变。

## 技术方案

| 维度 | 选择 | 理由 |
|---|---|---|
| 前端框架 | Taro + React（现状，H5 主导出） | 复用既有 `@/components/ui` |
| 导航结构 | `src/web/layout.tsx` 改为业务分组侧边栏 | 现在 17 项平铺，链路顺序全乱 |
| 操作人来源 | 后端从 JWT 解析（`JwtAuthGuard` 已有，`Network` 已自动带 Bearer） | 不信任前端明文 `operator_id`，留痕不可伪造 |
| 留痕存储 | 新表 `operation_logs`（统一环节维度） | 现有 `order_operation_logs` 只覆盖订单 |
| 料号档案数据源 | 恩耐尔 ERP 在库记录（`customer_stock_orders`） | 已是每日同步的真实数据 |
| 测试数据处置 | `parts` 加 `data_source` 标记，不物理删除 | 可回滚 |
| 原型 | design-canvas（web 规范） | 导航重组与留痕抽屉属结构改动，先定版式 |
| 校验 | `pnpm validate` + `build:web` + `build:weapp` | 与交付标准一致 |

## 功能模块

### 1. 导航与入口（web/layout.tsx）
菜单从"17 项平铺"改为 5 个业务分组，补齐 5 个无入口页面：

| 分组 | 菜单项（新增标 ★） |
|---|---|
| 概览 | 看板、全流程、报表统计 |
| 订单与生产 | 订单管理、排程管理、★工艺管理、★生产追溯 |
| 供应链 | 仓库管理、工艺路线、外发管理、采购管理、供应商管理 |
| 交付与结算 | 包装发货、★出货管理、开票回款、★财务对账、★成本核算 |
| 基础数据 | 客户管理、零件管理、员工管理、客户在库对账、★操作留痕 |

- 分组可折叠并记住展开状态（localStorage），当前路由高亮，`adminOnly` 仍生效

### 2. 主干链路跳转
在关键页面顶部加「链路工具条」，行内加"下一环节"按钮：

```
订单管理 → 排程管理 → 工艺管理 → 外发管理 → 包装发货 → 出货管理 → 开票回款 → 客户在库对账 → 生产追溯
```

跳转统一携带业务参数（`order_no` / `schedule_id` / `batch_no`），落地页按参数自动过滤。

### 3. 导出按钮修复
- 前端 `EXPORT_MAP` 从 5 个页面扩到全部列表页（21 个）
- 后端 `/api/export/data/:entity` 补齐 `processes`、`outsource-orders`、`shipments`、`invoices`、`customer-stock`、`operation-logs`
- 无数据时给明确提示，不再弹"暂不支持导出"

### 4. 空态引导（统一 EmptyState）
新增 `src/components/business/empty-state.tsx`，各列表页空态给"下一步动作"：在库对账→从 ERP 同步；零件管理→从在库数据一键建档；订单→新建/导入；排程/外发/出货/开票→跳回上一环节。

### 5. 数据打通（料号档案）
- 新增 `POST /api/parts/from-stock`：把 `customer_stock_orders` 未建档料号写入 `parts`（`part_no`=料号、`part_name`=名称规格、`data_source`=`erp-enner`）
- `parts` 加字段 `data_source`（erp-enner/manual/test）、`spec`
- 测试数据（纯数字 / `零件 xxx`）标记 `data_source='test'`，列表默认过滤、可切换显示
- 在库对账「料号缺失」增加"一键建档"，完成后差异归零

### 6. 订单关联
- `customer_stock_orders.tw_no` 与 `orders.order_no` 按可配置规则匹配
- 「差异核对」新增"订单未匹配"分类，一键创建订单（带料号、数量、托工日期）

### 7. 全流程操作留痕（核心新增）

**统一留痕表**：

```
operation_logs(
  id, entity_type,      -- order / schedule / process / outsource / delivery / shipment / invoice / customer-stock / part
  entity_id, entity_no, -- 业务主键与业务单号
  action,               -- create / update / delete / claim / release / confirm / sync / import / export
  action_label,         -- 中文动作名（修改数量、领取排程、确认对账…）
  field_changes jsonb,  -- [{ field, label, before, after }]
  operator_id, operator_name, operator_role,
  source,               -- web / miniapp / system-cron
  created_at
)
```

**领取人一律取登录账号**：
- `orders`：新增 `claimed_by_id` / `claimed_by_name` / `claimed_at`
- `schedules`：新增 `assignee_id` / `assignee_name` / `assigned_at`
- 生产报工沿用 `machine_production_info.operator_id`，统一回填 `operator_name`

**后端机制**：
- 新增 `@CurrentOperator()` 装饰器 + `OptionalJwtGuard`：带 token 则解析出操作人；无 token 时仅系统任务（cron）可写 `source='system-cron'`
- 所有写接口的 service 层统一调用 `OperationLogService.record({...})`，禁止再用前端传入的明文 `operator_id` 作为留痕依据（保留兼容但在 `source='legacy'` 中标注）
- 批量操作（批量对账、批量导入、批量删除）按行记录，一次请求写 N 条留痕并带同一 `batch_id`

**前端**：
- 新增 `src/utils/session.ts` 统一取当前登录员工（id / name / role），替换各页面零散 `getStorageSync('userInfo')`
- 每个业务页加「留痕」按钮 → 右侧抽屉展示该单据时间线（谁、何时、改了什么、前→后）
- 新增 `/pages/web-audit-logs/index`「操作留痕」页：按 环节 / 操作人 / 时间 / 关键词 查询全站留痕，支持导出

## 是否有原型设计

是。

## 页面规格

##### @nav(web-sidebar)
> type: sidebar
> platform: web

- @page(/pages/web-dashboard/index) 看板
- @page(/pages/web-pipeline/index) 全流程
- @page(/pages/web-reports/index) 报表统计
- @page(/pages/web-orders/index) 订单管理
- @page(/pages/web-schedule/index) 排程管理
- @page(/pages/web-process/index) 工艺管理
- @page(/pages/web-tracking/index) 生产追溯
- @page(/pages/web-warehouse/index) 仓库管理
- @page(/pages/web-process-routes/index) 工艺路线
- @page(/pages/web-outsource/index) 外发管理
- @page(/pages/web-purchase/index) 采购管理
- @page(/pages/web-suppliers/index) 供应商管理
- @page(/pages/web-deliveries/index) 包装发货
- @page(/pages/web-shipments/index) 出货管理
- @page(/pages/web-invoices/index) 开票回款
- @page(/pages/web-finance/index) 财务对账
- @page(/pages/web-costing/index) 成本核算
- @page(/pages/web-customers/index) 客户管理
- @page(/pages/web-parts/index) 零件管理
- @page(/pages/web-employees/index) 员工管理
- @page(/pages/web-customer-stock/index) 客户在库对账
- @page(/pages/web-audit-logs/index) 操作留痕

##### @page(/pages/web-customer-stock/index) 客户在库对账

**核心职责**：同步恩耐尔 ERP 在库/可缴数据，与零件档案和订单核对，表格内批量对账，全过程留痕。
**访问路径**：侧边栏「基础数据 → 客户在库对账」直达；从「开票回款」「出货管理」链路工具条进入。
**布局**：顶部工具区（标题 + 上次同步时间 + 从 ERP 同步 + 留痕）→ 汇总卡（料号数 / 结存 / 可缴 / 结存金额 / 对账进度）→ 页签（在库明细 / 差异核对 / 单价维护）。
**列表项字段**：料号 / 名称规格 / 托工单号 / 托工日期 / 结存 / 可缴 / 已缴 / 缴库未审 / 单价 / 结存金额 / 对账差异 / 对账状态 / 对账备注 / 对账人 / 附加工艺。
**状态**：空态给「从 ERP 同步」；加载态用表格骨架；同步失败显示横幅并保留上次数据。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 从 ERP 同步 | 点击 | 同步后刷新三页签并写留痕 | — | 同步中 loading |
| 表格对账 | 点击 | 明细表切可编辑态 | — | 仅编辑态显示输入项 |
| 批量提交 | 点击 | 逐行写留痕后刷新 | — | 无改动禁用 |
| 留痕 | 点击 | 打开 @sheet(audit-timeline) | entity_type=customer-stock | 展示修改人/前后值 |
| 料号缺失项 | 点击「一键建档」 | 建档后刷新差异 | part_no | 仅差异页签 |
| 明细行料号 | 点击 | @page(/pages/web-parts/index)?keyword | keyword | — |

**底部面板 audit-timeline**：时间线列表（操作人 / 动作 / 字段前→后 / 时间），支持按"仅看对账"过滤。

##### @page(/pages/web-audit-logs/index) 操作留痕

**核心职责**：全站留痕的统一查询入口，回答"谁在什么时候改了/领了什么单据"。
**访问路径**：侧边栏「基础数据 → 操作留痕」直达。
**布局**：顶部筛选区（环节 / 操作人 / 动作 / 时间范围 / 关键词）→ 汇总条（总条数 / 今日条数）→ 留痕表格。
**列表项字段**：时间 / 环节 / 单号 / 动作 / 操作人 / 角色 / 变更摘要 / 来源。
**状态**：空态"暂无留痕记录"；加载态骨架；错误态横幅。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 筛选条件 | 变更 | 重新查询（防抖） | 各筛选项 | — |
| 行内「详情」 | 点击 | 打开 @sheet(audit-detail) 展示字段级前后对比 | log_id | — |
| 单号 | 点击 | 跳转对应环节页并定位单据 | entity_no | 环节无页面时禁用 |
| 导出 | 点击 | 下载当前筛选结果 | — | 空数据提示 |

##### @page(/pages/web-orders/index) 订单管理

**核心职责**：订单全生命周期入口，业务链路起点，含领取（认领）与留痕。
**布局**：顶部工具区（搜索 / 新建 / 导入 / 导出 / 留痕）→ 链路工具条（排程 / 工艺 / 外发 / 发货 / 开票 / 对账）→ 订单表格。
**列表项字段**：订单号 / 客户 / 料号 / 数量 / 完成数 / 交期 / 领取人 / 状态 / 操作。
**状态**：空态"还没有订单" + 「新建订单」「导入 Excel」。

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 领取 | 点击 | 以当前登录账号写入领取人并留痕 | order_no | 已被他人领取时置灰并显示领取人 |
| 释放领取 | 点击 | 清空领取人并留痕 | order_no | 仅领取人本人或管理员 |
| 链路工具条项 | 点击 | 跳转对应环节并按 order_no 过滤 | order_no | — |
| 留痕 | 点击 | 打开 @sheet(audit-timeline) | entity_type=order | — |
| 导出 | 点击 | 下载筛选结果 | — | 空数据提示 |

## 实施步骤

**阶段一：原型设计**

1. 加载 `design-canvas` 技能，按 web 规范产出原型：分组侧边栏（5 组、折叠、高亮）、链路工具条（9 环节）、列表页空态与导出态、留痕时间线抽屉、操作留痕查询页、在库对账三页签版式；原型完成后提示验收，确认后再进入开发。

**阶段二：代码开发**

2. **菜单分组与入口补齐**：重构 `src/web/layout.tsx` 为 5 组可折叠侧边栏，补上 工艺管理/生产追溯/出货管理/财务对账/成本核算/操作留痕 入口与图标，校验 22 个入口全部可达（涉及 `layout.tsx`、新增页 `index.config.ts`）。
3. **留痕底座**：建 `operation_logs` 表、写 `OperationLogService` + `@CurrentOperator()` 装饰器（JWT 解析，缺失时标注 `legacy`），前端 `src/utils/session.ts` 统一取登录员工（涉及 `operation-log.service.ts`、`auth.guard.ts`、`src/utils/session.ts`）。
4. **各环节接入留痕 + 领取人**：订单/排程/工艺/外发/发货/出货/开票/在库对账 的写接口全部记录留痕，`orders` 加 `claimed_by_*`、`schedules` 加 `assignee_*`，领取动作只能取登录账号；批量操作按行记录并带 `batch_id`（涉及 `order.service.ts`、`schedule.service.ts`、`customer-stock.service.ts`）。
5. **主干链路跳转 + 统一空态 + 留痕抽屉**：各环节页加链路工具条、行内跳转、`EmptyState` 与「留痕」抽屉组件（涉及 `web-orders`、`web-schedule`、`components/business/audit-timeline.tsx`）。
6. **导出按钮全覆盖**：`EXPORT_MAP` 扩到全部列表页，后端 `/api/export/data/:entity` 补齐 `processes`、`outsource-orders`、`shipments`、`invoices`、`customer-stock`、`operation-logs`（涉及 `layout.tsx`、`export.controller.ts`、`export.service.ts`）。
7. **料号档案 + 订单关联**：`parts` 加 `data_source`/`spec`，新增 `POST /api/parts/from-stock` 建档并把测试数据标记 `test`；在库对账新增"料号缺失一键建档""订单未匹配一键建单"（涉及 `parts.service.ts`、`customer-stock.service.ts`、`web-customer-stock/index.tsx`）。
8. **全量回归验收**：逐页走断链清单（入口可达 / 跳转可用 / 导出可用 / 空态有引导 / 留痕有记录 / 领取人=登录账号），跑 `pnpm validate` + `build:web` + `build:weapp`，输出"修复前 → 修复后"对照表（涉及全站）。
