# 订单页面改造：加工流程可视化 + 物料跟踪

## 概述

改造现有订单页面，在订单卡片上直接展开/折叠展示完整的工序流程图，新增物料跟踪码体系（类似快递单号），实现物料从到料到各加工环节的全链路可视化追踪。每个工序节点支持开始加工、记录产出、标记完成、备注异常等操作，并记录操作人和时间。平台：mobile（微信小程序）。涉及 Supabase 数据库集成。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| 流程展示 | 卡片内展开/折叠 | 用户选择，不跳页，列表即可浏览全流程 |
| 物料跟踪 | 唯一跟踪码 MT-YYYYMMDD-XXXX | 绑定订单号+料号，支持扫码/手动查询 |
| 工序管控 | 节点级操作按钮 | 每个工序可直接开始/完成/记录产出/备注异常 |
| 数据库 | Supabase（已有） | 复用现有 orders / order_processes 表，扩展字段 |
| 后端 | NestJS（已有） | 扩展 order / process 模块 |

## 功能模块

### 1. 物料跟踪码体系

- 订单创建或物料到料时生成唯一跟踪码，格式：`MT-YYYYMMDD-XXXX`（如 MT-20250115-0023）
- 跟踪码绑定订单号 + 料号，全局唯一
- 支持通过跟踪码或订单号查询物料当前位置

**orders 表新增字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| tracking_no | varchar | 物料跟踪码，唯一 |
| material_status | varchar | 物料状态：pending_arrival / arrived / in_production / completed |
| arrival_time | timestamptz | 实际到料时间（已有 arrival_date，复用或新增） |

### 2. 工序流程图（卡片内展开）

订单卡片改造为两部分：
- **收起态**（默认）：显示订单基本信息 + 当前工序名 + 进度条 + 跟踪码
- **展开态**：显示完整工序流程时间线

展开态工序时间线结构：
```
● 物料到料  ───  2025-01-15 09:00  ───  跟踪码: MT-20250115-0023
│
○ 工序1: 粗车  ───  进行中  ───  张三 / CNC-03  ───  产出: 80/100
│        [开始] [记录产出] [完成] [异常]
│
○ 工序2: 精铣  ───  待处理  ───  未分配
│
○ 工序3: 质检  ───  待处理  ───  未分配
│
○ 工序4: 包装  ───  待处理  ───  未分配
```

每个工序节点显示：
- 工序名称 + 序号
- 状态（待处理/进行中/已完成/异常）
- 操作人 + 设备（进行中/已完成时显示）
- 产出数量 / 计划数量
- 开始时间 / 完成时间
- 操作按钮（根据状态动态显示）

### 3. 工序节点操作

| 操作 | 触发条件 | 行为 |
|------|----------|------|
| 开始加工 | 状态=pending 且前一工序已完成 | 弹窗选择操作人+设备，记录 start_time |
| 记录产出 | 状态=in_progress | 弹窗输入产出数量 |
| 标记完成 | 状态=in_progress | 记录 end_time，产出数量，更新状态 |
| 备注异常 | 任意状态 | 弹窗输入异常描述，标记为 exception 状态 |

### 4. 后端接口扩展

| 接口 | 方法 | 说明 |
|------|------|------|
| /api/orders/:id/tracking | POST | 生成/更新物料跟踪码 |
| /api/orders/tracking/:tracking_no | GET | 通过跟踪码查询订单及工序状态 |
| /api/orders/:id/material-status | PATCH | 更新物料状态（到料确认） |
| /api/processes/:id/start | POST | 开始工序（已有，需扩展异常处理） |
| /api/processes/:id/complete | POST | 完成工序（已有） |
| /api/processes/:id/exception | POST | 标记工序异常 |
| /api/processes/:id/output | PATCH | 记录工序产出 |

## MES 参考系统桥接分析

MES 参考代码位于 `mes-reference/`，包含完整的工厂管理系统（原生微信小程序 + Express API + React 管理后台）。以下分析可借鉴的设计，并说明如何桥接到当前 Taro + NestJS + Supabase 技术栈。

### 系统架构对比

