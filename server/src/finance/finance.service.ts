import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import * as xlsx from 'xlsx';
import { getSupabaseClient } from '../storage/database/supabase-client';

export interface StatementItem {
  order_no?: string | null;
  inner_order_no?: string | null;
  order_type?: string | null;
  order_status?: string | null;
  order_total?: number;
  order_date?: string | null;
  ship_date?: string | null;
  invoice_date?: string | null;
  delivery_date?: string | null;
  part_no?: string | null;
  part_name?: string | null;
  material?: string | null;
  part_type?: string | null;
  quantity?: number;
  unit_price?: number;
  amount?: number;
  check_status?: string;
  check_note?: string | null;
  sys_quantity?: number | null;
  sys_unit_price?: number | null;
  sys_amount?: number | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

const COLUMN_ALIASES: Record<string, string[]> = {
  order_no: ['订单号', '销售订单号', '客户订单号', 'po号', 'po'],
  inner_order_no: ['内部订单号', '内部单号', '系统订单号'],
  order_type: ['订单类型', '类型'],
  order_status: ['订单状态', '状态'],
  order_total: ['订单总净额', '订单净额', '订单总额', '订单金额'],
  order_date: ['订单下达日期', '下单日期', '订单日期'],
  ship_date: ['订单发货日期', '发货日期'],
  invoice_date: ['订单开票日期', '开票日期'],
  delivery_date: ['订单交期', '交期'],
  part_no: ['零件id', '零件号', '料号', '零件编号'],
  part_name: ['零件名称', '产品名称', '品名'],
  material: ['材料', '材质'],
  part_type: ['零件类型', '类型细分'],
  quantity: ['零件数量', '数量'],
  unit_price: ['零件单价', '单价'],
  amount: ['零件总价', '总价', '金额', '小计'],
};

function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const cleaned = String(value).replace(/[,\s¥￥$元]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Excel 日期序列号 / 文本日期 → YYYY-MM-DD */
function toDay(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const parsed = xlsx.SSF.parse_date_code(value);
    if (!parsed) return null;
    const month = String(parsed.m).padStart(2, '0');
    const day = String(parsed.d).padStart(2, '0');
    return `${parsed.y}-${month}-${day}`;
  }
  const text = String(value).trim();
  if (!text) return null;
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const cn = text.match(/^(\d{4})年(\d{1,2})月(\d{1,2})/);
  if (cn) return `${cn[1]}-${cn[2].padStart(2, '0')}-${cn[3].padStart(2, '0')}`;
  // Excel 序列号以文本形式出现
  if (/^\d{5}$/.test(text)) {
    const parsed = xlsx.SSF.parse_date_code(Number(text));
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
  }
  // M/D/YY（Excel 默认短日期）
  const short = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (short) {
    const year = short[3].length === 2 ? `20${short[3]}` : short[3];
    return `${year}-${short[1].padStart(2, '0')}-${short[2].padStart(2, '0')}`;
  }
  return null;
}

function normalizeHeader(text: unknown): string {
  return String(text ?? '').replace(/[\s()（）*:：]/g, '').toLowerCase();
}

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  /** 解析供应商/销售财务对账单 */
  parseStatement(buffer: Buffer) {
    const workbook = xlsx.read(buffer, { type: 'buffer', cellDates: false });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new HttpException('文件里没有工作表', HttpStatus.BAD_REQUEST);
    const sheet = workbook.Sheets[sheetName];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true }) as any[][];
    if (!rows.length) throw new HttpException('表格内容为空', HttpStatus.BAD_REQUEST);

    // 找表头行：命中「订单号 + 数量/金额」这类关键列最多的一行
    let headerIndex = -1;
    let bestScore = 0;
    rows.slice(0, 10).forEach((row, index) => {
      const cells = row.map(normalizeHeader);
      let score = 0;
      if (cells.some((cell) => cell.includes('订单号'))) score += 3;
      if (cells.some((cell) => cell.includes('零件') && (cell.includes('id') || cell.includes('号')))) score += 2;
      if (cells.some((cell) => cell.includes('数量'))) score += 2;
      if (cells.some((cell) => cell.includes('单价') || cell.includes('总价') || cell.includes('金额'))) score += 2;
      if (score > bestScore) {
        bestScore = score;
        headerIndex = index;
      }
    });
    if (headerIndex < 0) throw new HttpException('没找到表头行，请确认是对账单格式', HttpStatus.BAD_REQUEST);

    const headers = rows[headerIndex].map((cell) => normalizeHeader(cell));
    const columnIndex: Record<string, number> = {};
    Object.entries(COLUMN_ALIASES).forEach(([field, aliases]) => {
      const found = headers.findIndex((header) => aliases.some((alias) => header === normalizeHeader(alias)));
      if (found >= 0) {
        columnIndex[field] = found;
        return;
      }
      const fuzzy = headers.findIndex((header) => aliases.some((alias) => header.includes(normalizeHeader(alias))));
      if (fuzzy >= 0) columnIndex[field] = fuzzy;
    });

    if (columnIndex.order_no === undefined) {
      throw new HttpException('对账单缺少「订单号」列', HttpStatus.BAD_REQUEST);
    }

    const warnings: string[] = [];
    const items: StatementItem[] = [];
    for (let i = headerIndex + 1; i < rows.length; i += 1) {
      const row = rows[i] || [];
      const orderNo = String(row[columnIndex.order_no] ?? '').trim();
      if (!orderNo) continue;
      const pick = (field: string) => (columnIndex[field] === undefined ? '' : row[columnIndex[field]]);
      const quantity = toNumber(pick('quantity'));
      const unitPrice = toNumber(pick('unit_price'));
      const amount = toNumber(pick('amount')) || Math.round(quantity * unitPrice * 100) / 100;
      const partNo = String(pick('part_no') ?? '').trim();
      if (!partNo) warnings.push(`第 ${i + 1} 行没有零件号，已跳过`);
      if (partNo && !amount) warnings.push(`第 ${i + 1} 行（${partNo}）没有金额`);
      items.push({
        order_no: orderNo,
        inner_order_no: String(pick('inner_order_no') ?? '').trim() || null,
        order_type: String(pick('order_type') ?? '').trim() || null,
        order_status: String(pick('order_status') ?? '').trim() || null,
        order_total: toNumber(pick('order_total')),
        order_date: toDay(pick('order_date')),
        ship_date: toDay(pick('ship_date')),
        invoice_date: toDay(pick('invoice_date')),
        delivery_date: toDay(pick('delivery_date')),
        part_no: partNo || null,
        part_name: String(pick('part_name') ?? '').trim() || null,
        material: String(pick('material') ?? '').trim() || null,
        part_type: String(pick('part_type') ?? '').trim() || null,
        quantity: Math.round(quantity * 100) / 100,
        unit_price: Math.round(unitPrice * 10000) / 10000,
        amount: Math.round(amount * 100) / 100,
      });
    }

    if (!items.length) throw new HttpException('没有解析到有效数据行', HttpStatus.BAD_REQUEST);

    const totalAmount = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    // 账期按最新一张单的开票/下达月份推断
    const monthSource = items
      .map((item) => item.invoice_date || item.order_date || null)
      .filter(Boolean)
      .sort() as string[];
    const period = monthSource.length ? monthSource[monthSource.length - 1].slice(0, 7) : null;

    return {
      sheet_name: sheetName,
      period,
      row_count: items.length,
      order_count: new Set(items.map((item) => item.order_no)).size,
      total_amount: Math.round(totalAmount * 100) / 100,
      items,
      warnings: warnings.slice(0, 20),
    };
  }

  /** 时间段过滤：默认按开票日期（无开票退回下单日期），也可指定日期类型 */
  private inRange(
    row: { invoice_date?: string | null; order_date?: string | null; ship_date?: string | null; delivery_date?: string | null },
    start?: string,
    end?: string,
    dateField?: string,
  ) {
    if (!start && !end) return true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const source = row as any;
    // 默认严格按开票日期；invoice_date_fallback 表示开票为空时退回下单日期
    const key = dateField || 'invoice_date';
    if (key === 'invoice_date_fallback') {
      const fallback = row.invoice_date || row.order_date || null;
      if (!fallback) return false;
      const day = String(fallback).slice(0, 10);
      if (start && day < start) return false;
      if (end && day > end) return false;
      return true;
    }
    const field = ['invoice_date', 'order_date', 'ship_date', 'delivery_date'].includes(key) ? key : 'invoice_date';
    const raw = source[field] || null;
    if (!raw) return false;
    const day = String(raw).slice(0, 10);
    if (start && day < start) return false;
    if (end && day > end) return false;
    return true;
  }

  /**
   * 读取系统里的零件明细，按「订单号 + 料号」索引。
   * 订单按料号拆单后 order_no 形如 PO号-料号，所以同时用 po_no 建一套索引。
   */
  private async loadSystemParts() {
    const client = getSupabaseClient();
    const { data: ordersData } = await client.from('orders').select('id, order_no, part_number');
    const { data: itemsData } = await client.from('order_items').select('order_id, po_no, item_no, quantity, unit_price, total_price');

    const orderMap = new Map<number, { order_no: string; part_number: string | null }>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (ordersData || []).forEach((row: any) => {
      orderMap.set(Number(row.id), { order_no: String(row.order_no || '').trim(), part_number: String(row.part_number || '').trim() || null });
    });

    const parts: Array<{ order_no: string; item_no: string; quantity: number; unit_price: number; amount: number }> = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (itemsData || []).forEach((row: any) => {
      const order = orderMap.get(Number(row.order_id));
      if (!order) return;
      const itemNo = String(row.item_no || '').trim() || order.part_number || '';
      if (!itemNo) return;
      const quantity = Number(row.quantity || 0);
      const unitPrice = Number(row.unit_price || 0);
      const amount = Number(row.total_price || 0) || Math.round(quantity * unitPrice * 100) / 100;
      const poNo = String(row.po_no || '').trim();
      // 主索引用 PO 号（对账单里的订单号），辅索引用系统订单号
      if (poNo) parts.push({ order_no: poNo, item_no: itemNo, quantity, unit_price: unitPrice, amount });
      parts.push({ order_no: order.order_no, item_no: itemNo, quantity, unit_price: unitPrice, amount });
    });

    return parts;
  }

  /** 与系统零件明细（order_items + orders）核对 */
  private async reconcileItems(rows: StatementItem[]) {
    const parts = await this.loadSystemParts();
    const systemMap = new Map<string, { quantity: number; unit_price: number; amount: number }>();
    parts.forEach((part) => {
      systemMap.set(`${part.order_no}::${part.item_no}`, {
        quantity: part.quantity,
        unit_price: part.unit_price,
        amount: part.amount,
      });
    });

    return rows.map((row) => {
      const key = `${(row.order_no || '').trim()}::${(row.part_no || '').trim()}`;
      const system = systemMap.get(key);
      const amount = Number(row.amount || 0);
      let checkStatus = 'matched';
      let checkNote: string | null = null;
      if (!system) {
        checkStatus = 'missing_in_system';
        checkNote = '系统里没有这个订单/料号';
      } else if (Math.abs(system.quantity - Number(row.quantity || 0)) > 0.001) {
        checkStatus = 'qty_diff';
        checkNote = `数量不一致：对账 ${row.quantity} / 系统 ${system.quantity}`;
      } else if (Math.abs(system.amount - amount) > 0.01) {
        checkStatus = 'amount_diff';
        checkNote = `金额不一致：对账 ${amount} / 系统 ${system.amount}`;
      }
      return {
        ...row,
        check_status: checkStatus,
        check_note: checkNote,
        sys_quantity: system ? system.quantity : null,
        sys_unit_price: system ? system.unit_price : null,
        sys_amount: system ? system.amount : null,
      };
    });
  }

  /** 导入对账单（含自动核对） */
  async importStatement(payload: { file_name?: string; statement_no?: string; period?: string; items?: StatementItem[] }) {
    const items = payload.items || [];
    if (!items.length) throw new HttpException('没有可导入的对账明细', HttpStatus.BAD_REQUEST);
    const client = getSupabaseClient();
    const period = payload.period || items[0]?.invoice_date?.slice(0, 7) || items[0]?.order_date?.slice(0, 7) || null;

    const reconciled = await this.reconcileItems(items);
    const matchedCount = reconciled.filter((row) => row.check_status === 'matched').length;
    const mismatchCount = reconciled.length - matchedCount;
    const totalAmount = reconciled.reduce((sum, row) => sum + Number(row.amount || 0), 0);

    const { data: statement, error: statementError } = await client
      .from('finance_statements')
      .insert({
        statement_no: payload.statement_no || payload.file_name || `对账单 ${period || ''}`.trim(),
        file_name: payload.file_name || null,
        period,
        row_count: reconciled.length,
        total_amount: Math.round(totalAmount * 100) / 100,
        matched_count: matchedCount,
        mismatch_count: mismatchCount,
      })
      .select('*')
      .single();
    if (statementError) throw new HttpException(`保存对账单失败: ${statementError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const records = reconciled.map((row) => ({
      statement_id: statement.id,
      period,
      order_no: row.order_no,
      inner_order_no: row.inner_order_no ?? null,
      order_type: row.order_type ?? null,
      order_status: row.order_status ?? null,
      order_total: row.order_total ?? 0,
      order_date: row.order_date ?? null,
      ship_date: row.ship_date ?? null,
      invoice_date: row.invoice_date ?? null,
      delivery_date: row.delivery_date ?? null,
      part_no: row.part_no ?? null,
      part_name: row.part_name ?? null,
      material: row.material ?? null,
      part_type: row.part_type ?? null,
      quantity: row.quantity ?? 0,
      unit_price: row.unit_price ?? 0,
      amount: row.amount ?? 0,
      sys_quantity: row.sys_quantity ?? null,
      sys_unit_price: row.sys_unit_price ?? null,
      sys_amount: row.sys_amount ?? null,
      check_status: row.check_status,
      check_note: row.check_note,
    }));

    // 去重：同一「订单号 + 料号」以本次导入为最新，覆盖旧记录
    const orderNos = Array.from(new Set(records.map((row) => row.order_no).filter(Boolean)));
    const existingMap = new Map<string, number>();
    if (orderNos.length) {
      const { data: existingRows } = await client
        .from('finance_statement_items')
        .select('id, order_no, part_no')
        .in('order_no', orderNos as string[]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (existingRows || []).forEach((row: any) => {
        existingMap.set(`${row.order_no}::${row.part_no ?? ''}`, Number(row.id));
      });
    }

    const toInsert: typeof records = [];
    const toUpdate: Array<{ id: number; record: (typeof records)[number] }> = [];
    records.forEach((record) => {
      const key = `${record.order_no}::${record.part_no ?? ''}`;
      const existingId = existingMap.get(key);
      if (existingId) {
        toUpdate.push({ id: existingId, record });
      } else {
        toInsert.push(record);
      }
    });

    for (const row of toUpdate) {
      const { error: updateError } = await client.from('finance_statement_items').update(row.record).eq('id', row.id);
      if (updateError) throw new HttpException(`更新对账明细失败: ${updateError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
    if (toInsert.length) {
      const { error: itemsError } = await client.from('finance_statement_items').insert(toInsert);
      if (itemsError) throw new HttpException(`保存对账明细失败: ${itemsError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    // 重算各对账单的统计数据，并清理已经没有任何明细的空账单
    await this.refreshStatementStats();

    return {
      statement_id: statement.id,
      created: toInsert.length,
      updated: toUpdate.length,
      period,
      row_count: records.length,
      total_amount: Math.round(totalAmount * 100) / 100,
      matched_count: matchedCount,
      mismatch_count: mismatchCount,
    };
  }

  /** 对账单列表 */
  /** 重算每张对账单的行数/金额/一致数，并删除空账单 */
  private async refreshStatementStats() {
    const client = getSupabaseClient();
    const { data: statements } = await client.from('finance_statements').select('id');
    for (const statement of (statements || []) as Array<{ id: number }>) {
      const { data: rows } = await client
        .from('finance_statement_items')
        .select('amount, check_status')
        .eq('statement_id', statement.id);
      const list = (rows || []) as Array<{ amount: number; check_status: string | null }>;
      if (!list.length) {
        await client.from('finance_statements').delete().eq('id', statement.id);
        continue;
      }
      const total = list.reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const matched = list.filter((row) => row.check_status === 'matched').length;
      await client
        .from('finance_statements')
        .update({
          row_count: list.length,
          total_amount: Math.round(total * 100) / 100,
          matched_count: matched,
          mismatch_count: list.length - matched,
        })
        .eq('id', statement.id);
    }
  }

  async listStatements(period?: string) {
    const client = getSupabaseClient();
    let query = client.from('finance_statements').select('*').order('id', { ascending: false });
    if (period) query = query.eq('period', period);
    const { data, error } = await query;
    if (error) throw new HttpException(`查询对账单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return data || [];
  }

  async deleteStatement(id: number) {
    const client = getSupabaseClient();
    const { error: itemError } = await client.from('finance_statement_items').delete().eq('statement_id', id);
    if (itemError) throw new HttpException(`删除对账明细失败: ${itemError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    const { error } = await client.from('finance_statements').delete().eq('id', id);
    if (error) throw new HttpException(`删除对账单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return { id };
  }

  /** 批量删除对账单 */
  async bulkDeleteStatements(ids: number[]) {
    const list = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    if (!list.length) return { deleted: 0, failed: [] };
    const client = getSupabaseClient();
    const { data: existing } = await client.from('finance_statements').select('id').in('id', list);
    const existingIds = new Set((existing || []).map((row: any) => Number(row.id)));
    const deleted: number[] = [];
    const failed: Array<{ index: number; reason: string }> = [];
    for (let index = 0; index < list.length; index += 1) {
      if (!existingIds.has(list[index])) {
        failed.push({ index: index + 1, reason: `对账单 ${list[index]} 不存在` });
        continue;
      }
      try {
        await this.deleteStatement(list[index]);
        deleted.push(list[index]);
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '删除失败' });
      }
    }
    return { deleted: deleted.length, failed };
  }

  /** 对账明细 + 差异汇总 + 系统侧漏对账订单 */
  async getReconcile(params?: { period?: string; start?: string; end?: string; dateField?: string }) {
    const { period, start, end, dateField } = params || {};
    const client = getSupabaseClient();
    let query = client.from('finance_statement_items').select('*').order('order_no', { ascending: true });
    if (period && !start && !end) query = query.eq('period', period);
    const { data, error } = await query;
    if (error) throw new HttpException(`查询对账明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allRows = (data || []) as any[];
    const rows = allRows.filter((row) => this.inRange(row, start, end, dateField));

    const statementTotal = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const materialTotal = rows.reduce((sum, row) => sum + Number(row.sys_amount || 0), 0);
    const diffRows = rows.filter((row) => row.check_status !== 'matched');
    const checkedKeys = new Set(rows.map((row) => `${(row.order_no || '').trim()}::${(row.part_no || '').trim()}`));

    // 系统里有、但这张对账单没列出来的料号（漏开票/漏对账）
    const statementOrderNos = new Set(rows.map((row) => (row.order_no || '').trim()).filter(Boolean));
    const systemParts = await this.loadSystemParts();
    const seenMissing = new Set<string>();
    const missingInStatement: Array<{ order_no: string; item_no: string; quantity: number; amount: number }> = [];
    systemParts.forEach((part) => {
      if (!statementOrderNos.has(part.order_no)) return;
      const key = `${part.order_no}::${part.item_no}`;
      if (checkedKeys.has(key) || seenMissing.has(key)) return;
      seenMissing.add(key);
      missingInStatement.push({ order_no: part.order_no, item_no: part.item_no, quantity: part.quantity, amount: part.amount });
    });

    return {
      period: start || end ? null : period || null,
      range: start || end ? { start: start || null, end: end || null, date_field: dateField || 'invoice_date' } : null,
      summary: {
        row_count: rows.length,
        order_count: new Set(rows.map((row) => row.order_no)).size,
        statement_total: Math.round(statementTotal * 100) / 100,
        system_total: Math.round(materialTotal * 100) / 100,
        matched_count: rows.length - diffRows.length,
        mismatch_count: diffRows.length,
        missing_in_statement_count: missingInStatement.length,
      },
      rows,
      missing_in_statement: missingInStatement,
    };
  }

  /** 财务统计：对账销售额 - 采购成本 = 毛利（按料号匹配 purchase_items） */
  async getSummary(params?: { period?: string; start?: string; end?: string; dateField?: string }) {
    const { period, start, end, dateField } = params || {};
    const client = getSupabaseClient();
    let query = client.from('finance_statement_items').select('*');
    if (period && !start && !end) query = query.eq('period', period);
    const { data, error } = await query;
    if (error) throw new HttpException(`查询对账明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allRows = (data || []) as any[];
    const rows = allRows.filter((row) => this.inRange(row, start, end, dateField));

    const { data: purchaseData } = await client.from('purchase_items').select('line_no, category, quantity, unit_price, amount');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const purchaseRows = (purchaseData || []) as any[];

    const costByPart = new Map<string, { material: number; part: number; priced: boolean }>();
    purchaseRows.forEach((row) => {
      const key = String(row.line_no || '').trim();
      if (!key) return;
      const entry = costByPart.get(key) || { material: 0, part: 0, priced: false };
      const amount = Number(row.amount || 0);
      if ((row.category || 'material') === 'part') entry.part += amount;
      else entry.material += amount;
      if (Number(row.unit_price || 0) > 0) entry.priced = true;
      costByPart.set(key, entry);
    });

    // 按订单聚合
    const orderMap = new Map<string, {
      order_no: string; part_count: number; quantity: number; revenue: number;
      material_cost: number; part_cost: number; status: string | null;
      order_date: string | null; ship_date: string | null; invoice_date: string | null; delivery_date: string | null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      parts: any[];
    }>();
    rows.forEach((row) => {
      const orderNo = String(row.order_no || '').trim();
      if (!orderNo) return;
      const entry = orderMap.get(orderNo) || {
        order_no: orderNo, part_count: 0, quantity: 0, revenue: 0,
        material_cost: 0, part_cost: 0, status: row.order_status || null,
        order_date: row.order_date || null, ship_date: row.ship_date || null,
        invoice_date: row.invoice_date || null, delivery_date: row.delivery_date || null, parts: [] as any[],
      };
      const cost = costByPart.get(String(row.part_no || '').trim());
      entry.part_count += 1;
      entry.quantity += Number(row.quantity || 0);
      entry.revenue += Number(row.amount || 0);
      entry.material_cost += cost ? cost.material : 0;
      entry.part_cost += cost ? cost.part : 0;
      entry.parts.push({
        part_no: row.part_no,
        part_name: row.part_name,
        material: row.material,
        quantity: Number(row.quantity || 0),
        unit_price: Number(row.unit_price || 0),
        amount: Number(row.amount || 0),
        material_cost: cost ? Math.round(cost.material * 100) / 100 : 0,
        part_cost: cost ? Math.round(cost.part * 100) / 100 : 0,
        priced: cost ? cost.priced : false,
      });
      orderMap.set(orderNo, entry);
    });

    const orders = Array.from(orderMap.values()).map((entry) => {
      const totalCost = entry.material_cost + entry.part_cost;
      const grossProfit = entry.revenue - totalCost;
      return {
        ...entry,
        revenue: Math.round(entry.revenue * 100) / 100,
        material_cost: Math.round(entry.material_cost * 100) / 100,
        part_cost: Math.round(entry.part_cost * 100) / 100,
        total_cost: Math.round(totalCost * 100) / 100,
        gross_profit: Math.round(grossProfit * 100) / 100,
        margin: entry.revenue > 0 ? Math.round((grossProfit / entry.revenue) * 1000) / 10 : 0,
        unpriced_parts: entry.parts.filter((part) => !part.priced).length,
      };
    }).sort((a, b) => b.revenue - a.revenue);

    const summary = orders.reduce(
      (acc, order) => ({
        revenue: acc.revenue + order.revenue,
        material_cost: acc.material_cost + order.material_cost,
        part_cost: acc.part_cost + order.part_cost,
        total_cost: acc.total_cost + order.total_cost,
        gross_profit: acc.gross_profit + order.gross_profit,
        part_count: acc.part_count + order.part_count,
        quantity: acc.quantity + order.quantity,
        unpriced_parts: acc.unpriced_parts + order.unpriced_parts,
      }),
      { revenue: 0, material_cost: 0, part_cost: 0, total_cost: 0, gross_profit: 0, part_count: 0, quantity: 0, unpriced_parts: 0 },
    );

    return {
      period: period || null,
      summary: {
        order_count: orders.length,
        part_count: summary.part_count,
        quantity: Math.round(summary.quantity * 100) / 100,
        revenue: Math.round(summary.revenue * 100) / 100,
        material_cost: Math.round(summary.material_cost * 100) / 100,
        part_cost: Math.round(summary.part_cost * 100) / 100,
        total_cost: Math.round(summary.total_cost * 100) / 100,
        gross_profit: Math.round(summary.gross_profit * 100) / 100,
        gross_margin: summary.revenue > 0 ? Math.round((summary.gross_profit / summary.revenue) * 1000) / 10 : 0,
        unpriced_parts: summary.unpriced_parts,
      },
      orders,
    };
  }

  /** 员工贡献统计：按人汇总工序数、产出件数、参与订单、工时 */
  async getEmployeeContribution(params?: { period?: string; start?: string; end?: string }) {
    const { period, start, end } = params || {};
    const client = getSupabaseClient();
    let query = client
      .from('order_processes')
      .select('id, order_id, process_name, status, employee_id, operator_name, output_quantity, start_time, end_time');
    if (start) {
      query = query.gte('start_time', `${start}T00:00:00`);
    } else if (period) {
      query = query.gte('start_time', `${period}-01`).lt('start_time', `${period}-32`);
    }
    if (end) {
      query = query.lte('start_time', `${end}T23:59:59`);
    }
    const { data, error } = await query;
    if (error) throw new HttpException(`查询工序记录失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const processes = (data || []) as any[];

    const { data: employeeData } = await client.from('employees').select('id, name, employee_no, position, team, is_active');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const employees = (employeeData || []) as any[];
    const employeeMap = new Map<number, { name: string; employee_no: string | null; position: string | null; team: string | null }>();
    employees.forEach((employee) => {
      employeeMap.set(Number(employee.id), {
        name: employee.name,
        employee_no: employee.employee_no,
        position: employee.position,
        team: employee.team,
      });
    });

    const orderIds = Array.from(new Set(processes.map((row) => row.order_id).filter(Boolean)));
    const orderNoMap = new Map<number, string>();
    if (orderIds.length) {
      const { data: orderData } = await client.from('orders').select('id, order_no').in('id', orderIds);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (orderData || []).forEach((row: any) => orderNoMap.set(row.id, row.order_no));
    }

    const stats = new Map<number, {
      employee_id: number | null;
      name: string;
      employee_no: string | null;
      position: string | null;
      team: string | null;
      process_count: number;
      completed_count: number;
      output_quantity: number;
      exception_count: number;
      order_set: Set<string>;
      minutes: number;
    }>();

    const ensure = (employeeId: number | null, operatorName: string | null) => {
      const id = employeeId ? Number(employeeId) : null;
      const key = id ?? -1;
      if (!stats.has(key)) {
        const info = id ? employeeMap.get(id) : undefined;
        stats.set(key, {
          employee_id: id,
          name: info?.name || operatorName || '未指定操作人',
          employee_no: info?.employee_no || null,
          position: info?.position || null,
          team: info?.team || null,
          process_count: 0,
          completed_count: 0,
          output_quantity: 0,
          exception_count: 0,
          order_set: new Set<string>(),
          minutes: 0,
        });
      }
      return stats.get(key)!;
    };

    processes.forEach((row) => {
      const entry = ensure(row.employee_id || null, row.operator_name || null);
      entry.process_count += 1;
      if (row.status === 'completed') entry.completed_count += 1;
      if (row.status === 'exception') entry.exception_count += 1;
      entry.output_quantity += Number(row.output_quantity || 0);
      const orderNo = row.order_id ? orderNoMap.get(row.order_id) : null;
      if (orderNo) entry.order_set.add(orderNo);
      if (row.start_time && row.end_time) {
        const start = new Date(row.start_time).getTime();
        const end = new Date(row.end_time).getTime();
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
          entry.minutes += Math.round((end - start) / 60000);
        }
      }
    });

    const list = Array.from(stats.values())
      .map((entry) => ({
        employee_id: entry.employee_id,
        name: entry.name,
        employee_no: entry.employee_no,
        position: entry.position,
        team: entry.team,
        process_count: entry.process_count,
        completed_count: entry.completed_count,
        exception_count: entry.exception_count,
        output_quantity: entry.output_quantity,
        order_count: entry.order_set.size,
        hours: Math.round((entry.minutes / 60) * 10) / 10,
      }))
      .sort((a, b) => b.output_quantity - a.output_quantity);

    return { period: period || null, list };
  }

  /** 修正单条对账明细（人工核对结果 / 备注） */
  async updateItem(id: number, patch: { check_status?: string; check_note?: string; quantity?: number; unit_price?: number; amount?: number }) {
    const client = getSupabaseClient();
    const update: Record<string, unknown> = {};
    if (patch.check_status !== undefined) update.check_status = patch.check_status;
    if (patch.check_note !== undefined) update.check_note = patch.check_note;
    if (patch.quantity !== undefined) update.quantity = toNumber(patch.quantity);
    if (patch.unit_price !== undefined) update.unit_price = toNumber(patch.unit_price);
    if (patch.amount !== undefined) update.amount = toNumber(patch.amount);
    if (!Object.keys(update).length) throw new HttpException('没有要修改的内容', HttpStatus.BAD_REQUEST);
    const { data, error } = await client.from('finance_statement_items').update(update).eq('id', id).select('*').single();
    if (error) throw new HttpException(`更新对账明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return data;
  }
}
