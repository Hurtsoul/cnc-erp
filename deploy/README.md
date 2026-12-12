# CNC ERP 部署指南

## 部署前置条件

| 项目 | 说明 | 费用 |
|------|------|------|
| 轻量应用服务器 | 阿里云/腾讯云 2核4G | 约50-80元/月 |
| 域名 | 已有域名即可 | 约50元/年 |
| SSL证书 | Let's Encrypt | 免费 |
| Supabase数据库 | 已有 | 免费 |

## 快速部署（3步）

### 第1步：准备服务器
1. 购买轻量应用服务器（Ubuntu 22.04）
2. 用 SSH 连接服务器
3. 上传项目代码到 `/opt/cnc-erp`

### 第2步：一键部署
```bash
cd /opt/cnc-erp

# 修改域名（默认已为 erp.humcolor.cn）
sed -i 's/erp.humcolor.cn/erp.你的实际域名.cn/g' deploy/deploy.sh

# 执行部署脚本
bash deploy/deploy.sh
```

脚本会自动完成：
- 安装 Node.js + PM2 + Nginx
- 构建前端和后端
- 配置 Nginx + HTTPS
- 启动后端服务

### 第3步：配置DNS + WordPress
1. 到域名管理后台，添加 A 记录：
   - 主机记录：`erp`
   - 记录类型：`A`
   - 记录值：`你的服务器IP`

2. WordPress后台添加菜单链接：
   - 外观 → 菜单 → 自定义链接
   - URL：`https://erp.humcolor.cn`
   - 文本：`ERP管理`
   - 勾选「在新窗口打开链接」

## 域名备案与 HTTPS

当前主域名：`erp.humcolor.cn`（`.cn` 已在备案流程中，`.com` 保留作为备用别名）。

| 阶段 | 访问方式 | 做法 |
|------|----------|------|
| 备案审核中 | `http://47.94.176.144`（IP 直连） | 无需操作，先用 IP 访问 |
| 备案通过 | `https://erp.humcolor.cn` | 执行 `bash deploy/enable-https.sh` 一键签发证书并切换 |

备案通过前的必备动作（阿里云控制台）：
1. **安全组放行 80 / 443**（入方向，0.0.0.0/0）——备案核验与证书签发的必要条件；
2. **DNS 添加 A 记录**：`erp` → `47.94.176.144`；
3. **备案接入信息**填写新服务器实例（公网 IP `47.94.176.144`）。

备案通过后：
```bash
cd /opt/cnc-erp
bash deploy/enable-https.sh     # 签证书 + 装证书 + nginx 换证书 + .env 改 https + 重启后端
```
再把微信小程序后台「request 合法域名」加入 `https://erp.humcolor.cn`，并用
`PROJECT_DOMAIN=https://erp.humcolor.cn pnpm build:weapp` 重新构建上传小程序包。

## 部署后管理

```bash
# 查看后端日志
pm2 logs cnc-erp-api

# 重启后端
pm2 restart cnc-erp-api

# 重启 Nginx
sudo systemctl restart nginx

# 更新代码后重新部署
cd /opt/cnc-erp && git pull && pnpm install && pnpm build:web && pnpm build:server
sudo cp -r dist-web/* /var/www/erp/
pm2 restart cnc-erp-api
```

## 增量上线（只更新构建产物）

> 顺序铁律：**先确认压缩包已落到服务器 `/tmp`，再删旧目录**。
> 若先 `rm -rf` 再发现包没传上去，会直接导致前端 403（目录为空）与后端 502（`server/dist` 被删）。
> 一旦出现 403/502，按下面「紧急恢复」处理。

适用于只改了业务代码、不改服务器环境的情况。本地构建后产出一个包：

```bash
H5_PC_ENTRY=1 pnpm build:web     # 产物 dist-web
pnpm build:server                # 产物 server/dist
tar czf cnc-erp-update.tar.gz --exclude=node_modules --exclude=.git -C dist-web . --transform 's,^,dist-web/,'
```

