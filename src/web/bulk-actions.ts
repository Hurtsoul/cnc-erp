import Taro from '@tarojs/taro'
import { Network } from '@/network'

interface BulkResult {
  created?: number
  updated?: number
  deleted?: number
  failed?: Array<{ index: number; reason: string }>
  warnings?: string[]
}

function describeFailures(failed: Array<{ index: number; reason: string }>) {
  return failed
    .slice(0, 6)
    .map((item) => `第 ${item.index} 条：${item.reason}`)
    .join('\n')
}

/** 批量新增：统一成功/失败提示，返回后端结果 */
export async function runBulkCreate(
  url: string,
  rows: Array<Record<string, string>>,
  extra: Record<string, unknown> = {},
): Promise<BulkResult | undefined> {
  try {
    const res = await Network.request({ url, method: 'POST', data: { rows, ...extra } })
    console.log('[bulk create]', url, res.data)
    const data = (res.data?.data || {}) as BulkResult
    const failed = data.failed || []
    const warnings = data.warnings || []
    if (failed.length) {
      await Taro.showModal({
        title: `新增 ${data.created ?? 0} 条，失败 ${failed.length} 条`,
        content: [describeFailures(failed), ...warnings.slice(0, 3)].join('\n'),
        showCancel: false,
      })
    } else if (warnings.length) {
      await Taro.showModal({
        title: `已新增 ${data.created ?? rows.length} 条`,
        content: warnings.slice(0, 6).join('\n'),
        showCancel: false,
      })
    } else {
      Taro.showToast({ title: `已新增 ${data.created ?? rows.length} 条`, icon: 'success' })
    }
    return data
  } catch (err) {
    console.error('[bulk create] 失败', err)
    Taro.showToast({ title: '批量新增失败', icon: 'none' })
    return undefined
  }
}

/** 批量删除：先确认，再提交，统一提示 */
export async function runBulkDelete(
  url: string,
  ids: number[],
  label: string,
  extra: Record<string, unknown> = {},
): Promise<boolean> {
  if (!ids.length) {
    Taro.showToast({ title: '请先选择数据', icon: 'none' })
    return false
  }
  const confirm = await Taro.showModal({
    title: '确认批量删除',
    content: `确定删除选中的 ${ids.length} 个${label}？删除后不可恢复。`,
    confirmText: '删除',
    confirmColor: '#DC2626',
  })
  if (!confirm.confirm) return false
  try {
    const res = await Network.request({ url, method: 'POST', data: { ids, ...extra } })
    console.log('[bulk delete]', url, res.data)
    const data = (res.data?.data || {}) as BulkResult
    const failed = data.failed || []
    if (failed.length) {
      await Taro.showModal({
        title: `删除 ${data.deleted ?? 0} 条，失败 ${failed.length} 条`,
        content: describeFailures(failed),
        showCancel: false,
      })
    } else {
      Taro.showToast({ title: `已删除 ${data.deleted ?? ids.length} 条`, icon: 'success' })
    }
    return true
  } catch (err) {
    console.error('[bulk delete] 失败', err)
    Taro.showToast({ title: '批量删除失败', icon: 'none' })
    return false
  }
}
