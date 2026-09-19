#!/bin/bash
set -Eeuo pipefail

cd "${COZE_WORKSPACE_PATH}"
if [ -f "./.cozeproj/scripts/init_env.sh" ]; then
    echo "⚙️ Initializing environment..."
    bash ./.cozeproj/scripts/init_env.sh
else
    echo "⚠️ Warning: init_env.sh not found, skipping environment init."
fi

# 🚀 微信小程序专用部署构建
# 说明：1核2G 环境下不可用 `pnpm build`（6路并发 web+weapp+tt+server + lint + tsc 会瞬间内存爆掉，
# 导致预览/部署产物不完整）。这里改为串行仅构建「微信小程序 + 后端 NestJS」，降低峰值内存。
echo "Installing dependencies (all, incl. build CLI)..."
# 依赖说明：不能再使用 --prod 安装。
#   · @tarojs/cli 位于 devDependencies，提供 `taro` 命令 → --prod 会跳过 → "taro: not found"
#   · weapp-tailwindcss 位于 devDependencies，其 postinstall 提供 `weapp-tw patch` → --prod 跳过 → "weapp-tw: not found"
# 以上两者是 Taro 小程序构建的必需 CLI，因此构建阶段必须全量安装（含 devDependencies）。
# 全量安装下 better-sqlite3 走 prebuild-install 预编译二进制，内存可控；构建期内存由下方串行 build:miniapp 控制。
pnpm install --ignore-scripts=false

echo "Building Taro (weapp) + NestJS server (串行, 低内存)..."
pnpm build:miniapp

echo "Build completed successfully!"
echo "  - WeChat Mini Program: /dist"
echo "  - Server: /server/dist"