### 紧急恢复（前端 403 / 后端 502）

不需要任何本地文件，包已在对象存储上，服务器执行一条命令即可：

```bash
curl -sfL -o /tmp/u.tar.gz "https://br-savvy-wren-8f434a84.supabase2.aidap-global.cn-beijing.volces.com/storage/v1/object/public/erp-deploy/cnc-erp-update.tar.gz" \
  && tar xzf /tmp/u.tar.gz -C /opt/cnc-erp \
  && cd /opt/cnc-erp && SKIP_BUILD=1 bash deploy/deploy.sh
```

`SKIP_BUILD=1` 表示直接使用包内的预构建产物（不在这台机器上编译），部署约 10 秒。

### 对象存储发布通道（推荐日常使用）

更新包统一放在对象存储 `erp-deploy` 桶：

- 包：`erp-deploy/cnc-erp-update.tar.gz`（顶层为项目根结构，内含 `dist-web/` 与 `server/dist/`）
- 版本号：`erp-deploy/cnc-erp-version.txt`（内容如 `8f72296-202611202229`）

服务器端用 `bash deploy/auto-update.sh` 比对版本号→下载→解压→调用 `deploy.sh`（已有产物时自动 `SKIP_BUILD=1`），幂等可重复执行；`--force` 可强制重装。

一次性开通自动更新（装 cron，之后只要上传新包，5 分钟内自动上线）：

```bash
mkdir -p /var/log/cnc-erp
(crontab -l 2>/dev/null | grep -v 'deploy/auto-update.sh'; echo "*/5 * * * * cd /opt/cnc-erp && bash deploy/auto-update.sh >> /var/log/cnc-erp/auto-update.log 2>&1") | crontab -
```

验证：`curl -I http://127.0.0.1/`（前端 200）、`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/orders`（接口 200）、`cat /opt/cnc-erp/.deploy-version`（当前版本号）。

## 零件明细导入（order_items）

订单支持按客户 PO 零件明细表导入，每行零件可独立跟进状态/进度/备注与缩略图。

- 数据表：`order_items`（`order_id` → `orders.id`，唯一键 `order_id + item_no`，含 17 列导入字段 + `thumbnail_key`/`status`/`progress`/`notes`/`followed_by`/`last_follow_up_at`）
- 接口：`POST /api/order-items/parse`（上传 Excel 解析预览）、`POST /api/order-items/import`（按订单号幂等导入）、`GET /api/order-items?order_id=`、`PATCH /api/order-items/:id`、`POST /api/order-items/:id/thumbnail`、`DELETE /api/order-items/:id`
- 页面：订单管理 → 导入 → 「零件明细表」；订单详情 → 「零件明细跟进」

## 文件说明

| 文件 | 用途 |
|------|------|
| `deploy/deploy.sh` | 一键部署脚本 |
| `deploy/nginx.conf` | Nginx 配置文件 |
| `deploy/ecosystem.config.js` | PM2 进程管理配置 |

## 已知运维事实（2026-12 更新）

### 服务器部署现状

| 角色 | 主机 | 说明 |
|------|------|------|
| 生产入口 | `47.94.176.144`（阿里云） | nginx 80/443 + NestJS API(3000，pm2 `cnc-erp-api`)，域名 `https://erp.humcolor.cn`，部署目录 `/opt/cnc-erp`，每日 03:00 数据备份到 `/opt/cnc-erp/backup/` |
| 旧服务器 | `8.134.23.169`（阿里云） | 已退役：不再承载任何对外流量（域名解析已全部指向 47.94，API 3000 无响应，仅残留 nginx 80 默认页）。建议在阿里云控制台「停止」实例（按量付费停止即停止计费）；彻底移除费用可「释放实例」 |
| 数据库 | 火山引擎托管 Supabase | `br-savvy-wren-8f434a84.supabase2.aidap-global.cn-beijing.volces.com`，业务数据（44 张表）全在云端，服务器本地不存数据，换机/重装不丢数据 |

