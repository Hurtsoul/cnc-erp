import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ORDER_IMPORT_FIELDS } from '../server/src/import/header-dictionary'
import { autoMapColumns, normalizeHeader } from '../server/src/import/column-mapping'
import { analyzeSheet, parseWorkbook } from '../server/src/import/sheet-analyzer'

const ASSETS = path.resolve(__dirname, '../assets')

/** 把分析结果的 field 集合拿出来，方便断言 */
function fieldsOf(headers: string[]) {
  const { columns } = autoMapColumns(headers, [], ORDER_IMPORT_FIELDS)
  return columns.reduce<Record<string, string | null>>((acc, c) => {
    acc[c.header] = c.field
    return acc
  }, {})
}

describe('列头归一化与别名匹配', () => {
  it('能识别工厂 PO 明细表的中文列头', () => {
    const map = fieldsOf(['零件号(行项号)', 'PO订单号', '图纸号(Article No)', '数量', '单价(¥)', '交货日期'])
    expect(map['零件号(行项号)']).toBe('item_no')
    expect(map['PO订单号']).toBe('po_no')
    expect(map['图纸号(Article No)']).toBe('drawing_no')
    expect(map['数量']).toBe('quantity')
    expect(map['单价(¥)']).toBe('unit_price')
    expect(map['交货日期']).toBe('delivery_date')
  })

  it('能识别客户系统导出表的中文列头', () => {
    const map = fieldsOf(['订单号', '零件ID', '零件名称', '材料', '零件数量', '零件单价', '订单交期'])
    expect(map['订单号']).toBe('po_no')
    expect(map['零件ID']).toBe('item_no')
    expect(map['零件名称']).toBe('part_name')
    expect(map['材料']).toBe('material')
    expect(map['零件数量']).toBe('quantity')
    expect(map['零件单价']).toBe('unit_price')
    expect(map['订单交期']).toBe('delivery_date')
  })

  it('英文列头同样能识别', () => {
    const map = fieldsOf(['PO No', 'Part No', 'QTY', 'Delivery Date'])
    expect(map['PO No']).toBe('po_no')
    expect(map['Part No']).toBe('item_no')
    expect(map['QTY']).toBe('quantity')
    expect(map['Delivery Date']).toBe('delivery_date')
  })

  it('不把「订单类型 / 零件类型」误认成日期或图片', () => {
    const map = fieldsOf(['订单类型', '零件类型', '订单状态'])
    expect(map['订单类型']).toBeNull()
    expect(map['零件类型']).toBeNull()
    expect(map['订单状态']).toBeNull()
  })

  it('归一化会去掉单位、括号与空白', () => {
    expect(normalizeHeader('  数量 (PCS) ')).toBe('数量')
    expect(normalizeHeader('＊单价（¥）')).toBe('单价')
  })
})

describe('真实 Excel 表头识别', () => {
  it('PO-*_零件明细.xlsx：第 1 行即表头，核心字段全部命中', () => {
    const buffer = readFileSync(path.join(ASSETS, 'PO-C1684789-1080829_零件明细.xlsx'))
    const parsed = parseWorkbook(buffer, 'PO-C1684789-1080829_零件明细.xlsx')
    const analysis = analyzeSheet(parsed.sheets[0], ORDER_IMPORT_FIELDS)

    expect(analysis.headerRowIndex).toBe(0)
    const mapped = analysis.columns.filter((c) => c.field).map((c) => c.field)
    expect(mapped).toContain('po_no')
    expect(mapped).toContain('item_no')
    expect(mapped).toContain('quantity')
    expect(mapped).toContain('delivery_date')
    expect(analysis.requiredMissing).toEqual([])
  })

  it('current-orders-*.xlsx：客户导出格式同样能自动映射', () => {
    const buffer = readFileSync(path.join(ASSETS, 'current-orders-PR-89804.xlsx'))
    const parsed = parseWorkbook(buffer, 'current-orders-PR-89804.xlsx')
    const analysis = analyzeSheet(parsed.sheets[0], ORDER_IMPORT_FIELDS)

    expect(analysis.headerRowIndex).toBe(0)
    const byHeader = analysis.columns.reduce<Record<string, string | null>>((acc, c) => {
      acc[c.header] = c.field
      return acc
    }, {})
    expect(byHeader['订单号']).toBe('po_no')
    expect(byHeader['零件ID']).toBe('item_no')
    expect(byHeader['零件名称']).toBe('part_name')
    expect(byHeader['零件数量']).toBe('quantity')
    expect(byHeader['订单交期']).toBe('delivery_date')
    expect(analysis.requiredMissing).toEqual([])
  })
})
