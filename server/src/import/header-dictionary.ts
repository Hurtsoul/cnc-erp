/**
 * 导入字段词典（唯一真相源）
 *
 * 订单导入（Excel / 零件明细表 / 文本粘贴）共用这一份字段定义：
 * - 前端通过 GET /api/import/schema 获取，用于渲染"表头映射确认栏"的下拉选项
 * - 后端用它做列名自动匹配、行级校验、落库字段映射
 *
 * 新增字段只需在这里加一条，前端下拉与后端校验会自动生效。
 */

export type ImportFieldType = 'text' | 'number' | 'money' | 'date'

export interface ImportFieldDef {
  /** 落库/前端使用的字段名 */
  key: string
  /** 界面上显示的中文名 */
  label: string
  type: ImportFieldType
  /** 必填字段缺失时不允许提交 */
  required?: boolean
  /** 强别名：命中即可高置信度自动匹配 */
  aliases: string[]
  /** 弱别名：容易与其他列混淆的名字，命中后需要人工确认（置信度偏低） */
  weakAliases?: string[]
  /** 排除词：列头命中这些词时直接判定为不相关（如 订单类型 ≠ 下单日期） */
  deny?: string[]
  /** 补充说明，显示在映射栏提示里 */
  hint?: string
}

/**
 * 订单导入字段。
 * 兼容两类真实表头：
 * 1) 工厂自己的 PO 零件明细表（assets/PO-*_零件明细.xlsx）
 *    列头示例：零件号(行项号)/图纸号(Article No)/PO订单号/材料/数量/单价(¥)/接单日期/交货日期
 * 2) 客户系统导出表（assets/current-orders-*.xlsx）
 *    列头示例：订单号/内部订单号/订单类型/订单状态/零件ID/零件名称/零件数量/订单交期
 */
