# CNC 工厂管理系统 — 项目交接文档

> 版本：v4.0 | 更新日期：2026-11-24

> 最近更新：① 设备操作记录产量修改按**总数**（当班产量×一模出几个）口径，触发企业微信群通知并红字高亮修改数量；② 设备运行报表邮件支持配置趋势天数（默认30天），自动发送**延后一天**推送前一天数据；③ 设备标签二维码放大；④ 操作记录装夹时间改为小时单位（装夹×当班产量÷3600，保留2位）；⑤ 员工删除/多机并存等交互修复；⑥ 上线部署最终检查清单见 §7.4；⑦（v3.2）设备报表无记录日期补齐"员工汇总/料号工序统计/设备效率统计"工作表，有/无数据导出结构统一为5张；⑧ 上线清单 §7.4 A 项自动验证全量通过（2026-11-13）；⑨（v4.0）新增**闭环生产管理系统**：工艺路线、外发管理、包装发货、开票回款、成本归集，支持订单8状态流转（pending→producing→to_outsource→outsourced→to_pack→shipped→invoiced→paid）+ 异常状态（暂停/取消）+ 全链路留痕 + 企业微信通知。

---

## 一、项目概述

### 产品定位

CNC 加工中心车间管理系统，覆盖**员工打卡、排程调度、订单管理、生产统计、设备管理**全流程。以微信小程序为主要入口，同时支持 H5 端访问。

### 核心业务流程

```
员工扫码上机 → 系统自动打卡 → 填写生产信息(产量/装夹时间) → 下机下班
                ↓
         排程调度(经理) → 订单导入(文本格式) → 统计报表/日报周报 → 企业微信通知
```

---

## 二、技术架构

### 2.1 前端（Taro 小程序）

| 技术 | 版本 | 说明 |
|------|------|------|
| Taro | 4.1.9 | 跨端框架（微信/抖音小程序 + H5） |
| React | 18.x | UI 框架 |
| TypeScript | 5.4.x | 类型系统 |
| Tailwind CSS | 4.1.x | 原子化样式 |
| lucide-react-taro | 1.4.x | 图标库 |
| shadcn/ui (Taro) | 定制版 | 组件库 `@/components/ui/*` |

### 2.2 后端（NestJS）

| 技术 | 版本 | 说明 |
|------|------|------|
| NestJS | 10.4.x | 后端框架 |
| Supabase | 2.95.x | PostgreSQL 数据库 + 认证 |
| @nestjs/schedule | 6.1.x | Cron 定时任务 |
| xlsx | 0.18.x | Excel 导出 |

### 2.3 部署架构

```
[微信小程序/H5] → [Vite Proxy(:5000)] → [NestJS API(:3000)] → [Supabase PostgreSQL]
                                                ↓
                                         [企业微信 Webhook]
                                         [Cron 定时任务]
```

- 前端开发端口：5000（H5 热更新）
- 后端 API 端口：3000
- Vite 代理：`/api` → `http://localhost:3000/api`

---

## 三、前端页面结构

### 3.1 页面清单

| 页面路径 | TabBar | 功能 |
|----------|--------|------|
| `pages/index/index` | 打卡 | 首页：扫码上机、上下班打卡、上机列表 |
| `pages/schedule/index` | 排程 | 排程管理、生产信息填写 |
| `pages/orders/index` | 订单 | 订单列表、工序管理、生产记录、文本导入、导出 |
| `pages/profile/index` | 我的 | 个人信息、机台管理、统计报表入口 |
| `pages/login/index` | - | 登录页 |
| `pages/qrcode/index` | - | 二维码生成/下载 |
| `pages/machine-management/index` | - | 机台管理（40台 CNC） |
| `pages/process-management/index` | - | 工序管理（订单工序CRUD） |
| `pages/reports/index` | - | 报表入口页（支持班次筛选） |
| `pages/production-report/index` | - | 生产日报 |
| `pages/attendance-report/index` | - | 考勤报表 |
| `pages/material-report/index` | - | 物料报表（料号汇总） |
| `pages/equipment-report/index` | - | 设备报表 |
| `pages/warehouse/index` | 仓库 | 仓库管理（库存、出入库） |
| `pages/web-parts/index` | - | [网页端] 零件主数据管理 |
| `pages/web-suppliers/index` | - | [网页端] 供应商管理 |
| `pages/web-purchase/index` | - | [网页端] 采购管理 |
| `pages/web-warehouse/index` | - | [网页端] 仓库管理 |
| `pages/web-orders/index` | - | [网页端] 订单管理（含状态流转） |
| `pages/web-process-routes/index` | - | [网页端] 工艺路线管理 |
| `pages/web-outsource/index` | - | [网页端] 外发管理 |
| `pages/web-deliveries/index` | - | [网页端] 包装发货管理 |
| `pages/web-invoices/index` | - | [网页端] 开票回款管理 |
| `pages/web-part-costs/index` | - | [网页端] 成本归集 |

### 3.2 组件库

通用 UI 组件位于 `src/components/ui/`，包含 40+ 组件（Button、Input、Card、Dialog、Tabs、Toast 等）。**新增页面必须优先使用组件库**，禁止用 View/Text 手搓通用组件。

### 3.3 网络请求

- 封装：`src/network.ts`（`Network.request` / `Network.uploadFile` / `Network.downloadFile`）
- 自动拼接 `PROJECT_DOMAIN` 环境变量
- 禁止直接使用 `Taro.request`
- URL 必须使用 `/api/xxx` 相对路径，禁止硬编码域名

---

## 四、后端模块结构

### 4.1 API 路由清单

| 路由前缀 | Controller | 核心功能 |
|----------|------------|----------|
| `/api/auth` | auth | 登录认证 |
| `/api/attendance` | attendance | 上下班打卡、上机/下机、考勤报表 |
| `/api/schedules` | schedule | 排程 CRUD |
| `/api/orders` | order | 订单查询、**文本导入**、导出、概览 |
| `/api/machines` | machine | 机台管理、状态监控 |
| `/api/processes` | process | 工序管理 |
| `/api/production` | production | 生产记录 |
| `/api/reports` | reports | 生产/考勤/物料/设备报表 |
| `/api/statistics` | statistics | 统计汇总 |
| `/api/notification` | notification | 通知设置、企业微信推送 |
| `/api/qrcode` | qrcode | 二维码生成 |
| `/api/export` | export | Excel 导出 |
| `/api/parts` | parts | 零件主数据 CRUD |
| `/api/suppliers` | suppliers | 供应商管理 CRUD |
| `/api/purchase` | purchase | 采购订单管理、状态流转 |
| `/api/order-status` | order-status | 订单状态推进、暂停/恢复/取消、操作日志 |
| `/api/process-route` | process-route | 工艺路线定义、工序管理 |
| `/api/outsource` | outsource | 外发订单管理（支持并行） |
| `/api/delivery` | delivery | 包装发货管理 |
| `/api/invoice` | invoice | 开票回款管理 |
| `/api/part-costs` | part-cost | 零件成本归集 |

### 4.2 数据库表结构（Supabase PostgreSQL）

