import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import * as xlsx from 'xlsx';
import { S3Storage } from 'coze-coding-dev-sdk';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { excelSerialToDate } from './order.service';

const THUMB_URL_EXPIRE = 7 * 24 * 3600;

const ALLOWED_IMAGE_MIME: Record<string, { ext: string; contentType: string }> = {
  'image/jpeg': { ext: 'jpg', contentType: 'image/jpeg' },
  'image/png': { ext: 'png', contentType: 'image/png' },
  'image/webp': { ext: 'webp', contentType: 'image/webp' },
  'image/gif': { ext: 'gif', contentType: 'image/gif' },
};

let storageClient: S3Storage | null = null;
function getStorage(): S3Storage {
  if (!storageClient) {
    storageClient = new S3Storage({
      endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
      accessKey: '',
      secretKey: '',
      bucketName: process.env.COZE_BUCKET_NAME,
      region: 'cn-beijing',
    });
  }
  return storageClient;
}

/** 跟进状态 */
export const ITEM_STATUS_MAP: Record<string, string> = {
  pending: '待跟进',
  drawing: '待出图',
  purchasing: '待采购',
  machining: '加工中',
  post_process: '后处理',
  qc: '待检验',
  shipped: '已发货',
  done: '已完成',
  hold: '暂停',
};

export interface OrderItemRow {
  id?: number;
  order_id?: number;
  item_no?: string | null;
  supplier?: string | null;
  drawing_no?: string | null;
  part_id_internal?: string | null;
  material?: string | null;
  material_color?: string | null;
  surface_treatment?: string | null;
  roughness?: string | null;
  engraving_requirement?: string | null;
  remark_requirement?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  total_price?: number | null;
  order_date?: string | null;
  delivery_date?: string | null;
  thumbnail_key?: string | null;
  thumbnail_url?: string | null;
  status?: string | null;
  progress?: number | null;
  notes?: string | null;
  followed_by?: string | null;
  last_follow_up_at?: string | null;
}

/** 表头 -> 字段（按顺序优先匹配，长 key 在前，避免「材料」误吃「材料颜色」） */
const HEADER_FIELDS: Array<{ keys: string[]; field: keyof OrderItemRow }> = [
  { keys: ['材料颜色', '颜色'], field: 'material_color' },
  { keys: ['雕刻要求', '雕刻'], field: 'engraving_requirement' },
  { keys: ['备注要求', '备注', '说明'], field: 'remark_requirement' },
  { keys: ['零件号', '行项号', '行号', '零件编号'], field: 'item_no' },
  { keys: ['供应商', '厂商'], field: 'supplier' },
  { keys: ['图纸号', '图号', 'articleno', 'article'], field: 'drawing_no' },
  { keys: ['零件id', '零件编号内部', '内部编号'], field: 'part_id_internal' },
  { keys: ['后处理', '表面处理'], field: 'surface_treatment' },
  { keys: ['粗糙度'], field: 'roughness' },
  { keys: ['材料', '材质'], field: 'material' },
  { keys: ['数量', 'qty'], field: 'quantity' },
  { keys: ['单价'], field: 'unit_price' },
  { keys: ['总价', '金额', '合计'], field: 'total_price' },
  { keys: ['接单日期', '下单日期'], field: 'order_date' },
  { keys: ['交货日期', '交期', '要求交期'], field: 'delivery_date' },
];

const ORDER_NO_KEYS = ['po订单号', 'po单号', '订单号', '订单编号', 'pono', 'ponumber'];
const CUSTOMER_KEYS = ['客户名称', '客户', '公司'];

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .replace(/[\s\u3000]/g, '')
    .replace(/[（(].*?[)）]/g, '')
    .toLowerCase();
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const num = parseFloat(String(value).replace(/[,，¥$￥\s]/g, ''));
  return isNaN(num) ? 0 : num;
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\r\n]+/g, ' ').trim();
}

@Injectable()
export class OrderItemsService {
  private readonly logger = new Logger(OrderItemsService.name);

