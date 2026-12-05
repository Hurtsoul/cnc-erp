import { useMemo, useRef, useState } from 'react'
import { Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import * as XLSX from 'xlsx'
import { FileSpreadsheet, Loader, Upload } from 'lucide-react-taro'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

export interface ImportColumn {
  key: string
  label: string
  required?: boolean
  /** 表头别名，用于自动识别 Excel 列（大小写、空格不敏感） */
  aliases?: string[]
}

export interface ImportResult {
  created?: number
  updated?: number
  skipped?: number
  errors?: string[]
}

interface BulkImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  columns: ImportColumn[]
  /** 粘贴/模板示例，一行一条，Tab 或竖线分隔 */
  sample: string
  hint?: string
  /** 下载模板用的文件名（不含扩展名） */
  templateName?: string
  /** 提交给后端，返回后端统计结果 */
  onSubmit: (rows: Record<string, string>[]) => Promise<ImportResult | void>
}

const normalize = (value: string) => value.replace(/[\s*（）()：:]/g, '').toLowerCase()

/** 拆一行：优先 Tab（Excel 粘贴），其次竖线/逗号/连续空格 */
function splitLine(line: string): string[] {
  const source = line.replace(/\r/g, '')
  if (source.includes('\t')) return source.split('\t').map((cell) => cell.trim())
  if (source.includes('|')) return source.split('|').map((cell) => cell.trim())
  if (source.includes('，')) return source.split('，').map((cell) => cell.trim())
  if (source.includes(',')) return source.split(',').map((cell) => cell.trim())
  return source.split(/\s{2,}/).map((cell) => cell.trim())
}

function aliasList(column: ImportColumn): string[] {
  return [column.label, column.key, ...(column.aliases || [])].map(normalize)
}

/** 二维矩阵 → 行对象：优先按表头匹配，找不到表头时按列顺序取值 */
function matrixToRows(matrix: string[][], columns: ImportColumn[]): Record<string, string>[] {
  const rows = matrix.filter((line) => line.some((cell) => String(cell ?? '').trim() !== ''))
  if (!rows.length) return []

  let headerIndex = -1
  let mapping: number[] = []
  for (let index = 0; index < Math.min(rows.length, 8); index += 1) {
    const header = rows[index].map((cell) => normalize(String(cell ?? '')))
    const candidate: number[] = []
    columns.forEach((column) => {
      const aliases = aliasList(column)
      const hit = header.findIndex((cell) => cell && aliases.some((alias) => cell === alias || cell.includes(alias) || alias.includes(cell)))
      candidate.push(hit)
    })
    if (candidate.filter((hit) => hit >= 0).length >= Math.min(2, columns.length)) {
      headerIndex = index
      mapping = candidate
      break
    }
  }

  const dataRows = headerIndex >= 0 ? rows.slice(headerIndex + 1) : rows
  if (headerIndex < 0) {
    mapping = columns.map((_, index) => index)
  }

  return dataRows.map((line) => {
    const row: Record<string, string> = {}
    columns.forEach((column, columnIndex) => {
      const sourceIndex = mapping[columnIndex]
      row[column.key] = sourceIndex >= 0 ? String(line[sourceIndex] ?? '').trim() : ''
    })
    return row
  })
}

/**
 * Web 后台通用「批量导入」弹窗：
 * 支持直接上传 .xlsx/.xls，也支持从 Excel 复制多行粘贴（Tab 分隔）。
 */