| 表名 | 说明 | 关键字段 |
|------|------|----------|
| `employees` | 员工信息 | id, name, employee_no, position, is_management |
| `cnc_machines` | CNC 机台 | id, name, machine_no, status |
| `attendance_records` | 考勤记录 | id, employee_id, date, clock_in, clock_out |
| `employee_machines` | 上机记录 | id, employee_id, machine_id, date, start_time, end_time, status |
| `schedules` | 排程 | id, order_id, machine_id, employee_id, date, process |
| `orders` | 订单 | id, order_no, customer, product, quantity, priority, deadline |
| `order_processes` | 订单工序 | id, order_id, process_name |
| `production_records` | 生产记录 | id, schedule_id, quantity, setup_time, created_at |
| `machine_production_info` | 机台生产信息 | id, machine_id, employee_id, date, quantity, setup_time |
| `notification_settings` | 通知配置 | id, webhook_url, daily_enabled, weekly_enabled |
| `parts` | 零件主数据 | id, part_id, part_name, material, process, cycle_time |
| `suppliers` | 供应商 | id, name, contact_name, contact_phone, address |
| `purchase_orders` | 采购订单 | id, order_no, supplier_id, material, quantity, unit_price, status |
| `status_logs` | 订单状态日志 | id, order_id, from_status, to_status, operator, remark |
| `process_routes` | 工艺路线 | id, part_id, process_name, sequence, is_required, estimated_time |
| `outsource_orders` | 外发订单 | id, order_id, supplier_id, process_name, quantity, unit_price, status |
| `deliveries` | 发货记录 | id, order_id, delivery_no, quantity, delivery_date, logistics_info |
| `invoices` | 开票记录 | id, order_id, invoice_no, amount, tax_rate, invoice_date, payment_status |
| `part_costs` | 零件成本 | id, part_id, material_cost, post_cost, outsource_cost, scrap_recover, labor_cost, operation_cost, transport_cost, total_cost, utilization |

### 4.3 Cron 定时任务

| 任务 | Cron 表达式 | 说明 |
|------|------------|------|
| 日报检查 | `* * * * *`（每分钟） | 根据配置时间触发生产日报推送（含启动补偿，防止漏打卡） |
| 自动上班打卡 | `0 8 * * *`（每天8:00） | 到点自动上班打卡 |
| 自动下班打卡 | `0 20 * * *`（每天20:00） | 到点自动下班打卡 |
| 数据清理 | `0 3 * * *`（每天3:00） | 清理 90 天前的历史数据 |
| 设备运行报表检查 | `* * * * *`（每分钟） | 根据通知设置的时间（默认18:00）触发，报表推送**前一天**数据（延后一天发） |
| 交期预警 | `0 9 * * *`（每天9:00） | 物料 5 天未到位、订单 3 天未完成 → 企业微信通知 |
| 启动补偿 | 服务启动时 | 补执行错过的定时任务，避免漏打卡/漏发通知 |

> 定时任务需要 `@nestjs/schedule` 且后端以 `coze dev` / `nest start` 常驻运行。

### 4.4 通知公式（重要）

| 统计项 | 公式 | 单位 |
|--------|------|------|
| 总产量 | Σ(当班产量 × 模穴数) | 件 |
| 总装夹时间 | Σ(装夹时间(秒) × 当班产量) ÷ 3600 | 小时 |
| 时间范围 | 使用北京时间（UTC+8），查询条件带 `+08:00` | - |

---

## 五、环境配置

### 5.1 环境变量

**前端** `.env.local`：
```
PROJECT_DOMAIN=<线上域名>
```

**后端** `server/.env`：
```
SUPABASE_URL=<Supabase 项目 URL>
SUPABASE_KEY=<Supabase anon key>
```

### 5.2 小程序配置

- `project.config.json`：微信小程序配置（appid、packOptions 排除 assets）
- `project.tt.json`：抖音小程序配置

### 5.3 跨端兼容要点

| 问题 | 解决方案 |
|------|----------|
| Text 换行白屏(H5) | 垂直 Text 添加 `block` 类 |
| Input 样式失效(H5) | View 包裹，样式放 View |
| Fixed+Flex 失效(H5) | 使用 `style={{ position:'fixed', display:'flex' }}` |
| 底部 TabBar 遮挡 | 固定元素 `bottom: 50+` |
| 原生组件不可用(H5) | `Taro.getEnv()` 检测 + H5 降级提示 |

---

## 六、订单文本导入

### 6.1 格式规范

每条订单一行，字段用逗号分隔（支持中英文逗号混用）：

```
订单号,客户名称,产品名称,料号,数量,优先级,截止日期
```

### 6.2 默认模板

```
订单号,客户名称,产品名称,料号,数量,优先级,截止日期
ORD-001,ABC公司,零件A,PN-001,100,高,2026-08-01
ORD-002,XYZ公司,零件B,PN-002,200,中,2026-08-15
ORD-003,DEF公司,零件C,PN-003,50,低,2026-08-20
```

### 6.3 字段说明

| 字段 | 必填 | 说明 |
|------|------|------|
| 订单号 | 是 | 唯一标识 |
| 客户名称 | 否 | 客户公司名 |
| 产品名称 | 否 | 产品名称 |
| 料号 | 否 | 如 PN-001 |
| 数量 | 否 | 默认1 |
| 优先级 | 否 | 高/中/低 或 1/2/3，默认3 |
| 截止日期 | 否 | 格式 YYYY-MM-DD |

### 6.4 合并规则

导入的订单如果与已有订单的**订单号 + 客户名称 + 产品名称**完全相同，数量会自动相加。

---

## 七、开发与部署

### 7.1 本地开发

```bash
# 安装依赖
pnpm install

# 启动开发环境（前端5000 + 后端3000，支持热更新）
cd /workspace/projects && coze dev

# 类型检查 + ESLint
pnpm validate

# 编译构建
pnpm build          # 全量
pnpm build:web      # H5
pnpm build:weapp    # 微信小程序
pnpm build:tt       # 抖音小程序
pnpm build:server   # 后端
```

### 7.2 热更新

- 修改代码后等待自动编译完成，无需重启
- 仅修改 `nest-cli.json`、`tsconfig.json`、`.env` 时需手动重启：`cd /workspace/projects && coze dev`

### 7.3 Git 提交规范

```
feat: 新增功能
fix: 修复bug
style: 样式调整
refactor: 重构
chore: 构建/配置
```

### 7.4 上线部署最终检查清单

**A. 自动验证项（可在沙箱/CI 执行）**

| # | 检查项 | 方法 |
|---|--------|------|
| 1 | 页面无控制台报错 | 前端 `pnpm validate`，浏览器/dev.log 无 error |
| 2 | 接口无 404 | 前端调用 URL 与后端路由逐条比对，全部命中 |
| 3 | 页面存在与路由跳转 | `app.config` pages 均有对应 `.tsx`，无缺失 |
| 4 | 全局异常捕获/崩溃兜底 | `Taro.onError` 全局捕获、页面缺失回落首页、断网监听、`crash-alert/crash-logs/track` 上报 |
| 5 | 代码包大小与冗余资源 | `src/assets` 仅保留 TabBar 图标；`pnpm build:weapp` 主包远低于限制 |
| 6 | 后端可用性与定时任务 | `nest build` 通过；`ScheduleModule.forRoot()` 已注册，含启动补偿 |
| 7 | 多端构建 | `pnpm build:weapp` / `build:tt` / `build:web` 全部 `✓ built` 0 错误 |
| 8 | 文案敏感词 | 扫描无赌博/博彩/充值/贷款/色情等违规词 |
| 9 | 核心链路 | 企业微信通知、Excel 导入、二维码下载、设备报表邮件、自动上下班 |

> **✅ 2026-11-13 全量通过**：A 项 9 条自动验证本轮全部复核通过——26 页面全部注册；前端 45 个 `/api` URL 与后端路由逐条比对无 404；`pnpm validate`(lint+tsc)、`build server/tt/weapp/web` 全部 exit 0；全局异常捕获与崩溃/埋点上报、断网兜底就绪；cron 含 8/20 点自动上下班、日报、交期预警、设备报表延后一天发及启动补偿；后端 health/settings/交付提醒/二维码/工作流 smoke 均 200；敏感词扫描无违规；`src/assets` 仅 84K（TabBar 图标+logo）。B 项平台侧与真机人工项需上线时执行。

**B. 平台侧 + 真机人工确认项**

- [ ] 确认 `PROJECT_DOMAIN` 环境变量正确
- [ ] 微信公众平台配置合法域名（request/uploadFile/downloadFile + TOS 对象存储业务域名）
- [ ] `project.config.json` appid 替换为正式 appid（当前为游客模式 touristappid）
- [ ] 小程序后台配置《用户隐私保护指引》并绑定代码中的协议/授权弹窗（getUserProfile）
- [ ] 执行 `pnpm build:weapp` 生成包上传提审
- [ ] 后端部署并确认 Cron 定时任务运行（`0 8` / `0 20` 自动上下班、`0 9` 交期预警、设备报表延后一天发）
- [ ] 测试企业微信 Webhook 通知（产量修改带红字高亮数量）
- [ ] 真机走查：分享、扫码上机、Excel 从聊天记录上传、二维码下载
- [ ] 线上监控埋点接入外部接收端（报错/性能/用户行为）

