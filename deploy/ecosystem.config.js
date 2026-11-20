/**
 * PM2 配置（Linux）
 * 用法: pm2 start deploy/ecosystem.config.js && pm2 save
 */
const path = require('path')

// 项目根目录（ecosystem.config.js 的上一级），.env 在此目录
const ROOT = path.resolve(__dirname, '..')

// 启动时读取 .env，确保 PROJECT_DOMAIN 等变量注入到进程环境
// （不依赖应用内 dotenv 的加载时序，避免二维码等绝对链接退回请求头推断）
let fileEnv = {}
try {
  const dotenvPath = require.resolve('dotenv', { paths: [path.join(ROOT, 'server'), ROOT] })
  fileEnv = require(dotenvPath).config({ path: path.join(ROOT, '.env') }).parsed || {}
} catch (e) {
  console.warn('[ecosystem] 未能加载 .env:', e?.message || e)
}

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
        // 对外可访问地址（用于生成机台二维码等绝对链接）
        // 正式域名 erp.humcolor.cn（.cn）需完成 ICP 备案，备案通过前用公网 IP + HTTP；
        // 备案通过后由 deploy/enable-https.sh 自动改为 https://erp.humcolor.cn
        // 对外地址由 .env 提供（PROJECT_DOMAIN / COZE_PROJECT_DOMAIN_ALL），
        // 这样换服务器或备案通过后只需改 .env，无需改代码
        PROJECT_DOMAIN: fileEnv.PROJECT_DOMAIN || process.env.PROJECT_DOMAIN,
        COZE_PROJECT_DOMAIN_ALL: fileEnv.COZE_PROJECT_DOMAIN_ALL || process.env.COZE_PROJECT_DOMAIN_ALL,
      },
      error_file: '/var/log/cnc-erp/error.log',
      out_file: '/var/log/cnc-erp/out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      merge_logs: true,
    },
  ],
}
