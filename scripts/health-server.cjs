// 轻量健康检查服务：微信小程序模式下不启动 H5 dev server，
// 用此服务占用 5000 端口响应 FaaS 平台 TCP/HTTP 健康检查，内存占用极低。
const http = require('http')

const PORT = process.env.DEPLOY_RUN_PORT || process.env.PORT || 5000

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ status: 'ok', mode: 'weapp', port: Number(PORT) }))
})

server.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`[health] weapp 模式健康检查服务已启动，监听端口 ${PORT}`)
})

process.on('SIGTERM', () => server.close(() => process.exit(0)))
process.on('SIGINT', () => server.close(() => process.exit(0)))