**C. 服务管理**

```bash
cd /workspace/projects && coze dev   # 前端5000 + 后端3000，支持热更新

# 修改 nest-cli.json / tsconfig.json / .env 后需重启：
cd /workspace/projects && coze dev

# 校验与构建（发布前必跑）
pnpm validate
pnpm build               # 全量（web + weapp + tt + server）
```

---

## 八、关键业务规则

### 8.1 上机规则

- 一个员工可同时操作多台机器
- 一台机器同时只能有一个操作员
- 上机时自动触发上班打卡（如当天未打卡）
- 夜班时间：20:00 ~ 次日08:00

### 8.2 白班人数统计

- 白班员工数 = 当天上机的员工数 - 管理人员（`is_management = true` 的员工不计入）

### 8.3 企业微信通知

- 配置路径：通知设置 → Webhook URL
- 支持日报（每天8:00）、周报（每周五20:00）自动推送
- URL 前缀异常时自动清理

---

## 九、文件目录结构

```
/workspace/projects/
├── src/                          # 前端（Taro）
│   ├── pages/                    # 页面
│   │   ├── index/               # 打卡首页
│   │   ├── login/               # 登录
│   │   ├── schedule/            # 排程
│   │   ├── orders/              # 订单（含工序管理、生产记录）
│   │   ├── profile/             # 我的
│   │   ├── qrcode/              # 二维码
│   │   ├── machine-management/  # 机台管理
│   │   ├── process-management/  # 工序管理
│   │   ├── reports/             # 统计报表（支持班次筛选）
│   │   ├── production-report/   # 生产日报
│   │   ├── attendance-report/   # 考勤报表
│   │   ├── material-report/     # 物料报表
│   │   └── equipment-report/    # 设备报表
│   ├── components/
│   │   ├── ui/                  # 通用组件库（40+ 组件）
│   │   └── orders/              # 订单专用组件（卡片、抽屉、表单等）
│   ├── network.ts               # 网络请求封装
│   └── app.config.ts            # 应用配置
├── server/                       # 后端（NestJS）
│   └── src/
│       ├── attendance/          # 考勤/上机
│       ├── auth/                # 认证
│       ├── notification/        # 通知/日报/周报
│       ├── order/               # 订单/导入
│       ├── schedule/            # 排程
│       ├── reports/             # 报表
│       ├── machine/             # 机台
│       └── ...                  # 其他模块
├── project.config.json          # 微信小程序配置
├── project.tt.json              # 抖音小程序配置
└── .env.local                   # 前端环境变量
```

---

## 十、已知限制与注意事项

1. **小程序 AppID**：当前为游客模式（touristappid），正式上线需替换
2. **文件上传**：小程序端使用 `chooseMessageFile`，H5 端使用 input[type=file]
3. **图片资源**：除 TabBar 图标外，所有图片/视频必须上传 TOS 对象存储
4. **TabBar 图标**：必须使用本地 PNG（`src/assets/tabbar/`），小程序不支持 base64/SVG
5. **样式限制**：禁止使用 `w-[340px]` 等 Tailwind 任意值，禁止硬编码 px
6. **北京时间**：所有时间范围查询必须使用 `+08:00` 时区标识
7. **组件优先**：通用 UI 必须优先使用 `@/components/ui/*`

---

## 十一、联系人与资源

| 角色 | 说明 |
|------|------|
| 开发 | 详见 Git 提交记录 |
| Supabase 控制台 | 管理 PostgreSQL 数据库、认证 |
| 微信公众平台 | 管理小程序版本、合法域名 |
| 企业微信 | 管理 Webhook 机器人 |

---

*文档生成时间：2026-08-07*

---

## 十二、闭环生产管理系统（v4.0 新增）

### 12.1 系统概述

基于现有数据整合，设计完整的闭环流程：**采购 → 订单 → 生产 → 外发 → 包装 → 税务**

### 12.2 订单状态机

```
pending（待生产）
  ↓
producing（生产中）
  ↓
to_outsource（待外发）
  ↓
outsourced（已外发）
  ↓
to_pack（待包装）
  ↓
shipped（已发货）
  ↓
invoiced（已开票）
  ↓
paid（已回款）

异常状态：paused（暂停）、cancelled（已取消）
```

### 12.3 核心功能

| 模块 | 功能 | 关键特性 |
|------|------|----------|
| 工艺路线 | 定义零件加工工序 | 支持可选工序、多厂协同 |
| 外发管理 | 管理外发订单 | 支持并行外发、指定负责人 |
| 包装发货 | 管理发货流程 | 物流信息记录 |
| 开票回款 | 管理发票和回款 | 税率计算、回款跟踪 |
| 成本归集 | 按零件维度归集成本 | 材料/后处理/外发/废渣回收/人工/运营/运输 |
| 状态管理 | 订单状态流转 | 全链路留痕、企业微信通知 |

### 12.4 通知机制

- 订单状态变更时自动发送企业微信通知
- 通知相关人员（负责人、操作员）
- 支持群发通知

### 12.5 数据留痕

- `status_logs` 表记录所有订单状态变更
- 记录操作人、操作时间、备注
- 支持追溯任意时间点的状态历史


## v4.1 订单与闭环流程合并（2026-11-26）

### 打通点
- `src/pages/web-orders/index.tsx`：STATUS_MAP 补全新状态机（producing / to_outsource / outsourced / to_pack / shipped / invoiced / paid / paused / qc / overdue）；订单详情 Sheet 内嵌「生产闭环管理」区块 `src/web/order-flow-panel.tsx`
- `src/web/order-flow-panel.tsx`：8 步进度条 + 状态推进/暂停/取消（复用 OrderStatusManager，全链路写 status_logs）+ 外发/包装发货/开票回款/成本归集四块明细，每块带「去登记」跳转
- 后端 `outsource / delivery / invoice` 的 findAll 支持 `order_id` 过滤；真实路由为 `/api/outsource-orders`、`/api/deliveries`、`/api/invoices`、`/api/part-costs/:partId`
- `server/src/order-status/order-status.service.ts`：advance 前做旧状态映射（review/scheduled→pending，in_progress/qc/overdue→producing，completed→shipped），历史订单也能推进
- `server/src/outsource/outsource.service.ts`：create 前自动为不存在的 part_id 建档（parts 外键），避免 500
- `src/pages/web-dashboard/index.tsx`：状态文案补新状态，「生产中」筛选改 producing

### 数据
- 历史状态归一化 SQL（review/scheduled→pending、in_progress/qc/overdue→producing、completed→shipped），当前库内订单已统一
- 示例订单：PO-DEMO-2601(to_outsource)、PO-DEMO-2602(producing)、PO-DEMO-2603(to_pack)，并带有外发单/发货单/开票记录/状态日志


## v4.2 订单明细一次导入 + 下游单据一键生成（2026-11-27）

- 导入入口：订单管理 → 导入 → 「零件明细表」tab（`/api/order-items/parse` 预览 + `/api/order-items/import` 落库）
- 导入行为：按 PO 号 + 料号拆单（order_no = PO-料号），写 order_items（图纸号/材料/后处理/粗糙度/数量/单价/总价/交期/内嵌图片缩略图），并回写 orders.total_amount
- 新增：导入时同步 upsert `parts` 零件档案（part_id = 料号），外发/成本归集可直接按零件号关联，不再因外键报错
- 新增：`src/web/order-flow-panel.tsx` 支持「一键生成外发单 / 发货单 / 开票单」，按订单数据自动填充，避免重复录入
- 重复导入同一 PO 会按 order_id + item_no upsert 更新，不会重复建单


## v4.3 采购明细台账导入（2026-11-27）

