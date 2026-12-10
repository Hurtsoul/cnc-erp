import { Injectable, Logger } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { getSupabaseClient } from '../storage/database/supabase-client';

interface ColumnConfig {
  key: string;
  title: string;
  width?: number;
}

interface EntityConfig {
  table: string;
  sheetName: string;
  select?: string;
  orderBy?: { column: string; ascending?: boolean };
  columns: ColumnConfig[];
  flatten?: (row: any) => Record<string, any>;
}

const ENTITY_CONFIG: Record<string, EntityConfig> = {
  orders: {
    table: 'orders',
    sheetName: '订单',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'order_no', title: '订单号', width: 26 },
      { key: 'customer_name', title: '客户', width: 20 },
      { key: 'product_name', title: '产品名称', width: 24 },
      { key: 'part_number', title: '零件号', width: 16 },
      { key: 'quantity', title: '数量', width: 10 },
      { key: 'priority', title: '优先级', width: 10 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'total_amount', title: '金额', width: 14 },
      { key: 'order_date', title: '下单日期', width: 14 },
      { key: 'deadline', title: '交期', width: 16 },
      { key: 'assigned_to', title: '负责人', width: 14 },
      { key: 'description', title: '备注', width: 30 },
      { key: 'created_at', title: '创建时间', width: 22 },
    ],
  },
  'order-items': {
    table: 'order_items',
    sheetName: '订单明细',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'po_no', title: 'PO订单号', width: 26 },
      { key: 'part_no', title: '零件号', width: 16 },
      { key: 'supplier', title: '供应商', width: 24 },
      { key: 'drawing_no', title: '图纸号', width: 20 },
      { key: 'material', title: '材料', width: 22 },
      { key: 'material_color', title: '材料颜色', width: 12 },
      { key: 'surface_treatment', title: '后处理', width: 18 },
      { key: 'roughness', title: '粗糙度', width: 12 },
      { key: 'quantity', title: '数量', width: 10 },
      { key: 'unit_price', title: '单价', width: 12 },
      { key: 'total_price', title: '总价', width: 12 },
      { key: 'order_date', title: '接单日期', width: 14 },
      { key: 'delivery_date', title: '交货日期', width: 14 },
      { key: 'remark_requirement', title: '备注要求', width: 28 },
    ],
  },
  purchase: {
    table: 'purchase_orders',
    sheetName: '采购单',
    select: '*, suppliers (name)',
    orderBy: { column: 'id', ascending: false },
    flatten: (row) => ({ ...row, supplier_name: row.suppliers?.name || '' }),
    columns: [
      { key: 'po_no', title: '采购单号', width: 26 },
      { key: 'supplier_name', title: '供应商', width: 24 },
      { key: 'order_date', title: '下单日期', width: 14 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'assigned_to', title: '负责人', width: 14 },
      { key: 'remark', title: '备注', width: 28 },
      { key: 'created_at', title: '创建时间', width: 22 },
    ],
  },
  'purchase-lines': {
    table: 'purchase_lines',
    sheetName: '采购明细',
    select: '*, purchase_orders (po_no)',
    orderBy: { column: 'id', ascending: false },
    flatten: (row) => ({ ...row, po_no: row.purchase_orders?.po_no || '' }),
    columns: [
      { key: 'po_no', title: '采购单号', width: 24 },
      { key: 'part_no', title: '零件号', width: 16 },
      { key: 'material', title: '材料种类', width: 22 },
      { key: 'material_size', title: '材料尺寸', width: 16 },
      { key: 'color', title: '颜色', width: 10 },
      { key: 'unit', title: '单位', width: 8 },
      { key: 'quantity', title: '数量', width: 10 },
      { key: 'unit_price', title: '单价', width: 12 },
      { key: 'amount', title: '金额', width: 12 },
      { key: 'tax_rate', title: '税率', width: 10 },
      { key: 'delivery_date', title: '交期', width: 14 },
      { key: 'receipt_status', title: '已入库', width: 10 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  outsource: {
    table: 'outsource_orders',
    sheetName: '外发加工',
    select: '*, suppliers (name), orders (order_no)',
    orderBy: { column: 'id', ascending: false },
    flatten: (row) => ({
      ...row,
      supplier_name: row.suppliers?.name || '',
      order_no: row.orders?.order_no || '',
    }),
    columns: [
      { key: 'order_no', title: '订单号', width: 24 },
      { key: 'part_id', title: '零件号', width: 16 },
      { key: 'supplier_name', title: '外发厂商', width: 22 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'quantity', title: '数量', width: 10 },
      { key: 'unit_price', title: '单价', width: 12 },
      { key: 'total_price', title: '金额', width: 12 },
      { key: 'sent_date', title: '外发日期', width: 14 },
      { key: 'returned_date', title: '回厂日期', width: 14 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  deliveries: {
    table: 'deliveries',
    sheetName: '包装发货',
    select: '*, orders (order_no)',
    orderBy: { column: 'id', ascending: false },
    flatten: (row) => ({ ...row, order_no: row.orders?.order_no || '' }),
    columns: [
      { key: 'order_no', title: '订单号', width: 24 },
      { key: 'delivery_no', title: '发货单号', width: 24 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'pack_date', title: '包装日期', width: 14 },
      { key: 'ship_date', title: '发货日期', width: 14 },
      { key: 'tracking_no', title: '物流单号', width: 20 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  invoices: {
    table: 'invoices',
    sheetName: '开票回款',
    select: '*, orders (order_no)',
    orderBy: { column: 'id', ascending: false },
    flatten: (row) => ({ ...row, order_no: row.orders?.order_no || '' }),
    columns: [
      { key: 'order_no', title: '订单号', width: 24 },
      { key: 'invoice_no', title: '发票号', width: 24 },
      { key: 'invoice_amount', title: '开票金额', width: 14 },
      { key: 'invoice_date', title: '开票日期', width: 14 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'received_date', title: '回款日期', width: 14 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  'part-costs': {
    table: 'part_costs',
    sheetName: '成本归集',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'part_id', title: '零件号', width: 16 },
      { key: 'material_cost', title: '材料成本', width: 12 },
      { key: 'processing_cost', title: '加工成本', width: 12 },
      { key: 'outsource_cost', title: '外发成本', width: 12 },
      { key: 'other_cost', title: '其他成本', width: 12 },
      { key: 'total_cost', title: '总成本', width: 12 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  parts: {
    table: 'parts',
    sheetName: '零件',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'part_id', title: '零件号', width: 16 },
      { key: 'part_no', title: '零件编号', width: 16 },
      { key: 'part_name', title: '零件名称', width: 24 },
      { key: 'drawing_no', title: '图纸号', width: 18 },
      { key: 'material', title: '材料', width: 20 },
      { key: 'material_color', title: '材料颜色', width: 12 },
      { key: 'remark', title: '备注', width: 28 },
    ],
  },
  suppliers: {
    table: 'suppliers',
    sheetName: '供应商',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'name', title: '供应商名称', width: 26 },
      { key: 'contact', title: '联系人', width: 14 },
      { key: 'phone', title: '电话', width: 16 },
      { key: 'address', title: '地址', width: 30 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  customers: {
    table: 'customers',
    sheetName: '客户',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'name', title: '客户名称', width: 26 },
      { key: 'contact', title: '联系人', width: 14 },
      { key: 'phone', title: '电话', width: 16 },
      { key: 'address', title: '地址', width: 30 },
      { key: 'remark', title: '备注', width: 26 },
    ],
  },
  employees: {
    table: 'employees',
    sheetName: '员工',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'employee_no', title: '工号', width: 14 },
      { key: 'name', title: '姓名', width: 14 },
      { key: 'role', title: '角色', width: 12 },
      { key: 'position', title: '岗位', width: 14 },
      { key: 'phone', title: '手机号', width: 16 },
      { key: 'is_active', title: '在职', width: 10 },
      { key: 'created_at', title: '入职时间', width: 22 },
    ],
  },
  schedules: {
    table: 'schedules',
    sheetName: '排程',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'order_id', title: '订单ID', width: 10 },
      { key: 'process_name', title: '工序', width: 18 },
      { key: 'machine_name', title: '设备', width: 16 },
      { key: 'operator_name', title: '负责人', width: 14 },
      { key: 'start_time', title: '开始时间', width: 20 },
      { key: 'end_time', title: '结束时间', width: 20 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'remark', title: '备注', width: 24 },
    ],
  },
  'production-records': {
    table: 'production_records',
    sheetName: '报工记录',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'order_id', title: '订单ID', width: 10 },
      { key: 'process_name', title: '工序', width: 18 },
      { key: 'quantity', title: '报工数量', width: 10 },
      { key: 'qualified_quantity', title: '合格数', width: 10 },
      { key: 'defect_quantity', title: '不良数', width: 10 },
      { key: 'record_time', title: '记录时间', width: 20 },
      { key: 'operator_name', title: '操作人', width: 14 },
    ],
  },
  'status-logs': {
    table: 'status_logs',
    sheetName: '状态留痕',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'order_id', title: '订单ID', width: 10 },
      { key: 'from_status', title: '原状态', width: 14 },
      { key: 'to_status', title: '新状态', width: 14 },
      { key: 'operator', title: '操作人', width: 14 },
      { key: 'note', title: '备注', width: 30 },
      { key: 'created_at', title: '时间', width: 22 },
    ],
  },
  processes: {
    table: 'order_processes',
    sheetName: '工序',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'order_id', title: '订单ID', width: 10 },
      { key: 'process_name', title: '工序', width: 18 },
      { key: 'sequence', title: '序', width: 6 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'machine_id', title: '设备ID', width: 10 },
      { key: 'employee_id', title: '员工ID', width: 10 },
      { key: 'operator_name', title: '操作人', width: 14 },
      { key: 'output_quantity', title: '产出数', width: 10 },
      { key: 'exception_quantity', title: '异常数', width: 10 },
      { key: 'start_time', title: '开始时间', width: 20 },
      { key: 'end_time', title: '结束时间', width: 20 },
      { key: 'notes', title: '备注', width: 24 },
    ],
  },
  shipments: {
    table: 'shipments',
    sheetName: '出货',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'shipment_no', title: '出货单号', width: 22 },
      { key: 'order_id', title: '订单ID', width: 10 },
      { key: 'shipment_date', title: '出货日期', width: 14 },
      { key: 'quantity', title: '数量', width: 10 },
      { key: 'logistics_company', title: '物流公司', width: 16 },
      { key: 'tracking_number', title: '运单号', width: 20 },
      { key: 'recipient', title: '收货人', width: 14 },
      { key: 'recipient_phone', title: '联系电话', width: 16 },
      { key: 'shipping_address', title: '收货地址', width: 30 },
      { key: 'status', title: '状态', width: 12 },
      { key: 'remark', title: '备注', width: 24 },
    ],
  },
  'customer-stock': {
    table: 'customer_stock_orders',
    sheetName: '客户在库',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'part_number', title: '料号', width: 22 },
      { key: 'part_name', title: '名称规格', width: 28 },
      { key: 'order_no', title: '托工制令', width: 18 },
      { key: 'vendor_name', title: '厂商', width: 18 },
      { key: 'stock_qty', title: '结存数量', width: 12 },
      { key: 'shippable_qty', title: '可缴数量', width: 12 },
      { key: 'stock_amount', title: '结存金额', width: 14 },
      { key: 'shippable_amount', title: '可缴金额', width: 14 },
      { key: 'reconcile_qty', title: '对账数量', width: 12 },
      { key: 'reconcile_status', title: '对账状态', width: 12 },
      { key: 'remark', title: '备注', width: 24 },
      { key: 'sync_time', title: '同步时间', width: 22 },
    ],
  },
  'operation-logs': {
    table: 'operation_logs',
    sheetName: '操作留痕',
    orderBy: { column: 'id', ascending: false },
    columns: [
      { key: 'created_at', title: '时间', width: 22 },
      { key: 'entity_type', title: '环节', width: 14 },
      { key: 'entity_no', title: '对象编号', width: 24 },
      { key: 'action', title: '动作', width: 12 },
      { key: 'summary', title: '摘要', width: 40 },
      { key: 'operator_id', title: '操作人ID', width: 10 },
      { key: 'operator_name', title: '操作人', width: 14 },
      { key: 'operator_role', title: '角色', width: 12 },
      { key: 'source', title: '来源', width: 12 },
      { key: 'batch_id', title: '批次号', width: 22 },
    ],
  },
};

