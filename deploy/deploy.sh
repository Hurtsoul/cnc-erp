#!/bin/bash
# CNC ERP 一键部署脚本
# 在服务器上执行: bash deploy.sh
# 使用前: 1) 替换 YOUR_DOMAIN  2) 确保项目代码已上传到服务器

set -e

# ===== 配置项（修改这里） =====
DOMAIN="erp.humcolor.com"
PROJECT_DIR="/opt/cnc-erp"      # 项目代码目录
WEB_DIR="/var/www/erp"          # 前端静态文件目录
# ================================

echo "===== CNC ERP 部署开始 ====="

# 1. 安装依赖
echo "[1/8] 安装系统依赖..."
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs nginx
sudo npm install -g pnpm pm2

# 2. 创建目录
echo "[2/8] 创建目录..."
sudo mkdir -p $WEB_DIR /var/log/cnc-erp

# 3. 安装项目依赖
echo "[3/8] 安装项目依赖..."
cd $PROJECT_DIR
pnpm install

# 4. 构建后端
echo "[4/8] 构建后端..."
pnpm build:server

# 5. 构建前端（设置生产域名）
echo "[5/8] 构建前端..."
PROJECT_DOMAIN="https://$DOMAIN" pnpm build:web

# 6. 部署前端文件
echo "[6/8] 部署前端文件..."
sudo cp -r dist-web/* $WEB_DIR/

# 7. 配置 Nginx
echo "[7/8] 配置 Nginx..."
sudo cp deploy/nginx.conf /etc/nginx/sites-available/erp.conf
sudo sed -i "s/erp.humcolor.com/$DOMAIN/g" /etc/nginx/sites-available/erp.conf
sudo ln -sf /etc/nginx/sites-available/erp.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl restart nginx

# 8. 启动后端
echo "[8/8] 启动后端..."
sed -i "s/erp.humcolor.com/$DOMAIN/g" deploy/ecosystem.config.js
sed -i "s|/opt/cnc-erp|$PROJECT_DIR|g" deploy/ecosystem.config.js
pm2 start deploy/ecosystem.config.js
pm2 save
pm2 startup

# 9. HTTPS 证书
echo ""
echo "===== 安装 HTTPS 证书 ====="
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d $DOMAIN

echo ""
echo "===== 部署完成! ====="
echo "ERP 地址: https://$DOMAIN"
echo "API 地址: https://$DOMAIN/api"
echo ""
echo "下一步: 在 WordPress 后台 → 外观 → 菜单 → 添加自定义链接:"
echo "  URL: https://$DOMAIN"
echo "  文本: ERP管理"
echo "  勾选: 在新窗口打开链接"
echo ""
echo "查看日志: pm2 logs cnc-erp-api"
echo "重启后端: pm2 restart cnc-erp-api"
echo "重启 Nginx: sudo systemctl restart nginx"
