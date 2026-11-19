#!/bin/bash
# CNC ERP 一键部署脚本（Linux / root 执行）
# 用法: sudo bash deploy/deploy.sh

set -e

DOMAIN="erp.humcolor.com"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="/var/www/erp"

echo "======================================"
echo "  CNC ERP 部署  domain=$DOMAIN"
echo "  项目目录: $PROJECT_DIR"
echo "======================================"

# 1. 系统依赖
echo "[1/7] 安装 Node.js 18 / nginx / pm2 ..."
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
  apt-get install -y nodejs
fi
if ! command -v nginx >/dev/null 2>&1; then
  apt-get install -y nginx
fi
command -v pnpm >/dev/null 2>&1 || npm install -g pnpm
command -v pm2  >/dev/null 2>&1 || npm install -g pm2
node -v && pnpm -v

# 2. 目录
echo "[2/7] 准备目录 ..."
mkdir -p "$WEB_DIR" /var/log/cnc-erp

# 3. 依赖
echo "[3/7] 安装依赖（约 3-8 分钟）..."
cd "$PROJECT_DIR"
pnpm install --no-frozen-lockfile

# 4. 构建
echo "[4/7] 构建后端 ..."
pnpm build:server
echo "[5/7] 构建前端（PROJECT_DOMAIN=https://$DOMAIN）..."
PROJECT_DOMAIN="https://$DOMAIN" pnpm build:web

# 5. 前端静态文件
echo "[6/7] 部署前端静态文件 ..."
rm -rf "$WEB_DIR"/*
cp -r dist-web/* "$WEB_DIR"/

# 6. Nginx
echo "[7/7] 配置 Nginx ..."
cp deploy/nginx.conf /etc/nginx/sites-available/erp.conf
ln -sf /etc/nginx/sites-available/erp.conf /etc/nginx/sites-enabled/erp.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl restart nginx

# 7. 后端
echo "[8/8] 启动后端 (PM2) ..."
pm2 delete cnc-erp-api >/dev/null 2>&1 || true
pm2 start deploy/ecosystem.config.js
pm2 save
pm2 startup systemd -u root --hp /root | tail -1 | bash || true

echo ""
echo "========== 部署完成 =========="
echo "前端: http://$DOMAIN"
echo "接口: http://$DOMAIN/api/orders"
echo ""
echo "下一步申请 HTTPS 证书:"
echo "  apt-get install -y certbot python3-certbot-nginx"
echo "  certbot --nginx -d $DOMAIN"
echo ""
echo "常用命令:"
echo "  pm2 logs cnc-erp-api      # 查看后端日志"
echo "  pm2 restart cnc-erp-api   # 重启后端"
echo "  systemctl reload nginx    # 重载 Nginx"