@Injectable()
export class ExportDataService {
  private readonly logger = new Logger(ExportDataService.name);

  private formatValue(value: any): string | number {
    if (value === null || value === undefined) return '';
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (typeof value === 'object') return JSON.stringify(value);
    return value as string | number;
  }

  private async fetchAll(config: EntityConfig) {
    const supabase = getSupabaseClient();
    const pageSize = 1000;
    const rows: any[] = [];

    for (let page = 0; page < 50; page += 1) {
      let query = supabase
        .from(config.table)
        .select(config.select || '*')
        .range(page * pageSize, page * pageSize + pageSize - 1);

      if (config.orderBy) {
        query = query.order(config.orderBy.column, { ascending: config.orderBy.ascending ?? true });
      }

      const { data, error } = await query;
      if (error) throw error;
      if (!data || data.length === 0) break;
      rows.push(...data);
      if (data.length < pageSize) break;
    }

    return config.flatten ? rows.map(config.flatten) : rows;
  }

  listEntities() {
    return Object.keys(ENTITY_CONFIG);
  }

  async buildWorkbook(entity: string) {
    const config = ENTITY_CONFIG[entity];
    if (!config) throw new Error(`不支持的导出类型: ${entity}`);

    const rows = await this.fetchAll(config);
    const aoa: any[][] = [config.columns.map((column) => column.title)];
    rows.forEach((row) => {
      aoa.push(config.columns.map((column) => this.formatValue(row[column.key])));
    });

    const worksheet = XLSX.utils.aoa_to_sheet(aoa);
    worksheet['!cols'] = config.columns.map((column) => ({ wch: column.width || 16 }));

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, config.sheetName);
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    this.logger.log(`导出 ${entity} 共 ${rows.length} 行`);
    return { buffer, count: rows.length, sheetName: config.sheetName };
  }
}
