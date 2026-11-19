/**
 * PM2 配置（Linux）
 * 用法: pm2 start deploy/ecosystem.config.js && pm2 save
 */
const path = require('path')

// 项目根目录（ecosystem.config.js 的上一级），.env 在此目录
const ROOT = path.resolve(__dirname, '..')

module.exports = {
  apps: [
    {
      name: 'cnc-erp-api',
      script: path.join(ROOT, 'server/dist/main.js'),
      cwd: ROOT,                 // 关键：让 dotenv 能读到 ROOT/.env
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        PROJECT_DOMAIN: 'https://erp.humcolor.com',
        COZE_PROJECT_DOMAIN_ALL: '["https://erp.humcolor.com"]',
      },
      error_file: '/var/log/cnc-erp/error.log',
      out_file: '/var/log/cnc-erp/out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      merge_logs: true,
    },
  ],
}