| 维度 | MES 参考系统 | 当前项目 | 桥接策略 |
|------|-------------|---------|---------|
| 数据库 | PostgreSQL (独立库) | Supabase PostgreSQL | 在当前库创建 MES 风格表，两套表共存 |
| 后端 | Express.js + TypeScript | NestJS | 新建 NestJS Module 包装 MES 表操作，保持 API 风格一致 |
| 前端 | 原生微信小程序 (WXML/WXSS) | Taro + React + Tailwind | 借鉴交互逻辑和 UI 模式，用 Taro 组件重写 |
| API 路径 | `/api/projects`, `/api/process-tasks` | `/api/orders`, `/api/processes` | 扩展当前路由，新增 MES 风格接口 |

### 可借鉴的核心概念

| MES 概念 | 说明 | 桥接方式 |
|----------|------|----------|
| **Project → Part → ProcessTask** 三层结构 | 项目含多个零件，每个零件有独立工序任务链 | 当前 `Order → Process` 两层已够用，但可借鉴 ProcessTask 的字段设计（sequenceNo、actualStartAt、actualFinishAt、completedQuantity、defectiveQuantity） |
| **工序路线 (processRouteText)** | 零件创建时定义工序路线文本（如"开料,CNC,检验"），自动生成工序任务 | 可借鉴：订单创建时输入工序路线，自动批量生成 order_processes |
| **QR 码追踪体系** | `qr_codes` 表 + `/api/qr-codes/resolve` 扫码解析，支持多种 entity_type | 直接借鉴：用相同的 code → entity_type → entity_id 模式实现物料跟踪码 |
| **扫码页面 (scan page)** | 扫码后调用 resolve 接口，跳转到对应业务单据 | 借鉴交互模式：扫码 → 解析跟踪码 → 定位到订单工序位置 |
| **工序报工 (process_reports)** | 每个工序操作生成报工记录（START/PAUSE/RESUME/COMPLETE/EXCEPTION） | 直接借鉴：新增 process_reports 表记录每次操作 |
| **外发管理 (outsourcing)** | 工序可外发给供应商，跟踪发出/回厂/良品/不良品数量 | 暂不引入，后续可扩展 |
| **品质/NCR** | 检验单 + 不合格品记录 + 返工复检 | 暂不引入，后续可扩展 |

### 桥接实施策略

**原则**：`mes-reference/` 仅做参考，不参与编译。借鉴其数据模型设计和交互模式，用当前技术栈重新实现。

**Step 1: 数据库扩展**（借鉴 MES schema.sql）

在当前 Supabase 数据库新增 MES 风格的表：

```sql
-- 物料跟踪码表（借鉴 MES qr_codes 模式）
CREATE TABLE material_tracking_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tracking_no text NOT NULL UNIQUE,  -- MT-YYYYMMDD-XXXX
  order_id uuid NOT NULL REFERENCES orders(id),
  entity_type text NOT NULL DEFAULT 'ORDER',
  status text NOT NULL DEFAULT 'PENDING',  -- PENDING/ARRIVED/IN_PRODUCTION/COMPLETED
  arrived_at timestamptz,
  created_at timestamptz DEFAULT now()
);

-- 工序报工记录表（借鉴 MES process_reports）
CREATE TABLE process_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  process_id uuid NOT NULL REFERENCES order_processes(id),
  report_type text NOT NULL,  -- START/PAUSE/RESUME/COMPLETE/EXCEPTION/OUTPUT
  operator_name text,
  operator_id uuid,
  machine_name text,
  machine_id uuid,
  quantity numeric DEFAULT 0,
  defective_quantity numeric DEFAULT 0,
  notes text,
  reported_at timestamptz DEFAULT now()
);
```

**Step 2: 后端接口扩展**（借鉴 MES API 模式）

在 NestJS 中新增接口，保持与当前 API 风格一致：

| 接口 | 方法 | 借鉴来源 | 说明 |
|------|------|---------|------|
| `/api/orders/:id/tracking` | POST | MES qr-codes resolve | 生成物料跟踪码 |
| `/api/tracking/:tracking_no` | GET | MES qr-codes resolve | 通过跟踪码查询订单工序状态 |
| `/api/orders/:id/arrive` | POST | MES 到料确认 | 物料到料确认，生成跟踪码 |
| `/api/processes/:id/report` | POST | MES process-tasks reports | 工序报工（开始/完成/产出/异常） |