  /**
   * 解析零件明细 Excel（不落库，返回预览）
   */
  async parseSheet(buffer: Buffer) {
    let workbook: xlsx.WorkBook;
    try {
      workbook = xlsx.read(buffer, { type: 'buffer' });
    } catch {
      throw new HttpException('Excel 解析失败，请确认文件格式', HttpStatus.BAD_REQUEST);
    }

    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new HttpException('Excel 中没有工作表', HttpStatus.BAD_REQUEST);
    const sheet = workbook.Sheets[sheetName];
    const matrix = xlsx.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true, blankrows: false });
    if (!matrix.length) throw new HttpException('Excel 内容为空', HttpStatus.BAD_REQUEST);

    // 找到表头行：包含「零件号」或「数量」等关键词的第一行
    let headerRowIndex = -1;
    const headerKeys = ['零件号', '数量', '图纸号', '材料', '供应商', '订单号'];
    for (let i = 0; i < Math.min(matrix.length, 10); i++) {
      const cells = (matrix[i] || []).map((c) => normalizeHeader(c));
      const hit = headerKeys.filter((k) => cells.some((c) => c.includes(normalizeHeader(k)))).length;
      if (hit >= 2) {
        headerRowIndex = i;
        break;
      }
    }
    if (headerRowIndex < 0) headerRowIndex = 0;

    const headerCells = (matrix[headerRowIndex] || []).map((c) => normalizeHeader(c));
    const columnMap = new Map<number, keyof OrderItemRow>();
    const unknownHeaders: string[] = [];
    const IMAGE_KEYS = ['图片', '缩略图', '照片', 'productimage', 'image'];
    let hasImageColumn = false;
    headerCells.forEach((cell, index) => {
      if (!cell) return;
      if (IMAGE_KEYS.some((key) => cell.includes(normalizeHeader(key)))) {
        hasImageColumn = true;
        return;
      }
      // 订单号/客户列由表级逻辑处理，不算未识别列
      if (
        ORDER_NO_KEYS.some((key) => cell.includes(normalizeHeader(key))) ||
        CUSTOMER_KEYS.some((key) => cell.includes(normalizeHeader(key)))
      ) {
        return;
      }
      const matched = HEADER_FIELDS.find((item) => item.keys.some((key) => cell.includes(normalizeHeader(key))));
      if (matched) {
        if (![...columnMap.values()].includes(matched.field)) columnMap.set(index, matched.field);
      } else {
        unknownHeaders.push(String((matrix[headerRowIndex] || [])[index] ?? '').trim());
      }
    });

    if (!columnMap.size) {
      throw new HttpException(
        '未识别到有效列，请确认表头包含「零件号/数量/图纸号/材料/供应商」等字段',
        HttpStatus.BAD_REQUEST,
      );
    }

    const items: OrderItemRow[] = [];
    let orderNo = '';
    let customerName = '';
    let supplier = '';
    const warnings: string[] = [];

    for (let r = headerRowIndex + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      if (!row.some((cell) => toText(cell) !== '')) continue;

      const item: OrderItemRow = {};
      columnMap.forEach((field, index) => {
        const raw = row[index];
        if (field === 'quantity') item.quantity = toNumber(raw);
        else if (field === 'unit_price') item.unit_price = toNumber(raw);
        else if (field === 'total_price') item.total_price = toNumber(raw);
        else if (field === 'order_date' || field === 'delivery_date') {
          item[field] = excelSerialToDate(raw as string | number) as never;
        } else {
          item[field] = toText(raw) as never;
        }
      });

      if (!item.item_no && !item.drawing_no) {
        warnings.push(`第 ${r + 1} 行缺少零件号/图纸号，已跳过`);
        continue;
      }
      if (!item.supplier && supplier) item.supplier = supplier;
      if (item.supplier && !supplier) supplier = item.supplier;

      // Excel 内嵌图片无法直接提取，提示用户导入后单独上传缩略图
      item.status = 'pending';
      item.progress = 0;
      items.push(item);
    }

    // 定位订单号/客户列的列索引（表头行），再从数据行取值，避免把表头文字当成订单号
    let orderNoCol = -1;
    let customerCol = -1;
    headerCells.forEach((cell, index) => {
      if (orderNoCol < 0 && cell && ORDER_NO_KEYS.some((k) => cell.includes(normalizeHeader(k)))) orderNoCol = index;
      if (customerCol < 0 && cell && CUSTOMER_KEYS.some((k) => cell.includes(normalizeHeader(k)))) customerCol = index;
    });

    if (orderNoCol >= 0 || customerCol >= 0) {
      for (let r = headerRowIndex + 1; r < matrix.length; r++) {
        const row = matrix[r] || [];
        if (!orderNo && orderNoCol >= 0) orderNo = toText(row[orderNoCol]);
        if (!customerName && customerCol >= 0) customerName = toText(row[customerCol]);
        if (orderNo && customerName) break;
      }
    }

    // 表头之前的标题区（形如「订单号：PO-xxx」「客户：xxx」）
    for (let r = 0; r < headerRowIndex; r++) {
      const row = matrix[r] || [];
      for (let c = 0; c < row.length; c++) {
        const norm = normalizeHeader(row[c]);
        if (!norm) continue;
        if (!orderNo && ORDER_NO_KEYS.some((k) => norm.includes(normalizeHeader(k)))) {
          const next = toText(row[c + 1]);
          if (next) orderNo = next;
        }
        if (!customerName && CUSTOMER_KEYS.some((k) => norm.includes(normalizeHeader(k)))) {
          const next = toText(row[c + 1]);
          if (next) customerName = next;
        }
      }
    }

    if (!orderNo) {
      // 兜底：取任意形如 PO 单号的文本
      for (let r = headerRowIndex + 1; r < matrix.length; r++) {
        const cell = (matrix[r] || []).find((c) => /^PO[-_]?[A-Za-z0-9-]{4,}/i.test(toText(c)));
        if (cell) {
          orderNo = toText(cell);
          break;
        }
      }
    }
    if (!customerName) customerName = supplier;
    if (hasImageColumn) {
      warnings.push('检测到「图片」列，但 Excel 内嵌图片无法自动提取，导入后可在明细中逐项上传缩略图');
    }

    const itemDates = items.map((i) => i.delivery_date).filter(Boolean) as string[];
    const maxDelivery = itemDates.length ? itemDates.sort().slice(-1)[0] : null;
    const firstOrderDate = (items.find((i) => i.order_date)?.order_date as string) || null;

    return {
      sheet_name: sheetName,
      order_no: orderNo,
      customer_name: customerName,
      supplier,
      order_date: firstOrderDate,
      delivery_date: maxDelivery,
      total_quantity: items.reduce((sum, i) => sum + (i.quantity || 0), 0),
      total_amount: items.reduce((sum, i) => sum + (i.total_price || 0), 0),
      unknown_headers: unknownHeaders,
      has_image_column: hasImageColumn,
      warnings,
      items,
    };
  }

  /**
   * 提交导入：upsert 订单 + upsert 明细（保留已有跟进信息）
   */
  async commitImport(body: {
    order_no?: string;
    customer_name?: string;
    supplier?: string;
    order_date?: string;
    delivery_date?: string;
    items?: OrderItemRow[];
    operator_id?: number;
  }) {
    const client = getSupabaseClient();
    const orderNo = (body.order_no || '').trim();
    const items = (body.items || []).filter((i) => (i.item_no || i.drawing_no) && (i.item_no || '').trim());
    if (!orderNo) throw new HttpException('缺少订单号（PO单号）', HttpStatus.BAD_REQUEST);
    if (!items.length) throw new HttpException('没有可导入的零件明细', HttpStatus.BAD_REQUEST);

    const customerName = (body.customer_name || body.supplier || '').trim();
    const quantitySum = items.reduce((sum, i) => sum + toNumber(i.quantity), 0) || items.length;
    const deliveryDates = items.map((i) => i.delivery_date).filter(Boolean) as string[];
    const deadline = (body.delivery_date || (deliveryDates.length ? deliveryDates.sort().slice(-1)[0] : '')) || null;
    const arrivalDate = body.order_date || items.find((i) => i.order_date)?.order_date || null;
    const productName = items[0]?.material ? `零件加工（${items[0].material}）` : '零件加工';

    const { data: existing } = await client
      .from('orders')
      .select('id')
      .eq('order_no', orderNo)
      .maybeSingle();

    let orderId: number;
    if (existing) {
      orderId = (existing as { id: number }).id;
      const { error } = await client
        .from('orders')
        .update({
          customer_name: customerName || undefined,
          quantity: quantitySum,
          deadline,
          arrival_date: arrivalDate || undefined,
          updated_at: new Date().toISOString(),
        })
        .eq('id', orderId);
      if (error) throw new HttpException(`更新订单失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    } else {
      const { data: created, error } = await client
        .from('orders')
        .insert({
          order_no: orderNo,
          customer_name: customerName || supplierFallback(items),
          product_name: productName,
          part_number: items[0]?.item_no || items[0]?.drawing_no || null,
          quantity: quantitySum,
          priority: 3,
          status: 'pending',
          deadline,
          arrival_date: arrivalDate || new Date().toISOString().split('T')[0],
          description: `由零件明细表导入，共 ${items.length} 项`,
        })
        .select('id')
        .single();
      if (error || !created) {
        throw new HttpException(`创建订单失败: ${error?.message || '未知错误'}`, HttpStatus.INTERNAL_SERVER_ERROR);
      }
      orderId = (created as { id: number }).id;
    }

    // 查询已存在的明细，保留其缩略图与跟进信息
    const { data: oldItems } = await client.from('order_items').select('*').eq('order_id', orderId);
    const oldMap = new Map<string, OrderItemRow>();
    (oldItems || []).forEach((row: OrderItemRow) => {
      if (row.item_no) oldMap.set(String(row.item_no), row);
    });

    const now = new Date().toISOString();
    const rows = items.map((item) => {
      const key = String(item.item_no || '').trim();
      const old = oldMap.get(key);
      return {
        order_id: orderId,
        item_no: key || null,
        supplier: item.supplier || old?.supplier || null,
        drawing_no: item.drawing_no || old?.drawing_no || null,
        part_id_internal: item.part_id_internal || old?.part_id_internal || null,
        material: item.material || old?.material || null,
        material_color: item.material_color || old?.material_color || null,
        surface_treatment: item.surface_treatment || old?.surface_treatment || null,
        roughness: item.roughness || old?.roughness || null,
        engraving_requirement: item.engraving_requirement || old?.engraving_requirement || null,
        remark_requirement: item.remark_requirement || old?.remark_requirement || null,
        quantity: toNumber(item.quantity),
        unit_price: toNumber(item.unit_price),
        total_price: toNumber(item.total_price),
        order_date: item.order_date || old?.order_date || null,
        delivery_date: item.delivery_date || old?.delivery_date || null,
        status: old?.status || 'pending',
        progress: old?.progress ?? 0,
        notes: old?.notes || null,
        followed_by: old?.followed_by || null,
        last_follow_up_at: old?.last_follow_up_at || null,
        thumbnail_key: old?.thumbnail_key || null,
        updated_at: now,
      };
    });

    const { error: upsertError } = await client
      .from('order_items')
      .upsert(rows, { onConflict: 'order_id,item_no' });
    if (upsertError) {
      throw new HttpException(`写入零件明细失败: ${upsertError.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }

    this.logger.log(`[零件明细导入] 订单 ${orderNo} 写入 ${rows.length} 项`);

    return {
      order_id: orderId,
      order_no: orderNo,
      created: existing ? 0 : 1,
      updated: existing ? 1 : 0,
      item_count: rows.length,
      total_quantity: quantitySum,
    };
  }

  /**
   * 查询某订单的零件明细（附带缩略图签名 URL）
   */
  async getItemsByOrder(orderId: number) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('order_items')
      .select('*')
      .eq('order_id', orderId)
      .order('item_no', { ascending: true });
    if (error) throw new HttpException(`查询零件明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const rows = (data || []) as OrderItemRow[];
    const withUrls = await Promise.all(
      rows.map(async (row) => {
        if (!row.thumbnail_key) return row;
        const url = await getStorage()
          .generatePresignedUrl({ key: row.thumbnail_key, expireTime: THUMB_URL_EXPIRE })
          .catch(() => null);
        return { ...row, thumbnail_url: url };
      }),
    );
    return withUrls;
  }

  /**
   * 更新单条明细（跟进状态、进度、备注以及导入列）
   */
  async updateItem(itemId: number, patch: OrderItemRow) {
    const client = getSupabaseClient();
    const allowed: Array<keyof OrderItemRow> = [
      'item_no', 'supplier', 'drawing_no', 'part_id_internal', 'material', 'material_color',
      'surface_treatment', 'roughness', 'engraving_requirement', 'remark_requirement',
      'quantity', 'unit_price', 'total_price', 'order_date', 'delivery_date',
      'status', 'progress', 'notes', 'followed_by', 'thumbnail_key',
    ];
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    allowed.forEach((key) => {
      const value = (patch as Record<string, unknown>)[key as string];
      if (value !== undefined) update[key as string] = value;
    });
    if (patch.status !== undefined || patch.progress !== undefined || patch.notes !== undefined) {
      update.last_follow_up_at = new Date().toISOString();
      if (patch.followed_by) update.followed_by = patch.followed_by;
    }
    if (patch.status === 'done') update.progress = patch.progress ?? 100;
    if (typeof update.progress === 'number') {
      update.progress = Math.max(0, Math.min(100, Number(update.progress)));
    }

    const { data, error } = await client
      .from('order_items')
      .update(update)
      .eq('id', itemId)
      .select('*')
      .maybeSingle();
    if (error) throw new HttpException(`更新零件明细失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    if (!data) throw new HttpException('零件明细不存在', HttpStatus.NOT_FOUND);

    const row = data as OrderItemRow;
    if (row.thumbnail_key) {
      row.thumbnail_url = await getStorage()
        .generatePresignedUrl({ key: row.thumbnail_key, expireTime: THUMB_URL_EXPIRE })
        .catch(() => null);
    }
    return row;
  }

  /**
   * 上传零件缩略图
   */
  async uploadThumbnail(itemId: number, buffer: Buffer, mimetype: string) {
    const meta = ALLOWED_IMAGE_MIME[mimetype];
    if (!meta) throw new HttpException('仅支持 JPG/PNG/WEBP/GIF 图片', HttpStatus.BAD_REQUEST);
    if (!buffer?.length) throw new HttpException('图片内容为空', HttpStatus.BAD_REQUEST);

    const client = getSupabaseClient();
    const { data: existing } = await client.from('order_items').select('id').eq('id', itemId).maybeSingle();
    if (!existing) throw new HttpException('零件明细不存在', HttpStatus.NOT_FOUND);

    const key = await getStorage().uploadFile({
      fileContent: buffer,
      fileName: `order-items/item_${itemId}_${Date.now()}.${meta.ext}`,
      contentType: meta.contentType,
    });

    const { error } = await client
      .from('order_items')
      .update({ thumbnail_key: key, updated_at: new Date().toISOString() })
      .eq('id', itemId);
    if (error) throw new HttpException(`保存缩略图失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const url = await getStorage()
      .generatePresignedUrl({ key, expireTime: THUMB_URL_EXPIRE })
      .catch(() => null);
    return { thumbnail_key: key, thumbnail_url: url };
  }

  /** 删除单条明细 */
  async deleteItem(itemId: number) {
    const client = getSupabaseClient();
    const { error } = await client.from('order_items').delete().eq('id', itemId);
    if (error) throw new HttpException(`删除失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return { id: itemId };
  }

  /** 各跟进状态的数量统计（用于订单列表展示明细进度） */
  async getSummaryByOrders(orderIds: number[]) {
    if (!orderIds.length) return {};
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('order_items')
      .select('order_id, status, progress')
      .in('order_id', orderIds);
    if (error) return {};
    const summary: Record<string, { total: number; done: number; progress: number }> = {};
    (data || []).forEach((row: { order_id: number; status: string; progress: number }) => {
      const key = String(row.order_id);
      if (!summary[key]) summary[key] = { total: 0, done: 0, progress: 0 };
      summary[key].total += 1;
      if (row.status === 'done') summary[key].done += 1;
      summary[key].progress += Number(row.progress || 0);
    });
    Object.keys(summary).forEach((key) => {
      summary[key].progress = summary[key].total
        ? Math.round(summary[key].progress / summary[key].total)
        : 0;
    });
    return summary;
  }
}

function supplierFallback(items: OrderItemRow[]): string {
  const supplier = items.find((i) => i.supplier)?.supplier;
  return supplier || '未填写客户';
}