- 旧服务器 `8.134.23.169` 的 SSH 仅允许**密钥认证**（`PasswordAuthentication no`），无法用密码远程登录；如需在其上执行命令，需提供私钥或使用阿里云控制台远程连接（Workbench）。
- 生产主机 `47.94.176.144`：nginx 证书固定使用 `/etc/nginx/ssl/erp.cn.crt` 与 `erp.cn.key`（CN=erp.humcolor.cn），已配置 `*/5` 自动更新 cron，日志在 `/var/log/cnc-erp/auto-update.log`。
- 发布新版本：本地 `H5_PC_ENTRY=1 pnpm build:web` + `pnpm build:server` → 把 `dist-web`、`server/dist` 与源码打成一个 tar 上传到对象存储 `erp-deploy/cnc-erp-update.tar.gz`，同时写 `cnc-erp-version.txt` → 服务器 5 分钟内自动拉取、SKIP_BUILD 部署（包内自带产物，不占用服务器内存构建）。
- 发布通道踩坑（2026-12 已修）：cron 的 `PATH` 只有 `/usr/bin:/bin`，`pm2` 常装在 `/usr/local/bin` 或 nvm 目录，缺失会导致 `deploy.sh` 末尾 `pm2 delete/start` 静默失败——静态文件已更新、后端仍是旧代码（假部署）。现在脚本顶部会补齐常见 PATH，并在启动 pm2 前校验命令是否存在。
- 严禁在未确认更新包可下载的情况下先 `rm -rf /var/www/erp/*`：这会导致 nginx 直接 403、后端 dist 缺失导致 502。
- 缩略图以 `thumbnail_data`（内联 dataURL）为主、对象存储 `thumbnail_key` 为辅：ECS 上没有 workload identity 凭证，`generatePresignedUrl` 会失败，接口会自动回退 dataURL，因此生产环境不依赖对象存储凭证即可显示图片。

### 采购成本核算（2026-12 重构）

- 早期基于 `purchase_items` 表的 `/api/purchase/parse`、`/api/purchase/po-list`、`/api/purchase/costing`、`/api/purchase/items*` 系列接口已下线（表与数据保留），相关路由命中 `@Get(':id')` 时返回 404「采购单不存在」，不再抛 500。
- 现行「采购核算」页（`/pages/web-costing/index`）改为跨模块成本归集，只调用现存接口：
  - 采购成本：`GET /api/purchase`（`purchase_lines.amount` 按 `part_no` 归集）
  - 外发成本：`GET /api/outsource-orders`（按 `orders.order_no` 或 `part_id` 匹配 `total_price`）
  - 零件成本：`GET /api/part-costs`（`parts.part_id` 匹配 `total_cost`）
  - 开票收入：`GET /api/invoices`（按订单号汇总 `invoice_amount`）
- 核算口径：毛利 = 开票收入 −（采购成本 + 外发成本 + 零件成本），毛利率为 0 收入时显示「未开票」；页内支持采购单号/供应商搜索，按总成本倒序。
- 开票回款支持整表导入（`POST /api/invoices/import`）与状态对齐（`POST /api/invoices/sync`）：订单一旦有开票日期即视为已开票待回款。

### 批量修改（2026-11 第二批）

- 覆盖页面：订单管理（状态/优先级/交期）、工序管理（状态/机台/操作人）、排程（状态/机台/操作人）、出货管理（状态）、员工管理（角色/启用停用/管理权限）、客户管理（备注/启用停用）。
- 交互统一：页头「批量修改」进入勾选模式 → 底部固定操作条（已选数量、全选、各页自己的批量动作）→ 退出即清空选择。
- 接口：
  - `POST /api/orders/batch-update`（`{ids, fields}`，已有）
  - `POST /api/processes/batch-update`（`{ids, patch}`）
  - `POST /api/shipments/batch-update`（`{ids, patch}`）
  - `POST /api/customers/batch-update`（`{ids, patch}`）
  - `POST /api/auth/batch-update-employees`（`{admin_id, ids, patch}`，仅管理员，patch 允许 role/is_active/can_manage/position/department）
