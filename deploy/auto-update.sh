#!/bin/bash
# 自动检查并应用更新（cron 友好，幂等）
# 用法：
#   bash deploy/auto-update.sh          # 检查并在有新版时自动部署
#   bash deploy/auto-update.sh --force  # 忽略版本比对，强制重新部署
set -uo pipefail

BUCKET_URL="https://br-savvy-wren-8f434a84.supabase2.aidap-global.cn-beijing.volces.com/storage/v1/object/public/erp-deploy"
VERSION_URL="$BUCKET_URL/cnc-erp-version.txt"
PKG_URL="$BUCKET_URL/cnc-erp-update.tar.gz"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAMP_FILE="$PROJECT_DIR/.deploy-version"
LOCK_FILE="/tmp/cnc-erp-autoupdate.lock"
LOG_PREFIX="[auto-update $(date '+%F %T')]"

log() { echo "$LOG_PREFIX $*"; }

# 防止并发（上次构建未结束时直接跳过）
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "已有更新流程在运行，跳过本次"
  exit 0
fi

remote="$(curl -sf --max-time 20 "$VERSION_URL" | tr -d '\r\n' | head -c 64)"
if [ -z "$remote" ]; then
  log "无法获取远端版本号，跳过（不视为失败）"
  exit 0
fi

local_version="$(cat "$STAMP_FILE" 2>/dev/null || echo "")"
if [ "${1:-}" != "--force" ] && [ "$remote" = "$local_version" ]; then
  log "已是最新版本 $remote"
  exit 0
fi

log "发现新版本 $remote（当前 ${local_version:-none}），开始更新"
if ! curl -sf --max-time 300 -o /tmp/cnc-erp-update.tar.gz "$PKG_URL"; then
  log "下载更新包失败，稍后重试"
  exit 1
fi

backup="/opt/cnc-erp-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
if tar -czf "$backup" --exclude=node_modules --exclude=.git --exclude=dist --exclude=dist-web -C "$PROJECT_DIR" . 2>/dev/null; then
  log "已备份到 $backup"
else
  log "备份失败（继续更新）"
fi

if ! tar -xzf /tmp/cnc-erp-update.tar.gz -C "$PROJECT_DIR"; then
  log "解压失败，终止更新"
  exit 1
fi
echo "$remote" > "$STAMP_FILE"

# 更新包内已带预构建产物（dist-web / server/dist）时直接复用，实现秒级上线；
# 包内缺少产物才回退为服务器本地构建（低配机器构建慢且易 OOM）。
if [ -d "$PROJECT_DIR/dist-web" ] && [ -d "$PROJECT_DIR/server/dist" ]; then
  export SKIP_BUILD=1
  log "检测到预构建产物，跳过本地构建（SKIP_BUILD=1）"
fi

if bash "$PROJECT_DIR/deploy/deploy.sh"; then
  log "部署完成，当前版本 $remote"
else
  log "部署脚本执行失败，请查看 /var/log/cnc-erp/ 日志"
  rm -f "$STAMP_FILE"
  exit 1
fi

# 仅保留最近 3 个备份
ls -1t /opt/cnc-erp-backup-*.tar.gz 2>/dev/null | tail -n +4 | xargs -r rm -f
log "清理旧备份完成"
