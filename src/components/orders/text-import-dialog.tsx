import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Network } from '@/network'
import { apiUrl, postFormFile, extractApiMessage } from '@/utils/api-base'
import { FileText, FileSpreadsheet, CircleCheck, CircleAlert, LoaderCircle } from 'lucide-react-taro'

interface ImportResult {
  code: number
  msg: string
  data?: {
    total?: number
    created?: number
    updated?: number
    failed?: number
    skipped?: number
    errors?: string[]
  }
}

interface TextImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (result: ImportResult) => void
}

const DEFAULT_TEMPLATE = `PO-C1309826-707708,Xometry,Straight,786090,3000,P2,2026-08-30`
const TEXT_PLACEHOLDER = `每行一条订单，字段用逗号分隔\n订单号,客户名称,产品名称,料号,数量,优先级,截止日期\n示例：\n${DEFAULT_TEMPLATE}`

// 平台检测：微信小程序 / 抖音小程序与 H5
const isWeapp = Taro.getEnv() === Taro.ENV_TYPE.WEAPP
const isMiniApp = isWeapp || Taro.getEnv() === Taro.ENV_TYPE.TT

export function TextImportDialog({ open, onOpenChange, onImport }: TextImportDialogProps) {
  // mode: 'excel' | 'text'
  const [mode, setMode] = useState<'excel' | 'text'>('excel')
  const [text, setText] = useState('')
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)

  const resetState = () => {
    setMode('excel')
    setText('')
    setImporting(false)
    setResult(null)
    onOpenChange(false)
  }

  // 文本导入：调用后端 /api/orders/import-text
  const handleTextImport = async () => {
    if (!text.trim()) {
      Taro.showToast({ title: '请输入订单内容', icon: 'none' })
      return
    }
    setImporting(true)
    setResult(null)
    try {
      const userInfo = Taro.getStorageSync('userInfo')
      const res = await Network.request({
        url: '/api/orders/import-text',
        method: 'POST',
        data: { text, operator_id: userInfo?.id },
      })
      const r = res.data as ImportResult
      setResult(r)
      if (r?.code === 200) onImport(r)
    } catch (err: any) {
      console.error('[文本导入失败]', err)
      const r = { code: 500, msg: '导入失败: ' + (err?.message || '网络异常') }
      setResult(r)
    } finally {
      setImporting(false)
    }
  }

  // 小程序端：从微信/抖音聊天记录选择 Excel。
  // 必须用命令式 Taro.chooseMessageFile，不能用 <Button open-type="chooseMessageFile"
  // onChooseMessageFile> —— Taro 运行时的基础 Button 模板(base.wxml)未转发
  // bindchoosemessagefile 事件，会出现“能弹出选择器、选完文件却无回调”的失效现象。
  // 处理选择/上传后的回调
  const handlePickMiniFile = () => {
    try {
      const pickDone = (file: any) => {
        if (!file) {
          Taro.showToast({ title: '未选择文件', icon: 'none' })
          return
        }
        // 选择后校验扩展名（不在 API 里传 extension，避免部分基础库/系统把列表过滤为空）
        const name: string = file?.name || ''
        if (name && !/\.(xlsx|xls)$/i.test(name)) {
          Taro.showToast({ title: '请选择 .xlsx / .xls 表格文件', icon: 'none' })
          return
        }
        uploadExcel(file)
      }
      const handleFail = (err: any) => {
        const msg = String(err?.errMsg || err?.message || '')
        if (/cancel/i.test(msg)) return // 用户主动取消，静默
        console.error('[导入文件失败]', err)
        Taro.showToast({ title: '选择文件失败，请稍后重试', icon: 'none' })
      }
      // 微信小程序：必须用原生 wx.chooseMessageFile 回调式，保持用户手势同步
      // （Taro 的 promise 层在部分基础库会造成选择器不弹出/选完无回调）
      if (isWeapp && (globalThis as any).wx?.chooseMessageFile) {
        ;(globalThis as any).wx.chooseMessageFile({
          count: 1,
          type: 'file',
          success: (res: any) => pickDone(res?.tempFiles?.[0]),
          fail: handleFail,
        })
        return
      }
      // 抖音小程序等：仍走 Taro.chooseMessageFile
      Taro.chooseMessageFile({ count: 1, type: 'file' })
        .then((res: any) => pickDone(res?.tempFiles?.[0]))
        .catch(handleFail)
    } catch (err: any) {
      console.error('[导入文件失败]', err)
      Taro.showToast({ title: '选择文件失败，请稍后重试', icon: 'none' })
    }
  }

  

  // 下载 Excel 模板：小程序走 downloadFile + openDocument，H5 走 window.open
  const handleDownloadTemplate = async () => {
    // H5 端直接新窗口下载
    if (!isMiniApp) {
      if (typeof window !== 'undefined') window.open(apiUrl('/api/orders/template'), '_blank')
      return
    }
    // 小程序端：下载到临时文件后用文档预览打开（可转发到微信 / 保存到手机 / 用其他应用打开）
    try {
      Taro.showLoading({ title: '下载模板中...' })
      const res = await Network.downloadFile({ url: '/api/orders/template' })
      Taro.hideLoading()
      if (res.statusCode === 200 && res.tempFilePath) {
        await Taro.openDocument({
          filePath: res.tempFilePath,
          fileType: 'xlsx',
          showMenu: true,
        })
      } else {
        Taro.showToast({ title: '模板下载失败', icon: 'none' })
      }
    } catch (err) {
      console.error('[模板下载失败]', err)
      Taro.hideLoading()
      Taro.showToast({ title: '模板下载失败', icon: 'none' })
    }
  }

  // H5 端文件选择触发
  const onFileChange = async (e: any) => {
    const file = e?.target?.files?.[0]
    if (file) await uploadExcel(file)
  }

  // Excel 上传导入：调用后端 /api/orders/import
  const uploadExcel = async (file: any) => {
    setImporting(true)
    setResult(null)
    try {
      let r: ImportResult
      if (isMiniApp) {
        // 小程序使用 Network.uploadFile（需 tempFilePath）
        const fp = file?.path || file?.tempFilePath
        if (!fp) {
          setResult({ code: 400, msg: '未获取到文件，请重新选择' })
          return
        }
        const upRes: any = await Network.uploadFile({
          url: '/api/orders/import',
          filePath: fp,
          name: 'file',
        })
        console.log('[Excel导入] 上传返回', upRes?.statusCode, upRes?.data)
        // 小程序 uploadFile 的 data 是 JSON 字符串，必须解析，不能直接当对象
        let parsed: any = upRes?.data
        if (typeof parsed === 'string') {
          try {
            parsed = JSON.parse(parsed)
          } catch {
            parsed = null
          }
        }
        if (upRes?.statusCode && upRes.statusCode !== 200) {
          r = parsed || { code: upRes.statusCode, msg: `服务器返回 ${upRes.statusCode}` }
        } else if (!parsed) {
          r = { code: 500, msg: '服务器返回格式异常，请稍后重试' }
        } else {
          r = parsed as ImportResult
        }
      } else {
        // H5 使用 FormData + fetch（Content-Type 由浏览器自动填充 boundary），
        // 必须用绝对地址，否则在预览/非后端同源环境下会拿到 HTML 导致 JSON 解析失败
        const { statusCode, payload } = await postFormFile('/api/orders/import', file as File)
        const data = (payload || {}) as ImportResult
        r = data?.code ? data : { code: statusCode || 500, msg: extractApiMessage(data, '导入失败') }
        console.log('[Excel导入] 解析结果', statusCode, r)
      }
      setResult(r)
      if (r?.code === 200) onImport(r)
    } catch (err: any) {
      console.error('[Excel导入失败]', err)
      const msg = err?.errMsg || err?.message || '网络异常'
      setResult({ code: 500, msg: /cancel/i.test(msg) ? '已取消选择' : '导入失败: ' + msg })
    } finally {
      setImporting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>导入订单</DialogTitle>
        </DialogHeader>

        {/* 模式切换 */}
        <View className="flex flex-row gap-2">
          <Button
            variant={mode === 'excel' ? 'default' : 'outline'}
            size="sm"
            className="flex-1"
            onClick={() => { setMode('excel'); setResult(null) }}
          >
            <FileSpreadsheet size={14} color={mode === 'excel' ? '#fff' : 'var(--muted-foreground)'} className="mr-1" />
            <Text className="text-sm">表格导入</Text>
          </Button>
          <Button
            variant={mode === 'text' ? 'default' : 'outline'}
            size="sm"
            className="flex-1"
            onClick={() => { setMode('text'); setResult(null) }}
          >
            <FileText size={14} color={mode === 'text' ? '#fff' : 'var(--muted-foreground)'} className="mr-1" />
            <Text className="text-sm">文本导入</Text>
          </Button>
        </View>

        {/* Excel 表格导入 */}
        {mode === 'excel' && (
          <View className="flex flex-col gap-3 py-2">
            <Text className="text-xs text-on-surface-variant">
              下载 Excel 模板填写后上传，支持新增与更新订单。
            </Text>
            <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
              <FileSpreadsheet size={14} color="var(--muted-foreground)" className="mr-1" />
              <Text className="text-sm">下载模板</Text>
            </Button>

            {isMiniApp ? (
              <Button
                variant="outline"
                size="sm"
                className="w-full h-9 gap-1"
                onClick={handlePickMiniFile}
                disabled={importing}
              >
                <FileSpreadsheet size={14} color="var(--muted-foreground)" />
                <Text className="text-sm">{importing ? '导入中...' : '从聊天记录选择 Excel'}</Text>
              </Button>
            ) : (
              <View className="bg-surface-container rounded-xl p-1">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={importing}
                  onChange={onFileChange}
                  style={{
                    width: '100%',
                    padding: '14px',
                    boxSizing: 'border-box',
                    fontSize: '13px',
                    color: 'var(--on-surface)',
                    backgroundColor: 'transparent',
                  }}
                />
              </View>
            )}
            {isMiniApp && (
              <Text className="block text-xs text-on-surface-variant">
                操作方式：点「下载模板」可预览模板并通过右上角转发到微信或保存；在电脑上填好后把 Excel 文件发送到本微信的任意聊天，再点上方按钮从聊天记录中选择即可导入。
              </Text>
            )}
            <Text className="text-xs text-on-surface-variant">
              支持 .xlsx / .xls，表头需包含：订单号、客户名称、产品名称、料号、数量、优先级、截止日期、工序
            </Text>
          </View>
        )}

        {/* 文本导入 */}
        {mode === 'text' && (
          <View className="flex flex-col gap-3 py-2">
            <View className="bg-surface-container rounded-xl p-1">
              <Textarea
                className="w-full bg-transparent border-none p-2 text-sm text-on-surface min-h-32"
                placeholder={TEXT_PLACEHOLDER}
                value={text}
                disabled={importing}
                onInput={(e) => setText(e.detail.value)}
              />
            </View>
            <Button variant="outline" size="sm" className="self-end" onClick={() => setText(text ? text + '\n' + DEFAULT_TEMPLATE : DEFAULT_TEMPLATE)}>
              <FileText size={14} color="var(--muted-foreground)" className="mr-1" />
              <Text className="text-sm">填充示例</Text>
            </Button>
          </View>
        )}

        {/* 导入结果 */}
        {result && (
          <View
            className="flex flex-col gap-2 rounded-xl p-3"
            style={{
              backgroundColor: result.code === 200 ? 'var(--success-container, #ECFDF3)' : 'var(--error-container)',
              border: `1px solid ${result.code === 200 ? 'var(--success)' : 'var(--error)'}`,
            }}
          >
            <View className="flex items-center gap-2">
              {result.code === 200 ? (
                <CircleCheck size={16} color="var(--success)" />
              ) : (
                <CircleAlert size={16} color="var(--error)" />
              )}
              <Text className="text-sm font-medium" style={{ color: result.code === 200 ? 'var(--success)' : 'var(--error)' }}>
                {result.code === 200 ? '导入成功' : '导入失败'}
              </Text>
            </View>
            {result.data && (
              <Text className="text-xs" style={{ color: 'var(--on-surface)' }}>
                总计 {result.data.total ?? 0} 条 · 新增 {result.data.created ?? 0} · 更新 {result.data.updated ?? 0} · 失败 {result.data.failed ?? 0}
              </Text>
            )}
            {!result.data && result.msg && (
              <Text className="text-xs" style={{ color: 'var(--on-surface)' }}>{result.msg}</Text>
            )}
            {result.data?.errors && result.data.errors.length > 0 && (
              <View className="max-h-24 overflow-y-auto flex flex-col gap-1">
                {result.data.errors.slice(0, 5).map((err, i) => (
                  <Text key={i} className="text-xs" style={{ color: 'var(--error)' }}>· {err}</Text>
                ))}
              </View>
            )}
          </View>
        )}

        <DialogFooter className="gap-2">
          {mode === 'text' ? (
            <>
              <Button variant="outline" className="flex-1" onClick={resetState}>
                <Text className="text-sm">取消</Text>
              </Button>
              <Button className="flex-1" onClick={handleTextImport} disabled={!text.trim() || importing}>
                {importing ? <LoaderCircle size={14} color="#fff" /> : null}
                <Text className="text-sm ml-1">{importing ? '导入中...' : '开始导入'}</Text>
              </Button>
            </>
          ) : isMiniApp ? (
            <Button variant="outline" className="flex-1" onClick={resetState}>
              <Text className="text-sm">关闭</Text>
            </Button>
          ) : (
            <Button variant="outline" className="flex-1" onClick={resetState}>
              <Text className="text-sm">关闭</Text>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}