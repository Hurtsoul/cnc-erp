import { useState, useEffect, useCallback } from 'react'
import Taro from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Network } from '@/network'
import { Printer, QrCode, RefreshCw } from 'lucide-react-taro'

/**
 * 追踪标签打印
 * - 单张：订单详情/追踪卡里打印某个零件批次的标签
 * - 整张 PO：按 PO 号一次生成全部零件标签，适合随工卡/料框粘贴（A4 网格排版）
 * - 打印动作在网页端用浏览器打印（window.print），小程序端给降级提示
 */

interface TraceLabel {
  code: string
  poNo: string
  orderNo: string
  customerName: string
  itemNo: string
  itemName: string
  quantity: number
  deliveryDate: string | null
  qrDataUrl: string
}

export interface TraceLabelsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 单张标签：指定追踪码 */
  code?: string
  /** 整张 PO：指定 PO 号 */
  poNo?: string
  /** 指定订单（订单列表批量打印用） */
  orderIds?: number[]
  title?: string
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtDate(value: unknown): string {
  if (!value) return '-'
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}

export function TraceLabelsDialog({ open, onOpenChange, code, poNo, orderIds, title }: TraceLabelsDialogProps) {
  const [labels, setLabels] = useState<TraceLabel[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!open) return
    if (!code && !poNo && (!orderIds || orderIds.length === 0)) {
      setLabels([])
      setError('请指定要打印的标签范围')
      return
    }
    setLoading(true)
    setError('')
    try {
      const params: string[] = []
      if (code) params.push(`code=${encodeURIComponent(code)}`)
      if (poNo) params.push(`poNo=${encodeURIComponent(poNo)}`)
      if (orderIds && orderIds.length > 0) params.push(`orderIds=${orderIds.join(',')}`)
      const res = await Network.request({ url: `/api/trace/labels?${params.join('&')}`, method: 'GET' })
      const body = res.data as any
      if (body?.code === 200) {
        const list = (body.data || []) as TraceLabel[]
        setLabels(list)
        if (list.length === 0) setError('没有找到追踪码，可点击「补生成追踪码」后再打印')
      } else {
        setError(body?.msg || '标签加载失败')
      }
    } catch (err: any) {
      console.error('[追踪标签] 加载失败:', err)
      setError(err?.data?.msg || '标签加载失败')
    } finally {
      setLoading(false)
    }
  }, [open, code, poNo, orderIds])

  useEffect(() => {
    void load()
    // 打开弹窗或范围变化时重新加载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, code, poNo, JSON.stringify(orderIds || [])])

  const handleEnsure = async () => {
    try {
      const payload = poNo ? { poNo } : { orderIds: orderIds || [] }
      const res = await Network.request({ url: '/api/trace/ensure', method: 'POST', data: payload })
      const body = res.data as any
      Taro.showToast({ title: body?.msg || '已补齐', icon: 'none' })
      void load()
    } catch (err) {
      console.error('[追踪标签] 补生成失败:', err)
      Taro.showToast({ title: '补生成失败', icon: 'none' })
    }
  }

  const buildPrintHtml = (list: TraceLabel[]): string => {
    const items = list
      .map(
        (label) => `
      <div class="label">
        <img class="qr" src="${label.qrDataUrl}" alt="${escapeHtml(label.code)}" />
        <div class="meta">
          <div class="po">${escapeHtml(label.poNo || label.orderNo)}</div>
          <div>料号：${escapeHtml(label.itemNo)}</div>
          <div>品名：${escapeHtml(label.itemName)}</div>
          <div>数量：${escapeHtml(label.quantity)}</div>
          <div>交期：${escapeHtml(fmtDate(label.deliveryDate))}</div>
          <div class="code">${escapeHtml(label.code)}</div>
        </div>
      </div>`,
      )
      .join('')
    return `<!doctype html>
<html><head><meta charset="utf-8" /><title>追踪标签</title>
<style>
  @page { size: A4; margin: 6mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #111; }
  .grid { display: flex; flex-wrap: wrap; gap: 3mm; }
  .label { width: 60mm; height: 40mm; border: 1px dashed #9aa3b2; border-radius: 2mm; padding: 2mm; display: flex; gap: 2mm; page-break-inside: avoid; }
  .qr { width: 26mm; height: 26mm; align-self: center; }
  .meta { flex: 1; font-size: 8pt; line-height: 1.32; overflow: hidden; }
  .meta .po { font-size: 9pt; font-weight: 700; margin-bottom: 0.5mm; }
  .meta .code { font-family: Menlo, monospace; font-size: 6.5pt; margin-top: 0.8mm; word-break: break-all; color: #333; }
</style></head>
<body><div class="grid">${items}</div></body></html>`
  }

  const handlePrint = async () => {
    if (labels.length === 0) return
    if (Taro.getEnv() !== Taro.ENV_TYPE.WEB) {
      Taro.showToast({ title: '标签打印请在网页端操作', icon: 'none' })
      return
    }
    try {
      const win = window.open('', '_blank')
      if (!win) {
        Taro.showToast({ title: '浏览器拦截了新窗口，请允许弹窗后重试', icon: 'none' })
        return
      }
      win.document.open()
      win.document.write(buildPrintHtml(labels))
      win.document.close()
      win.focus()
      setTimeout(() => {
        try {
          win.print()
        } catch (err) {
          console.error('[追踪标签] 调用打印失败:', err)
        }
      }, 350)
      Network.request({ url: '/api/trace/printed', method: 'POST', data: { codes: labels.map((l) => l.code) } }).catch(
        (err) => console.error('[追踪标签] 回写打印次数失败:', err),
      )
    } catch (err) {
      console.error('[追踪标签] 打开打印窗口失败:', err)
      Taro.showToast({ title: '打开打印窗口失败', icon: 'none' })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={{ maxWidth: '920px', width: '92vw' }}>
        <DialogHeader>
          <DialogTitle>{title || '追踪标签'}</DialogTitle>
        </DialogHeader>

        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
            <QrCode size={16} color="#2F6BFF" />
            <Text style={{ fontSize: '13px', color: '#4B5563' }}>共 {labels.length} 张标签（A4 网格，60×40mm，可直接贴随工卡/料框）</Text>
          </View>
          <View style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
            <Button variant="outline" onClick={handleEnsure} style={{ height: '32px' }}>
              <RefreshCw size={14} color="#2F6BFF" />
              <Text style={{ fontSize: '12px', marginLeft: '4px' }}>补生成追踪码</Text>
            </Button>
            <Button onClick={handlePrint} disabled={labels.length === 0} style={{ height: '32px' }}>
              <Printer size={14} color="#FFFFFF" />
              <Text style={{ fontSize: '12px', marginLeft: '4px', color: '#FFFFFF' }}>打印标签</Text>
            </Button>
          </View>
        </View>

        {error ? <Text style={{ display: 'block', fontSize: '12px', color: '#DC2626', marginTop: '8px' }}>{error}</Text> : null}
        {loading ? <Text style={{ display: 'block', fontSize: '12px', color: '#8A94A6', marginTop: '8px' }}>加载中…</Text> : null}

        <View style={{ marginTop: '12px', maxHeight: '58vh', overflow: 'auto', display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '10px' }}>
          {labels.map((label) => (
            <View
              key={label.code}
              style={{
                width: '60mm',
                height: '40mm',
                border: '1px dashed #9AA3B2',
                borderRadius: '2mm',
                padding: '2mm',
                display: 'flex',
                flexDirection: 'row',
                gap: '2mm',
                backgroundColor: '#FFFFFF',
              }}
            >
              {label.qrDataUrl ? (
                <Image src={label.qrDataUrl} style={{ width: '26mm', height: '26mm', alignSelf: 'center' }} mode="aspectFit" />
              ) : (
                <View style={{ width: '26mm', height: '26mm', backgroundColor: '#F3F4F6', alignSelf: 'center' }} />
              )}
              <View style={{ flex: 1, overflow: 'hidden' }}>
                <Text style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#111827' }}>
                  {label.poNo || label.orderNo}
                </Text>
                <Text style={{ display: 'block', fontSize: '11px', color: '#374151' }}>料号：{label.itemNo}</Text>
                <Text style={{ display: 'block', fontSize: '11px', color: '#374151' }}>品名：{label.itemName}</Text>
                <Text style={{ display: 'block', fontSize: '11px', color: '#374151' }}>数量：{label.quantity}</Text>
                <Text style={{ display: 'block', fontSize: '11px', color: '#374151' }}>交期：{fmtDate(label.deliveryDate)}</Text>
                <Text style={{ display: 'block', fontSize: '9px', color: '#6B7280' }}>{label.code}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={{ marginTop: '10px', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
          <Badge variant="outline">提示</Badge>
          <Text style={{ fontSize: '11px', color: '#8A94A6' }}>
            打印会打开浏览器打印窗口，请选择 A4 纸张、边距「默认」；标签打印后系统会记录打印次数。
          </Text>
        </View>
      </DialogContent>
    </Dialog>
  )
}
