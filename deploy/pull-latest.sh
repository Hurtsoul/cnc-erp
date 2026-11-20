#!/bin/bash
# ============================================================
# CNC ERP 增量更新脚本（适用于 /opt/cnc-erp 不是 git 仓库的场景）
#
# 用法（服务器上、root 身份）：
#   cd /opt/cnc-erp && bash deploy/pull-latest.sh
#
# 流程：下载最新源码包 → 备份旧代码 → 解压覆盖 → 调用 deploy.sh 重建并重启
# 幂等：可重复执行；如需指定其它源码包地址，可覆盖环境变量 CNC_ERP_PKG_URL
# ============================================================

set -e

PKG_URL="${CNC_ERP_PKG_URL:-https://br-savvy-wren-8f434a84.supabase2.aidap-global.cn-beijing.volces.com/storage/v1/object/public/erp-deploy/cnc-erp-update.tar.gz}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_PKG="/tmp/cnc-erp-update.tar.gz"
VERSION_URL="${CNC_ERP_VERSION_URL:-https://br-savvy-wren-8f434a84.supabase2.aidap-global.cn-beijing.volces.com/storage/v1/object/public/erp-deploy/cnc-erp-version.txt}"

echo "=============================================="
echo "  CNC ERP 增量更新"
echo "  项目目录: $PROJECT_DIR"
echo "  源码地址: $PKG_URL"
echo "=============================================="

echo "[1/5] 下载最新源码包..."
curl -L --fail --retry 3 --connect-timeout 20 -o "$TMP_PKG" "$PKG_URL"

echo "[2/5] 校验压缩包完整性..."
tar -tzf "$TMP_PKG" > /dev/null

echo "[3/5] 备份当前代码（排除 node_modules / 构建产物）..."
BACKUP="/opt/cnc-erp-backup-$(date +%Y%m%d%H%M%S).tar.gz"
if tar -czf "$BACKUP" \
  --exclude=node_modules \
  --exclude=dist \
  --exclude=dist-web \
  --exclude=dist-tt \
  --exclude=.git \
  -C "$(dirname "$PROJECT_DIR")" "$(basename "$PROJECT_DIR")"; then
  echo "      备份完成: $BACKUP"
else
  echo "      [WARN] 备份失败，继续更新"
fi

echo "[4/5] 解压覆盖代码..."
tar -xzf "$TMP_PKG" -C "$PROJECT_DIR"
REMOTE_VERSION="$(curl -sf --max-time 15 "$VERSION_URL" | tr -d '\r\n' | head -c 64)"
if [ -n "$REMOTE_VERSION" ]; then
  echo "$REMOTE_VERSION" > "$PROJECT_DIR/.deploy-version"
  echo "      当前版本标记: $REMOTE_VERSION"
fi

echo "[5/5] 执行部署脚本（安装依赖 + 构建前后端 + 重启 PM2 + 重载 Nginx）..."
cd "$PROJECT_DIR"
bash deploy/deploy.sh

echo "=============================================="
echo "  更新完成，验证建议："
echo "    pm2 status"
echo "    curl -s localhost:3000/api/sync/version?scope=orders"
echo "    curl -sI https://<你的域名或IP>/"
echo "=============================================="
