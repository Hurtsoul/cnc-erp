# CNC 机加工工厂闭环生产管理系统 · 复刻指南

> 本文档是一份**可复刻的工程规格书**，用于从零搭建一套面向 CNC 机加工工厂的闭环生产管理系统。
> 覆盖七大环节：采购材料、订单、生产、进度、外发、包装、税务，并以一条统一的数据链贯穿全程。
>
> 版本：v1.0　|　更新时间：2026-11-23

---

## 0. 系统定位与核心决策

| 决策项 | 结论 |
| --- | --- |
| 业务对象主键 | **零件ID**（统一 `零件ID / 零件号 / 料号` 三套编号的关联键） |
| 订单状态机 | 待排产 → 生产中 → 待外发 → 外发中 → 待包装 → 已发货 → 已开票 → 已回款 |
| 设备数据 | 打通设备运行报表与工单，实现"机台—工单—报工"联动 |
| 落地形式 | 可操作的生产管理系统（Web 应用，多人协同） |
| 后端/部署 | WorkBuddy 云服务托管（Database / Auth / Storage / LLM） |
| 技术栈 | Vite + React 18 + TypeScript + Tailwind + HashRouter + 云 SDK |

### 0.1 状态机（权威定义）

```
待排产(pending) → 生产中(producing) → 待外发(to_outsource) → 外发中(outsourcing)
   → 待包装(to_pack) → 已发货(shipped) → 已开票(invoiced) → 已回款(paid)
```

- 状态只能**单向推进**，回退需管理员权限（记录操作日志）。
- 每个状态切换必须**留痕**：谁、何时、从什么状态到什么状态。
- 每个状态对应一个明确的责任角色与可执行动作（见 §4 表）。

---

## 1. 数据模型（17 张表）

> 表结构在云端 Database 管理，均启用 RLS，GRANT 给 `authenticated` + `anon`，策略 `FOR ALL USING(true) WITH CHECK(true)`。
> 权限边界由 Auth 网关 + 应用层角色控制（`boss/admin/engineer/worker/paiban`）。

### 1.1 主数据

```sql
-- 物料主数据（零件ID 唯一主键，串起全链路）
create table part (
  id              serial primary key,
  part_id         text not null unique,      -- 零件ID（唯一主键）
  part_no         text,                      -- 零件号(行项号)
  drawing_no      text,                      -- 图纸号(Article No)
  part_name       text,                      -- 零件名称
  material        text,                      -- 材料（统一名称）
  material_color  text,
  raw_size        text,                      -- 毛坯尺寸 mm
  finished_size   text,                      -- 成品尺寸 mm
  weight_g        numeric,                   -- 成品重 g/件
  remark          text,
  created_at      timestamptz default now()
);

-- 供应商主数据（合并「迁凯=仟凯」等同名不同写）
create table supplier (
  id          serial primary key,
  name        text not null unique,
  alias       text[],                       -- 别名，用于归一
  contact     text,
  phone       text,
  remark      text,
  created_at  timestamptz default now()
);

-- 客户主数据
create table customer (
  id          serial primary key,
  name        text not null unique,
  contact     text,
  phone       text,
  address     text,
  remark      text,
  created_at  timestamptz default now()
);

-- 设备主数据（40 台 CNC）
create table machine (
  id            serial primary key,
  machine_no    text not null unique,       -- CNC-01 ~ CNC-40
  name          text,
  status        text default 'idle',        -- idle/running/setup/stopped
  remark        text,
  created_at    timestamptz default now()
);

-- 用户（auth_uid 映射登录账号，角色分配）
create table app_user (
  id            serial primary key,
  auth_uid      text not null unique,       -- 云服务登录用户 id
  username      text,
  real_name     text,
  phone         text,
  role          text not null default 'worker',  -- boss/admin/engineer/worker/paiban
  process_index int,                        -- 所属工序/技能
  status        text default 'active',      -- active/resigned
  created_at    timestamptz default now()
);
```