- 数据：`purchase_lines` 新增 `part_no / unit_price / tax_rate / remark`
- 后端：`POST /api/purchase/import`（body `{ groups: [{po_no, supplier_name, order_date, lines[]}] }`），按采购单号分组；供应商按名称匹配、缺失自动建 `suppliers`；同单同零件+尺寸重复行自动跳过
- 前端 `src/pages/web-purchase/index.tsx`：
  - 导入支持供应商「采购明细台账」原表（自动跳过标题行、定位表头行、Excel 日期序列号转换、单价为空时用 数量×单价/原金额兜底）
  - 模板下载改为台账模板（原料厂商/采购单号/零件号/材料种类/材料尺寸/数量/单价/金额/税率/交期）
  - 详情表列改为 零件号/材料/尺寸/颜色/数量/单价/金额/税率/入库；打开详情时单独拉取 `GET /api/purchase/:id` 拿明细
  - 列表补齐 `supplier_name`（联查 suppliers.name）
- 修复：`NotificationService` 90 天清理任务列名错误（`schedules.start_time`、`production_records.record_time`）


## v4.4 采购页 UI 改为网页版（PC）语义（2026-11-27）

- `src/pages/web-purchase/index.tsx` 整体重写：页头（标题 + 刷新/导入/新建）→ 4 张概览卡（采购单 / 明细 / 待入库 / 金额）→ 状态筛选 + 搜索工具条 → 标准数据表（Table 组件，列：采购单号 / 供应商 / 下单日期 / 明细 / 金额 / 状态 / 操作）
- 新建采购单：Dialog（max-w-4xl）+ Label/Input/Textarea/Select（供应商下拉来自 `/api/suppliers`）+ 明细行增删（零件号 / 材料种类 / 材料尺寸 / 数量 / 单价 / 税率）
- 导入 Excel：Dialog + 虚线拖拽区（点击选择文件）+ 导入说明 + 下载台账模板
- 采购单详情：Dialog（max-w-5xl）+ 表头信息 + 明细表（零件号 / 材料 / 尺寸 / 数量 / 单价 / 金额 / 税率 / 入库）
- 后端 `purchase.service.findAll` 联查 `purchase_lines`，列表直接显示明细数与金额汇总
- 全部改用 `@/components/ui`（Button/Dialog/Input/Label/Textarea/Select/Badge/Table），去掉手搓按钮与移动端 fixed 弹层


## v4.5 各管理页面补齐编辑/删除能力（2026-11-28）

- 后端新增：`POST /api/purchase/lines`、`PUT /api/purchase/lines/:id`、`DELETE /api/purchase/lines/:id`（注意路由需在 `:id` 之前声明）
- 后端修复：`auth.batchUpdateEmployees` allowed 增加 `name / phone`，select 去掉不存在的 `department` 列
- 采购管理：列表行「编辑 / 删除」；编辑弹窗复用新建弹窗（PUT `/api/purchase/:id`）；详情明细行「编辑 / 删除」+ 底部「新增明细 / 删除采购单」
- 仓库管理：库存记录（来自采购明细）支持「编辑数量/单价/税率/备注」与「删除」，改完自动重算汇总
- 成本归集：列表行新增「删除」
- 员工管理：行内新增「编辑（姓名/岗位/手机号）」「删除」
- 说明：看板 / 全流程 / 报表为只读视图，不提供编辑


## v4.6 订单删除级联清理 + 零件/供应商删除保护（2026-11-28）

- 后端 `order.service.deleteOrder`：删除前调用 `purgeOrderRelations(orderId)`，按 `order_id` 清理 16 张关联表（outsource_orders / deliveries / invoices / status_logs / order_status_logs / order_status_log / order_items / shipments / production_records / order_processes / order_operation_logs / order_alert_records / material_tracking_codes / machine_production_info / schedules / employee_machines）
- `bulkDeleteOrders` 去掉旧的局部清理列表，统一走 `deleteOrder`（批量删除同样级联）
- 删除失败时错误信息带上未清理的表与原因，前端可直接展示
- `parts.service.delete`：被 `outsource_orders` / `part_costs` 引用时返回 400 + 中文提示
- `suppliers.service.delete`：被 `purchase_orders` / `outsource_orders` 引用时返回 400 + 中文提示
- 前端 web-parts / web-suppliers 删除处理读取后端 msg 并弹窗提示，不再统一显示"删除失败"

## v4.7 全量数据导出 Excel（2026-11-29）

- 后端新增 `server/src/export/export-data.service.ts`：`ENTITY_CONFIG` 泛型导出配置（table / select 联查 / orderBy / columns / flatten）
  - 覆盖 15 类数据：orders、order-items、purchase、purchase-lines、outsource、deliveries、invoices、part-costs、parts、suppliers、customers、employees、schedules、production-records、status-logs
  - `fetchAll` 按 1000 行分页拉全量；`buildWorkbook` 用 `XLSX.utils.aoa_to_sheet` 生成 buffer，含中文表头与列宽
- `export.controller.ts` 追加 `GET /api/export/data`（返回可用实体列表）、`GET /api/export/data/:entity`（返回 xlsx，Content-Disposition 附件下载）
- `export.module.ts` 注册 `ExportDataService`（保持原有 attendance/machines/orders/daily-report 导出不变）
- 前端 `src/web/layout.tsx` 侧边栏底部新增导出区：
  - 主按钮「导出{当前模块}」按 `activePath` 映射实体（订单/排程/客户/员工/仓库/外发/发货/开票/成本/零件/供应商/采购）
  - `EXTRA_EXPORT_MAP` 提供附加导出：订单页→订单明细、采购页→采购明细、仓库页→供应商、报表页→报工记录/状态留痕
  - H5 端通过 `<a download>` 触发下载，非 H5 端复制接口链接提示
- 已部署至 47.94.176.144，`/api/export/data/<entity>` 全部返回 200 且 xlsx 内容校验通过

## v4.8 开票回款表格导入（重复零件号自动替换）（2026-11-29）

- 后端 `invoice.service.ts` 新增 `importOrders(groups)`：
  - 按订单号分组；**同一订单下重复零件号以最后一行为准（自动替换，不重复插入）**
  - 订单不存在自动建档（customer_name 兜底「待补充客户」，金额取「订单总净额」，无则取零件总价合计），已存在则补全日期/金额并按状态等级单向推进（pending→producing→…→paid 不回退）
  - 零件明细按 `(order_id, item_no)` upsert：已存在即替换更新；同时同步 `parts` 零件档案
  - 开票记录按 `order_id` 覆盖金额与开票日期；已有 paid 记录不回退为 unpaid
  - 返回统计：orders_created/updated、items_created/replaced/deduped、invoices_created/updated、failed
- `invoice.controller.ts` 新增 `POST /api/invoices/import`（声明在 `:id` 路由前）
- `invoice.service.create/update` 支持前端直接传 `order_no`，后端解析为 `order_id`（订单不存在返回 400 中文提示）
- 前端 `src/pages/web-invoices/index.tsx` 重写为 PC 网页版：
  - 页头（刷新 / 导入表格 / 新增开票）+ 4 张概览卡（开票单数、开票总额、已回款、待回款）
  - 状态筛选（全部/未收款/已收款）+ 搜索框 + Table（发票号、订单号、开票金额、开票日期、回款日期、状态、操作）
  - 操作：标记回款 / 撤销回款 / 编辑 / 删除
  - 导入 Dialog：说明 + 拖拽区 + 模板下载；`parseInvoiceSheet` 自动跳过标题行、定位表头、Excel 日期序列号转换、金额兜底、订单内零件号去重
- 已实测：首次导入 2 单（1 单 1 零件、1 单 9 零件）→ 新建 2 单/10 明细/2 开票；再次导入 → 0 新增、10 替换、订单与开票均更新，无重复行
- 已部署至 47.94.176.144 并线上验证 `/api/invoices/import`

## v4.9 开票回款筛选与列排序（2026-11-29）