- 通用组件：`src/web/batch-bar.tsx`，新页面可直接复用。

### 采购核算 + 财务管理（2026-11 第二批）

- 「成本核算」更名为「采购核算」：页面只做采购跟进（供应商、数量、交期、待报价标记），不再展示金额/毛利统计。
- 新增「财务管理」`/pages/web-finance/index`：
  - 导入供应商对账单（`POST /api/finance/statements/parse` 预览 → `/import` 落库 + 自动核对）
  - 对账明细：与 `orders` + `order_items` 按「订单号 + 料号」比对（同时用 `order_items.po_no` 兼容按料号拆单的订单号），状态 matched / qty_diff / amount_diff / missing_in_system
  - 按订单统计：销售额（对账金额）− 采购成本（`purchase_items` 按料号）→ 毛利、毛利率、待报价料号数
  - 员工贡献：按 `order_processes.employee_id` 汇总工序数、完成数、产出件数、订单数、工时（计件工资参考）
  - 数据表：`finance_statements`、`finance_statement_items`（含 sys_* 系统侧快照与 check_status/check_note）
- 注意：员工贡献依赖工序记录里填了操作人，未指派操作人的工序会归到「未指定操作人」。

### 零件工艺要求进入流程（2026-11 第三批）

- 导入零件明细时自动解析「材料颜色 / 后处理 / 粗糙度 / 雕刻要求 / 备注要求」（字段已在 `order_items`：`material_color`、`surface_treatment`、`roughness`、`engraving_requirement`、`remark_requirement`），照片与单价同样入表。
- 工序管理页：选中订单后展示「零件工艺要求」卡片（每个料号的 材料+颜色/后处理/粗糙度/雕刻/检验，缺失标橙「未注明」），每道工序新增「要求核对」列（`order_processes.requirement_checked` / `requirement_checked_at` / `requirement_checked_by`），确认后写回，作为流程节点。
- 物料跟踪页：查询订单后展示同样的工艺要求，供车间对照执行。
- 工序更新接口 `PUT /api/processes/:id` 与批量接口 `POST /api/processes/batch-update` 均支持 `requirement_checked` / `requirement_note`。
- 财务管理对账明细新增「订单下达日期 / 发货日期 / 开票日期 / 交期」四列；按订单统计新增「下达日期 / 开票日期」。解析逻辑兼容 Excel 日期序列号、`2026-11-06`、`2026年11月6日`、`11/6/26` 等格式；源表为空的显示「—」（未发货/未开票）。
- 财务页筛选由「账期单月」改为**时间段**：`start_date` / `end_date`（YYYY-MM-DD），过滤口径为「开票日期优先，无开票退回下单日期」；员工贡献按工序 `start_time` 落在区间内统计。接口 `GET /api/finance/{reconcile|summary|employee-contribution}?start_date=&end_date=`（不传则全部，仍兼容旧的 `period`）。前端提供 本月 / 上月 / 近30天 / 全部 快捷按钮。

### 日期类型可选 + 导入去重（2026-11 第四批）

- 财务页时间段筛选新增「日期类型」下拉，默认 **开票日期**（严格按开票日期过滤），可选：开票日期(无则下单) / 下单日期 / 发货日期 / 交货日期。接口参数 `date_field`：`invoice_date`（默认，严格）/ `invoice_date_fallback`（开票为空退回下单）/ `order_date` / `ship_date` / `delivery_date`；返回体 `range.date_field` 回显当前口径。
- 对账单导入改为 **幂等 upsert**：以 `order_no + part_no` 为唯一键，同样料号重复导入只更新、不新增，数值以本次导入为最新；返回 `created` / `updated` 计数，前端提示「新增 X 行 / 更新 Y 行，重复料号以本次为准」。
- 导入后按 `statement_id` 重算每张账单的 `row_count` / `total_amount` / `matched_count` / `mismatch_count`，明细被全部覆盖的旧账单自动删除，避免重复账单堆积（实测同表连续导入两次，`statements` 始终 1 条、总额不变）。

