import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { FileText, CircleCheck, CircleAlert } from 'lucide-react-taro'

interface ParsedOrder {
  order_no: string
  part_no?: string
  customer?: string
  quantity?: number
  priority?: string
  due_date?: string
  valid: boolean
  error?: string
}

interface TextImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (orders: ParsedOrder[]) => void
  onSuccess?: () => void
}

const DEFAULT_TEMPLATE = `PO-C1309826-707708,Xometry,Straight…,786090,3000,2026-08-30\nPO-20240101,客户A,料号001,100,P1,2026-08-15`

export function TextImportDialog({ open, onOpenChange, onImport, onSuccess }: TextImportDialogProps) {
  const [step, setStep] = useState(1)
  const [text, setText] = useState('')
  const [parsedOrders, setParsedOrders] = useState<ParsedOrder[]>([])

  const validCount = parsedOrders.filter(o => o.valid).length
  const invalidCount = parsedOrders.filter(o => !o.valid).length

  const resetState = () => {
    setStep(1)
    setText('')
    setParsedOrders([])
    onOpenChange(false)
  }

  const parseText = () => {
    const lines = text.split('\n').filter(l => l.trim())
    const parsed: ParsedOrder[] = lines.map(line => {
      const parts = line.split(/[,，\t]/).map(p => p.trim())
      if (parts.length < 2) {
        return { order_no: '', valid: false, error: '格式错误，至少需要订单号和料号' }
      }
      return {
        order_no: parts[0] || '',
        part_no: parts[1] || '',
        customer: parts[2] || '',
        quantity: parts[3] ? parseInt(parts[3]) || 0 : 0,
        priority: parts[4] || 'P2',
        due_date: parts[5] || '',
        valid: !!parts[0],
      }
    })
    setParsedOrders(parsed)
    setStep(2)
  }

  const handleImport = () => {
    const validOrders = parsedOrders.filter(o => o.valid)
    onImport(validOrders)
    if (onSuccess) onSuccess()
    resetState()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>文本导入订单</DialogTitle>
        </DialogHeader>

        {/* Step 1: 输入文本 */}
        {step === 1 && (
          <View className="flex flex-col gap-3 py-2">
            <Text className="text-xs text-on-surface-variant">
              每行一条订单，字段顺序：订单号, 料号, 客户, 数量, 优先级, 交期
            </Text>
            <View className="bg-surface-container rounded-xl p-1">
              <Textarea
                className="w-full bg-transparent border-none p-2 text-sm text-on-surface min-h-32"
                placeholder={DEFAULT_TEMPLATE}
                value={text}
                onInput={(e) => setText(e.detail.value)}
              />
            </View>
            <View className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setText(DEFAULT_TEMPLATE)}>
                <FileText size={14} color="var(--muted-foreground)" className="mr-1" />
                <Text>使用模板</Text>
              </Button>
            </View>
          </View>
        )}

        {/* Step 2: 校验预览 */}
        {step === 2 && (
          <View className="flex flex-col gap-3 py-2">
            <View className="flex items-center gap-2">
              <Badge variant="default" className="text-xs">
                <CircleCheck size={10} color="var(--primary)" className="mr-1" />
                有效 {validCount} 条
              </Badge>
              {invalidCount > 0 && (
                <Badge variant="destructive" className="text-xs">
                  <CircleAlert size={10} color="var(--error)" className="mr-1" />
                  无效 {invalidCount} 条
                </Badge>
              )}
            </View>
            <View className="max-h-52 overflow-y-auto bg-surface-container rounded-xl p-2">
              {parsedOrders.map((order, idx) => (
                <View
                  key={idx}
                  className={`flex items-center gap-2 p-2 rounded-lg mb-1 ${order.valid ? 'bg-surface-container-low' : 'bg-error-container'}`}
                >
                  {order.valid ? (
                    <CircleCheck size={14} color="var(--success)" />
                  ) : (
                    <CircleAlert size={14} color="var(--error)" />
                  )}
                  <View className="flex-1 min-w-0">
                    <Text className="text-xs text-on-surface truncate block">{order.order_no}</Text>
                    {!order.valid && (
                      <Text className="text-xs text-error">{order.error}</Text>
                    )}
                  </View>
                  {order.valid && (
                    <Text className="text-xs text-on-surface-variant">
                      {order.part_no} {order.quantity ? `· ${order.quantity}件` : ''}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Step 3: 确认导入 */}
        {step === 3 && (
          <View className="flex flex-col items-center gap-3 py-6">
            <CircleCheck size={48} color="var(--success)" />
            <Text className="text-sm text-on-surface font-medium">准备导入 {validCount} 条订单</Text>
            <Text className="text-xs text-on-surface-variant">导入后将自动创建工序 0-5</Text>
          </View>
        )}

        <DialogFooter className="gap-2">
          {step === 1 && (
            <>
              <Button variant="outline" className="flex-1" onClick={resetState}>
                <Text>取消</Text>
              </Button>
              <Button className="flex-1" onClick={parseText} disabled={!text.trim()}>
                <Text className="text-on-primary">下一步</Text>
              </Button>
            </>
          )}
          {step === 2 && (
            <>
              <Button variant="outline" className="flex-1" onClick={() => setStep(1)}>
                <Text>返回</Text>
              </Button>
              <Button className="flex-1" onClick={() => setStep(3)} disabled={validCount === 0}>
                <Text className="text-on-primary">下一步</Text>
              </Button>
            </>
          )}
          {step === 3 && (
            <>
              <Button variant="outline" className="flex-1" onClick={() => setStep(2)}>
                <Text>返回</Text>
              </Button>
              <Button className="flex-1" onClick={handleImport}>
                <Text className="text-on-primary">确认导入</Text>
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