**Step 3: 前端组件重写**（借鉴 MES weapp 交互）

| MES weapp 组件 | 交互模式 | Taro 重写方式 |
|---------------|---------|--------------|
| `pages/orders/index.wxml` 展开卡片 | 点击卡片展开显示工序时间线 | 改造 OrderCard 组件，增加 expanded 状态和 timeline 渲染 |
| `pages/scan/index.wxml` 扫码解析 | 扫码 → resolve → 展示结果 | 新增 ScanPage，调用 tracking 接口 |
| 工序操作按钮组 | 每个工序节点有操作入口 | 在 timeline 节点增加 action buttons |

### 数据模型桥接

**从 MES 借鉴的字段设计（应用到 order_processes 表）**：

| 借鉴来源 | 新增/扩展字段 | 说明 |
|----------|--------------|------|
| ProcessTask | exception_note (text) | 异常备注 |
| ProcessTask | exception_quantity (int) | 不良品数量 |
| ProcessTask | operator_name (varchar) | 操作人姓名（冗余存储，方便展示） |
| QR Code 体系 | orders.tracking_no (varchar) | 物料跟踪码 |
| QR Code 体系 | orders.material_status (varchar) | 物料状态 |

### 技术栈差异与桥接策略

| 维度 | MES 参考 | 当前项目 | 桥接策略 |
|------|----------|----------|----------|
| 前端框架 | 原生 WXML/WXSS | Taro + React | 将 MES 的交互逻辑和布局思路用 React + Tailwind 重写，不直接复制代码 |
| 后端框架 | Express + zod | NestJS | 借鉴 API 设计和数据模型，用 NestJS Controller/Service 实现 |
| 数据库 | PostgreSQL (pool) | Supabase | 借鉴表结构设计，用 Supabase client 实现 |
| 组件库 | 无（原生组件） | shadcn/ui (Taro) | 优先使用 @/components/ui 组件库 |

### 借鉴重点（实施时参考）

1. **工序时间线展示**：参考 MES 的订单详情展开模式，但用更丰富的时间线 UI（圆点 + 连线 + 状态色）
2. **跟踪码 resolve 模式**：直接复用 MES 的 `code → resolve → entity` 查询模式
3. **工序路线自动生成**：参考 MES 的 `processRouteText` 逗号分隔输入 → 自动创建 ProcessTask 的逻辑
4. **扫码入口**：参考 MES scan 页面的交互（扫码 → 输入 → resolve → 展示结果）

> 注意：`mes-reference/` 目录仅作为参考，不参与编译和构建。所有代码在 `src/` 和 `server/src/` 中用当前技术栈重新实现。

## 是否有原型设计

是

## 实施步骤

### 阶段一：原型设计

1. **原型设计** — 加载 `design-canvas` 技能，按 mobile 端规范设计订单页面改造原型，包括：卡片收起态（含跟踪码 + 当前工序）、卡片展开态（工序流程时间线，参考 MES 的展开模式但用更丰富的时间线 UI）、工序操作弹窗（开始加工/记录产出/完成/异常）、物料跟踪码展示。原型完成后提示用户验收确认，调用 done 工具提交等候确认。

### 阶段二：代码开发

2. **数据库扩展 + 后端接口** — orders 表新增 tracking_no、material_status 字段；order_processes 表新增 exception_note、exception_quantity、operator_name 字段。编写后端接口：生成跟踪码、到料确认、跟踪码查询（借鉴 MES 的 resolve 模式）、工序异常标记、产出记录更新、工序路线自动生成。涉及文件：`server/src/order/order.service.ts`、`server/src/order/order.controller.ts`、`server/src/process/process.controller.ts`、`server/src/process/process.service.ts`

3. **订单卡片改造** — 重写 OrderCard 组件，支持展开/折叠，展开态显示工序流程时间线（物料到料节点 + 各工序节点），每个节点显示状态、操作人、设备、产出、时间。新增物料跟踪码展示区域。涉及文件：`src/components/orders/order-card.tsx`、`src/components/orders/types.ts`

