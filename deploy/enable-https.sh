#!/bin/bash
# ============================================================
# 备案通过后一键启用 HTTPS（主域名 erp.humcolor.cn）
# 用法：bash deploy/enable-https.sh
# 前置：域名 A 记录已指向本机、安全组已放行 80/443、ICP 备案已通过
# ============================================================
set -e

DOMAIN="erp.humcolor.cn"
ALT_DOMAIN="erp.humcolor.com"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_ROOT="/var/www/erp"
SSL_DIR="/etc/nginx/ssl"
NGINX_CONF="/etc/nginx/conf.d/erp.conf"
ACME="$HOME/.acme.sh/acme.sh"

echo "=========================================="
echo " 启用 HTTPS：${DOMAIN}"
echo "=========================================="

echo "[1/6] 检查域名解析与证书前置条件 ..."
RESOLVED="$(getent hosts "$DOMAIN" | awk '{print $1; exit}')"
PUBLIC_IP="$(curl -s --max-time 5 https://api.ipify.org || true)"
echo "      $DOMAIN -> ${RESOLVED:-未解析}"
echo "      本机出口 IP -> ${PUBLIC_IP:-未知}"
if [ -z "$RESOLVED" ]; then
  echo "[ERROR] 域名尚未解析，请先到 DNS 添加 A 记录指向 $PUBLIC_IP"
  exit 1
fi
if [ -n "$PUBLIC_IP" ] && [ "$RESOLVED" != "$PUBLIC_IP" ]; then
  echo "[WARN] 解析地址与本机出口 IP 不一致，Let's Encrypt 验证可能失败"
fi
if ! curl -s --max-time 8 -o /dev/null -w '%{http_code}' "http://$DOMAIN/.well-known/acme-challenge/" | grep -qE '^(200|301|302|403|404)$'; then
  echo "[WARN] 80 端口无法从公网访问 $DOMAIN，请确认安全组已放行 80/443"
fi

echo "[2/6] 准备 acme.sh ..."
if [ ! -f "$ACME" ]; then
  mkdir -p "$HOME/.acme.sh"
  curl -sL https://cdn.jsdelivr.net/gh/acmesh-official/acme.sh@master/acme.sh -o "$ACME"
  chmod +x "$ACME"
  "$ACME" --register-account -m "admin@${DOMAIN}" --server letsencrypt >/dev/null 2>&1 || true
fi
echo "      acme.sh: $("$ACME" --version 2>/dev/null | head -1)"

echo "[3/6] 签发证书（webroot 模式）..."
"$ACME" --issue -d "$DOMAIN" --webroot "$WEB_ROOT" --server letsencrypt --force

echo "[4/6] 安装证书 ..."
mkdir -p "$SSL_DIR"
"$ACME" --install-cert -d "$DOMAIN" \
  --key-file        "$SSL_DIR/erp.cn.key" \
  --fullchain-file  "$SSL_DIR/erp.cn.crt" \
  --reloadcmd       "systemctl reload nginx"
chmod 600 "$SSL_DIR/erp.cn.key"

echo "[5/6] 更新 nginx 证书路径并重载 ..."
if [ -f "$NGINX_CONF" ]; then
  sed -i "s#/etc/nginx/ssl/erp\.crt#$SSL_DIR/erp.cn.crt#g; s#/etc/nginx/ssl/erp\.key#$SSL_DIR/erp.cn.key#g" "$NGINX_CONF"
  nginx -t && systemctl reload nginx
fi

echo "[6/6] 更新 .env 并重启后端 ..."
for f in "$PROJECT_DIR/.env" "$PROJECT_DIR/server/.env"; do
  [ -f "$f" ] || continue
  sed -i "s#^PROJECT_DOMAIN=.*#PROJECT_DOMAIN=https://${DOMAIN}#" "$f"
  sed -i "s#^COZE_PROJECT_DOMAIN_ALL=.*#COZE_PROJECT_DOMAIN_ALL=[\"https://${DOMAIN}\",\"https://${ALT_DOMAIN}\",\"http://${PUBLIC_IP}\"]#" "$f"
  echo "      已更新 $f"
done
pm2 restart cnc-erp-api >/dev/null 2>&1 || true

echo ""
echo "=========================================="
echo " 完成，验证："
curl -sI "https://${DOMAIN}/" | head -3 || true
echo "=========================================="
echo "后续还需手动完成："
echo "  1) 微信小程序后台 -> 开发管理 -> 服务器域名 -> request 合法域名 增加 https://${DOMAIN}"
echo "  2) 用 PROJECT_DOMAIN=https://${DOMAIN} 重新构建并上传小程序包"
echo "  3) 用微信/浏览器扫码确认二维码链接已指向新域名"