- 前端 `web-invoices` 增加筛选与排序（纯前端 useMemo，数据量百级无压力）：
  - 订单号筛选（模糊匹配）、时间区间筛选（可选「按开票日期」/「按回款日期」+ 开始/结束 YYYY-MM-DD）、状态筛选、关键字搜索（发票号/订单号/备注）
  - 一键重置筛选（恢复默认：按开票日期降序）
  - 表头点击排序：发票号、订单号、开票金额、开票日期、回款日期、状态；点击循环 升序 → 降序 → 不排序，图标提示当前排序方向
  - 工具条显示「共 N / 总数 条」与当前排序标签

## v5.0 业务规则：有开票日期即视为已确认回款（2026-11-29）

- 后端 `invoice.service.ensureOrderInvoiced(orderId, invoiceDate)`：
  - 订单状态早于「已开票」的，自动推进为 `invoiced`，并写入 `status_logs` 留痕（operator=系统）
  - 订单 `invoice_date` 为空时，用开票日期回填，保证「有开票日期 = 已开票」一致
  - 订单没有开票记录时自动补建（金额取订单 total_amount，状态 unpaid）
- `POST /api/invoices/sync`：全量对齐所有带开票日期的订单（幂等，返回 scanned/status_updated/invoices_created）
- `POST /api/invoices`、`PUT /api/invoices/:id` 写入后自动联动订单状态
- `POST /api/invoices/:id/status`：
  - 标记已回款 → 订单推进到 `paid`；撤销回款 → 订单回到 `invoiced`（均写 status_logs）
  - 支持传入 `paid_date` 指定回款日期
- 前端开票回款页：
  - 状态语义调整为「已开票·待回款」/「已回款」，筛选项为 全部 / 待回款 / 已回款
  - 进入页面先调用 `/api/invoices/sync` 做一次对齐（有变更时 Toast 提示），再加载列表
  - 页头说明明确规则：订单填写开票日期即视为已确认回款

## v6.1 上线前最终检查与修复（2026-12-01）

### 一、上线检查结论（逐项）

| 检查项 | 结论 |
| --- | --- |
| 页面注册/跳转 | app.config 注册的页面全部存在，src 下页面目录无遗漏注册；H5 与小程序入口（`isPcWeb` / `isMiniProgram`）分流正确 |
| 控制台报错 | 全站 API 调用点扫描（162 处）逐一请求，已修复唯一真实缺陷（见下），无 500/404 残留 |
| 接口 404/500 | 补齐 `web-costing` 页数据源、`@Get(':id')` 兜底 404（不再 500） |
| 包体积 | 小程序主包 2.4MB → 1.2MB（微信/抖音一致），低于 2MB 上限（详见下） |
| 空数据/断网 | 各列表页均有空态与加载态；`app.tsx` 监听 `onNetworkStatusChange` 给出断网提示 |
| 隐私合规 | `src/utils/privacy.ts` 的 `ensurePrivacyAuthorized` 已接入 `chooseMedia/chooseImage`、`scanCode`、`saveImageToPhotosAlbum`；小程序后台仍需勾选对应隐私声明 |
| 分享 | 打卡首页、排程、订单、我的 4 个主页面已配置 `useShareAppMessage` |
| 全局异常 | `Taro.onError / onUnhandledRejection / onPageNotFound` + `reportCrash` → `/api/notification/crash-alert`，可用 `GET /api/notification/crash-logs` 查询 |
| 线上监控 | 埋点批量上报 `/api/notification/track`（性能/行为/页面访问，`sanitizePayload` 脱敏） |
| 后端服务 | pm2 `cnc-erp-api` online；`/api/health`、`/api/purchase`、`/api/invoices/sync` 全部 200 |
| 定时任务 | 通知服务 7 个 `@Cron`（每分钟/8:00/20:00/3:00/9:00…）含启动补偿；服务器 cron：`auto-update.sh` 每 5 分钟、`backup.sh` 每日 3 点 |
| 冗余资产 | 服务器 `/tmp` 上传包与 `pm2` 备份由部署脚本与 auto-update 自动收敛（仅保留最近 3 个备份） |

### 二、小程序包体积与页面裁剪

- `src/app.config.ts` 新增 `isMiniProgram`：微信/抖音构建自动剔除 `pages/web-*`（PC 后台 21 页）不再打进小程序包
- 效果：`dist` / `dist-tt` 从 2.4MB → **1.2MB**，`vendors.js` 500KB → 60KB（xlsx 仅 PC 后台使用，已随页面一起移出）
- H5 预览与正式 PC 端（`H5_PC_ENTRY=1`）页面清单不变

### 三、采购核算页重构（消除废弃接口）

- 旧实现依赖已下线的 `/api/purchase/po-list`、`/api/purchase/costing`、`/api/purchase/items*`、`/api/purchase/parse`，命中 `@Get(':id')` 抛 500
- `src/pages/web-costing/index.tsx` 整页重写为跨模块成本归集（只调用现存接口）：
  - 采购成本 `GET /api/purchase`（`purchase_lines.amount`，按 `part_no` 归集）
  - 外发成本 `GET /api/outsource-orders`（按 `orders.order_no` 或 `part_id` 匹配 `total_price`）
  - 零件成本 `GET /api/part-costs`（`parts.part_id` 匹配 `total_cost`）
  - 开票收入 `GET /api/invoices`（按订单号汇总 `invoice_amount`）
  - 毛利 = 收入 −（采购 + 外发 + 零件），毛利率 = 毛利/收入（无收入显示「未开票」）
- `server/src/purchase/purchase.service.ts`：列表补 `part_no`；`findOne` 对非数字 id 抛 `NotFoundException`（`/api/purchase/po-list` 由 500 → 404）

### 四、部署链路修复（cron PATH 假部署）

- 现象：对象存储发布后前端已更新（`app.378dbdcd.js`），但后端仍是旧代码（`/api/purchase/po-list` 仍 500、列表缺 `part_no`）
- 根因：cron 环境 `PATH=/usr/bin:/bin`，`pm2` 不在 PATH → `deploy.sh` 第 10 步 `pm2 delete/start` 静默失败（`|| true`），静态文件已拷贝但后端进程未重启
- 修复 `deploy/deploy.sh`：
  - 顶部补齐常见 PATH（`/usr/local/bin`、`nvm/*/bin`、pnpm 目录等）
  - 第 10 步先 `command -v pm2` 校验，缺失时显式报错退出，避免再次出现「前端新、后端旧」的假部署

## v6.2 小程序 Intl 缺失导致页面白屏（2026-12-02）

### 现象
微信开发者工具 / 真机报 `[页面渲染异常] ReferenceError: Intl is not defined`，
栈顶为 `todayBeijingDate`，页面白屏。

### 根因
- 微信小程序 JS 引擎（iOS JSCore、部分 Android）**不提供 `Intl`**；
- `src/utils/date.ts` 用 `new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })` 取北京时间日期；
- 另有 27 处 `toLocaleString / toLocaleDateString / toLocaleTimeString('zh-CN', {...})` 依赖同一套能力。

### 修复
1. 新增 `src/utils/intl-shim.ts`：
   - 仅在 `Intl` 缺失时注入最小 `Intl.DateTimeFormat` / `Intl.NumberFormat`；
   - 同时补齐 `Date.prototype.toLocaleString/toLocaleDateString/toLocaleTimeString` 与 `Number.prototype.toLocaleString`；
   - 支持本项目实际用到的选项：`timeZone('Asia/Shanghai')`、`year/month/day/weekday/hour/minute/second` 的 `numeric|2-digit|long|short`、`minimumFractionDigits/maximumFractionDigits`；
   - H5/Node 有原生 `Intl`，直接跳过，行为不变。
2. `src/app.tsx` 首行 `import '@/utils/intl-shim'`，保证早于任何页面模块执行；
3. `src/utils/date.ts` 的 `formatBeijingDate` 改为固定 `+8h` 偏移取 UTC 字段，**彻底不依赖 Intl**（同时也在文件内 import shim 双保险）；
4. `vitest.config.ts` 增加 `@ -> src` 别名；新增 `tests/intl-shim.test.ts`：删除 `globalThis.Intl` 后验证日期/金额格式化与北京日期换算（4 个用例），`pnpm test:front` 全绿（27 passed）。