4. **工序操作交互** — 实现工序节点上的操作按钮及对应弹窗：开始加工（选人+设备）、记录产出（输入数量）、标记完成、备注异常。涉及文件：`src/components/orders/process-action-dialog.tsx`（新增）、`src/components/orders/order-card.tsx`

5. **跟踪码功能集成** — 订单页面增加「到料确认」操作生成跟踪码，订单卡片展示跟踪码。支持通过跟踪码搜索订单（借鉴 MES 的 resolve 模式）。涉及文件：`src/pages/orders/index.tsx`、`src/components/orders/order-action-drawer.tsx`

6. **验证与编译** — 执行 `pnpm validate` 校验，修复所有 error，执行 `pnpm build` 编译检查。涉及文件：全局

## 页面规格

##### @nav(mobile-tabbar)
> type: tabbar
> platform: mobile

- @page(/) 打卡 | icon: clock
- @page(/schedule) 排程 | icon: gantt-chart
- @page(/orders) 订单 | icon: clipboard-list
- @page(/profile) 我的 | icon: user

##### @page(/orders) 订单

**核心职责**：展示所有订单及其加工流程进度，支持物料跟踪和工序管控。
**访问路径**：TabBar 直达。
**布局**：
- 顶部：搜索栏 + 筛选按钮
- 统计栏：全部/待处理/生产中/已完成/逾期
- 主体：订单卡片列表（可展开/折叠）
- 每张卡片展开后显示完整工序流程时间线

**列表项字段**：订单号 / 跟踪码 / 料号 / 客户 / 数量 / 优先级 / 物料状态 / 当前工序 / 进度 / 交期

**状态**：
- 空态：显示"暂无订单"提示
- 加载态：Skeleton 骨架屏

**交互说明**

| 元素 | 动作 | 响应 | 传参 | 备注 |
|------|------|------|------|------|
| 订单卡片 | 点击 | 展开/折叠工序流程时间线 | — | 默认收起，点击展开 |
| 卡片更多按钮 | 点击 | 弹出 @sheet(order-actions) | — | 长按也触发 |
| 工序节点-开始 | 点击 | 弹出 @modal(process-start) | process_id | 仅 pending 且前置完成 |
| 工序节点-记录产出 | 点击 | 弹出 @modal(process-output) | process_id | 仅 in_progress |
| 工序节点-完成 | 点击 | 弹出 @modal(process-complete) | process_id | 仅 in_progress |
| 工序节点-异常 | 点击 | 弹出 @modal(process-exception) | process_id | 任意状态 |
| 搜索栏 | 输入 | 按订单号/跟踪码/料号/客户名筛选 | keyword | 支持跟踪码搜索 |
| 统计Tab | 点击 | 切换状态筛选 | status | — |
| 下拉 | 下拉刷新 | 重新加载订单列表 | — | — |
| 筛选按钮 | 点击 | 展开 @sheet(filter-panel) | — | 料号/客户/优先级筛选 |

**弹窗 process-start**：
- 标题："开始加工"
- 内容：选择操作人（下拉）、选择设备（下拉）
- 操作：确认（调用 start 接口，刷新列表）、取消

**弹窗 process-output**：
- 标题："记录产出"
- 内容：输入产出数量（数字输入框）
- 操作：确认（调用 output 接口，刷新列表）、取消

**弹窗 process-complete**：
- 标题："完成工序"
- 内容：确认产出数量（可修改）
- 操作：确认（调用 complete 接口，刷新列表）、取消

**弹窗 process-exception**：
- 标题："备注异常"
- 内容：输入异常描述（多行文本）
- 操作：确认（调用 exception 接口，刷新列表）、取消

**底部面板 order-actions**：
- 操作项：到料确认（生成跟踪码）、工序管理、编辑订单、标记完成、删除订单
- 到料确认仅在 material_status=pending_arrival 时显示

**底部面板 filter-panel**：
- 筛选条件：料号、客户名称、优先级（P0-P3）
- 操作：确认（刷新列表）、重置
