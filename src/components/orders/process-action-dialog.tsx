import { useState, useEffect } from 'react'
import Taro from '@tarojs/taro'
import { View, Text } from '@tarojs/components'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Play, FileText, CircleCheck, TriangleAlert, User, Wrench } from 'lucide-react-taro'
import type { Process, ReportType } from './types'

interface ProcessActionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  process: Process | null
  action: 'start' | 'output' | 'complete' | 'exception' | null
  onSubmit: (processId: number, data: ProcessActionData) => Promise<void>
}

export interface ProcessActionData {
  report_type: ReportType
  operator_name?: string
  machine_name?: string
  quantity?: number
  defective_quantity?: number
  notes?: string
}

const ACTION_CONFIG: Record<string, { title: string; icon: any; color: string; reportType: ReportType }> = {
  start: { title: '开始加工', icon: Play, color: '#8B5CF6', reportType: 'START' },
  output: { title: '记录产出', icon: FileText, color: '#2F6BFF', reportType: 'OUTPUT' },
  complete: { title: '标记完成', icon: CircleCheck, color: '#16A37B', reportType: 'COMPLETE' },
  exception: { title: '备注异常', icon: TriangleAlert, color: '#EF4444', reportType: 'EXCEPTION' },
}

export function ProcessActionDialog({ open, onOpenChange, process, action, onSubmit }: ProcessActionDialogProps) {
  const [operatorName, setOperatorName] = useState('')
  const [machineName, setMachineName] = useState('')
  const [quantity, setQuantity] = useState('')
  const [defectiveQuantity, setDefectiveQuantity] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // 当对话框打开时重置状态
  useEffect(() => {
    if (open) {
      setOperatorName('')
      setMachineName('')
      setQuantity('')
      setDefectiveQuantity('')
      setNotes('')
      setSubmitting(false)
    }
  }, [open, process?.id, action])

  if (!process || !action) return null

  const config = ACTION_CONFIG[action]
  const IconComponent = config.icon

  const handleSubmit = async () => {
    // 验证：产出记录需要填写数量
    if (action === 'output') {
      const qty = parseFloat(quantity)
      if (!qty || qty <= 0) {
        Taro.showToast({ title: '请输入有效的产出数量', icon: 'none' })
        return
      }
    }

    setSubmitting(true)
    try {
      const data: ProcessActionData = {
        report_type: config.reportType,
        operator_name: operatorName || undefined,
        machine_name: machineName || undefined,
        notes: notes || undefined,
      }

      if (action === 'output') {
        data.quantity = parseFloat(quantity)
        data.defective_quantity = parseFloat(defectiveQuantity) || 0
      }

      await onSubmit(process.id, data)
      handleClose()
    } catch (error) {
      console.error('提交失败:', error)
      Taro.showToast({ title: '提交失败，请重试', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleClose = () => {
    setOperatorName('')
    setMachineName('')
    setQuantity('')
    setDefectiveQuantity('')
    setNotes('')
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <View className="flex items-center" style={{ gap: '8px' }}>
            <View 
              className="flex items-center justify-center" 
              style={{ 
                width: '32px', 
                height: '32px', 
                borderRadius: '50%', 
                backgroundColor: `${config.color}15` 
              }}
            >
              <IconComponent size={18} color={config.color} />
            </View>
            <DialogTitle>{config.title}</DialogTitle>
          </View>
          <Text className="text-sm text-on-surface-variant block mt-1">
            工序：{process.process_name}
          </Text>
        </DialogHeader>

        <View className="flex flex-col py-3" style={{ gap: '16px' }}>
          {/* 操作人 */}
          <View className="flex flex-col" style={{ gap: '6px' }}>
            <Label className="text-sm text-on-surface-variant flex items-center" style={{ gap: '4px' }}>
              <User size={14} color="#666" />
              操作人
            </Label>
            <View className="bg-surface-container rounded-lg px-3 py-2">
              <Input
                className="w-full bg-transparent border-none text-sm"
                placeholder="请输入操作人姓名"
                value={operatorName}
                onInput={(e) => setOperatorName(e.detail.value)}
              />
            </View>
          </View>

          {/* 设备 */}
          <View className="flex flex-col" style={{ gap: '6px' }}>
            <Label className="text-sm text-on-surface-variant flex items-center" style={{ gap: '4px' }}>
              <Wrench size={14} color="#666" />
              设备名称
            </Label>
            <View className="bg-surface-container rounded-lg px-3 py-2">
              <Input
                className="w-full bg-transparent border-none text-sm"
                placeholder="请输入设备名称（可选）"
                value={machineName}
                onInput={(e) => setMachineName(e.detail.value)}
              />
            </View>
          </View>

          {/* 产出数量（仅记录产出时显示） */}
          {action === 'output' && (
            <>
              <View className="flex flex-col" style={{ gap: '6px' }}>
                <Label className="text-sm text-on-surface-variant">产出数量</Label>
                <View className="bg-surface-container rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent border-none text-sm"
                    type="number"
                    placeholder="请输入产出数量"
                    value={quantity}
                    onInput={(e) => setQuantity(e.detail.value)}
                  />
                </View>
              </View>
              <View className="flex flex-col" style={{ gap: '6px' }}>
                <Label className="text-sm text-on-surface-variant">不良数量</Label>
                <View className="bg-surface-container rounded-lg px-3 py-2">
                  <Input
                    className="w-full bg-transparent border-none text-sm"
                    type="number"
                    placeholder="请输入不良数量（可选）"
                    value={defectiveQuantity}
                    onInput={(e) => setDefectiveQuantity(e.detail.value)}
                  />
                </View>
              </View>
            </>
          )}

          {/* 备注 */}
          <View className="flex flex-col" style={{ gap: '6px' }}>
            <Label className="text-sm text-on-surface-variant">备注</Label>
            <View className="bg-surface-container rounded-lg p-3">
              <Textarea
                className="w-full bg-transparent border-none text-sm"
                placeholder={action === 'exception' ? '请描述异常情况...' : '备注信息（可选）'}
                value={notes}
                onInput={(e) => setNotes(e.detail.value)}
                maxlength={200}
              />
            </View>
          </View>
        </View>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            取消
          </Button>
          <Button 
            onClick={handleSubmit} 
            disabled={submitting}
            style={{ backgroundColor: action === 'exception' ? '#EF4444' : undefined }}
          >
            {submitting ? '提交中...' : '确认提交'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
