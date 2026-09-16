/**
 * PM2 配置文件
 * 部署到服务器后执行: pm2 start ecosystem.config.js
 * 然后保存: pm2 save && pm2 startup
 */

module.exports = {
  apps: [
    {
      name: 'cnc-erp-api',
      script: 'dist/server/main.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        // 替换为你的实际域名
        PROJECT_DOMAIN: 'https://erp.humcolor.com',
        // Supabase 配置（与开发环境一致）
        // SUPABASE_URL: '',
        // SUPABASE_ANON_KEY: '',
      },
      error_file: '/var/log/cnc-erp/error.log',
      out_file: '/var/log/cnc-erp/out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
};
