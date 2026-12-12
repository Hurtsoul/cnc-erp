/**
 * API 基础地址与 multipart 上传工具
 *
 * 背景：网页端部分功能（零件明细表解析、Excel 导入、导出、模板下载）需要原生
 * `<input type="file">` + FormData 上传，Taro 的 Network.uploadFile 只接受
 * filePath 字符串，无法直接传 File 对象，因此这些地方只能用原生 fetch。
 *
 * 坑点：只用相对路径 `fetch('/api/xxx')` 时，如果页面不是从后端同源域名打开
 * （例如平台预览环境、内嵌 iframe），请求会打到静态站点上返回 HTML / 404，
 * 再调用 `res.json()` 就会抛出语法错误，前端只看到"解析失败，请检查文件格式"。
 *
 * 因此这里统一使用 PROJECT_DOMAIN（构建期注入）拼出绝对地址，并在拿不到
 * 合法域名时回退到当前页面 origin。
 */

const DOMAIN_PATTERN = /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|^https?:\/\/(localhost|127\.0\.0\.1|(\d{1,3}\.){3}\d{1,3})/

function resolveBase(): string {
  try {
    const domain = typeof PROJECT_DOMAIN !== 'undefined' ? String(PROJECT_DOMAIN || '') : ''
    if (domain && DOMAIN_PATTERN.test(domain)) return domain.replace(/\/+$/, '')
  } catch {
    /* defineConstants 缺失时忽略 */
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '')
  }
  return ''
}

export const API_BASE = resolveBase()

/** 把 `/api/xxx` 拼成绝对地址（已是 http(s) 开头则原样返回） */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE}${normalized}`
}

export interface FormUploadResult<T = any> {
  statusCode: number
  payload: T | null
  rawText: string
}

/**
 * 以 multipart 方式 POST 一个 File，返回解析后的 JSON。
 * - 自动补绝对地址（先试 PROJECT_DOMAIN，再试当前 origin）
 * - 响应不是 JSON 时抛出可读错误，而不是抛出 JSON 解析异常
 */
export async function postFormFile<T = any>(
  path: string,
  file: File,
  fieldName = 'file',
): Promise<FormUploadResult<T>> {
  const candidates: string[] = []
  const absolute = apiUrl(path)
  candidates.push(absolute)
  if (typeof window !== 'undefined' && window.location?.origin) {
    const originUrl = `${window.location.origin.replace(/\/+$/, '')}${path}`
    if (!candidates.includes(originUrl)) candidates.push(originUrl)
  }

  let lastError: unknown = null
  for (const url of candidates) {
    try {
      const form = new FormData()
      form.append(fieldName, file)
      console.log('[上传] POST', url, { fileName: file?.name, size: file?.size })
      const res = await fetch(url, { method: 'POST', body: form })
      const rawText = await res.text()
      let payload: T | null = null
      try {
        payload = JSON.parse(rawText) as T
      } catch {
        payload = null
      }
      console.log('[上传] 响应', url, res.status, payload ?? rawText.slice(0, 200))
      if (!payload) {
        lastError = new Error(`服务返回非 JSON 内容（HTTP ${res.status}）`)
        continue
      }
      return { statusCode: res.status, payload, rawText }
    } catch (err) {
      console.error('[上传] 失败', url, err)
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('上传失败，请检查网络或服务地址')
}

/** 从后端错误体里提取可读消息（Nest 用 message，项目自定义用 msg） */
export function extractApiMessage(payload: any, fallback = '操作失败'): string {
  if (!payload) return fallback
  const raw = payload.msg || payload.message || payload.error
  if (Array.isArray(raw)) return raw.filter(Boolean).join('；') || fallback
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  return fallback
}