### 1.2 订单

```sql
-- 订单（状态机核心表）
create table orders (
  id               serial primary key,
  order_no         text not null,           -- PO订单号
  internal_no      text,                    -- 内部订单号
  customer_id      int references customer(id),
  order_type       text default 'export',   -- export(出口)/domestic(内销)
  status           text not null default 'pending',
  -- 状态机：pending/producing/to_outsource/outsourcing/to_pack/shipped/invoiced/paid
  total_amount     numeric,                 -- 订单总净额
  order_date       date,                    -- 订单下达日期
  delivery_date    date,                    -- 订单交期
  ship_date        date,                    -- 发货日期
  invoice_date     date,                    -- 开票日期
  remark           text,
  created_at       timestamptz default now()
);

-- 订单明细（关联零件）
create table order_line (
  id            serial primary key,
  order_id      int references orders(id),
  part_id       text references part(part_id),
  quantity      int not null default 1,
  unit_price    numeric,
  line_total    numeric,
  created_at    timestamptz default now()
);
```

### 1.3 采购材料

```sql
-- 采购单
create table purchase_order (
  id            serial primary key,
  po_no         text not null,              -- 采购单号
  supplier_id   int references supplier(id),
  order_date    date,                       -- 下单日期
  status        text default 'ordered',     -- ordered/received/stocked
  remark        text,
  created_at    timestamptz default now()
);

-- 采购明细（原材料）
create table purchase_line (
  id            serial primary key,
  po_id         int references purchase_order(id),
  material      text,
  material_size text,
  color         text,
  quantity      numeric,
  unit          text,
  amount        numeric,                    -- 金额（元）
  weight_kg     numeric,
  receipt_status boolean default false,     -- 入库状态
  receipt_time  timestamptz,
  receipt_by    text,
  delivery_date date,
  created_at    timestamptz default now()
);
```

### 1.4 生产 · 进度 · 设备

```sql
-- 生产任务（工单，关联订单明细与零件）
create table production_task (
  id            serial primary key,
  order_line_id int references order_line(id),
  part_id       text references part(part_id),
  quantity      int not null,               -- 需求数量
  completed_qty int default 0,              -- 已完成数量
  status        text not null default 'pending',
  current_process int,                      -- 当前工序索引
  created_at    timestamptz default now()
);

-- 报工记录（设备与工单打通的关键）
create table production_report (
  id            serial primary key,
  task_id       int references production_task(id),
  machine_id    int references machine(id), -- 关联机台
  operator      text,                       -- 操作员工
  shift         text,                       -- 白班/夜班
  process       text,                       -- 工序名
  output_qty    int,                        -- 产量
  prod_time_sec int,                        -- 生产时间（秒）
  setup_time_sec int,                       -- 装夹时间（秒）
  report_date   date,
  report_time   timestamptz default now()
);

-- 状态流转日志（留痕）
create table status_log (
  id           serial primary key,
  order_id     int references orders(id),
  task_id      int references production_task(id),
  from_status  text,
  to_status    text,
  operator     text,
  note         text,
  created_at   timestamptz default now()
);
```

### 1.5 外发

```sql
-- 外发单（后处理 / 表面 / 刻字）
create table outsourcing (
  id            serial primary key,
  order_line_id int references order_line(id),
  part_id       text references part(part_id),
  type          text,                       -- 后处理/表面处理/刻字
  supplier_id   int references supplier(id),
  price         numeric,                    -- 外发价格
  status        text default 'sent',        -- sent/done
  complete_date date,                       -- 完成日期
  complete_note text,                       -- 完成情况
  created_at    timestamptz default now()
);
```

### 1.6 包装 · 发货

