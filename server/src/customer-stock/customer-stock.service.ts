import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { ErpEnnerService, ErpStockRow } from './erp-enner.service';

interface PriceRow {
  part_number: string;
  unit_price: number | null;
  price_source: string | null;
  remark: string | null;
}

export interface StockRowRecord extends ErpStockRow {
  id: number;
  partner_code: string;
  snapshot_date: string;
  part_number: string;
  balance_qty: number;
  can_ship_qty: number;
  shipped_pending: number;
  actual_issue_qty: number;
  unit_price?: number | null;
  price_source?: string | null;
  balance_amount?: number | null;
  can_ship_amount?: number | null;
  reconcile_qty?: number | null;
  reconcile_status?: string | null;
  remark?: string | null;
  diff_qty?: number | null;
}

const CUSTOMER_NAME = '恩耐尔';

export interface DiffItem {
  type: string;
  severity: 'error' | 'warning' | 'info';
  part_number: string;
  tw_no: string;
  tw_date: string | null;
  balance_qty: number;
  can_ship_qty: number;
  message: string;
}

function todayInShanghai(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

@Injectable()
export class CustomerStockService {
  private readonly logger = new Logger(CustomerStockService.name);
  private supabase = getSupabaseClient();

  constructor(private readonly erp: ErpEnnerService) {}

  /** 单价表：料号 → 单价 */
  private async getPriceMap(): Promise<Map<string, PriceRow>> {
    const { data } = await this.supabase
      .from('customer_part_prices')
      .select('part_number, unit_price, price_source, remark')
      .eq('customer_name', CUSTOMER_NAME);
    return new Map(
      (data || []).map((row: PriceRow) => [String(row.part_number).trim(), row] as [string, PriceRow]),
    );
  }

  private attachPrice(rows: StockRowRecord[], prices: Map<string, PriceRow>): StockRowRecord[] {
    return rows.map((row) => {
      const price = prices.get(String(row.part_number).trim());
      const unitPrice = price?.unit_price ?? null;
      const balance = Number(row.balance_qty) || 0;
      const canShip = Number(row.can_ship_qty) || 0;
      const reconcileQty =
        row.reconcile_qty === null || row.reconcile_qty === undefined ? null : Number(row.reconcile_qty);
      return {
        ...row,
        unit_price: unitPrice,
        price_source: price?.price_source || (unitPrice === null ? '未定价' : '确定价'),
        balance_amount: unitPrice === null ? null : round2(balance * unitPrice),
        can_ship_amount: unitPrice === null ? null : round2(canShip * unitPrice),
        reconcile_qty: reconcileQty,
        reconcile_status: row.reconcile_status || 'pending',
        diff_qty: reconcileQty === null || Number.isNaN(reconcileQty) ? null : round2(balance - reconcileQty),
      };
    });
  }

  private buildSummary(rows: StockRowRecord[]) {
    const partSet = new Set(rows.map((r) => String(r.part_number).trim()));
    const twSet = new Set(rows.map((r) => String(r.tw_no).trim()));
    let totalBalance = 0;
    let totalCanShip = 0;
    let totalBalanceAmount = 0;
    let totalCanShipAmount = 0;
    let unpricedParts = 0;
    let shippedPendingQty = 0;
    let reconciledRows = 0;
    let reconcileDiffQty = 0;
    const partAmountSeen = new Set<string>();

    for (const row of rows) {
      totalBalance += Number(row.balance_qty) || 0;
      totalCanShip += Number(row.can_ship_qty) || 0;
      shippedPendingQty += Number(row.shipped_pending) || 0;
      if (row.balance_amount !== null && row.balance_amount !== undefined) {
        totalBalanceAmount += row.balance_amount;
      }
      if (row.can_ship_amount !== null && row.can_ship_amount !== undefined) {
        totalCanShipAmount += row.can_ship_amount;
      }
      const key = String(row.part_number).trim();
      if ((row.unit_price === null || row.unit_price === undefined) && !partAmountSeen.has(key)) {
        partAmountSeen.add(key);
        unpricedParts += 1;
      }
      if (row.reconcile_status === 'confirmed') {
        reconciledRows += 1;
      }
      if (row.diff_qty !== null && row.diff_qty !== undefined) {
        reconcileDiffQty += Number(row.diff_qty) || 0;
      }
    }

    return {
      rowCount: rows.length,
      partCount: partSet.size,
      twCount: twSet.size,
      totalBalance: round2(totalBalance),
      totalCanShip: round2(totalCanShip),
      totalBalanceAmount: round2(totalBalanceAmount),
      totalCanShipAmount: round2(totalCanShipAmount),
      shippedPendingQty: round2(shippedPendingQty),
      unpricedParts,
      reconciledRows,
      pendingRows: rows.length - reconciledRows,
      reconcileDiffQty: round2(reconcileDiffQty),
      snapshotDate: rows[0]?.snapshot_date || todayInShanghai(),
    };
  }

  /** 从恩耐尔 ERP 拉取在制数据并覆盖本地快照 */
  async sync() {
    const { html, cfg } = await this.erp.fetchStockHtml();
    const parsed = this.erp.parseRows(html, cfg);
    if (parsed.length === 0) {
      throw new Error('未从恩耐尔 ERP 解析到任何在制记录，已中止同步');
    }
    const snapshotDate = todayInShanghai();

    // 上一次快照（用于计算新增/变动/消失）
    const { data: prevRows } = await this.supabase
      .from('customer_stock_orders')
      .select('tw_no, part_number, balance_qty, can_ship_qty')
      .eq('partner_code', cfg.cus);
    const prevMap = new Map<string, { balance_qty: number; can_ship_qty: number }>(
      (prevRows || []).map((row: Record<string, unknown>) => [
        `${String(row.tw_no)}||${String(row.part_number)}`,
        { balance_qty: Number(row.balance_qty) || 0, can_ship_qty: Number(row.can_ship_qty) || 0 },
      ]),
    );

    let added = 0;
    let changed = 0;
    const nextKeys = new Set<string>();
    for (const row of parsed) {
      const key = `${row.tw_no}||${row.part_number}`;
      nextKeys.add(key);
      const prev = prevMap.get(key);
      if (!prev) added += 1;
      else if (
        prev.balance_qty !== row.balance_qty ||
        prev.can_ship_qty !== row.can_ship_qty
      ) {
        changed += 1;
      }
    }
    const removed = Array.from(prevMap.keys()).filter((key) => !nextKeys.has(key)).length;

    // 增量同步：按唯一键 upsert，保留人工对账数据（对账数量/状态/备注不会因同步被覆盖）
    const syncedAt = new Date().toISOString();
    const payload = parsed.map((row) => ({
      ...row,
      partner_code: cfg.cus,
      snapshot_date: snapshotDate,
      synced_at: syncedAt,
    }));
    for (let i = 0; i < payload.length; i += 200) {
      const chunk = payload.slice(i, i + 200);
      const { error } = await this.supabase
        .from('customer_stock_orders')
        .upsert(chunk, { onConflict: 'partner_code,tw_no,part_number' });
      if (error) throw new Error(`写入在库快照失败: ${error.message}`);
    }

    // 清理本供应商本次已不存在于 ERP 的行
    const { data: currentRows } = await this.supabase
      .from('customer_stock_orders')
      .select('id, tw_no, part_number')
      .eq('partner_code', cfg.cus);
    const staleIds = (currentRows || [])
      .filter((row: Record<string, unknown>) => !nextKeys.has(`${String(row.tw_no)}||${String(row.part_number)}`))
      .map((row: Record<string, unknown>) => Number(row.id));
    if (staleIds.length > 0) {
      const { error: cleanError } = await this.supabase
        .from('customer_stock_orders')
        .delete()
        .in('id', staleIds);
      if (cleanError) throw new Error(`清理失效快照失败: ${cleanError.message}`);
    }

    const prices = await this.getPriceMap();
    const withPrice = this.attachPrice(
      payload.map((row, index) => ({ ...row, id: index }) as StockRowRecord),
      prices,
    );
    const summary = this.buildSummary(withPrice);

    const message =
      `新增 ${added} 行 / 变动 ${changed} 行 / 消失 ${removed} 行` +
      (summary.unpricedParts > 0 ? `，${summary.unpricedParts} 个料号未维护单价` : '');

    await this.supabase.from('customer_stock_sync_logs').insert({
      customer_name: CUSTOMER_NAME,
      partner_code: cfg.cus,
      snapshot_date: snapshotDate,
      row_count: summary.rowCount,
      part_count: summary.partCount,
      tw_count: summary.twCount,
      total_balance: summary.totalBalance,
      total_can_ship: summary.totalCanShip,
      total_amount: summary.totalBalanceAmount,
      source: 'erp',
      status: 'success',
      message,
    });

    this.logger.log(`[客户在库] 同步完成：${message}`);
    return {
      code: 200,
      msg: '同步成功',
      data: { ...summary, added, changed, removed, message, syncedAt },
    };
  }

  /** 每天 07:30 自动从恩耐尔 ERP 同步在库数据，彻底免去人工导入导出 */
  @Cron('0 30 7 * * *', { timeZone: 'Asia/Shanghai' })
  async autoSync() {
    try {
      const result = await this.sync();
      this.logger.log(`[客户在库] 定时同步完成：${result.data.message}`);
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`[客户在库] 定时同步失败：${message}`);
      await this.supabase.from('customer_stock_sync_logs').insert({
        customer_name: CUSTOMER_NAME,
        partner_code: '2036HM',
        snapshot_date: todayInShanghai(),
        source: 'cron',
        status: 'failed',
        message,
      });
    }
  }

  /** 在库明细（含单价、金额与汇总） */
  async getRows(keyword?: string) {
    let query = this.supabase
      .from('customer_stock_orders')
      .select('*')
      .order('part_number', { ascending: true })
      .order('tw_no', { ascending: true });
    const kw = (keyword || '').trim();
    if (kw) {
      query = query.or(
        `part_number.ilike.%${kw}%,part_spec.ilike.%${kw}%,tw_no.ilike.%${kw}%,pickup_part.ilike.%${kw}%`,
      );
    }
    const { data, error } = await query;
    if (error) throw new Error(`查询在库明细失败: ${error.message}`);

    const prices = await this.getPriceMap();
    const rows = this.attachPrice((data || []) as StockRowRecord[], prices);

    // 与订单/零件档案建立关联，便于从在库直接看生产进度
    const partNumbers = Array.from(new Set(rows.map((row) => String(row.part_number || '').trim()))).filter(Boolean);
    const linkedOrders = new Map<string, { order_no: string; status: string }>();
    if (partNumbers.length) {
      const { data: orders } = await this.supabase
        .from('orders')
        .select('order_no, part_number, status, created_at')
        .in('part_number', partNumbers)
        .order('created_at', { ascending: false });
      for (const order of (orders || []) as Array<Record<string, any>>) {
        const key = String(order.part_number || '').trim();
        if (key && !linkedOrders.has(key)) {
          linkedOrders.set(key, { order_no: order.order_no, status: order.status });
        }
      }
    }
    const enrichedRows = rows.map((row) => {
      const linked = linkedOrders.get(String(row.part_number || '').trim());
      return {
        ...row,
        linked_order_no: linked?.order_no || null,
        linked_order_status: linked?.status || null,
      };
    });
    const { data: logs } = await this.supabase
      .from('customer_stock_sync_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1);

    return {
      code: 200,
      msg: 'success',
      data: {
        rows: enrichedRows,
        summary: this.buildSummary(rows),
        lastSync: logs?.[0] || null,
      },
    };
  }

  /** 差异核对：ERP 在库数据 vs 本系统主数据 */
  async getDiff() {
    const { data, error } = await this.supabase.from('customer_stock_orders').select('*');
    if (error) throw new Error(`读取在库快照失败: ${error.message}`);
    const rows = (data || []) as StockRowRecord[];

    const prices = await this.getPriceMap();
    const [{ data: parts }, { data: orders }] = await Promise.all([
      this.supabase.from('parts').select('part_no'),
      this.supabase.from('orders').select('order_no, part_number'),
    ]);
    const partSet = new Set(
      (parts || []).map((p: Record<string, unknown>) => String(p.part_no || '').trim()).filter(Boolean),
    );
    const orderNoSet = new Set(
      (orders || []).map((o: Record<string, unknown>) => String(o.order_no || '').trim()).filter(Boolean),
    );
    const orderPartSet = new Set(
      (orders || [])
        .map((o: Record<string, unknown>) => String(o.part_number || '').trim())
        .filter(Boolean),
    );

    const items: DiffItem[] = [];
    const missingPartSeen = new Set<string>();
    const unpricedSeen = new Set<string>();

    for (const row of rows) {
      const partNumber = String(row.part_number || '').trim();
      const twNo = String(row.tw_no || '').trim();
      const balance = Number(row.balance_qty) || 0;
      const canShip = Number(row.can_ship_qty) || 0;

      if (!partSet.has(partNumber) && !missingPartSeen.has(partNumber)) {
        missingPartSeen.add(partNumber);
        items.push({
          type: 'missing_part',
          severity: 'warning',
          part_number: partNumber,
          tw_no: twNo,
          tw_date: row.tw_date,
          balance_qty: balance,
          can_ship_qty: canShip,
          message: '零件管理中不存在该料号，需先建立零件档案',
        });
      }

      const price = prices.get(partNumber);
      if ((price?.unit_price === null || price?.unit_price === undefined) && !unpricedSeen.has(partNumber)) {
        unpricedSeen.add(partNumber);
        items.push({
          type: 'unpriced',
          severity: 'warning',
          part_number: partNumber,
          tw_no: twNo,
          tw_date: row.tw_date,
          balance_qty: balance,
          can_ship_qty: canShip,
          message: '未维护报价单价，无法计算结存金额',
        });
      }

      if (!orderNoSet.has(twNo) && !orderPartSet.has(partNumber)) {
        items.push({
          type: 'missing_order',
          severity: 'info',
          part_number: partNumber,
          tw_no: twNo,
          tw_date: row.tw_date,
          balance_qty: balance,
          can_ship_qty: canShip,
          message: '订单管理中未找到该托工单/料号的订单，建议核对是否已建单',
        });
      }

      if (balance < 0) {
        items.push({
          type: 'abnormal_qty',
          severity: 'error',
          part_number: partNumber,
          tw_no: twNo,
          tw_date: row.tw_date,
          balance_qty: balance,
          can_ship_qty: canShip,
          message: 'ERP 结存为负数，数据异常，需与客户核对',
        });
      }
      if (canShip > (Number(row.actual_issue_qty) || 0)) {
        items.push({
          type: 'abnormal_qty',
          severity: 'error',
          part_number: partNumber,
          tw_no: twNo,
          tw_date: row.tw_date,
          balance_qty: balance,
          can_ship_qty: canShip,
          message: '可缴数量大于实发数量，数据异常',
        });
      }
      if ((Number(row.shipped_pending) || 0) > 0) {
        items.push({
          type: 'pending_audit',
          severity: 'info',
          part_number: partNumber,
          tw_no: twNo,
          tw_date: row.tw_date,
          balance_qty: balance,
          can_ship_qty: canShip,
          message: `有 ${row.shipped_pending} 件缴库未审，审核后结存才会更新`,
        });
      }
    }

    const groups = [
      { type: 'missing_part', label: '料号缺失' },
      { type: 'unpriced', label: '未定价' },
      { type: 'abnormal_qty', label: '数量异常' },
      { type: 'pending_audit', label: '缴库未审' },
      { type: 'missing_order', label: '订单未匹配' },
    ].map((group) => ({
      ...group,
      count: items.filter((item) => item.type === group.type).length,
    }));

    return {
      code: 200,
      msg: 'success',
      data: {
        items,
        groups,
        stats: {
          totalItems: items.length,
          errorCount: items.filter((i) => i.severity === 'error').length,
          warningCount: items.filter((i) => i.severity === 'warning').length,
          infoCount: items.filter((i) => i.severity === 'info').length,
          partLibraryMissing: missingPartSeen.size,
          unpricedParts: unpricedSeen.size,
        },
      },
    };
  }

  /** 单价列表 */
  async getPrices() {
    const { data, error } = await this.supabase
      .from('customer_part_prices')
      .select('*')
      .eq('customer_name', CUSTOMER_NAME)
      .order('part_number', { ascending: true });
    if (error) throw new Error(`查询单价失败: ${error.message}`);
    return { code: 200, msg: 'success', data: data || [] };
  }

  /** 批量保存单价（料号 + 单价） */
  async savePrices(
    items: Array<{ part_number?: string; unit_price?: number | string | null; price_source?: string; remark?: string }>,
  ) {
    const rows = (items || [])
      .map((item) => {
        const partNumber = String(item.part_number || '').trim();
        const priceRaw = item.unit_price;
        const price =
          priceRaw === null || priceRaw === undefined || String(priceRaw).trim() === ''
            ? null
            : Number(String(priceRaw).replace(/[^\d.-]/g, ''));
        return {
          customer_name: CUSTOMER_NAME,
          part_number: partNumber,
          unit_price: price === null || Number.isNaN(price) ? null : round2(price),
          price_source: item.price_source || (price === null ? '未定价' : '确定价'),
          remark: item.remark || null,
          updated_at: new Date().toISOString(),
        };
      })
      .filter((row) => row.part_number);

    if (rows.length === 0) {
      return { code: 400, msg: '没有可保存的单价数据', data: { saved: 0 } };
    }

    const { error } = await this.supabase
      .from('customer_part_prices')
      .upsert(rows, { onConflict: 'customer_name,part_number' });
    if (error) throw new Error(`保存单价失败: ${error.message}`);
    return { code: 200, msg: `已保存 ${rows.length} 条单价`, data: { saved: rows.length } };
  }

  /** 表格批量提交对账修改（对账数量 / 对账状态 / 备注 / 单价） */
  async batchUpdate(
    items: Array<{
      part_number?: string;
      tw_no?: string;
      unit_price?: number | string | null;
      reconcile_qty?: number | string | null;
      reconcile_status?: string;
      remark?: string;
    }>,
  ) {
    const list = items || [];
    if (list.length === 0) {
      return { code: 400, msg: '没有需要提交的修改', data: { updated: 0, priceUpdated: 0 } };
    }

    const now = new Date().toISOString();
    const priceItems: Array<{ part_number: string; unit_price?: number | string | null; price_source?: string }> = [];
    let updated = 0;

    for (const item of list) {
      const twNo = String(item.tw_no || '').trim();
      const partNumber = String(item.part_number || '').trim();
      if (!twNo || !partNumber) continue;

      const patch: Record<string, unknown> = { updated_at: now };
      if (item.reconcile_qty !== undefined) {
        const raw = item.reconcile_qty;
        const num = raw === null || String(raw).trim() === '' ? null : Number(String(raw).replace(/[^\d.-]/g, ''));
        patch.reconcile_qty = num === null || Number.isNaN(num) ? null : round2(num);
      }
      if (item.remark !== undefined) {
        patch.remark = String(item.remark || '').trim() || null;
      }
      if (item.reconcile_status !== undefined) {
        const status = item.reconcile_status === 'confirmed' ? 'confirmed' : 'pending';
        patch.reconcile_status = status;
        patch.reconciled_at = status === 'confirmed' ? now : null;
        patch.reconciled_by = status === 'confirmed' ? 'web' : null;
      }

      const { error } = await this.supabase
        .from('customer_stock_orders')
        .update(patch)
        .eq('tw_no', twNo)
        .eq('part_number', partNumber);
      if (error) throw new Error(`提交对账修改失败(${partNumber}/${twNo}): ${error.message}`);
      updated += 1;

      if (item.unit_price !== undefined) {
        priceItems.push({
          part_number: partNumber,
          unit_price: item.unit_price,
          price_source:
            item.unit_price === null || String(item.unit_price).trim() === '' ? '未定价' : '确定价',
        });
      }
    }

    let priceUpdated = 0;
    if (priceItems.length > 0) {
      const uniq = new Map<string, { part_number: string; unit_price?: number | string | null; price_source?: string }>();
      for (const item of priceItems) {
        uniq.set(item.part_number, item);
      }
      const priceResult = await this.savePrices(Array.from(uniq.values()));
      priceUpdated = Number(priceResult?.data?.saved) || 0;
    }

    return {
      code: 200,
      msg: `已提交 ${updated} 行${priceUpdated ? `，更新单价 ${priceUpdated} 个料号` : ''}`,
      data: { updated, priceUpdated },
    };
  }

  /** 同步日志 */
  async getLogs() {
    const { data, error } = await this.supabase
      .from('customer_stock_sync_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw new Error(`查询同步日志失败: ${error.message}`);
    return { code: 200, msg: 'success', data: data || [] };
  }

  /** ERP 连接信息（脱敏） */
  async getErpConfig() {
    const data = await this.erp.getPublicConfig();
    return { code: 200, msg: 'success', data };
  }
}
