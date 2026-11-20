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

适用于只改了业务代码、不改服务器环境的情况。本地构建后只传两个压缩包即可：

```bash
H5_PC_ENTRY=1 pnpm build:web     # 产物 dist-web
pnpm build:server                # 产物 server/dist
tar czf dist-web.tar.gz -C dist-web .
tar czf server-dist.tar.gz -C server dist
```

上传并生效（新机 `47.94.176.144`，旧机 `8.134.23.169` 步骤相同）：

```bash
scp dist-web.tar.gz server-dist.tar.gz root@47.94.176.144:/tmp/
ssh root@47.94.176.144 '
  rm -rf /var/www/erp/* && tar xzf /tmp/dist-web.tar.gz -C /var/www/erp && chmod -R 755 /var/www/erp &&
  rm -rf /opt/cnc-erp/server/dist && tar xzf /tmp/server-dist.tar.gz -C /opt/cnc-erp/server &&
  pm2 restart cnc-erp-api --update-env
'
```

验证：`curl -I http://127.0.0.1/`（前端 200）、`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/orders`（接口 200）。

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