### 验证产物
- `dist/common.js` 中已无 `new Intl` 业务调用（仅 shim 内的能力探测），`date.ts` 新实现（`getUTCDate` + `padStart`）已打进包；
- `pnpm build:weapp` → `dist` 1.2MB、`pnpm build:tt` → `dist-tt` 1.2MB、`pnpm build:web` → `dist-web` 2.0MB 均成功；`pnpm validate` 通过。

### 经验
小程序端禁止直接依赖 `Intl`（含 `toLocaleString` 带 options、`Intl.Collator`、`DateTimeFormat`）。
`localeCompare` 可继续用（引擎自带，忽略 locale 参数）；日期建议用 `src/utils/date.ts`，金额用千分位手写函数。

---

## v6.3 网页端「采购管理」操作列重叠修复（2026-12-05）

### 现象
PC 网页端 `/pages/web-purchase` 采购单列表：状态列与操作列文字重叠，「查看明细」压到状态徽标上。

### 根因
`@/components/ui/table` 的 `TableCell` 一旦带 `w-*` 类就变成 `flex-none basis-auto`（固定宽、不收缩），
而操作列 `w-52`（208px，扣掉 `p-4` 仅剩 176px）里塞了「查看明细 + 标记到货/入库 + 编辑 + 删除」最多 4 个按钮
（实测约 296px），`justify-end` 对齐下溢出的部分向左压到状态列，视觉上就「重叠」了。

### 修复
1. `src/pages/web-purchase/index.tsx` 主表：
   - 采购单号 `w-56 → w-48`，操作列 `w-52 → w-64`，按钮 `px-2`、`gap-1` 收紧；
   - 「编辑 / 删除」收进 `DropdownMenu`（Ellipsis 图标触发），行内只保留「查看明细 + 状态推进」两个主操作，最宽 188px < 224px。
2. `src/pages/web-invoices/index.tsx` 操作列 `w-48 → w-56`（同类隐患，3 个按钮 ≈174px 略超 160px）。

### 约定（避免再次踩坑）
表格里带 `w-*` 的单元格不收缩，**列内内容宽度必须 ≤ 列宽 − 32px（p-4 左右内边距）**；
操作超过 2 个时一律收纳进 `DropdownMenu`，不要在行内平铺。

---

## v6.4 网页端「外发管理 / 工艺路线」批量导入 + 外发只显示表处需求（2026-12-05）

### 需求
1. 外发管理、工艺路线都要支持批量导入。
2. 外发管理只在外发需求（表处等）存在时才显示记录。

### 数据事实（改造依据）
- `order_items.surface_treatment` 就是「表处要求」（现有数据如 `Clear Anodize`），是外发需求的唯一来源；
- `outsource_orders` 里有若干 `order_id/part_id` 都为空的脏记录，之前会直接铺在列表里，看起来"没有需求也在显示外发"。

### 后端（server/src）
- `outsource.service.ts`
  - 统一 `num()` 数值兜底（NaN/Infinity → 0），修掉 `unit_price` 写 NaN 的问题；
  - 新增 `resolveOrderId / resolvePartId / resolveSupplierId / resolveProcessRouteId`，`create/update/batch` 支持传「订单号 / 零件号 / 供应商名 / 工序名」，自动解析成外键 id；零件不存在自动建档；供应商 id 传错会校验存在性（避免 FK 500）；`order_no` 传了但查不到 → `400 订单号不存在：xxx`；
  - `findAll` 附带每行 `surface_treatment`（按 order_id + part_id 匹配订单明细）；
  - 新增 `GET /api/outsource-orders/pending`：订单明细里 `surface_treatment` 非空、且尚未建外发单的待办清单；
  - 新增 `POST /api/outsource-orders/batch`：按「零件 + 工序（+ 订单）」去重，存在则更新，返回 `{created, updated, skipped, errors}`。
- `process-route.service.ts`
  - `process_type` 支持 `内部/外发/外协/表处/表面处理/热处理` 别名；`is_required` 支持 `是/否`；
  - 新增 `POST /api/process-routes/batch`：按「零件 + 工序名称」覆盖写入，返回统计。

### 前端（src）
- 新增通用组件 `src/web/bulk-import-dialog.tsx`：支持「上传 Excel/CSV」+「直接粘贴」，自动识别表头（带别名）、校验必填列、预览前 8 行、可下载模板、逐行提交。
- `src/pages/web-outsource/index.tsx` 重写：Header + 4 张统计卡 + 搜索 + 「显示全部外发单」开关 + 表格。
  - 行 = 待外发任务（来自 pending）+ 外发单（默认只保留 `surface_treatment` 非空的）；
  - 列：订单号 / 零件号 / 表处要求 / 数量 / 供应商 / 单价 / 金额 / 状态 / 操作（`w-56`，主操作 + ⋯ 菜单），沿用 v6.3 的列宽约束避免重叠；
  - 支持建单、状态推进（待发送→已发送→已返回→已质检）、编辑、删除、批量导入。
- `src/pages/web-process-routes/index.tsx` 重写：统计卡 + 搜索 + 类型筛选（全部/内部/外发）+ 表格 + 新增/编辑弹窗 + 批量导入；外发工序用紫色 Badge 标出。

### 验证
- `pnpm validate` 通过；`H5_PC_ENTRY=1 pnpm build:web`、`pnpm build:server` 通过；
- curl 实测：`GET /pending` 200、`POST /batch`（外发/工艺路线）200、`POST /outsource-orders` 200、错误订单号返回 400、`POST /:id/status` 200；测试数据已清理；
- 已通过对象存储通道发布（版本 `outsource-import-12052329`）。

---

## v6.5 网页端「开票回款」信息密度增强（2026-12-05）

### 需求
> 网页端开票回款展示的信息密度太少，没有零件号，没有接取时间等。

### 数据补充
- `GET /api/invoices` 的 `orders` 关联从 `(id, order_no)` 扩到
  `customer_name / product_name / part_number / quantity / completed_quantity / total_amount / order_date / delivery_date / arrival_date / ship_date / invoice_date / status`。
- 新增 `GET /api/order-items/billing-summary?order_ids=1,2,3`（`OrderItemsService.getBillingSummaryByOrders`）：
  按订单聚合零件号列表、明细条数、数量合计、金额合计、最早接单日期、最晚交货日期，并返回完整零件明细（零件号/材质/表处/数量/单价/金额/接单日期/交期/跟进状态/进度）。

### 页面改造（src/pages/web-invoices/index.tsx）
- 主表 8 列、双行信息：
  1. 发票号（+备注）
  2. 订单号 / 客户
  3. 零件号（前 3 个 Badge + `+N`）/ 明细条数 + 数量合计
  4. 开票金额 / 订单金额
  5. 接单 / 交期（+到料、出货，有值时显示）
  6. 开票 / 回款（已回款时显示账期天数）
  7. 状态（未回款显示账龄天数）
  8. 操作（标记回款 + ⋯ 菜单：编辑 / 查看零件明细 / 删除）
- 行首 Chevron 可展开**零件明细子表**（零件号、材质/表处、数量、单价、金额、接单日期、交货日期、跟进状态+进度）。
- 搜索支持客户名与零件号；概览卡补充「覆盖零件号数」「账龄超 30 天笔数」。

### 验证
- `pnpm validate` 通过；`H5_PC_ENTRY=1 pnpm build:web`、`pnpm build:server` 通过；
- curl：`/api/order-items/billing-summary?order_ids=481` 返回 21 项、`part_nos` 起始 `934990…`、`order_date=2026-10-13`，`/api/invoices` 的 orders 已含客户/日期/金额；
- 已发布（版本 `invoice-detail-12052348`）。

---

## v6.6 网页端「零件管理」批量新增 / 批量删除（2026-12-05）

### 需求
> 网页上 web-parts/index 零件管理需要进行批量增加删除管理。

