import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import * as xlsx from 'xlsx';
import { getSupabaseClient } from '../storage/database/supabase-client';

export type PurchaseCategory = 'material' | 'part';

export interface PurchaseRow {
  id?: number;
  po_no?: string | null;
  line_no?: string | null;
  category?: PurchaseCategory | string;
  seq?: number | null;
  supplier?: string | null;
  purchase_no?: string | null;
  order_date?: string | null;
  material_type?: string | null;
  color?: string | null;
  spec?: string | null;
  unit?: string | null;
  quantity?: number;
  unit_price?: number;
  amount?: number;
  tax_rate?: string | null;
  delivery_date?: string | null;
  remark?: string | null;
}

interface HeaderField {
  keys: string[];
  field: keyof PurchaseRow;
}

/** 列名 -> 字段映射（顺序敏感：更具体的列名放前面，避免「材料」误吞「材料尺寸」） */
const HEADER_FIELDS: HeaderField[] = [
  { keys: ['序号', '项次'], field: 'seq' },
  { keys: ['采购单号', '采购订单号', '采购单'], field: 'purchase_no' },
  { keys: ['原料厂商', '供应商', '厂商', '供货商'], field: 'supplier' },
  { keys: ['下单日期', '采购日期', '订购日期'], field: 'order_date' },
  { keys: ['零件号', '料号', '行项号'], field: 'line_no' },
  { keys: ['材料尺寸', '规格尺寸', '尺寸'], field: 'spec' },
  { keys: ['材料种类', '材质', '材料名称'], field: 'material_type' },
  { keys: ['颜色'], field: 'color' },
  { keys: ['单位'], field: 'unit' },
  { keys: ['数量'], field: 'quantity' },
  { keys: ['单价'], field: 'unit_price' },
  { keys: ['金额', '小计', '总价'], field: 'amount' },
  { keys: ['税率'], field: 'tax_rate' },
  { keys: ['交期', '交货日期'], field: 'delivery_date' },
  { keys: ['备注', '说明'], field: 'remark' },
];

