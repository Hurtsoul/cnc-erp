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
echo "Installing dependencies (production)..."
# --prod 避免安装 devDependencies 中的原生编译依赖，降低安装阶段内存尖峰与耗时。
pnpm install --prod --ignore-scripts=false || pnpm install

echo "Building Taro (weapp) + NestJS server (串行, 低内存)..."
pnpm build:miniapp

echo "Build completed successfully!"
echo "  - WeChat Mini Program: /dist"
echo "  - Server: /server/dist"