### 后端（server/src/parts）
- `batchImport` 重写为**按 `part_id` 去重的 upsert**：已存在则只更新非空字段（不会清空原值），不存在则插入；空 `part_id` 跳过；`weight_g` 做数字兜底；返回 `{total, created, updated, skipped, errors[]}`。
- 删除保护扩充：除原有的 `part_costs` / `outsource_orders` 外，再校验 `process_routes` 与 `order_items`，提示信息按「订单明细 / 工艺路线 / 外发记录 / 成本记录」分项列出。
- 新增 `POST /api/parts/batch-delete`（body `{ ids: number[] }`）：逐条复用 `delete()` 的引用校验，返回 `{total, deleted, failed, errors[]}`，部分失败不影响其余删除。

### 前端（src/pages/web-parts/index.tsx）
- 列表从原生 `<table>` 换成 `@/components/ui/table` + `Checkbox`：首列勾选、表头全选（作用于当前筛选结果）、选中行浅色高亮。
- 顶部按钮组：`批量删除（N）`（有选中时出现）、`批量新增`（Excel/粘贴导入）、`新增零件`。
- 勾选后出现操作条：显示「已选择 N 个零件」，提供取消选择 / 批量删除。
- 批量删除弹窗说明「已被引用的零件会自动跳过并提示」，执行后 modal 展示失败明细（最多 5 条）。
- 统计卡由 3 个扩为 4 个（零件总数 / 搜索结果 / 材料种类 / 已勾选）。
- 列表列：勾选、零件ID、料号、名称（+图号小字）、材料、颜色、毛坯尺寸、成品尺寸、重量、操作（编辑/删除图标按钮）。
- 批量新增列：零件ID（必填）、料号、图纸号、零件名称、材料、颜色、毛坯尺寸、成品尺寸、重量(g)、备注，支持下载模板。

### 验证
- `pnpm validate` 通过；`pnpm build:web`、`pnpm build:server` 通过。
- curl：`/api/parts/batch-import` 三条（2 新增 + 1 缺 ID 跳过）返回 `{created:2, skipped:1, errors:[第 3 行缺少零件ID]}`；重复导入返回 `{updated:1}`；`/api/parts/batch-delete` 正常删除。
- 已发布（版本 `parts-batch-12062003`）。

> 注意：测试过程中误删的两个零件（`4B59B76`、`1002791`）已用 batch-import 复原（id 变化，无外键引用，不影响关联）。

---

## v6.7 小程序 tabBar：「仓库」→「订单管理」（2026-12-05）

### 变更
- `src/app.config.ts`：tabBar 第 3 项由 `pages/warehouse/index`（仓库）改为 `pages/orders/index`（订单管理），
  图标用 `assets/tabbar/clipboard-list.png` / `clipboard-list-active.png`（用 `npx taro-lucide-tabbar ClipboardList -c "#6B7280" -a "#1E40AF" -s 81` 重新生成，与 tabBar 配色一致）。
- `src/pages/profile/index.tsx`：`handleMenuClick` 增加 tabBar 页面判断，`/pages/index/index`、`/pages/schedule/index`、`/pages/orders/index`、`/pages/profile/index` 一律走 `Taro.switchTab`（否则从「我的 → 订单管理」进来会报 navigateTo 失败）。
- `src/pages/orders/index.tsx`：Header 标题下补一行「N 个订单 · 共 M」，避免与原生导航栏标题重复同时补充信息。
- `pages/warehouse/index` 仍保留在 `pages` 数组（无任何入口引用，不影响包体积红线：微信/抖音均 1.2MB）。

### 验证
- `pnpm validate` 通过；
- `pnpm build:weapp` / `pnpm build:tt` 成功，`dist/app.json` 与 `dist-tt/app.json` 的 tabBar 均为
  `打卡 / 排程 / 订单管理 / 我的`，`dist`、`dist-tt` 各 1.2MB（15 个页面 + 8 个 tabBar 图标）；
- 订单页本身已预留 tabBar 空间（底部操作栏 `bottom: 50`、列表 `paddingBottom: 96px`、浮动按钮 `80px`），切为 tab 后不会被遮挡。

---

## v6.8 导入订单自动生成 0~5 默认工序（2026-12-08）

### 现象
> 导入的订单没有自动生成 0-5 的默认工序。

### 根因
默认工序模板在 `process_templates`（`工序0`~`工序5`，`sequence 0..5`，`is_default=true`），
但**只有两条路径会生成** `order_processes`：
1. `POST /api/orders`（新建订单）→ `ensureDefaultProcesses`；
2. `POST /api/orders/import`（Excel 订单导入，且仅「新增」且未提供工序时）。

而实际使用最多的是 **`POST /api/order-items/import`（客户 PO 零件明细表导入）**，它只建/更新 `orders`、`order_items`、`parts`，**完全没有生成 `order_processes`**，所以排程/报工里看不到工序。

### 修复
- `order-items.service.ts`：新增私有 `ensureDefaultProcesses(orderId)`（幂等：已有工序直接跳过；按模板批量插入 `status='pending'`），在 `commitImport` 每个订单（新建或已存在）落库后调用。
- `order.service.ts`：
  - `ensureDefaultProcesses` 增加幂等判断（避免重复调用产生重复工序），返回生成条数；
  - Excel 订单导入命中「已存在订单」且未提供工序列时，也补默认工序；
  - 新增 `backfillDefaultProcesses(limit)`：扫描最近 N 个订单，给「一条工序都没有」的订单按模板补齐。
- 新增 `POST /api/orders/backfill-processes`（body `{limit?: number}`）→ 返回 `{scanned, missing, filled_orders, filled_processes}`。
- 网页端订单管理加「补齐工序」按钮：一键修复历史订单，完成后弹窗展示扫描/缺失/补齐数量。

### 验证
- 实测 `POST /api/order-items/import`（`TEST-IMP-001`）→ 订单 `order_no=TEST-IMP-001-T001` 自动带 `工序0~工序5` 共 6 条（测试订单已删除）；
- 实测 `POST /api/orders/backfill-processes` → `已为 1 个订单补齐 6 条默认工序`；
- `pnpm validate`、`pnpm build:web`、`pnpm build:server` 通过，已发布（版本 `default-process-12082224`）。

---

## v6.9 零件明细表导入失败的根因修复（2026-12-12）

### 现象
> 我现在有一个需求表格，导入的流程遇阻，无法添加到订单需求。
用户上传真实客户 PO（`PO-C1684789-1080829_零件明细_20261212201443959.xlsx`，1 行料号 `1019545`，90 pcs，¥1299.6）。

### 排查结论
后端链路本身是好的（逐步用 curl 复现）：
- `POST /api/order-items/parse`（multipart）→ `code 200`，正确解析出 PO 号、客户、总数量 90、总金额 1299.6、`image_count 1`、`unknown_headers: []`、1 条明细；
- `POST /api/order-items/import` → `code 200`，生成 `order_id 567 / order_no PO-C1684789-1080829-1019545`，明细 1 条（含图片缩略图）、`工序0~工序5` 齐全；
- 重复导入同一份 PO → `created: 0, updated: 1`（按料号 upsert，不会重复建单）。

真正卡住前端的是**上传调用方式**：`src/pages/web-orders/index.tsx` 的 `handlePartsParse` 用的是原生 `fetch('/api/order-items/parse')`（相对路径）。
页面若不是从后端同源域名打开（平台预览 / 内嵌 iframe / 其他域），相对路径会打到静态站点返回 HTML 或 404，
`res.json()` 直接抛语法错误，前端只能显示"解析失败，请检查文件格式"，用户体感就是"加不进去"。
（`Network.request` 走的是 `PROJECT_DOMAIN` 绝对地址，所以其他页面都正常，只有这几处原生 fetch 会踩坑。）