```sql
-- 包装发货单
create table delivery (
  id            serial primary key,
  order_id      int references orders(id),
  pack_date     date,
  ship_date     date,                       -- 实际发货日期
  sign_name     text,                       -- 收货人签字
  sign_photo    text,                       -- 签字照片 path
  status        text default 'to_pack',     -- to_pack/shipped/signed
  created_at    timestamptz default now()
);
```

### 1.7 税务 · 回款

```sql
-- 发票 / 回款
create table invoice (
  id            serial primary key,
  order_id      int references orders(id),
  invoice_no    text,
  invoice_date  date,
  amount        numeric,
  status        text default 'unpaid',      -- unpaid/paid
  paid_date     date,
  created_at    timestamptz default now()
);
```

### 1.8 成本归集（可选，支撑复盘报价）

```sql
-- 零件成本明细（材料/后处理/外发/废料回收/综合成本）
create table part_cost (
  id              serial primary key,
  part_id         text references part(part_id),
  material_cost   numeric,
  post_cost       numeric,
  outsour_cost    numeric,
  scrap_recover   numeric,
  total_cost      numeric,
  utilization     numeric,                  -- 利用率 %
  created_at      timestamptz default now()
);
```

---

## 2. 设备数据打通方案

### 2.1 目标

消除「设备报表显示 40 台 CNC 开机但产量 0、无料号」的断点，让每一笔报工都落到具体机台与工单。

### 2.2 打通机制

1. **机台建档**：`machine` 表登记 40 台 CNC（CNC-01 ~ CNC-40），含状态。
2. **报工绑定机台**：工人报工时必选机台（`production_report.machine_id`），同时提交料号、产量、生产时间、装夹时间、班组。
3. **设备状态联动**：报工开始 → 机台 `status='running'`；报工结束 → 回到 `idle`。
4. **设备报表重算**：从 `production_report` 实时聚合出「30天趋势 / 设备明细 / 员工汇总 / 料号工序统计 / 设备效率」，替代原先手工填报的空转报表。

### 2.3 聚合口径

| 指标 | 计算 |
| --- | --- |
| 产量(个) | sum(output_qty) |
| 生产时间(秒) | sum(prod_time_sec) |
| 稼动率(%) | 生产时间 / 应开机时间 |
| 利用率(%) | 有效生产时间 / (生产+空置) |
| 单件工时(s/件) | 生产时间 / 产量 |

---

## 3. 技术栈与目录结构

### 3.1 依赖

```json
{
  "dependencies": {
    "@tencent-ai/workbuddy-cloud-sdk": "dev",
    "docx": "^9.16.0",
    "exceljs": "^4.4.0",
    "jsqr": "^1.4.0",
    "lucide-react": "^0.468.0",
    "qrcode": "^1.5.4",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.28.0"
  },
  "devDependencies": {
    "@types/node": "^22.10.2",
    "@types/qrcode": "^1.5.5",
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "playwright-core": "^1.65.1",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.17",
    "typescript": "^5.7.2",
    "vite": "^6.0.5"
  }
}
```

### 3.2 目录结构

