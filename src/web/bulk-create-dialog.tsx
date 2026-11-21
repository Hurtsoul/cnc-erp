import { useMemo, useState } from 'react'
import { Text, Textarea, View } from '@tarojs/components'
import { ClipboardPaste, Loader } from 'lucide-react-taro'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export interface BulkField {
  key: string
  label: string
  required?: boolean
  placeholder?: string
  /** 若提供枚举，则输入值需匹配 value 或 label（大小写不敏感），否则置空 */
  options?: Array<{ label: string; value: string }>
}

interface BulkCreateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  fields: BulkField[]
  /** 示例行，字段之间用制表符或竖线分隔 */
  sample: string
  hint?: string
  onSubmit: (rows: Record<string, string>[]) => Promise<void>
}

/** 把一行文本拆成列：优先 Tab（Excel 粘贴），其次竖线/逗号/连续空格 */
function splitLine(line: string): string[] {
  const source = line.replace(/\r/g, '')
  if (source.includes('\t')) return source.split('\t').map((cell) => cell.trim())
  if (source.includes('|')) return source.split('|').map((cell) => cell.trim())
  if (source.includes(',')) return source.split(',').map((cell) => cell.trim())
  if (source.includes('，')) return source.split('，').map((cell) => cell.trim())
  return source.split(/\s{2,}/).map((cell) => cell.trim())
}

function normalizeEnum(raw: string, options?: BulkField['options']): string {
  if (!options || !options.length) return raw
  const value = raw.trim()
  if (!value) return ''
  const hit = options.find((item) => item.value === value)
    || options.find((item) => item.label === value)
    || options.find((item) => item.label.includes(value) || value.includes(item.label))
  return hit ? hit.value : ''
}

/**
 * Web 后台通用「批量新增」弹窗：
 * 一行一条记录，从 Excel 直接复制粘贴即可（Tab 分隔），支持竖线/逗号分隔。
 */
export function BulkCreateDialog({
  open,
  onOpenChange,
  title,
  description,
  fields,
  sample,
  hint,
  onSubmit,
}: BulkCreateDialogProps) {
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)

  const { rows, errors } = useMemo(() => {
    const lines = raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    const parsedRows: Record<string, string>[] = []
    const parsedErrors: string[] = []
    lines.forEach((line, lineIndex) => {
      const cells = splitLine(line)
      const row: Record<string, string> = {}
      fields.forEach((field, index) => {
        row[field.key] = normalizeEnum(cells[index] || '', field.options)
      })
      const missing = fields.filter((field) => field.required && !row[field.key])
      if (missing.length) {
        parsedErrors.push(`第 ${lineIndex + 1} 行缺少：${missing.map((field) => field.label).join('、')}`)
      }
      parsedRows.push(row)
    })
    return { rows: parsedRows, errors: parsedErrors }
  }, [raw, fields])

  const reset = () => setRaw('')

  const handleSubmit = async () => {
    if (!rows.length) return
    setBusy(true)
    try {
      await onSubmit(rows)
      reset()
      onOpenChange(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next: boolean) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent style={{ maxWidth: '760px' }}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description || '一行一条记录。从 Excel 直接复制多行粘贴进来即可（Tab 分隔），也支持竖线或逗号分隔。'}
          </DialogDescription>
        </DialogHeader>

        <View style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
            <ClipboardPaste size={14} color="#2F6BFF" />
            <Text style={{ fontSize: '12px', color: '#637089' }}>
              列顺序：{fields.map((field) => `${field.label}${field.required ? '*' : ''}`).join(' → ')}
            </Text>
          </View>

          <View style={{ backgroundColor: '#F6F8FB', borderRadius: '8px', padding: '10px 12px' }}>
            <Text style={{ fontSize: '11px', color: '#8A94A6' }}>示例：</Text>
            <Text style={{ fontSize: '11px', color: '#2F6BFF' }} className="block">
              {sample}
            </Text>
          </View>

          <View style={{ backgroundColor: '#FFFFFF', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '8px' }}>
            <Textarea
              value={raw}
              placeholder={`在此粘贴多行数据，例如：\n${sample}`}
              onInput={(event) => setRaw(event.detail.value)}
              style={{ width: '100%', minHeight: '150px', fontSize: '12px', backgroundColor: 'transparent' }}
            />
          </View>

          {hint ? <Text style={{ fontSize: '11px', color: '#8A94A6' }}>{hint}</Text> : null}

          {errors.length > 0 ? (
            <View style={{ backgroundColor: '#FEF3C7', borderRadius: '8px', padding: '8px 12px' }}>
              {errors.slice(0, 5).map((error) => (
                <Text key={error} style={{ fontSize: '11px', color: '#B45309' }} className="block">
                  {error}
                </Text>
              ))}
              {errors.length > 5 ? (
                <Text style={{ fontSize: '11px', color: '#B45309' }} className="block">
                  还有 {errors.length - 5} 行有问题
                </Text>
              ) : null}
            </View>
          ) : null}

          {rows.length > 0 ? (
            <View style={{ border: '1px solid #E6EAF2', borderRadius: '8px', overflow: 'hidden' }}>
              <View
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  backgroundColor: '#F6F8FB',
                  padding: '6px 10px',
                  gap: '8px',
                }}
              >
                {fields.map((field) => (
                  <Text key={field.key} style={{ flex: 1, fontSize: '11px', fontWeight: 600, color: '#637089' }}>
                    {field.label}
                  </Text>
                ))}
              </View>
              {rows.slice(0, 8).map((row, index) => (
                <View
                  key={`preview-${index}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    padding: '6px 10px',
                    gap: '8px',
                    borderTop: index === 0 ? 'none' : '1px solid #F0F3F8',
                  }}
                >
                  {fields.map((field) => (
                    <Text key={field.key} style={{ flex: 1, fontSize: '11px', color: '#1B2437' }}>
                      {row[field.key] || '—'}
                    </Text>
                  ))}
                </View>
              ))}
              {rows.length > 8 ? (
                <View style={{ padding: '6px 10px', borderTop: '1px solid #F0F3F8' }}>
                  <Text style={{ fontSize: '11px', color: '#8A94A6' }}>共 {rows.length} 条，仅预览前 8 条</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        <DialogFooter>
          <Button variant="outline" onClick={() => { reset(); onOpenChange(false) }} style={{ height: '34px' }}>
            <Text style={{ fontSize: '13px' }}>取消</Text>
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            disabled={busy || !rows.length || errors.length > 0}
            style={{ height: '34px' }}
          >
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
              {busy ? <Loader size={13} color="#FFFFFF" /> : null}
              <Text style={{ fontSize: '13px' }}>新增 {rows.length} 条</Text>
            </View>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
