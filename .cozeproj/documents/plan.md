# ERP 部署到二级域名方案

## 概述

将 CNC ERP Web 管理后台部署到二级域名（如 erp.公司域名.com），与现有 WordPress 官网完全隔离。官网导航栏加一个「ERP 管理」链接跳转到二级域名即可。用户无需改动现有官网。

## 技术方案

| 维度 | 选择 | 理由 |
|------|------|------|
| ERP 部署位置 | 独立轻量应用服务器（2核4G） | 虚拟主机不支持 Node.js，ERP 后端需独立服务器 |
| 前端托管 | Nginx 静态文件 | Taro H5 构建产物是纯静态文件 |
| 后端运行 | PM2 守护 NestJS | 生产环境 Node.js 进程管理标准方案 |
| 数据库 | 现有 Supabase | 不需要迁移，ERP 已对接 Supabase |
| 域名 | erp.公司域名.com | 二级域名 A 记录指向服务器 IP |
| HTTPS | Let's Encrypt 免费证书 | certbot 自动续期 |
| 官网集成 | WordPress 导航栏加链接 | 零改动官网代码 |

## 部署架构

```
用户浏览器
  ├── company.com → 阿里云虚拟主机 → WordPress（官网）
  │     └── 导航栏「ERP管理」链接 → 跳转到 erp.company.com
  │
  └── erp.company.com → 轻量服务器 Nginx
        ├── / → 静态文件（Taro H5 前端）
        └── /api/ → 反向代理到 localhost:3000（NestJS 后端）
```

## 需要做的代码调整

前端构建时需要设置 `PROJECT_DOMAIN` 环境变量，让 Network 模块知道 API 地址：
- 开发环境：`/api/xxx`（Vite proxy 代理）
- 生产环境：`https://erp.company.com/api/xxx`（同域，Nginx 代理）

构建命令：`PROJECT_DOMAIN=https://erp.company.com pnpm build:h5`

## 实施步骤

1. **购买轻量应用服务器** — 阿里云/腾讯云 2核4G，约50-80元/月，安装 Ubuntu 22.04
2. **服务器环境配置** — 安装 Node.js 18 + PM2 + Nginx，上传项目代码并构建
3. **配置 Nginx + HTTPS** — 配置静态文件托管 + API 反向代理 + Let's Encrypt 证书
4. **DNS 配置** — 在域名管理后台添加 erp 二级域名 A 记录指向服务器 IP
5. **WordPress 官网加链接** — 在官网导航栏添加「ERP管理」菜单项，链接到 erp.公司域名.com
6. **启动验证** — PM2 启动后端，Nginx 启动，验证 erp.公司域名.com 可正常访问

## 官网集成方式（WordPress）

在 WordPress 后台操作（不需要改代码）：
1. 外观 → 菜单 → 添加自定义链接
2. URL 填 `https://erp.公司域名.com`
3. 链接文本填「ERP管理」
4. 勾选「在新窗口打开链接」
5. 保存菜单

## 服务器配置文件参考

**Nginx 配置**（部署到 `/etc/nginx/sites-available/erp.conf`）：
```nginx
server {
    listen 80;
    server_name erp.公司域名.com;

    # 静态文件
    root /var/www/erp;
    index index.html;
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API 反向代理
    location /api/ {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

**PM2 启动后端**：
```bash
cd /path/to/project
PROJECT_DOMAIN=https://erp.公司域名.com pm2 start dist/server/main.js --name cnc-erp-api
pm2 save
pm2 startup  # 设置开机自启
```

**HTTPS 证书**：
```bash
certbot --nginx -d erp.公司域名.com
```

## 是否有原型设计

否。本计划为部署配置方案，不涉及 UI 页面改动。
