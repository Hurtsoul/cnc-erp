import Taro from '@tarojs/taro'

/**
 * 缩略图兼容处理
 *
 * 后端返回的缩略图是 dataURL（内联 base64），H5 的 <img> 可以直接渲染；
 * 但小程序（微信/抖音）的 Image 组件对 dataURL 支持不稳定，真机上经常空白。
 * 因此小程序端先把 base64 落成本地临时文件，再用本地路径渲染，避免依赖
 * downloadFile 域名白名单，也不会因为 dataURL 过长而失败。
 */

const isMiniApp = (): boolean => {
  const env = Taro.getEnv()
  return env === Taro.ENV_TYPE.WEAPP || env === Taro.ENV_TYPE.TT
}

const extFromDataUrl = (dataUrl: string): string => {
  const mime = dataUrl.slice(5, dataUrl.indexOf(';'))
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg'
  if (mime.includes('gif')) return 'gif'
  if (mime.includes('webp')) return 'webp'
  if (mime.includes('bmp')) return 'bmp'
  return 'png'
}

/** 把 { orderId: dataURL } 转换成可直接渲染的地址（小程序转为本地文件路径） */
export async function normalizeThumbMap(raw: Record<string, string>): Promise<Record<string, string>> {
  const entries = Object.entries(raw || {}).filter(([, value]) => !!value)
  if (!entries.length) return {}

  // H5 / RN：dataURL 直接可用
  if (!isMiniApp()) {
    return Object.fromEntries(entries)
  }

  let fs: Taro.FileSystemManager | undefined
  try {
    fs = Taro.getFileSystemManager()
  } catch {
    fs = undefined
  }
  if (!fs) return Object.fromEntries(entries)

  const userDataPath = Taro.env.USER_DATA_PATH || ''
  const result: Record<string, string> = {}

  for (const [key, value] of entries) {
    if (!value.startsWith('data:')) {
      result[key] = value
      continue
    }
    const base64 = value.slice(value.indexOf(',') + 1)
    if (!base64) continue
    const filePath = `${userDataPath}/order-thumb-${key}.${extFromDataUrl(value)}`
    try {
      fs.writeFileSync(filePath, base64, 'base64')
      result[key] = filePath
    } catch {
      // 写文件失败时保留 dataURL，至少部分机型仍可显示
      result[key] = value
    }
  }

  return result
}
