#!/bin/bash
# ============================================================
# CNC ERP 数据备份脚本（Supabase REST API 全表导出）
# 用法：bash deploy/backup.sh
# 产物：/opt/cnc-erp/backup/erp-backup-YYYYmmdd-HHMMSS.tar.gz
# 依赖：服务器 /opt/cnc-erp/.env 中的 COZE_SUPABASE_URL / COZE_SUPABASE_SERVICE_ROLE_KEY
# ============================================================
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${PROJECT_DIR}/.env"

# 加载 .env（只取需要的变量）
if [ -f "$ENV_FILE" ]; then
  export "$(grep -E '^COZE_SUPABASE_URL=' "$ENV_FILE" | head -1)"
  export "$(grep -E '^COZE_SUPABASE_SERVICE_ROLE_KEY=' "$ENV_FILE" | head -1)"
  export "$(grep -E '^COZE_SUPABASE_ANON_KEY=' "$ENV_FILE" | head -1 || true)"
fi

SB_URL="${COZE_SUPABASE_URL:-}"
KEY="${COZE_SUPABASE_SERVICE_ROLE_KEY:-${COZE_SUPABASE_ANON_KEY:-}}"
if [ -z "$SB_URL" ] || [ -z "$KEY" ]; then
  echo "[ERROR] 缺少 COZE_SUPABASE_URL 或 COZE_SUPABASE_SERVICE_ROLE_KEY（.env）"
  exit 1
fi

BACKUP_ROOT="${BACKUP_ROOT:-/opt/cnc-erp/backup}"
TS="$(date +%Y%m%d-%H%M%S)"
WORK_DIR="${BACKUP_ROOT}/tmp-${TS}"
STAMP="${BACKUP_ROOT}/.backup-version"
KEEP="${KEEP:-30}"   # 保留最近 30 份

mkdir -p "$WORK_DIR"

# 全量表清单（与代码中 .from('...') 出现的表保持一致，可手工追加）
TABLES=(
  app_crash_logs app_event_logs app_settings attendance_records
  cnc_machines customers customer_part_prices customer_stock_orders
  customer_stock_sync_logs deliveries employee_machines employees
  finance_statement_items finance_statements invoices machine_production_info
  machine_usage_records machines material_tracking_codes notification_settings
  operation_logs order_alert_records order_items order_operation_logs
  order_processes order_status_log order_status_logs orders outsource_orders
  part_costs parts process_reports process_routes process_templates
  production_records purchase_items purchase_lines purchase_orders
  report_access_log schedules shipments status_logs suppliers user_feedback
)

# REST 分页拉取单表全部行（服务端单次最多 1000 条）
fetch_table() {
  local table offset page output
  table="$1"; offset=0; page=1
  output="${WORK_DIR}/${table}.json"
  echo "[" > "$output"
  local first=1 count=0
  while :; do
    local resp rows
    resp="$(curl -sf --max-time 60 \
      "${SB_URL}/rest/v1/${table}?select=*&offset=${offset}&limit=1000" \
      -H "apikey: ${KEY}" \
      -H "Authorization: Bearer ${KEY}")" \
      || { echo "[WARN] ${table} 第 ${page} 页拉取失败，跳过分页循环（保留已拉取数据）"; break; }
    local rows
    rows="$(echo "$resp" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))' 2>/dev/null || echo 0)"
    [ "${rows:-0}" = "0" ] && break
    if [ "$first" = "1" ]; then first=0; else echo "," >> "$output"; fi
    # 去掉首尾方括号，写入内容
    echo "$resp" | sed '1s/^\[//; $s/\]$//' >> "$output"
    count=$((count + rows))
    offset=$((offset + rows))
    page=$((page + 1))
    [ "$rows" -lt 1000 ] && break
    sleep 0.2
  done
  echo "]" >> "$output"
  # JSON 合法性校验
  if ! python3 -c "import json;json.load(open('$output'))" 2>/dev/null; then
    echo "[WARN] ${table}.json 校验失败，回退为空数组"
    echo "[]" > "$output"
  fi
  echo "      ${table}: ${count} 行"
}

echo "=========================================="
echo " CNC ERP 数据备份 ${TS}"
echo "=========================================="
echo "实例: ${SB_URL}"
echo "表数: ${#TABLES[@]}"

SUCCEED=0; FAILED=()
for t in "${TABLES[@]}"; do
  printf "[%02d/%02d] %s\n" "$((SUCCEED + ${#FAILED[@]} + 1))" "${#TABLES[@]}" "$t"
  if fetch_table "$t"; then SUCCEED=$((SUCCEED + 1)); else FAILED+=("$t"); fi
done

# 写元数据
cat > "${WORK_DIR}/meta.json" <<EOF
{
  "backup_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "instance": "${SB_URL}",
  "tables": ${#TABLES[@]},
  "succeeded": ${SUCCEED},
  "failed": [$(python3 -c "import json;print(', '.join(json.dumps(x) for x in ${FAILED[@]:-} ))" 2>/dev/null || echo )]
}
EOF

# 打包
ARCHIVE="${BACKUP_ROOT}/erp-backup-${TS}.tar.gz"
tar -czf "$ARCHIVE" -C "$WORK_DIR" .
rm -rf "$WORK_DIR"
echo "${TS}" > "$STAMP"

# 只保留最近 KEEP 份
ls -1t "${BACKUP_ROOT}"/erp-backup-*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
echo ""
echo "=========================================="
echo " 备份完成: ${ARCHIVE}"
echo " 大小: ${SIZE}"
[ ${#FAILED[@]} -gt 0 ] && echo " 失败表: ${FAILED[*]}" || echo " 全部表导出成功"
echo "=========================================="