```
production-management/
├── index.html
├── package.json
├── vite.config.ts          # base:'./'，无 manualChunks
├── tailwind.config.js
├── tsconfig.json
├── src/
│   ├── main.tsx            # HashRouter 入口
│   ├── App.tsx             # 路由总表
│   ├── cloud.ts            # 云 SDK 初始化 + publicConfig
│   ├── types.ts            # 业务类型
│   ├── constants.ts        # 状态机、角色、工序常量
│   ├── context/
│   │   └── AuthContext.tsx # 邮箱密码登录 + app_user 映射
│   ├── lib/
│   │   ├── db.ts           # 核心数据访问层
│   │   ├── db-extended.ts  # 扩展模块数据访问
│   │   ├── export.ts       # Excel/Word 导出（动态 import）
│   │   ├── import.ts       # Excel 导入（动态 import）
│   │   ├── storage.ts      # 图片上传 + 签名 URL
│   │   └── utils.ts
│   ├── components/
│   │   ├── Layout.tsx      # 侧边栏布局 + 修改密码
│   │   ├── Guards.tsx      # 路由守卫
│   │   ├── UI.tsx          # Modal/Field/inputCls
│   │   ├── QrCode.tsx      # 二维码
│   │   └── QrScanner.tsx   # 扫码
│   └── pages/
│       ├── Login.tsx       # 邮箱密码登录/注册/忘记密码
│       ├── Dashboard.tsx   # 老板看板
│       ├── Orders.tsx      # 订单管理（状态机）
│       ├── Purchase.tsx    # 采购材料
│       ├── Production.tsx  # 生产排产 + 报工
│       ├── Outsourcing.tsx # 外发管理
│       ├── Delivery.tsx    # 包装发货
│       ├── Invoice.tsx     # 税务开票 + 回款
│       ├── Machine.tsx     # 设备管理 + 运行报表
│       ├── Parts.tsx       # 物料/零件主数据
│       ├── Suppliers.tsx   # 供应商主数据
│       ├── Employees.tsx   # 员工管理
│       └── Report.tsx      # 报表
```

---

## 4. 状态机 → 角色 → 动作映射

| 状态 | 负责角色 | 可执行动作 | 触发下一状态 |
| --- | --- | --- | --- |
| 待排产 | 老板/管理员 | 排产、分派机台 | 生产中 |
| 生产中 | 工人 | 开机、报工（绑机台/料号/工时） | 待外发（需外发）或 待包装（不需外发） |
| 待外发 | 管理员 | 创建外发单 | 外发中 |
| 外发中 | 管理员 | 跟进、登记完成情况 | 待包装 |
| 待包装 | 工人/管理员 | 打包、清点 | 已发货 |
| 已发货 | 管理员 | 登记发货、送货单、签字 | 已开票 |
| 已开票 | 财务/管理员 | 登记发票 | 已回款 |
| 已回款 | 财务/管理员 | 核销回款、复盘成本 | 闭环 |

---

## 5. 分阶段搭建步骤（可复刻）

### 阶段一：环境与骨架（半天）

1. 新建项目目录 `production-management`。
2. 初始化 `package.json`（用 §3.1 依赖），`npm install`。
3. 配置 `vite.config.ts`、`tailwind.config.js`、`tsconfig.json`、`index.html`。
4. 写 `src/main.tsx`（HashRouter）、`src/cloud.ts`（云 SDK 初始化占位）。
5. 激活 WorkBuddy 云服务环境，拿到 `publicConfig`（endpoint / publishableKey / oauthRelayBaseUrl），回填 `cloud.ts`。

### 阶段二：认证与主数据（半天）

1. `AuthContext.tsx`：邮箱密码登录（`signInWithPassword`）、注册（`sendOtp`+`verifyOtp` 带 password）、忘记密码（`resetPasswordForEmail`）、修改密码（`resetPasswordForOld`）。
2. `Login.tsx`：三模式界面（登录/注册/忘记密码）。
3. 云端建表：`app_user`、`part`、`supplier`、`customer`、`machine`，配置 RLS + GRANT。
4. `Employees.tsx`、`Parts.tsx`、`Suppliers.tsx`、`Machine.tsx` 主数据 CRUD。

### 阶段三：订单与状态机（1 天）

1. 云端建表：`orders`、`order_line`、`status_log`。
2. `constants.ts`：定义状态机常量与状态标签/颜色。
3. `Orders.tsx`：订单列表（按状态筛选）、新建订单、状态推进（带留痕）。
4. 订单明细关联零件（用 `part_id`）。

### 阶段四：采购与生产报工（1 天）

1. 云端建表：`purchase_order`、`purchase_line`、`production_task`、`production_report`。
2. `Purchase.tsx`：采购需求（由订单带出）→ 下单 → 到货 → 入库 → 领料。
3. `Production.tsx`：排产 → 开机 → 报工（绑定机台 + 料号 + 产量 + 工时）→ 工序流转。
4. 设备状态联动与运行报表（从 `production_report` 聚合，见 §2）。

