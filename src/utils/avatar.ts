import { Network } from '@/network'
import Taro from '@tarojs/taro'

// 公司默认 Logo（打包内置兜底，部署脚本会把 src/assets/images 同步到站点根目录）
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

/** 新版微信：选择媒体/图片前需用户同意隐私协议，否则接口直接 fail */
async function ensurePrivacyAuthorized(): Promise<boolean> {
  if (Taro.getEnv() !== Taro.ENV_TYPE.WEAPP) return true
  try {
    const T: any = Taro as any
    if (typeof T.getPrivacySetting !== 'function') return true
    const res: any = await T.getPrivacySetting()
    if (res?.needAuthorization) {
      if (typeof T.requirePrivacyAuthorize === 'function') {
        await T.requirePrivacyAuthorize()
      } else {
        T.showModal({
          title: '隐私保护提示',
          content: '请先阅读并同意《用户隐私保护指引》后再上传图片。',
          showCancel: false,
          confirmText: '我知道了',
        })
        return false
      }
    }
  } catch (e: any) {
    const msg: string = e?.errMsg || e?.message || ''
    if (/cancel/i.test(msg)) return false
    // 不支持或查询失败不阻断，继续尝试选图
  }
  return true
}

/** 把真机上传/选图错误转换为可读提示，便于定位域名、隐私、授权等问题 */
export function describeUploadError(e: any): string {
  const raw: string = e?.errMsg || e?.message || String(e || '未知错误')
  console.log('[avatar] 上传失败原始错误:', raw)
  if (/cancel/i.test(raw)) return ''
  if (/not in the following legal domain|url not in domain|legal domain|不在以下|合法域名/i.test(raw)) {
    return '上传域名未配置，请联系管理员添加小程序合法域名'
  }
  if (/privacy|隐私|requirePrivacyAuthorize/i.test(raw)) {
    return '请先同意《用户隐私保护指引》后再上传'
  }
  if (/auth deny|authorize|scope.writePhotosAlbum|permission/i.test(raw)) {
    return '未获得相册/相机权限，请在设置中开启'
  }
  if (/timeout|request:fail|uploadFile:fail|network|网络/i.test(raw)) {
    return '网络异常，图片上传失败，请稍后重试'
  }
  if (/服务器返回\s*(\d+)/i.test(raw)) {
    return `服务器异常（${RegExp.$1}），请稍后重试`
  }
  if (/too large|5\s*MB|size/i.test(raw)) return '图片不能超过 5MB'
  return '上传失败，请重试'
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

  // 小程序：先确认隐私授权，再选图
  const privacyOk = await ensurePrivacyAuthorized()
  if (!privacyOk) throw new Error('cancel')

  // 小程序：优先 chooseMedia（真机最稳定，官方推荐），旧基础库降级 chooseImage
  let filePath = ''
  try {
    const mediaRes: any = await Taro.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
    })
    filePath = mediaRes?.tempFiles?.[0]?.tempFilePath || ''
  } catch (e: any) {
    const msg: string = e?.errMsg || e?.message || ''
    // 用户取消：静默抛出，不报错
    if (/cancel/i.test(msg)) throw new Error('cancel')
    // chooseMedia 不支持或失败，降级到 chooseImage
    if (!/chooseMedia|not supported|not exist|deny|auth/i.test(msg)) throw e
  }

  if (!filePath) {
    try {
      const chosen = await Taro.chooseImage({ count: 1, sizeType: ['compressed'] })
      filePath = chosen.tempFilePaths?.[0] || ''
    } catch (e: any) {
      const msg: string = e?.errMsg || e?.message || ''
      if (/cancel/i.test(msg)) throw new Error('cancel')
      throw e
    }
  }

  if (!filePath) throw new Error('未选择图片')

  const header: Record<string, string> = {}
  const token = Taro.getStorageSync('token')
  if (token) header.Authorization = `Bearer ${token}`
  console.log('[avatar] 开始上传', url, filePath)
  const res: any = await Network.uploadFile({ url, filePath, name: 'file', formData, header })
  console.log('[avatar] 上传返回', res?.statusCode, res?.data)
  if (res?.statusCode && res.statusCode !== 200) {
    throw new Error(`服务器返回 ${res.statusCode}`)
  }
  return typeof res.data === 'string' ? JSON.parse(res.data) : res.data
}
