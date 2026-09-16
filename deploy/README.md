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

# 修改域名
sed -i 's/erp.humcolor.com/erp.你的实际域名.com/g' deploy/deploy.sh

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
   - URL：`https://erp.humcolor.com`
   - 文本：`ERP管理`
   - 勾选「在新窗口打开链接」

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

## 文件说明

| 文件 | 用途 |
|------|------|
| `deploy/deploy.sh` | 一键部署脚本 |
| `deploy/nginx.conf` | Nginx 配置文件 |
| `deploy/ecosystem.config.js` | PM2 进程管理配置 |