### 全站批量新增 / 批量删除（2026-11 第五批）

- 统一交互：每个管理页工具栏新增「批量新增」（粘贴多行文本，一行一条，支持 Excel 直接复制的 Tab 分隔，也支持竖线/逗号），弹窗内实时预览解析结果并校验必填项；进入批量模式后底部操作条新增「删除所选」，二次确认后提交。
- 通用前端组件：`src/web/bulk-create-dialog.tsx`（批量新增弹窗）、`src/web/bulk-actions.ts`（批量提交/删除统一提示，支持 `failed` 逐行原因与 `warnings` 提示）。
- 覆盖页面与接口：
  - 客户：`POST /api/customers/bulk`、`POST /api/customers/batch-delete`
  - 员工：`POST /api/auth/bulk-employees`（默认初始密码 123456，工号重复自动失败）、`POST /api/auth/batch-delete-employees`（自动跳过管理员与自己）
  - 订单：`POST /api/orders/bulk`、`POST /api/orders/batch-delete`（删除前自动清理出货/工序/明细/生产记录，避免外键阻断）
  - 工序：`POST /api/processes/order/:orderId/bulk`、`POST /api/processes/bulk`（按订单号跨订单录入，支持机台名称/编号、操作人姓名/工号解析，找不到仅提示不阻断）、`POST /api/processes/batch-delete`
  - 排程：复用 `POST /api/processes/bulk` 与批量删除
  - 出货：`POST /api/shipments/bulk`（按订单号匹配订单，日期留空默认今天）、`POST /api/shipments/batch-delete`
  - 采购核算：`POST /api/purchase/items/bulk`（配合原有批量删除）
  - 财务管理：对账单列表支持勾选批量删除 `POST /api/finance/statements/batch-delete`（不存在的账单会返回失败原因）
- 批量新增返回统一结构：`{ created, failed: [{ index, reason }], warnings?: string[] }`，前端按行提示失败/警告原因。

### 交期预警改为以交期为核心（2026-11 第六批）

- 问题：移动端订单页（`/pages/orders/index`）的交期预警只按「下单满 3 天未完成 / 物料满 5 天未到位」判定，完全没读 `deadline`，所以网页新增、刚下单但交期已到期/已逾期的订单不会出现在预警里。
- `/api/notification/delivery-alert`（`classifyDeliveryAlerts`）改造为以交期为核心，命中任一条即进入「订单交期预警」：
  - `overdue`：已过交期仍未完成（`days = 逾期 N 天`，前端红色）
  - `due_soon`：交期在 3 天内到期（`days = 今日到期 / 剩 N 天`）
  - `stale`：无交期（或交期还很远）但下单满 3 天仍未完成（`days = N天`，保留原规则）
  - 排序：逾期 → 交期临近 → 下单较久；同组内交期越近越靠前；物料预警仍为 `pending_arrival` 满 5 天。
  - 返回体新增 `remain_days`（负数为逾期天数）与 `reason`；`completed / cancelled` 订单不参与。
- `/api/orders/delivery-warning`（PC 首页交期预警）同步改为包含已逾期订单（`deadline <= 今天+7`，状态排除 `shipped/completed/cancelled`），返回新增 `overdue`，`daysLeft` 为负表示逾期。
- 单测 `server/test/delivery-alert.spec.ts` 补充逾期 / 今日到期 / 剩 N 天 / 排序 / 当天新建即预警等用例（12 例全通过）。