### 阶段五：外发、包装、税务（1 天）

1. 云端建表：`outsourcing`、`delivery`、`invoice`、`part_cost`。
2. `Outsourcing.tsx`：外发下单、跟进、成本归集。
3. `Delivery.tsx`：打包、发货、签字上传。
4. `Invoice.tsx`：开票提醒（发货超 3 天未开票标黄，超 10 天标红）、回款核销。

### 阶段六：看板、报表、导入导出（1 天）

1. `Dashboard.tsx`：老板看板（订单进度 / 库存 / 成本 / 回款）。
2. `Report.tsx`：生产报表、设备效率、成本分析。
3. `export.ts` / `import.ts`：Excel 导入导出（`exceljs` 动态 import，避免首屏预加载大文件）。

### 阶段七：发布上线

1. `npx tsc --noEmit` + `npm run build`。
2. 通过云服务应用卡发布（复用 applicationId），得到稳定 HTTPS 网址。
3. 用邮箱注册首个账号（自动成为老板），分配员工角色。

---

## 6. 关键代码骨架

### 6.1 cloud.ts

```ts
import { createWorkBuddyCloud } from '@tencent-ai/workbuddy-cloud-sdk'

export const publicConfig = {
  resourceId: 'wbcs_xxxx',                        // 激活返回，替换
  endpoint: 'https://your-app.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_xxxx',                    // 激活返回，替换
}

export const cloud = createWorkBuddyCloud<any>({
  endpoint: publicConfig.endpoint,
  oauthRelayBaseUrl: publicConfig.oauthRelayBaseUrl,
  publishableKey: publicConfig.publishableKey,
})

export function unwrap<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw res.error
  return res.data
}
```

### 6.2 constants.ts（状态机权威定义）

```ts
export const ORDER_STATUSES = [
  { key: 'pending',     label: '待排产' },
  { key: 'producing',   label: '生产中' },
  { key: 'to_outsource',label: '待外发' },
  { key: 'outsourcing', label: '外发中' },
  { key: 'to_pack',     label: '待包装' },
  { key: 'shipped',     label: '已发货' },
  { key: 'invoiced',    label: '已开票' },
  { key: 'paid',        label: '已回款' },
] as const

export type OrderStatus = typeof ORDER_STATUSES[number]['key']

export const STATUS_LABEL: Record<OrderStatus, string> = Object.fromEntries(
  ORDER_STATUSES.map((s) => [s.key, s.label])
) as Record<OrderStatus, string>

export const STATUS_COLOR: Record<OrderStatus, string> = {
  pending:      'bg-slate-100 text-slate-600',
  producing:    'bg-blue-50 text-blue-700',
  to_outsource: 'bg-amber-50 text-amber-700',
  outsourcing:  'bg-orange-50 text-orange-700',
  to_pack:      'bg-purple-50 text-purple-700',
  shipped:      'bg-cyan-50 text-cyan-700',
  invoiced:     'bg-emerald-50 text-emerald-700',
  paid:         'bg-green-50 text-green-700',
}

export const ROLE_LABEL = {
  boss: '老板', admin: '管理员', engineer: '工程师',
  worker: '工人', paiban: '排版工',
} as const
```

### 6.3 状态推进（带留痕）

```ts
import { cloud, unwrap } from '../cloud'

export async function advanceStatus(
  orderId: number,
  from: string,
  to: string,
  operator: string,
): Promise<void> {
  const db = cloud.database
  // 更新订单状态
  unwrap(await db.from('orders').update({ status: to }).eq('id', orderId).select())
  // 写留痕日志
  unwrap(await db.from('status_log').insert({
    order_id: orderId, from_status: from, to_status: to, operator,
  }).select())
}
```