export function BulkImportDialog({
  open,
  onOpenChange,
  title,
  description,
  columns,
  sample,
  hint,
  templateName,
  onSubmit,
}: BulkImportDialogProps) {
  const fileInputRef = useRef<any>(null)
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [fileName, setFileName] = useState('')

  const rows = useMemo(() => {
    const lines = raw.split('\n').map((line) => line.trim()).filter((line) => line.length > 0)
    if (!lines.length) return []
    return matrixToRows(lines.map(splitLine), columns)
  }, [raw, columns])

  const errors = useMemo(() => {
    const list: string[] = []
    rows.forEach((row, index) => {
      const missing = columns.filter((column) => column.required && !row[column.key])
      if (missing.length) list.push(`第 ${index + 1} 行缺少：${missing.map((column) => column.label).join('、')}`)
    })
    return list
  }, [rows, columns])

  const reset = () => {
    setRaw('')
    setFileName('')
  }

  const handleFile = async (event: any) => {
    const file: File | undefined = event?.target?.files?.[0]
    if (!file) return
    try {
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, blankrows: false, defval: '' })
      const text = matrix
        .map((line) => (Array.isArray(line) ? line.map((cell) => String(cell ?? '').trim()).join('\t') : ''))
        .filter((line) => line.trim().length > 0)
        .join('\n')
      setRaw(text)
      setFileName(file.name)
    } catch (error) {
      console.error('[批量导入] 解析 Excel 失败:', error)
      setRaw('')
      setFileName('')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const downloadTemplate = () => {
    const sheet = XLSX.utils.json_to_sheet([Object.fromEntries(columns.map((column) => [column.label, '']))])
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, sheet, '导入模板')
    XLSX.writeFile(workbook, `${templateName || title}模板.xlsx`)
  }

  const handleSubmit = async () => {
    if (!rows.length || errors.length) return
    setBusy(true)
    try {
      const result = await onSubmit(rows)
      const summary = result
        ? `新增 ${result.created ?? 0} 条，更新 ${result.updated ?? 0} 条${result.skipped ? `，跳过 ${result.skipped} 条` : ''}`
        : `已导入 ${rows.length} 条`
      console.log('[批量导入] 结果:', result || rows.length)
      Taro.showToast({ title: summary, icon: 'none', duration: 2500 })
      if (result?.errors?.length) {
        console.warn('[批量导入] 部分行失败:', result.errors)
      }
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
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            <Text className="block text-lg font-semibold text-foreground">{title}</Text>
          </DialogTitle>
          <DialogDescription>
            <Text className="block text-xs text-muted-foreground">
              {description || '支持上传 .xlsx / .xls，也可以直接从 Excel 复制多行粘贴进来（Tab 分隔）。'}
            </Text>
          </DialogDescription>
        </DialogHeader>

        <View className="flex flex-col gap-3">
          <View className="rounded-lg bg-muted p-3">
            <Text className="block text-xs font-medium text-foreground">
              列顺序：{columns.map((column) => `${column.label}${column.required ? '*' : ''}`).join(' → ')}
            </Text>
            <Text className="block text-xs text-muted-foreground mt-1 leading-relaxed">示例：{sample}</Text>
          </View>

          <View
            className="flex flex-row items-center justify-center gap-3 rounded-xl border-2 border-dashed border-input py-6 cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
          >
            <FileSpreadsheet size={26} color="#8A93A6" />
            <View className="flex flex-col">
              <Text className="block text-sm text-foreground">{fileName || '点击选择 Excel 文件'}</Text>
              <Text className="block text-xs text-muted-foreground mt-1">支持 .xlsx / .xls，自动识别表头</Text>
            </View>
          </View>
          <input ref={fileInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleFile} />

          <View className="rounded-lg border border-input p-2">
            <Textarea
              value={raw}
              placeholder={`或在此粘贴多行数据，例如：\n${sample}`}
              onInput={(event: any) => setRaw(event.detail.value)}
              style={{ width: '100%', minHeight: '130px', fontSize: '12px' }}
            />
          </View>

          {hint ? <Text className="block text-xs text-muted-foreground">{hint}</Text> : null}

          {errors.length > 0 ? (
            <View className="rounded-lg bg-amber-50 p-2">
              {errors.slice(0, 5).map((error) => (
                <Text key={error} className="block text-xs text-amber-600">
                  {error}
                </Text>
              ))}
              {errors.length > 5 ? (
                <Text className="block text-xs text-amber-600">还有 {errors.length - 5} 行有问题</Text>
              ) : null}
            </View>
          ) : null}

          {rows.length > 0 ? (
            <View className="rounded-lg border border-input overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted bg-opacity-60 hover:bg-transparent">
                    {columns.map((column) => (
                      <TableHead key={column.key}>
                        <Text className="text-xs font-semibold text-muted-foreground">{column.label}</Text>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(0, 6).map((row, index) => (
                    <TableRow key={`preview-${index}`}>
                      {columns.map((column) => (
                        <TableCell key={column.key} className="py-2">
                          <Text className="text-xs text-foreground">{row[column.key] || '—'}</Text>
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <View className="px-3 py-2 border-t border-border">
                <Text className="text-xs text-muted-foreground">
                  共 {rows.length} 条{rows.length > 6 ? '，仅预览前 6 条' : ''}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        <DialogFooter>
          <View className="flex items-center justify-between w-full">
            <Button variant="ghost" size="sm" onClick={downloadTemplate}>
              <Upload size={14} color="#637089" />
              <Text className="text-sm">下载导入模板</Text>
            </Button>
            <View className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  reset()
                  onOpenChange(false)
                }}
              >
                <Text className="text-sm">取消</Text>
              </Button>
              <Button onClick={() => void handleSubmit()} disabled={busy || !rows.length || errors.length > 0}>
                <View className="flex flex-row items-center gap-1">
                  {busy ? <Loader size={14} color="#FFFFFF" /> : null}
                  <Text className="text-sm">导入 {rows.length} 条</Text>
                </View>
              </Button>
            </View>
          </View>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
