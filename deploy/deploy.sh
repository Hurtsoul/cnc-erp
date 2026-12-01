#!/bin/bash
# ============================================================
# CNC ERP 一键部署脚本
# 兼容: Debian/Ubuntu (apt) 与 RHEL/CentOS/Alibaba Cloud Linux (dnf/yum)
# 用法: bash deploy/deploy.sh   （root 身份执行）
# 幂等: 可重复执行，报错修复后可直接重跑
# ============================================================

set -e

# ---------- 0.0 cron 环境 PATH 兜底 ----------
# cron 里 PATH 只有 /usr/bin:/bin，pm2 / node / pnpm 往往装在 /usr/local/bin 或 nvm 目录，
# 缺少 PATH 时前面步骤（拷贝静态文件）成功、末尾 `pm2 delete/start` 静默失败，
# 会出现「前端已更新但后端还是旧代码」的假部署。这里统一补齐常见安装位置。
for d in /usr/local/bin /usr/local/sbin /usr/sbin /root/.nvm/versions/node/*/bin /root/.local/share/pnpm /opt/node/bin; do
  if [ -d "$d" ]; then
    case ":$PATH:" in
      *":$d:"*) ;;
      *) PATH="$PATH:$d" ;;
    esac
  fi
done
export PATH

DOMAIN="erp.humcolor.cn"
SERVER_IP="${SERVER_IP:-47.94.176.144}"
SKIP_BUILD="${SKIP_BUILD:-0}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="/var/www/erp"
LOG_DIR="/var/log/cnc-erp"
PM2_NAME="cnc-erp-api"

echo "=============================================="
echo "  CNC ERP 部署"
echo "  域名    : $DOMAIN"
echo "  服务器IP: $SERVER_IP"
echo "  项目目录: $PROJECT_DIR"
echo "=============================================="

# ---------- 0. 识别包管理器 ----------
if command -v dnf >/dev/null 2>&1; then
  PKG="dnf"
elif command -v yum >/dev/null 2>&1; then
  PKG="yum"
elif command -v apt-get >/dev/null 2>&1; then
  PKG="apt"
else
  echo "[ERROR] 无法识别包管理器 (dnf/yum/apt 都不存在)"; exit 1
fi
echo "[INFO] 包管理器: $PKG"

pkg_install() {
  if [ "$PKG" = "apt" ]; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"
  else
    $PKG install -y "$@"
  fi
}

# ---------- 1. 基础工具 ----------
echo ""
echo "[1/10] 安装基础工具 (curl wget unzip git tar) ..."
if [ "$PKG" = "apt" ]; then
  apt-get update -y || true
fi
pkg_install curl wget unzip git tar || true

# ---------- 2. Node.js 20+ ----------
# 注意：必须 >= 20。@nestjs/schedule 依赖全局 WebCrypto，Node 18 下会抛
# ReferenceError: crypto is not defined，导致后端启动即崩溃。
NODE_VERSION="20"
echo ""
echo "[2/10] 检查 Node.js >= $NODE_VERSION ..."
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR=$(node -v 2>/dev/null | sed 's/v//' | cut -d. -f1)
  echo "[INFO] 已安装 Node.js $(node -v)"
  if [ "${NODE_MAJOR:-0}" -ge 20 ] 2>/dev/null; then
    NEED_NODE=0
  fi
fi

if [ "$NEED_NODE" = "1" ]; then
  echo "[INFO] 开始安装 Node.js $NODE_VERSION ..."
  if [ "$PKG" = "apt" ]; then
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_VERSION}.x" | bash - || true
    pkg_install nodejs || true
  else
    curl -fsSL "https://rpm.nodesource.com/setup_${NODE_VERSION}.x" | bash - || true
    $PKG install -y nodejs || true
  fi
fi

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 安装失败，请手动安装 Node.js 20 后重跑"
  exit 1
fi
node -v

# ---------- 3. pnpm / pm2 ----------
echo ""
echo "[3/10] 检查 pnpm / pm2 ..."
command -v pnpm >/dev/null 2>&1 || npm install -g pnpm@9
command -v pm2  >/dev/null 2>&1 || npm install -g pm2
echo "[INFO] pnpm $(pnpm -v) / pm2 $(pm2 -v 2>/dev/null | tail -1)"

# ---------- 4. Nginx ----------
echo ""
echo "[4/10] 检查 Nginx ..."
if ! command -v nginx >/dev/null 2>&1; then
  pkg_install nginx
fi
nginx -v 2>&1 | head -1

# ---------- 5. Swap（小内存保护，避免构建 OOM）----------
echo ""
echo "[5/10] 检查内存 / Swap ..."
MEM_MB=$(free -m | awk '/^Mem:/{print $2}')
SWAP_MB=$(free -m | awk '/^Swap:/{print $2+0}')
echo "[INFO] 内存 ${MEM_MB}MB / Swap ${SWAP_MB}MB"
if [ "${MEM_MB:-0}" -lt 2600 ] && [ "${SWAP_MB:-0}" -lt 512 ]; then
  echo "[INFO] 内存偏小，创建 2GB swap ..."
  if [ ! -f /swapfile ]; then
    dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none || true
  fi
  chmod 600 /swapfile || true
  mkswap /swapfile >/dev/null 2>&1 || true
  swapon /swapfile 2>/dev/null || true
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  free -m | awk '/^Swap:/{print "[INFO] 当前 Swap: "$2"MB"}'
fi

# ---------- 6. 项目依赖 ----------
echo ""
echo "[6/10] 安装项目依赖（3-10 分钟，请耐心等待）..."
cd "$PROJECT_DIR"
export NODE_OPTIONS="--max-old-space-size=3072"
if [ ! -f .env ]; then
  echo "[WARN] 未找到 $PROJECT_DIR/.env，后端可能缺少环境变量"
fi
pnpm install --no-frozen-lockfile

# ---------- 7. 构建 ----------
if [ "$SKIP_BUILD" = "1" ]; then
  echo ""
  echo "[7/10] SKIP_BUILD=1，跳过本地构建，使用预构建产物 ..."
  [ -d server/dist ] || { echo "[ERROR] 缺少 server/dist，无法跳过构建"; exit 1; }
  [ -d dist-web ]    || { echo "[ERROR] 缺少 dist-web，无法跳过构建"; exit 1; }
  echo "[INFO] server/dist 与 dist-web 已就绪"
else
echo ""
echo "[7/10] 构建后端 (NestJS) ..."
pnpm build:server

echo ""
echo "[7/10] 构建前端 (Taro H5) ..."
# H5 采用「同源相对路径」请求后端（/api/...）：既能在域名访问时走域名，
# 也能在域名未完成 ICP 备案、只能通过 IP 访问时正常工作。
# 因此这里显式清空 PROJECT_DOMAIN，避免把域名硬编码进前端产物。
# H5_PC_ENTRY=1 表示这是正式 PC 网页端产物：入口页为 Web 管理后台
# （不带该变量时是预览态，入口仍为小程序首页，方便预览小程序界面）。
H5_PC_ENTRY=1 PROJECT_DOMAIN= COZE_PROJECT_DOMAIN_DEFAULT= pnpm build:web
fi

# ---------- 8. 部署静态文件 ----------
echo ""
echo "[8/10] 部署前端静态文件 ..."
mkdir -p "$WEB_DIR" "$LOG_DIR"
if [ -d dist-web ]; then
  # H5 产物不包含 src/assets/images（Taro copy 只作用于小程序端），
  # 而代码中的默认公司 Logo 用站点根路径 /assets/images/... 引用，这里补齐
  if [ -d src/assets/images ]; then
    mkdir -p dist-web/assets/images
    cp -r src/assets/images/. dist-web/assets/images/ 2>/dev/null || true
  fi
  rm -rf "$WEB_DIR"/*
  cp -r dist-web/. "$WEB_DIR"/
  chmod -R 755 "$WEB_DIR"
  echo "[INFO] 静态文件已复制到 $WEB_DIR"
else
  echo "[ERROR] 未找到 dist-web 目录，前端构建可能失败"
  exit 1
fi

# SELinux（RHEL 系）
if command -v getenforce >/dev/null 2>&1; then
  SE_STATE=$(getenforce)
  echo "[INFO] SELinux: $SE_STATE"
  if [ "$SE_STATE" = "Enforcing" ]; then
    chcon -R -t httpd_sys_content_t "$WEB_DIR" 2>/dev/null || true
    setsebool -P httpd_can_network_connect 1 2>/dev/null || true
    echo "[INFO] 已调整 SELinux 上下文并放行反代"
  fi
fi

# ---------- 9. Nginx 配置 ----------
echo ""
echo "[9/10] 配置 Nginx ..."
# 有证书则启用完整 HTTPS 配置；无证书则退化为 HTTP-only，避免 nginx 启动失败
if [ -f /etc/nginx/ssl/erp.crt ] && [ -f /etc/nginx/ssl/erp.key ]; then
  NGX_SRC="/tmp/erp-nginx.conf"
  cp deploy/nginx.conf "$NGX_SRC"
  echo "[INFO] 检测到 SSL 证书，启用 HTTPS 配置"
else
  NGX_SRC="/tmp/erp-nginx.conf"
  awk '/^# ========== 2\./{exit} {print}' deploy/nginx.conf > "$NGX_SRC"
  sed -i "s/server_name $SERVER_IP;/server_name $SERVER_IP $DOMAIN;/" "$NGX_SRC"
  echo "[INFO] 未检测到 SSL 证书，使用 HTTP-only 配置（可先用 IP / HTTP 访问）"
fi

if [ -d /etc/nginx/sites-available ]; then
  cp "$NGX_SRC" /etc/nginx/sites-available/erp.conf
  mkdir -p /etc/nginx/sites-enabled
  ln -sf /etc/nginx/sites-available/erp.conf /etc/nginx/sites-enabled/erp.conf
  rm -f /etc/nginx/sites-enabled/default
  echo "[INFO] 使用 sites-available 布局"
else
  mkdir -p /etc/nginx/conf.d
  cp "$NGX_SRC" /etc/nginx/conf.d/erp.conf
  rm -f /etc/nginx/conf.d/default.conf
  echo "[INFO] 使用 conf.d 布局"
fi
nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl restart nginx
echo "[INFO] Nginx 已重启"

# 防火墙（firewalld 即使当前 inactive 也要写入永久规则，避免开机后被拦）
if command -v firewall-cmd >/dev/null 2>&1; then
  echo "[INFO] 配置 firewalld 永久规则 (80/443) ..."
  firewall-cmd --permanent --add-service=http  >/dev/null 2>&1 || true
  firewall-cmd --permanent --add-service=https >/dev/null 2>&1 || true
  firewall-cmd --permanent --add-port=80/tcp   >/dev/null 2>&1 || true
  firewall-cmd --permanent --add-port=443/tcp  >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
  firewall-cmd --list-services 2>/dev/null || true
fi

# 提示：阿里云/腾讯云等还需在控制台「安全组」放行 80、443 入方向

# ---------- 10. 启动后端 ----------
echo ""
echo "[10/10] 启动后端 (PM2) ..."
if ! command -v pm2 >/dev/null 2>&1; then
  echo "[ERROR] 未找到 pm2 命令（PATH=$PATH），后端不会重启，请检查 node/pm2 安装位置"
  exit 1
fi
pm2 delete "$PM2_NAME" >/dev/null 2>&1 || true
pm2 start deploy/ecosystem.config.js
pm2 save >/dev/null 2>&1 || true
pm2 startup systemd -u root --hp /root 2>/dev/null | tail -1 | bash >/dev/null 2>&1 || true

sleep 4

echo ""
echo "=============== 部署完成 ==============="
echo "后端进程:"
pm2 list | grep -E "$PM2_NAME|name" || true
echo ""
echo "本地接口自检:"
curl -s -o /dev/null -m 10 -w "  http://127.0.0.1:3000/api/orders -> HTTP %{http_code}\n" http://127.0.0.1:3000/api/orders || echo "  接口未响应，请查看 pm2 logs"
curl -s -o /dev/null -m 10 -w "  http://127.0.0.1/            -> HTTP %{http_code}\n" http://127.0.0.1/ || true
echo ""
echo "访问地址:"
echo "  http://$SERVER_IP"
echo "  http://$DOMAIN   (需先配置 DNS A 记录)"
echo ""
echo "常用命令:"
echo "  pm2 logs $PM2_NAME        # 查看后端日志"
echo "  pm2 restart $PM2_NAME     # 重启后端"
echo "  systemctl reload nginx    # 重载 Nginx"
echo "  tail -f $LOG_DIR/error.log"
echo ""
echo "下一步（域名 + HTTPS）:"
echo "  1) 域名 A 记录指向本机 IP: $SERVER_IP"
echo "  2) 安装 acme.sh（国内请用 jsdelivr，GitHub 直连会失败）:"
echo "     curl -sL https://cdn.jsdelivr.net/gh/acmesh-official/acme.sh@master/acme.sh -o ~/.acme.sh/acme.sh"
echo "     chmod +x ~/.acme.sh/acme.sh"
echo "  3) 注册账号并签发:"
echo "     ~/.acme.sh/acme.sh --register-account -m admin@$DOMAIN --server letsencrypt"
echo "     ~/.acme.sh/acme.sh --issue -d $DOMAIN --webroot $WEB_DIR --server letsencrypt"
echo "  4) 安装证书并启用 HTTPS 配置:"
echo "     mkdir -p /etc/nginx/ssl"
echo "     ~/.acme.sh/acme.sh --install-cert -d $DOMAIN --ecc \\"
echo "       --key-file /etc/nginx/ssl/erp.key --fullchain-file /etc/nginx/ssl/erp.crt \\"
echo "       --reloadcmd 'systemctl reload nginx'"
echo "     cp deploy/nginx.conf /etc/nginx/conf.d/erp.conf && nginx -t && systemctl reload nginx"
echo "  5) 配置自动续期: ~/.acme.sh/acme.sh --install-cronjob"
echo "========================================"
