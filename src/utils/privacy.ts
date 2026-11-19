import Taro from '@tarojs/taro'

/**
 * 隐私协议授权兜底（微信小程序）
 *
 * 微信新规：调用 chooseMedia / chooseImage / scanCode / saveImageToPhotosAlbum 等
 * 涉及用户隐私的接口前，需确认用户已同意《用户隐私保护指引》，否则接口直接 fail。
 *
 * - H5 / 抖音：直接放行
 * - 微信：needAuthorization 为 true 时拉起官方隐私弹窗
 * - 返回 false 表示用户拒绝或取消，调用方应静默中断（不要报错埋点）
 */
export async function ensurePrivacyAuthorized(scene?: string): Promise<boolean> {
  if (Taro.getEnv() !== Taro.ENV_TYPE.WEAPP) return true

  const T: any = Taro as any
  try {
    if (typeof T.getPrivacySetting !== 'function') return true
    const res: any = await T.getPrivacySetting()
    if (!res?.needAuthorization) return true

    if (typeof T.requirePrivacyAuthorize === 'function') {
      await T.requirePrivacyAuthorize()
      return true
    }

    // 低版本基础库无 requirePrivacyAuthorize：仅提示，不阻断（由接口自身报错兜底）
    Taro.showModal({
      title: '隐私保护提示',
      content: `请先阅读并同意《用户隐私保护指引》后再使用${scene || '该'}功能。`,
      showCancel: false,
      confirmText: '我知道了',
    })
    return false
  } catch (e: any) {
    const msg: string = e?.errMsg || e?.message || ''
    if (/cancel|deny|refuse/i.test(msg)) {
      Taro.showToast({ title: '需同意隐私指引后才能使用', icon: 'none' })
      return false
    }
    // 查询/拉起失败不阻断，继续尝试调用（由接口自身兜底）
    return true
  }
}

export default ensurePrivacyAuthorized