### 订单批量删除外键冲突修复（2026-11 第六批补丁）

- 问题：网页端批量删除订单时报 `order_status_log_order_id_fkey` 外键冲突，因为订单状态流转日志表未清理。
- 修复：`bulkDeleteOrders` 清理列表新增 `order_status_log`（状态变更日志）与 `order_alert_records`（交期预警已通知记录），删除订单前一并清理，避免外键阻断。

### 数据自动备份（2026-12 第七批）

- 新增 `deploy/backup.sh`：用 Supabase REST API（`COZE_SUPABASE_SERVICE_ROLE_KEY`）按表分页导出全部 44 张表为 JSON（处理 >1000 行分页、逐表异常隔离、JSON 合法性校验），打包为 `erp-backup-<时间戳>.tar.gz` 存到 `/opt/cnc-erp/backup/`。
- 自动清理：默认保留最近 30 份，可用环境变量 `KEEP` 覆盖。
- crontab：每日 03:00 执行，日志 `/var/log/cnc-erp/backup.log`。
- 手动备份：`cd /opt/cnc-erp && bash deploy/backup.sh`。
- 恢复方法：备份包内每个表是一个 JSON 数组，可用 `curl -X POST <SB_URL>/rest/v1/<表名> -H "apikey: $KEY" -H "Content-Type: application/json" -d @<表名>.json --data-raw` 逐表回灌，或导入 Supabase Studio SQL Editor（`INSERT INTO <表> SELECT * FROM json_populate_recordset(NULL::<表>, '<json>'::json)`）。

## 小程序端域名与隐私配置（微信 / 抖音）

小程序请求域名由构建期注入的 `PROJECT_DOMAIN` 决定（见 `.env.local`，当前为 `https://erp.humcolor.cn`），
可在产物中核对：`grep -rho "https://.*humcolor.cn" dist/common.js`。

微信后台「服务器域名」是**整表覆盖**机制（无"追加"按钮，多个域名需一个输入框内换行填写，每类上限 20 个）：

| 分类 | 值 | 对应功能 |
| --- | --- | --- |
| request 合法域名 | `https://erp.humcolor.cn` | 全部 `/api/*` 接口 |
| uploadFile 合法域名 | `https://erp.humcolor.cn` | 头像 / 零件缩略图 / Excel 解析上传 |
| downloadFile 合法域名 | `https://erp.humcolor.cn` | 报表与订单导出、机台二维码下载 |
| socket 合法域名 | 留空 | 未使用 WebSocket |

- 域名必须 https、已备案、无端口无路径，不能填 IP；每月最多修改 50 次，保存需管理员扫码。
- 扣子平台的 `*.dev.coze.site` 只用于扣子内部预览，小程序正式包不会请求它，建议不要写入白名单以免混淆。
- 保存后到开发者工具「详情 → 域名信息 → 刷新」，否则工具仍按旧列表校验。
- 外网连通性自检（三类各一条，均为只读/无副作用）：

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://erp.humcolor.cn/api/health                      # request
curl -s -o /tmp/t.xlsx -w '%{http_code}\n' https://erp.humcolor.cn/api/export/data/orders         # downloadFile
curl -s -X POST -F "file=@assets/PO-C1632405-1026573_零件明细.xlsx" \
  -w '\n%{http_code}\n' https://erp.humcolor.cn/api/order-items/parse                             # uploadFile
```

隐私合规：`src/utils/privacy.ts` 的 `ensurePrivacyAuthorized` 已在 `chooseMedia/chooseImage`、`scanCode`、
`saveImageToPhotosAlbum` 前拉起官方隐私弹窗；后台需在「设置 → 服务内容声明 → 用户隐私保护指引」
勾选相册、摄像头、保存到相册等对应权限，审核通过后自动生效。
抖音端：抖音开放平台 → 开发 → 开发设置 → 服务器域名，同样填上述三类域名。