const PO_PATTERN = /PO[-_ ]?[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*/;

function normalizeHeader(value: string): string {
  return String(value || '')
    .replace(/[\s\n\r]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .toLowerCase();
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = toText(value).replace(/[,，¥￥$\s]/g, '');
  if (!text) return 0;
  const num = Number(text);
  return Number.isFinite(num) ? num : 0;
}

function toMoneyText(value: number): string {
  return (Math.round(value * 100) / 100).toString();
}

/** 统一成 YYYY-MM-DD，兼容 Excel 序列号与各类字符串 */
function toDay(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && value > 1000 && value < 80000) {
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  }
  const text = toText(value)
    .replace(/年|月/g, '-')
    .replace(/日/g, '')
    .replace(/\//g, '-');
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }
  return null;
}

@Injectable()
export class PurchaseService {
  private readonly logger = new Logger(PurchaseService.name);

  /** 解析采购明细 Excel（原料 / 配件同一模板） */
  async parseSheet(buffer: Buffer) {
    let workbook: xlsx.WorkBook;
    try {
      workbook = xlsx.read(buffer, { type: 'buffer', cellDates: false, raw: false });
    } catch {
      throw new HttpException('Excel 解析失败，请确认文件格式为 .xlsx', HttpStatus.BAD_REQUEST);
    }
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new HttpException('Excel 中没有工作表', HttpStatus.BAD_REQUEST);
    const sheet = workbook.Sheets[sheetName];
    const matrix = xlsx.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false });

    const headerRowIndex = matrix.findIndex((row) => {
      const cells = (row || []).map((cell) => normalizeHeader(toText(cell)));
      const hasLine = cells.some((cell) => cell.includes('零件号') || cell.includes('料号'));
      const hasQty = cells.some((cell) => cell.includes('数量'));
      return hasLine && hasQty;
    });
    if (headerRowIndex < 0) {
      throw new HttpException(
        '没找到表头行，请确认表格包含「序号 / 原料厂商 / 采购单号 / 零件号 / 数量」等列',
        HttpStatus.BAD_REQUEST,
      );
    }

    const headerCells = (matrix[headerRowIndex] || []).map((cell) => normalizeHeader(toText(cell)));
    const columnMap = new Map<number, keyof PurchaseRow>();
    headerCells.forEach((cell, index) => {
      if (!cell) return;
      for (const field of HEADER_FIELDS) {
        if (field.keys.some((key) => cell.includes(normalizeHeader(key)))) {
          if (!Array.from(columnMap.values()).includes(field.field)) {
            columnMap.set(index, field.field);
          }
          return;
        }
      }
    });

    // 标题行：用于识别 PO 单号与类别（原料 / 配件）
    const titleText = matrix
      .slice(0, headerRowIndex)
      .map((row) => (row || []).map((cell) => toText(cell)).join(' '))
      .join(' ');
    const titleMatch = titleText.match(PO_PATTERN);
    let poNo = titleMatch ? titleMatch[0].replace(/[_ ]/g, '-').toUpperCase() : '';
    const category: PurchaseCategory = /配件|五金|标准件|螺/.test(titleText) ? 'part' : 'material';

    const items: PurchaseRow[] = [];
    const warnings: string[] = [];
    for (let rowIndex = headerRowIndex + 1; rowIndex < matrix.length; rowIndex += 1) {
      const raw = matrix[rowIndex] || [];
      const item: Record<string, unknown> = {};
      columnMap.forEach((field, col) => {
        item[field as string] = raw[col];
      });
      const lineNo = toText(item.line_no);
      const supplier = toText(item.supplier);
      const purchaseNo = toText(item.purchase_no);
      const materialType = toText(item.material_type);
      if (!lineNo && !supplier && !materialType) continue;

      const quantity = toNumber(item.quantity);
      const unitPrice = toNumber(item.unit_price);
      let amount = toNumber(item.amount);
      if (!amount && unitPrice) amount = Math.round(quantity * unitPrice * 100) / 100;

      if (!lineNo) warnings.push(`第 ${rowIndex + 1} 行缺少零件号，已归入「未关联料号」`);
      if (!unitPrice) warnings.push(`第 ${rowIndex + 1} 行（${lineNo || '未知料号'}）还没有单价，需等供应商报价`);

      items.push({
        po_no: poNo || null,
        line_no: lineNo || null,
        category,
        seq: toNumber(item.seq) || items.length + 1,
        supplier: supplier || null,
        purchase_no: purchaseNo || null,
        order_date: toDay(item.order_date),
        material_type: materialType || null,
        color: toText(item.color) || null,
        spec: toText(item.spec) || null,
        unit: toText(item.unit) || null,
        quantity,
        unit_price: unitPrice,
        amount,
        tax_rate: toText(item.tax_rate) || null,
        delivery_date: toDay(item.delivery_date),
        remark: toText(item.remark) || null,
      });
    }

    if (!items.length) {
      throw new HttpException('没有解析到有效采购行，请检查表格内容', HttpStatus.BAD_REQUEST);
    }

    const totalAmount = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return {
      sheet_name: sheetName,
      po_no: poNo,
      category,
      title: titleText.trim().slice(0, 120),
      count: items.length,
      total_amount: Math.round(totalAmount * 100) / 100,
      priced_count: items.filter((item) => Number(item.unit_price || 0) > 0).length,
      items,
      warnings: Array.from(new Set(warnings)).slice(0, 12),
    };
  }

  /** 提交采购明细（默认整表替换该 PO 的同类采购行，避免重复） */
  async commitImport(body: {
    po_no?: string;
    category?: PurchaseCategory | string;
    replace?: boolean;
    items?: PurchaseRow[];
  }) {
    const client = getSupabaseClient();
    const items = (body.items || []).filter((item) => item && (item.line_no || item.material_type));
    if (!items.length) throw new HttpException('没有可导入的采购明细', HttpStatus.BAD_REQUEST);
    let poNo = (body.po_no || items[0].po_no || '').toString().trim();
    if (!poNo) {
      // 配件采购表标题里往往只有料号，这里按料号反查订单归属的 PO
      const lineNos = items.map((item) => (item.line_no || '').toString().trim()).filter(Boolean);
      if (lineNos.length) {
        const { data: matched } = await client
          .from('order_items')
          .select('po_no')
          .in('item_no', lineNos)
          .limit(5);
        const found = (matched || []).map((row) => (row as { po_no?: string }).po_no).find(Boolean);
        if (found) poNo = found;
      }
    }
    if (!poNo) throw new HttpException('缺少 PO 单号，请在导入时选择或填写', HttpStatus.BAD_REQUEST);
    const category = (body.category || items[0].category || 'material') as PurchaseCategory;
    const now = new Date().toISOString();

    if (body.replace !== false) {
      const { error: deleteError } = await client
        .from('purchase_items')
        .delete()
        .eq('po_no', poNo)
        .eq('category', category);
      if (deleteError) {
        throw new HttpException(`清理旧采购记录失败: ${deleteError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
      }
    }

    const rows = items.map((item, index) => ({
      po_no: poNo,
      line_no: (item.line_no || '').toString().trim() || null,
      category,
      seq: Number(item.seq || index + 1),
      supplier: item.supplier || null,
      purchase_no: item.purchase_no || null,
      order_date: item.order_date || null,
      material_type: item.material_type || null,
      color: item.color || null,
      spec: item.spec || null,
      unit: item.unit || null,
      quantity: toNumber(item.quantity),
      unit_price: toNumber(item.unit_price),
      amount: toNumber(item.amount),
      tax_rate: item.tax_rate || null,
      delivery_date: item.delivery_date || null,
      remark: item.remark || null,
      updated_at: now,
    }));

    const { data: inserted, error } = await client.from('purchase_items').insert(rows).select('id');
    if (error) {
      throw new HttpException(`写入采购明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const totalAmount = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    this.logger.log(
      `[采购导入] ${poNo} ${category === 'part' ? '配件' : '原材料'} ${rows.length} 行，合计 ¥${toMoneyText(totalAmount)}`,
    );
    return {
      po_no: poNo,
      category,
      count: rows.length,
      total_amount: Math.round(totalAmount * 100) / 100,
      ids: (inserted || []).map((row) => (row as { id: number }).id),
    };
  }

  /** 手工新增一条采购成本（Excel 里没有的价格/临时采购也能补录） */
  async createItem(payload: PurchaseRow) {
    const client = getSupabaseClient();
    const poNo = toText(payload.po_no);
    const lineNo = toText(payload.line_no);
    if (!poNo) throw new HttpException('请选择 PO 单号', HttpStatus.BAD_REQUEST);
    if (!lineNo) throw new HttpException('请选择料号', HttpStatus.BAD_REQUEST);
    const category: PurchaseCategory = payload.category === 'part' ? 'part' : 'material';
    const quantity = toNumber(payload.quantity);
    if (quantity <= 0) throw new HttpException('数量必须大于 0', HttpStatus.BAD_REQUEST);
    const unitPrice = toNumber(payload.unit_price);
    const amountInput = toText(payload.amount);
    const amount = amountInput ? toNumber(amountInput) : Math.round(quantity * unitPrice * 100) / 100;

    const { data: siblings } = await client
      .from('purchase_items')
      .select('seq')
      .eq('po_no', poNo)
      .eq('line_no', lineNo)
      .eq('category', category);
    const seq = (siblings || []).reduce((max, row) => Math.max(max, Number((row as { seq?: number }).seq || 0)), 0) + 1;

    const now = new Date().toISOString();
    const row = {
      po_no: poNo,
      line_no: lineNo,
      category,
      seq,
      supplier: toText(payload.supplier) || null,
      purchase_no: toText(payload.purchase_no) || null,
      order_date: toDay(payload.order_date),
      material_type: toText(payload.material_type) || null,
      color: toText(payload.color) || null,
      spec: toText(payload.spec) || null,
      unit: toText(payload.unit) || null,
      quantity,
      unit_price: unitPrice,
      amount,
      tax_rate: toText(payload.tax_rate) || null,
      delivery_date: toDay(payload.delivery_date),
      remark: toText(payload.remark) || null,
      created_at: now,
      updated_at: now,
    };

    const { data, error } = await client.from('purchase_items').insert(row).select('*').single();
    if (error) throw new HttpException(`新增采购明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    this.logger.log(`[采购新增] ${poNo} ${lineNo} ${category} ${quantity}${row.unit || ''} ¥${toMoneyText(amount)}`);
    return data;
  }

  /** 采购明细查询 */
  async listItems(params: { poNo?: string; lineNo?: string; category?: string }) {
    const client = getSupabaseClient();
    let query = client.from('purchase_items').select('*').order('line_no', { ascending: true }).order('seq', { ascending: true });
    if (params.poNo) query = query.eq('po_no', params.poNo);
    if (params.lineNo) query = query.eq('line_no', params.lineNo);
    if (params.category) query = query.eq('category', params.category);
    const { data, error } = await query;
    if (error) throw new HttpException(`查询采购明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return data || [];
  }

  /** 批量更新采购明细（同一批字段，比如统一改供应商 / 统一改单价 / 统一改类别） */
  async batchUpdate(ids: number[], patch: PurchaseRow) {
    const list = (ids || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    if (!list.length) throw new HttpException('请选择要修改的采购明细', HttpStatus.BAD_REQUEST);
    const items: unknown[] = [];
    for (const id of list) {
      // 复用单条更新逻辑：单价变了会自动按「单价 × 数量」重算金额
      items.push(await this.updateItem(id, patch));
    }
    this.logger.log(`[采购批量修改] ${list.length} 行：${Object.keys(patch || {}).join('/')}`);
    return { count: list.length, items };
  }

  /** 批量删除采购明细 */
  /** 批量新增采购明细：逐条创建，返回成功数与失败明细 */
  async bulkCreateItems(rows: PurchaseRow[]) {
    const created: any[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || ({} as PurchaseRow)
      try {
        const item = await this.createItem(row)
        created.push(item)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '创建失败' })
      }
    }
    return { created: created.length, failed, items: created }
  }

  async batchDelete(ids: number[]) {
    const list = (ids || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    if (!list.length) throw new HttpException('请选择要删除的采购明细', HttpStatus.BAD_REQUEST);
    const client = getSupabaseClient();
    const { error } = await client.from('purchase_items').delete().in('id', list);
    if (error) throw new HttpException(`批量删除失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    this.logger.log(`[采购批量删除] ${list.length} 行`);
    return { count: list.length, ids: list };
  }

  /** 更新单条采购明细（报价回签后补单价/金额） */
  async updateItem(id: number, patch: PurchaseRow) {
    const client = getSupabaseClient();
    const { data: existing, error: findError } = await client
      .from('purchase_items')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (findError) throw new HttpException(`查询采购明细失败: ${findError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    if (!existing) throw new HttpException('采购明细不存在', HttpStatus.NOT_FOUND);

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const writable: Array<keyof PurchaseRow> = [
      'po_no', 'line_no', 'category', 'seq', 'supplier', 'purchase_no', 'order_date',
      'material_type', 'color', 'spec', 'unit', 'quantity', 'unit_price', 'amount',
      'tax_rate', 'delivery_date', 'remark',
    ];
    writable.forEach((field) => {
      if (patch[field] !== undefined) {
        update[field as string] = field === 'quantity' || field === 'unit_price' || field === 'amount'
          ? toNumber(patch[field])
          : patch[field];
      }
    });
    // 单价变了但没给金额时自动算金额
    if (patch.unit_price !== undefined && patch.amount === undefined) {
      const quantity = patch.quantity !== undefined ? toNumber(patch.quantity) : Number((existing as PurchaseRow).quantity || 0);
      update.amount = Math.round(quantity * toNumber(patch.unit_price) * 100) / 100;
    }

    const { data, error } = await client.from('purchase_items').update(update).eq('id', id).select('*').single();
    if (error) throw new HttpException(`更新采购明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return data;
  }

  async deleteItem(id: number) {
    const client = getSupabaseClient();
    const { error } = await client.from('purchase_items').delete().eq('id', id);
    if (error) throw new HttpException(`删除采购明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return { id };
  }

  /** 有采购记录的 PO 列表（下拉选项用） */
  async listPurchaseOrders() {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('purchase_items')
      .select('po_no, category, amount, line_no')
      .order('po_no', { ascending: false });
    if (error) throw new HttpException(`查询采购单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const map = new Map<string, { po_no: string; rows: number; lines: Set<string>; amount: number; has_material: boolean; has_part: boolean }>();
    (data || []).forEach((row) => {
      const record = row as { po_no?: string; category?: string; amount?: number; line_no?: string };
      const poNo = (record.po_no || '').trim();
      if (!poNo) return;
      if (!map.has(poNo)) {
        map.set(poNo, { po_no: poNo, rows: 0, lines: new Set<string>(), amount: 0, has_material: false, has_part: false });
      }
      const entry = map.get(poNo)!;
      entry.rows += 1;
      entry.amount += Number(record.amount || 0);
      if (record.line_no) entry.lines.add(record.line_no);
      if (record.category === 'part') entry.has_part = true;
      else entry.has_material = true;
    });

    // 订单里已经拆出来的 PO（哪怕还没有任何采购记录）也要出现在下拉里，
    // 否则新订单根本进不了成本核算页，无法补录成本
    const { data: orderItemRows } = await client.from('order_items').select('po_no, item_no');
    (orderItemRows || []).forEach((row) => {
      const record = row as { po_no?: string | null; item_no?: string | null };
      const poNo = (record.po_no || '').trim();
      if (!poNo) return;
      if (!map.has(poNo)) {
        map.set(poNo, { po_no: poNo, rows: 0, lines: new Set<string>(), amount: 0, has_material: false, has_part: false });
      }
      const entry = map.get(poNo)!;
      if (record.item_no) entry.lines.add(record.item_no.trim());
    });

    return Array.from(map.values())
      .map((entry) => ({
        po_no: entry.po_no,
        row_count: entry.rows,
        line_count: entry.lines.size,
        amount: Math.round(entry.amount * 100) / 100,
        has_material: entry.has_material,
        has_part: entry.has_part,
      }))
      .sort((a, b) => a.po_no.localeCompare(b.po_no));
  }

  /**
   * 成本核算：按料号把「销售额 - 材料成本 - 配件成本」算成毛利
   */
  async getCosting(poNo?: string) {
    const client = getSupabaseClient();

    let orderItemQuery = client
      .from('order_items')
      .select('id, order_id, po_no, item_no, drawing_no, quantity, unit_price, total_price, thumbnail_key, thumbnail_data, material, surface_treatment');
    if (poNo) orderItemQuery = orderItemQuery.eq('po_no', poNo);
    const { data: orderItemData, error: itemError } = await orderItemQuery;
    if (itemError) throw new HttpException(`查询零件明细失败: ${itemError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    let purchaseQuery = client.from('purchase_items').select('*');
    if (poNo) purchaseQuery = purchaseQuery.eq('po_no', poNo);
    const { data: purchaseData, error: purchaseError } = await purchaseQuery;
    if (purchaseError) throw new HttpException(`查询采购明细失败: ${purchaseError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const orderItems = (orderItemData || []) as Array<{
      id: number; order_id: number; po_no?: string | null; item_no?: string | null; drawing_no?: string | null;
      quantity?: number | null; unit_price?: number | null; total_price?: number | null;
      thumbnail_key?: string | null; thumbnail_data?: string | null; material?: string | null; surface_treatment?: string | null;
    }>;
    const purchases = (purchaseData || []) as PurchaseRow[];

    // 订单号映射（列表里展示 PO-料号 的订单号）
    const orderIdList = Array.from(new Set(orderItems.map((item) => item.order_id).filter(Boolean)));
    const orderNoMap = new Map<number, string>();
    if (orderIdList.length) {
      const { data: ordersData } = await client.from('orders').select('id, order_no').in('id', orderIdList);
      (ordersData || []).forEach((row) => {
        const record = row as { id: number; order_no: string };
        orderNoMap.set(record.id, record.order_no);
      });
    }

    const purchaseByLine = new Map<string, PurchaseRow[]>();
    purchases.forEach((row) => {
      const key = (row.line_no || '').trim() || '未关联料号';
      if (!purchaseByLine.has(key)) purchaseByLine.set(key, []);
      purchaseByLine.get(key)!.push(row);
    });

    const lines = orderItems.map((item) => {
      const lineNo = (item.item_no || '').trim();
      const rows = purchaseByLine.get(lineNo) || [];
      const materialCost = rows
        .filter((row) => (row.category || 'material') !== 'part')
        .reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const partCost = rows
        .filter((row) => (row.category || 'material') === 'part')
        .reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const quantity = Number(item.quantity || 0);
      const unitPrice = Number(item.unit_price || 0) || (quantity ? Number(item.total_price || 0) / quantity : 0);
      const revenue = Number(item.total_price || 0) || unitPrice * quantity;
      const totalCost = materialCost + partCost;
      const grossProfit = revenue - totalCost;
      const costPerUnit = quantity ? totalCost / quantity : 0;
      return {
        order_item_id: item.id,
        order_id: item.order_id,
        order_no: orderNoMap.get(item.order_id) || null,
        item_no: lineNo || null,
        drawing_no: item.drawing_no || null,
        material: item.material || null,
        thumbnail: item.thumbnail_data || (item.thumbnail_key ? null : null),
        quantity,
        unit_price: Math.round(unitPrice * 100) / 100,
        revenue: Math.round(revenue * 100) / 100,
        material_cost: Math.round(materialCost * 100) / 100,
        part_cost: Math.round(partCost * 100) / 100,
        total_cost: Math.round(totalCost * 100) / 100,
        cost_per_unit: Math.round(costPerUnit * 100) / 100,
        gross_profit: Math.round(grossProfit * 100) / 100,
        margin: revenue > 0 ? Math.round((grossProfit / revenue) * 1000) / 10 : 0,
        purchase_count: rows.length,
        purchases: rows,
      };
    });

    // 没有明细的采购行（料号对不上订单）也要露出来，避免成本漏算
    const orphanPurchases = purchases.filter((row) => {
      const key = (row.line_no || '').trim();
      return !key || !orderItems.some((item) => (item.item_no || '').trim() === key);
    });

    const summary = lines.reduce(
      (acc, line) => ({
        revenue: acc.revenue + line.revenue,
        material_cost: acc.material_cost + line.material_cost,
        part_cost: acc.part_cost + line.part_cost,
        total_cost: acc.total_cost + line.total_cost,
        gross_profit: acc.gross_profit + line.gross_profit,
        quantity: acc.quantity + line.quantity,
      }),
      { revenue: 0, material_cost: 0, part_cost: 0, total_cost: 0, gross_profit: 0, quantity: 0 },
    );
    const round = (value: number) => Math.round(value * 100) / 100;

    return {
      po_no: poNo || null,
      summary: {
        line_count: lines.length,
        quantity: round(summary.quantity),
        revenue: round(summary.revenue),
        material_cost: round(summary.material_cost),
        part_cost: round(summary.part_cost),
        total_cost: round(summary.total_cost),
        gross_profit: round(summary.gross_profit),
        gross_margin: summary.revenue > 0 ? Math.round((summary.gross_profit / summary.revenue) * 1000) / 10 : 0,
        cost_per_unit: summary.quantity ? round(summary.total_cost / summary.quantity) : 0,
        unpriced_count: purchases.filter((row) => Number(row.unit_price || 0) <= 0).length,
      },
      lines,
      orphan_purchases: orphanPurchases,
    };
  }
}