export const ORDER_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: 'po_no',
    label: '订单号 / PO号',
    type: 'text',
    required: true,
    aliases: [
      'PO订单号', 'PO号', 'PO单号', 'PO NO', 'PONO', 'PO#', 'PO Number', 'Purchase Order',
      '订单号', '订单编号', '客户订单号', '客户单号', '采购订单号', '采购单号',
      'Order No', 'Order Number', '订单NO',
    ],
    weakAliases: ['内部订单号', '内部单号', 'Inner Order No', 'ERP订单号'],
    hint: '同一张 PO 的零件明细会聚合到同一个 PO 视图下',
  },
  {
    key: 'item_no',
    label: '料号 / 零件号',
    type: 'text',
    required: true,
    aliases: [
      '零件号', '零件号(行项号)', '行项号', '行号', '料号', '物料号', '物料编码',
      '零件编号', '零件ID', '零件 ID', '产品编号', '产品编码', '品号',
      'Part No', 'PartNo', 'Part ID', 'Item No', 'Item Code', 'ItemID', 'SKU', 'Material No',
    ],
    deny: ['数量', '名称', '类型', '单价', '总价', '供应商'],
    hint: '料号是生产批次的主键，同一 PO + 料号只会存在一条明细',
  },
  {
    key: 'drawing_no',
    label: '图号 / 图纸号',
    type: 'text',
    aliases: ['图纸号', '图号', '图纸编号', '图纸号(Article No)', 'Article No', 'ArticleNO', 'Drawing No', 'DWG', 'DWG NO'],
  },
  {
    key: 'part_name',
    label: '品名 / 零件名称',
    type: 'text',
    aliases: ['零件名称', '品名', '产品名称', '物料名称', '名称', 'Description', 'Part Name', 'Item Name', 'Product Name'],
    deny: ['供应商', '客户', '厂商', '公司', '类型'],
  },
  {
    key: 'material',
    label: '材质 / 规格',
    type: 'text',
    aliases: ['材料', '材质', '规格', '规格型号', '材料规格', 'Material', 'Spec', 'Specification'],
  },
  {
    key: 'material_color',
    label: '颜色',
    type: 'text',
    aliases: ['材料颜色', '颜色', '表面颜色', 'Color', 'Colour'],
  },
  {
    key: 'surface_treatment',
    label: '后处理',
    type: 'text',
    aliases: ['后处理', '表面处理', '处理方式', 'Surface Treatment', 'Finish'],
  },
  {
    key: 'roughness',
    label: '粗糙度',
    type: 'text',
    aliases: ['粗糙度', '表面粗糙度', 'Ra', 'Roughness'],
  },
  {
    key: 'engraving_requirement',
    label: '雕刻要求',
    type: 'text',
    aliases: ['雕刻要求', '雕刻', '打标要求', 'Engraving'],
  },
  {
    key: 'quantity',
    label: '数量',
    type: 'number',
    required: true,
    aliases: ['数量', '零件数量', '订单数量', '需求数量', '加工数量', 'QTY', 'Qty', 'Quantity', 'Order Qty', '件数', 'pcs'],
    deny: ['单价', '总价', '金额', '重量', '净额'],
    hint: '必须是大于 0 的数字，可带千分位或单位（如 1,200 pcs）',
  },
  {
    key: 'unit_price',
    label: '单价',
    type: 'money',
    aliases: ['单价', '单价(¥)', '含税单价', '未税单价', 'Unit Price', 'Price', 'Unit Cost'],
    deny: ['总价', '金额', '净额', '合计'],
  },
  {
    key: 'total_price',
    label: '总价 / 金额',
    type: 'money',
    aliases: ['总价', '总价(¥)', '金额', '小计', '合价', 'Amount', 'Total', 'Total Price', 'Total Amount'],
    deny: ['净额', '税额', '单价'],
  },
  {
    key: 'order_date',
    label: '下单日期 / 接单日期',
    type: 'date',
    aliases: ['接单日期', '下单日期', '订单日期', '订单下达日期', '订单日期(接单日)', 'Order Date', 'PO Date', '下单时间'],
    deny: ['类型', '状态', '金额', '净额', '发货', '开票'],
  },
  {
    key: 'delivery_date',
    label: '交期 / 交货日期',
    type: 'date',
    aliases: ['交货日期', '交期', '要求交期', '订单交期', '客户交期', '货期', '交货期', 'Delivery Date', 'Due Date', 'ETA', 'Required Date'],
    deny: ['发货', '开票', '到货'],
    hint: '交期统一写入 delivery_date（同时同步 deadline，避免两套交期打架）',
  },
  {
    key: 'supplier',
    label: '供应商 / 外协厂',
    type: 'text',
    aliases: ['供应商', '厂商', '加工商', '外协厂', '外协单位', 'Vendor', 'Supplier'],
  },
  {
    key: 'remark_requirement',
    label: '备注要求',
    type: 'text',
    aliases: ['备注要求', '备注', '说明', '技术要求', 'Remark', 'Note', 'Notes', 'Comment'],
  },
  {
    key: 'customer_name',
    label: '客户名称',
    type: 'text',
    aliases: ['客户名称', '客户', '客户简称', '下单客户', 'Customer', 'Customer Name', 'Client'],
  },
  {
    key: 'priority',
    label: '优先级',
    type: 'text',
    aliases: ['优先级', '紧急程度', '紧急', 'Priority', 'Urgent'],
  },
  {
    key: 'image',
    label: '图片列',
    type: 'text',
    aliases: ['图片', '照片', '缩略图', '零件图片', 'Image', 'Photo', 'Picture', 'Thumbnail'],
    deny: ['类型', '编号', '数量', '名称', '规格'],
    hint: '仅用于识别，暂不入库（图片需单独上传）',
  },
]

/** 支持导入的业务域（后续采购/外协可在这里扩展） */
export const IMPORT_FIELD_SETS: Record<string, ImportFieldDef[]> = {
  orders: ORDER_IMPORT_FIELDS,
}

export function getFieldDefs(scope: string): ImportFieldDef[] {
  return IMPORT_FIELD_SETS[scope] || ORDER_IMPORT_FIELDS
}

export function getFieldDef(scope: string, key: string): ImportFieldDef | undefined {
  return getFieldDefs(scope).find((f) => f.key === key)
}

/** 必填字段 key 列表 */
export function getRequiredKeys(scope: string): string[] {
  return getFieldDefs(scope)
    .filter((f) => f.required)
    .map((f) => f.key)
}

/** 字段中文名（用于报错文案） */
export function fieldLabel(scope: string, key: string): string {
  return getFieldDef(scope, key)?.label || key
}