### 修复
- 新增 `src/utils/api-base.ts`：
  - `API_BASE / apiUrl(path)`：用构建期 `PROJECT_DOMAIN` 拼绝对地址（非法则回退 `window.location.origin`）；
  - `postFormFile(path, file)`：multipart 上传封装，按 `[PROJECT_DOMAIN, 当前 origin]` 依次重试，
    响应非 JSON 时抛可读错误（含 HTTP 状态码），并统一 `console.log` 请求/响应；
  - `extractApiMessage(payload, fallback)`：兼容 Nest 的 `message` 与项目自定义的 `msg`（含数组形式）。
- `src/pages/web-orders/index.tsx`：
  - `handlePartsParse` 改用 `postFormFile`，解析成功 toast「已识别 N 条零件明细」；
  - 解析/导入失败时展示后端真实原因（403 提示「当前账号没有导入权限，请联系管理员开通」）；
  - `handleFileImport`（订单 Excel 导入）同样改用 `postFormFile`；
  - 导出、模板下载改用 `apiUrl()` 绝对地址；
  - 导入结果卡片兼容两种返回体（普通导入 `total/created/updated/failed` 与零件明细导入 `item_count/created/updated`），并始终显示后端 `msg`。
- `src/components/orders/text-import-dialog.tsx`（H5 Excel 导入）、`src/web/order-items-panel.tsx`（料号缩略图上传）同步改用 `postFormFile`。
- `server/src/order/order-items.controller.ts`：导入返回文案按实际结果生成（「新增 N 个料号订单，更新 M 个已有料号订单」/「数据与现有订单一致，无需重复导入」），避免重复导入时仍提示"已生成"。

### 约定（后续新增上传功能必须遵守）
- 网页端需要 `<input type="file">` + FormData 的场景，**禁止**直接 `fetch('/api/...')`，统一用 `postFormFile` / `apiUrl`；
- 打部署包时 `--exclude=dist` 会被 tar 当作**任意层级**的 `dist` 匹配，连带排除 `server/dist`，
  导致 `SKIP_BUILD=1` 上线后前端新、后端旧。正确写法：`--exclude=./dist --exclude=./dist-tt`。

### 验证
- `pnpm validate` 通过；`H5_PC_ENTRY=1 pnpm build:web`、`pnpm build:server` 成功；
- 线上 `POST /api/order-items/parse` / `POST /api/order-items/import`（真实 PO 文件）均 200，重复导入 `created 0 / updated 1`；
- 已发布（版本 `po-import-fix2-12122026`）。

---

## v7.0 网页端整体右侧被裁 220px 的排版修复（2026-12-12）

### 现象
> 好几个页面内容都展示不全了，这样的排版好看吗？
截图：零件管理页表格「操作」列、页头「新增零件」按钮、顶栏日期全部被右侧裁掉，页面出现横向溢出。

### 根因（一处代码影响所有网页端页面）
`src/web/layout.tsx` 里侧边栏是 `position: fixed`（脱离文档流，但仍占 220px 宽），
而主内容区用的是 `flex: 1; marginLeft: '220px'`。
在 flex 行布局里，fixed 子元素不参与计算，主内容拿到的是「整个视口宽度」，
再叠加 220px 左边距 → **整页宽度 = 视口 + 220px**，右侧 220px 永远在视口外，
表格最后一列、页头按钮就被裁掉了（不是某一页的问题，是全站问题）。

### 修复
1. `src/web/layout.tsx`：根容器改为 `paddingLeft: 220px + boxSizing: border-box + overflowX: hidden`，
   主内容去掉 `marginLeft`，补 `flex: 1; minWidth: 0; width: 100%`；
   内容区改为 `overflowY: auto; overflowX: hidden`（横向溢出交给表格自己滚动）。
2. `src/components/ui/table.tsx`：
   - `Table` 新增 `minWidth` 属性（数字=px），让列多的表格在卡片内部横向滚动，而不是把单元格挤扁；
   - `TableHead` 默认加 `whitespace-nowrap`，表头不再折成两行。
3. 各页给表格设定合理最小宽度（按列宽实算：固定列之和 + 弹性列 ≈160）：
   `web-purchase 1100`、`web-invoices 1140`、`web-costing 1140`、`web-outsource 1180`、
   `web-process-routes 980`；采购明细子表 720。
4. `src/pages/web-parts/index.tsx` 精简重复列（10 → 6）：
   零件ID 与料号合并成「零件ID / 名称」双行（料号/图号作次级信息），
   材料与颜色合并、毛坯与成品尺寸合并 —— 截图里「零件ID / 料号 / 名称 / 图号」四个字段大面积显示同一串数字，属于纯冗余。

### 约定（后续新增网页端表格必须遵守）
- 页面容器不要再给主内容加 `marginLeft` 做侧边栏让位，侧边栏 fixed 时用父级 `paddingLeft`；
- 列宽总和 ≤ 1100 时（1440 屏可用宽约 1108）不设 `minWidth`，超出才设，让它横向滚动；
- 语义重复的列（零件ID/料号、图号/名称）合并为双行单元格，不要并排铺开。

### 验证
- `pnpm validate` 通过；`H5_PC_ENTRY=1 pnpm build:web` 成功；小程序 `build:weapp` / `build:tt` 同步重建（1.3MB / 1.2MB）；
- 已发布（版本 `layout-fix-12122240`）。

---

## v7.1 小程序「订单管理」默认筛选：客户 / 调机员 / 材料 / 交期（2026-12-12）

### 需求
> 小程序的订单管理，我觉得应该按照客户，调机员，材料，交期来筛选订单，做成默认选项。
原页面只有一个漏斗按钮，点开是「料号 / 客户 / 优先级」三个文本框与按钮，默认不可见，且订单上没有材料、调机员字段。

### 后端：为订单补齐「材料」「调机员」
`server/src/order/order.service.ts` 的 `getOrders()`（`GET /api/orders`）在原有 `processes` 聚合之外，批量补三项（避免 N+1，全部用 `.in()` 分块，900 单约 0.2s）：
- `material`：优先取 `order_items.material`（同一订单多个料号时拼接），没有再回退 `parts.material`（按 `part_number` 或 `order_items.part_id`）；
- `setter_name / setter_names`：订单工序的机台（`order_processes.machine_id`）→ `machine_production_info.setup_person`（调机员），多个机台去重成数组，`setter_name` 取第一个便于列表展示。

### 小程序前端（`src/pages/orders/index.tsx`）
- 去掉隐藏式「筛选面板（料号/客户/优先级）」，改为**搜索框下方常驻的 4 个筛选胶囊**（横向可滚动）：
  - 客户（`Users`）、调机员（`Wrench`）、材料（`Boxes`）、交期（`CalendarClock`）；
  - 全部用 Taro `Picker` 弹选择器，选项从当前订单列表动态去重生成，首项固定「全部」；
  - 选中后胶囊变主色高亮，右侧出现「重置」按钮一键清空。
- 交期是预设档位而非自由输入：全部交期 / 已逾期 / 今天交期 / 3 天内 / 7 天内 / 本月（按北京时间日期差计算）。
- 筛选状态存进 `filtersRef`，`filterOrders()` 直接读 ref，因此 Tab 切换、搜索、下拉刷新、实时同步后筛选条件都不会丢。
- `src/components/orders/order-card.tsx`：卡片新增「材料 XXX」「调机 XXX」两个小标签，方便筛选后核对。
- `src/components/orders/types.ts`：`Order` 增加 `material / setter_name / setter_names`。

### 数据来源说明（重要）
- 「调机员」本质是**机台属性**（`machine_production_info.setup_person`），不是订单属性；
  所以订单上的调机员 = 该订单工序所用机台的调机员。没排机台的订单不会有调机员，筛「调机员」时自然不出现。
- 「材料」来自料号明细/零件主数据，订单主表没有该列。

### 验证
- `pnpm validate` 通过（tsc + eslint）；
- 本地 `GET /api/orders` 200，返回中 4/4 订单带 `material`、1 单带 `setter_name`（数据现状）；
- `build:weapp` / `build:tt` / `build:web` 均成功，小程序包 1.3MB / 1.2MB；
- 已发布（版本 `order-filters-12131855`）。