### 6.4 报工（设备打通）

```ts
export async function reportProduction(input: {
  taskId: number
  machineId: number
  operator: string
  shift: string
  process: string
  outputQty: number
  prodTimeSec: number
  setupTimeSec: number
}): Promise<void> {
  const db = cloud.database
  unwrap(await db.from('production_report').insert({
    task_id: input.taskId,
    machine_id: input.machineId,
    operator: input.operator,
    shift: input.shift,
    process: input.process,
    output_qty: input.outputQty,
    prod_time_sec: input.prodTimeSec,
    setup_time_sec: input.setupTimeSec,
    report_date: new Date().toISOString().slice(0, 10),
  }).select())
}
```

### 6.5 邮箱密码认证（关键方法）

```ts
// 登录
const done = await cloud.auth.signInWithPassword({ email, password })

// 注册：先发码
const sent = await cloud.auth.sendOtp({ email })          // 返回 verificationId
// 再验码 + 设密码
const reg = await cloud.auth.verifyOtp({
  verificationId: sent.data.verificationId,
  token: code,
  email,
  password,                                                // 注册路径设密码
  isExistingUser: sent.data.isExistingUser,
})

// 忘记密码
const ch = await cloud.auth.resetPasswordForEmail(email)  // 返回 challenge
const done = await ch.updateUser({ nonce: code, password: newPassword })

// 修改密码（登录后）
const done = await cloud.auth.resetPasswordForOld({ oldPassword, newPassword })
```

---

## 7. 复刻注意事项（踩坑记录）

1. **`manualChunks` 坑**：Vite 若用 `manualChunks` 拆 `exceljs/docx/sdk`，入口 HTML 会生成 `modulepreload` 大文件，预览服务处理 Range 请求时返回 416。**务必去掉 `manualChunks`，并将 `exceljs/docx` 改为函数内 `await import()` 动态加载**。

2. **SDK 类型坑**：
   - SDK 不导出 `Session` 类型 → 用 `Awaited<ReturnType<typeof cloud.auth.getSession>>['data']`。
   - `createWorkBuddyCloud` 默认泛型 `unknown` 导致写操作推断 `never` → 用 `createWorkBuddyCloud<any>`。
   - Storage 签名 URL 字段是 `signedUrl`，不是 `url`。

3. **file:// 白屏坑**：Vite 打包产物是 ES module，用 `file://` 直接打开 `dist/index.html` 会因 CORS 白屏。**必须通过 HTTP 服务器访问**（`npm run preview` 或自建静态服务器）。

4. **注册约束**：云服务要求注册必须先验证码验证才能设密码（纯用户名+密码注册会被拒绝）。

5. **首登角色**：系统中无 `boss` 时，首个注册者自动成为老板；其余默认工人，由老板在员工管理分配角色。

6. **主数据归一**：零件ID 是唯一主键；供应商、材料名称需先归一（`迁凯=仟凯`、`6061=6061-T6/T651`）再入库。

---

## 8. 复刻清单（Checklist）

- [ ] 新建项目，安装依赖（§3.1）
- [ ] 激活云服务环境，回填 `publicConfig`
- [ ] 云端建 17 张表 + RLS + GRANT
- [ ] 认证（邮箱密码登录/注册/忘记密码）
- [ ] 主数据 CRUD（零件/供应商/客户/设备/员工）
- [ ] 订单 + 状态机（8 状态 + 留痕）
- [ ] 采购材料闭环（需求→比价→下单→入库→领料）
- [ ] 生产报工 + 设备打通（机台绑定 + 报表聚合）
- [ ] 外发管理 + 成本归集
- [ ] 包装发货 + 签字
- [ ] 税务开票 + 回款核销 + 开票提醒
- [ ] 老板看板 + 报表 + 导入导出
- [ ] `tsc --noEmit` + `build` 通过
- [ ] 发布上线，注册首账号
