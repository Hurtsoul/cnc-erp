import { Network } from '@/network'
import Taro from '@tarojs/taro'

// 公司默认 Logo（打包内置兜底）
export const DEFAULT_LOGO = '/assets/images/logohumcolor.png'

// 签名 URL 缓存，避免重复请求（有效期 7 天，进程内缓存 6 小时）
const urlCache = new Map<string, { url: string; expireAt: number }>()
const CACHE_TTL = 6 * 60 * 60 * 1000

let logoPromise: Promise<string> | null = null

/** 获取公司 Logo 签名 URL（未配置时回退内置 Logo）；force=true 时跳过缓存重新拉取 */
export function getCompanyLogo(force = false): Promise<string> {
  if (!force && logoPromise) return logoPromise
  logoPromise = (async () => {
    try {
      const res = await Network.request({ url: '/api/auth/company-logo' })
      const url = res?.data?.data?.logo_url
      return url || DEFAULT_LOGO
    } catch (e) {
      console.log('[avatar] 获取公司Logo失败，使用默认', e)
      return DEFAULT_LOGO
    }
  })()
  return logoPromise
}

/** 批量把 avatar_key 解析为签名 URL，返回 key -> url 映射 */
export async function resolveAvatarUrls(keys: string[]): Promise<Record<string, string>> {
  const now = Date.now()
  const result: Record<string, string> = {}
  const missing: string[] = []

  keys.forEach((key) => {
    const cached = urlCache.get(key)
    if (cached && cached.expireAt > now) {
      result[key] = cached.url
    } else {
      missing.push(key)
    }
  })

  if (missing.length > 0) {
    try {
      const res = await Network.request({
        url: '/api/auth/avatar-urls',
        method: 'POST',
        data: { keys: missing },
      })
      const map = res?.data?.data?.url_map || {}
      Object.entries(map).forEach(([key, url]) => {
        if (url) {
          result[key] = url as string
          urlCache.set(key, { url: url as string, expireAt: now + CACHE_TTL })
        }
      })
    } catch (e) {
      console.log('[avatar] 解析头像URL失败', e)
    }
  }

  return result
}

/** 清除头像缓存（上传新头像后调用） */
export function clearAvatarCache(key?: string) {
  if (key) urlCache.delete(key)
  else urlCache.clear()
}

/** 清除公司 Logo 缓存（管理员更换 Logo 后调用，强制下次重新拉取） */
export function clearLogoCache() {
  logoPromise = null
}

/** 选择并上传图片，返回服务端结果；H5/小程序均通过 Network.uploadFile */
export async function chooseAndUpload(url: string, formData: Record<string, any> = {}): Promise<any> {
  const env = Taro.getEnv()
  if (env !== Taro.ENV_TYPE.WEAPP && env !== Taro.ENV_TYPE.TT) {
    // H5：用原生 input 选择文件，手动构建 FormData 规避 SW 对 blob 的拦截
    return new Promise((resolve, reject) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/png,image/jpeg,image/webp,image/gif'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) {
          reject(new Error('cancel'))
          return
        }
        if (file.size > 5 * 1024 * 1024) {
          Taro.showToast({ title: '图片不能超过 5MB', icon: 'none' })
          reject(new Error('too large'))
          return
        }
        try {
          const form = new FormData()
          form.append('file', file)
          Object.entries(formData).forEach(([k, v]) => form.append(k, String(v)))
          const token = Taro.getStorageSync('token')
          const resp = await fetch(url, {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            body: form,
          })
          const json = await resp.json()
          resolve(json)
        } catch (e) {
          reject(e)
        }
      }
      input.click()
    })
  }

  // 小程序
  const chosen = await Taro.chooseImage({ count: 1, sizeType: ['compressed'] })
  const filePath = chosen.tempFilePaths[0]
  const header: Record<string, string> = {}
  const token = Taro.getStorageSync('token')
  if (token) header.Authorization = `Bearer ${token}`
  const res = await Network.uploadFile({ url, filePath, name: 'file', formData, header })
  return typeof res.data === 'string' ? JSON.parse(res.data) : res.data
}
