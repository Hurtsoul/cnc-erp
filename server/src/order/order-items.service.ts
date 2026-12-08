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
  po_no?: string | null;
  thumbnail_key?: string | null;
  thumbnail_url?: string | null;
  /** 解析阶段从 Excel 内嵌图片提取出的 dataURL，提交时转存对象存储 */
  thumbnail_data_url?: string | null;
  /** 内联图片（dataURL），对象存储不可用时的展示兜底 */
  thumbnail_data?: string | null;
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

/** ---------- Excel 内嵌图片提取（OOXML drawing / WPS DISPIMG 兜底） ---------- */

type ZipEntry = { content?: Buffer | string };
type WorkbookFiles = Record<string, ZipEntry>;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

const MAX_EMBED_IMAGE_BYTES = 4 * 1024 * 1024;

export interface EmbeddedImage {
  row: number;
  col: number;
  dataUrl: string;
}

function readZipText(files: WorkbookFiles, path: string): string {
  const entry = files[path];
  if (!entry || !entry.content) return '';
  return Buffer.isBuffer(entry.content) ? entry.content.toString('utf8') : String(entry.content);
}

function normalizeZipPath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const segments = `${baseDir}/${target}`.split('/');
  const stack: string[] = [];
  segments.forEach((seg) => {
    if (!seg || seg === '.') return;
    if (seg === '..') stack.pop();
    else stack.push(seg);
  });
  return stack.join('/');
}

function toDataUrl(mediaPath: string, content: Buffer): string {
  const ext = (mediaPath.split('.').pop() || 'png').toLowerCase();
  const mime = IMAGE_MIME_BY_EXT[ext] || 'image/png';
  return `data:${mime};base64,${content.toString('base64')}`;
}

/**
 * 读取工作表内嵌图片，返回「单元格行号(0基) -> dataURL」。
 * 兼容 Excel（xl/drawings/*.xml + xl/media）与 WPS（dispimg 存 media）两种写法。
 */
export function extractSheetImages(workbook: xlsx.WorkBook, sheetName: string): EmbeddedImage[] {
  const files = (workbook as unknown as { files?: WorkbookFiles }).files;
  if (!files) return [];
  const sheetIndex = workbook.SheetNames.indexOf(sheetName) + 1;
  if (sheetIndex <= 0) return [];

  const sheetRels = readZipText(files, `xl/worksheets/_rels/sheet${sheetIndex}.xml.rels`);
  if (!sheetRels) return [];

  const images: EmbeddedImage[] = [];
  const drawingTargets = Array.from(sheetRels.matchAll(/Target="([^"]+)"/g))
    .map((m) => m[1])
    .filter((target) => target.includes('drawing'));

  drawingTargets.forEach((target) => {
    const drawingPath = normalizeZipPath('xl/worksheets', target);
    const drawingXml = readZipText(files, drawingPath);
    if (!drawingXml) return;

    const slash = drawingPath.lastIndexOf('/');
    const drawingDir = drawingPath.slice(0, slash);
    const drawingName = drawingPath.slice(slash + 1);
    const relsXml = readZipText(files, `${drawingDir}/_rels/${drawingName}.rels`);

    const relMap = new Map<string, string>();
    const collect = (id: string, relTarget: string) => relMap.set(id, normalizeZipPath(drawingDir, relTarget));
    Array.from(relsXml.matchAll(/<Relationship[^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)).forEach((m) =>
      collect(m[1], m[2]),
    );
    Array.from(relsXml.matchAll(/<Relationship[^>]*?Target="([^"]+)"[^>]*?Id="([^"]+)"/g)).forEach((m) =>
      collect(m[2], m[1]),
    );

    const blockRe =
      /<(?:[a-zA-Z]+:)?(oneCellAnchor|twoCellAnchor)[\s\S]*?<\/(?:[a-zA-Z]+:)?(?:oneCellAnchor|twoCellAnchor)>/g;
    let block = blockRe.exec(drawingXml);
    while (block) {
      const chunk = block[0];
      const colMatch = chunk.match(/<(?:[a-zA-Z]+:)?col>(\d+)<\/(?:[a-zA-Z]+:)?col>/);
      const rowMatch = chunk.match(/<(?:[a-zA-Z]+:)?row>(\d+)<\/(?:[a-zA-Z]+:)?row>/);
      const embedMatch = chunk.match(/embed="([^"]+)"/);
      if (colMatch && rowMatch && embedMatch) {
        const mediaPath = relMap.get(embedMatch[1]);
        const media = mediaPath ? files[mediaPath] : undefined;
        if (mediaPath && media && media.content) {
          const content = Buffer.isBuffer(media.content) ? media.content : Buffer.from(String(media.content), 'binary');
          if (content.length > 0 && content.length <= MAX_EMBED_IMAGE_BYTES) {
            images.push({
              row: Number(rowMatch[1]),
              col: Number(colMatch[1]),
              dataUrl: toDataUrl(mediaPath, content),
            });
          }
        }
      }
      block = blockRe.exec(drawingXml);
    }
  });

  return images;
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
      workbook = xlsx.read(buffer, { type: 'buffer', bookFiles: true });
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
    let imageCol = -1;
    headerCells.forEach((cell, index) => {
      if (!cell) return;
      if (IMAGE_KEYS.some((key) => cell.includes(normalizeHeader(key)))) {
        hasImageColumn = true;
        if (imageCol < 0) imageCol = index;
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
    const embeddedImages = extractSheetImages(workbook, sheetName);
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

      // 单元格内嵌图片：优先取「图片」列，否则取该行任意图片
      const rowImages = embeddedImages.filter((img) => img.row === r);
      const rowImage =
        (imageCol >= 0 ? rowImages.find((img) => img.col === imageCol) : undefined) ?? rowImages[0] ?? null;
      if (rowImage) item.thumbnail_data_url = rowImage.dataUrl;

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
    const imageCount = items.filter((item) => item.thumbnail_data_url).length;
    if (hasImageColumn) {
      warnings.push(
        imageCount
          ? `已从表格中提取 ${imageCount} 张料号图片，导入后自动作为缩略图`
          : '检测到「图片」列，但未读到内嵌图片（可能是链接或浮动对象），导入后可在明细中逐项上传',
      );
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
      image_count: imageCount,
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
    const poNo = (body.order_no || '').trim();
    const items = (body.items || []).filter((item) => (item.item_no || '').trim());
    if (!poNo) throw new HttpException('缺少订单号（PO单号）', HttpStatus.BAD_REQUEST);
    if (!items.length) throw new HttpException('没有可导入的零件明细（缺少零件号/行项号）', HttpStatus.BAD_REQUEST);

    const customerName = (body.customer_name || body.supplier || '').trim();
    const fallbackDeadline = body.delivery_date || null;
    const fallbackArrival = body.order_date || null;
    const now = new Date().toISOString();
    const today = now.split('T')[0];

    const createdOrders: string[] = [];
    const updatedOrders: string[] = [];
    const orderIds: number[] = [];
    let totalQuantity = 0;
    let imageCount = 0;

    for (const item of items) {
      const itemNo = String(item.item_no || '').trim();
      const drawingNo = String(item.drawing_no || '').trim();
      // 一个料号一条订单：PO 号-料号，便于排程/报工按料号推进
      const lineOrderNo = itemNo && !poNo.endsWith(`-${itemNo}`) ? `${poNo}-${itemNo}` : poNo;
      const quantity = toNumber(item.quantity);
      totalQuantity += quantity;
      const deadline = item.delivery_date || fallbackDeadline;
      const arrivalDate = item.order_date || fallbackArrival || today;
      const material = item.material || '';
      const productName = drawingNo || (material ? `零件加工（${material}）` : '零件加工');

      const { data: existing } = await client
        .from('orders')
        .select('id')
        .eq('order_no', lineOrderNo)
        .maybeSingle();

      let orderId: number;
      if (existing) {
        orderId = (existing as { id: number }).id;
        const { error } = await client
          .from('orders')
          .update({
            customer_name: customerName || undefined,
            part_number: itemNo || undefined,
            product_name: productName,
            quantity,
            total_amount: toNumber(item.total_price),
            deadline,
            arrival_date: arrivalDate,
            updated_at: now,
          })
          .eq('id', orderId);
        if (error) {
          throw new HttpException(`更新订单 ${lineOrderNo} 失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
        }
        updatedOrders.push(lineOrderNo);
      } else {
        const description = [
          `PO：${poNo}`,
          drawingNo ? `图纸：${drawingNo}` : '',
          material ? `材料：${material}${item.material_color ? ` ${item.material_color}` : ''}` : '',
          item.surface_treatment ? `后处理：${item.surface_treatment}` : '',
          item.roughness ? `粗糙度：${item.roughness}` : '',
          item.part_id_internal ? `零件ID：${item.part_id_internal}` : '',
        ]
          .filter(Boolean)
          .join('｜');
        const { data: inserted, error } = await client
          .from('orders')
          .insert({
            order_no: lineOrderNo,
            customer_name: customerName || supplierFallback([item]),
            product_name: productName,
            part_number: itemNo || null,
            quantity,
            priority: 3,
            status: 'pending',
            total_amount: toNumber(item.total_price),
            deadline,
            arrival_date: arrivalDate,
            description,
          })
          .select('id')
          .single();
        if (error || !inserted) {
          throw new HttpException(
            `创建订单 ${lineOrderNo} 失败: ${error?.message || '未知错误'}`,
            HttpStatus.INTERNAL_SERVER_ERROR,
          );
        }
        orderId = (inserted as { id: number }).id;
        createdOrders.push(lineOrderNo);
      }
      orderIds.push(orderId);

      // 导入的订单同样需要默认工序（process_templates.is_default），否则排程/报工看不到工序
      await this.ensureDefaultProcesses(orderId);

      // 同步零件档案：后续外发/成本归集都按零件号关联，避免重复建档
      if (itemNo) {
        const { error: partError } = await client
          .from('parts')
          .upsert(
            [
              {
                part_id: itemNo,
                part_no: itemNo,
                drawing_no: drawingNo || null,
                part_name: drawingNo || itemNo,
                material: item.material || null,
                material_color: item.material_color || null,
                remark: [item.surface_treatment, item.roughness, item.remark_requirement]
                  .filter(Boolean)
                  .join(' | ') || null,
              },
            ],
            { onConflict: 'part_id' },
          );
        if (partError) {
          this.logger.warn(`[零件明细导入] 同步零件档案 ${itemNo} 失败: ${partError.message}`);
        }
      }

      // 保留历史跟进信息
      const { data: oldRow } = await client
        .from('order_items')
        .select('*')
        .eq('order_id', orderId)
        .eq('item_no', itemNo)
        .maybeSingle();
      const old = (oldRow as OrderItemRow | null) ?? null;

      // Excel 内嵌图片：写入内联 dataURL（展示不依赖对象存储），并尝试转存对象存储
      let thumbnailKey = old?.thumbnail_key || null;
      let thumbnailData = old?.thumbnail_data || null;
      if (item.thumbnail_data_url) {
        thumbnailData = item.thumbnail_data_url;
        imageCount += 1;
        if (!thumbnailKey) {
          const parsed = parseDataUrlImage(item.thumbnail_data_url);
          if (parsed) {
            thumbnailKey = await getStorage()
              .uploadFile({
                fileContent: parsed.buffer,
                fileName: `order-items/${sanitizeSegment(lineOrderNo)}_${Date.now()}.${parsed.ext}`,
                contentType: parsed.contentType,
              })
              .catch(() => null);
          }
        }
      }

      const row = {
        order_id: orderId,
        po_no: poNo,
        item_no: itemNo || null,
        supplier: item.supplier || old?.supplier || null,
        drawing_no: item.drawing_no || old?.drawing_no || null,
        part_id_internal: item.part_id_internal || old?.part_id_internal || null,
        material: item.material || old?.material || null,
        material_color: item.material_color || old?.material_color || null,
        surface_treatment: item.surface_treatment || old?.surface_treatment || null,
        roughness: item.roughness || old?.roughness || null,
        engraving_requirement: item.engraving_requirement || old?.engraving_requirement || null,
        remark_requirement: item.remark_requirement || old?.remark_requirement || null,
        quantity,
        unit_price: toNumber(item.unit_price),
        total_price: toNumber(item.total_price),
        order_date: item.order_date || old?.order_date || null,
        delivery_date: item.delivery_date || old?.delivery_date || null,
        status: old?.status || 'pending',
        progress: old?.progress ?? 0,
        notes: old?.notes || null,
        followed_by: old?.followed_by || null,
        last_follow_up_at: old?.last_follow_up_at || null,
        thumbnail_key: thumbnailKey,
        thumbnail_data: thumbnailData,
        updated_at: now,
      };

      const { error: upsertError } = await client
        .from('order_items')
        .upsert([row], { onConflict: 'order_id,item_no' });
      if (upsertError) {
        throw new HttpException(
          `写入零件明细 ${itemNo} 失败: ${upsertError.message}`,
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    }

    this.logger.log(
      `[零件明细导入] PO ${poNo} 拆分为 ${orderIds.length} 个料号订单（新建 ${createdOrders.length} / 更新 ${updatedOrders.length}），图片 ${imageCount} 张`,
    );

    return {
      po_no: poNo,
      order_no: poNo,
      order_id: orderIds[0],
      order_ids: orderIds,
      split_count: orderIds.length,
      created: createdOrders.length,
      updated: updatedOrders.length,
      created_orders: createdOrders,
      updated_orders: updatedOrders,
      item_count: items.length,
      image_count: imageCount,
      total_quantity: totalQuantity,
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
      rows.map(async (row) => ({ ...row, thumbnail_url: await resolveThumbnailUrl(row) })),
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
    row.thumbnail_url = await resolveThumbnailUrl(row);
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

    // 内联 dataURL：服务器无对象存储凭证时也能正常展示
    const dataUrl = `data:${meta.contentType};base64,${buffer.toString('base64')}`;
    const key = await getStorage()
      .uploadFile({
        fileContent: buffer,
        fileName: `order-items/item_${itemId}_${Date.now()}.${meta.ext}`,
        contentType: meta.contentType,
      })
      .catch(() => null);

    const { error } = await client
      .from('order_items')
      .update({ thumbnail_key: key, thumbnail_data: dataUrl, updated_at: new Date().toISOString() })
      .eq('id', itemId);
    if (error) throw new HttpException(`保存缩略图失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);

    const url = key
      ? ((await getStorage()
          .generatePresignedUrl({ key, expireTime: THUMB_URL_EXPIRE })
          .catch(() => null)) ?? dataUrl)
      : dataUrl;
    return { thumbnail_key: key, thumbnail_url: url };
  }

  /** 删除单条明细 */
  async deleteItem(itemId: number) {
    const client = getSupabaseClient();
    const { error } = await client.from('order_items').delete().eq('id', itemId);
    if (error) throw new HttpException(`删除失败: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    return { id: itemId };
  }

  /** 订单列表批量缩略图：orderId -> 图片地址（该订单首个料号的图） */
  async getThumbnailsByOrders(orderIds: number[]) {
    if (!orderIds.length) return {};
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('order_items')
      .select('order_id, item_no, thumbnail_key, thumbnail_data')
      .in('order_id', orderIds)
      .order('item_no', { ascending: true });
    if (error) return {};

    const result: Record<string, string> = {};
    for (const row of (data || []) as OrderItemRow[]) {
      const key = String(row.order_id);
      if (result[key]) continue;
      const url = await resolveThumbnailUrl(row);
      if (url) result[key] = url;
    }
    return result;
  }

  /** 各跟进状态的数量统计（用于订单列表展示明细进度） */  async getSummaryByOrders(orderIds: number[]) {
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

  /**
   * 按默认工艺模板（process_templates.is_default = true）为订单补默认工序。
   * 已有工序的订单不重复生成，避免覆盖用户手工排好的工艺。
   */
  private async ensureDefaultProcesses(orderId: number): Promise<number> {
    const client = getSupabaseClient();
    try {
      const { count } = await client
        .from('order_processes')
        .select('id', { count: 'exact', head: true })
        .eq('order_id', orderId);
      if ((count || 0) > 0) return 0;

      const { data: templates } = await client
        .from('process_templates')
        .select('process_name, sequence')
        .eq('is_default', true)
        .order('sequence', { ascending: true });
      if (!templates || templates.length === 0) return 0;

      const rows = templates.map((template: any) => ({
        order_id: orderId,
        process_name: template.process_name,
        sequence: template.sequence,
        status: 'pending',
      }));
      const { error } = await client.from('order_processes').insert(rows as any);
      if (error) {
        this.logger.warn(`[订单明细导入] 生成默认工序失败 order=${orderId}: ${error.message}`);
        return 0;
      }
      return rows.length;
    } catch (err: any) {
      this.logger.warn(`[订单明细导入] 生成默认工序异常 order=${orderId}: ${err?.message || err}`);
      return 0;
    }
  }

  /** 开票回款页用：按订单聚合零件号/数量/金额/接单与交期 */
  async getBillingSummaryByOrders(orderIds: number[]) {
    if (!orderIds.length) return {};
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('order_items')
      .select(
        'id, order_id, item_no, part_id_internal, material, surface_treatment, quantity, unit_price, total_price, order_date, delivery_date, status, progress',
      )
      .in('order_id', orderIds)
      .order('item_no', { ascending: true });
    if (error) return {};

    const summary: Record<
      string,
      {
        count: number;
        quantity: number;
        amount: number;
        part_nos: string[];
        order_date: string | null;
        delivery_date: string | null;
        items: any[];
      }
    > = {};

    for (const row of (data || []) as any[]) {
      const key = String(row.order_id);
      if (!summary[key]) {
        summary[key] = {
          count: 0,
          quantity: 0,
          amount: 0,
          part_nos: [],
          order_date: null,
          delivery_date: null,
          items: [],
        };
      }
      const bucket = summary[key];
      const partNo = String(row.part_id_internal || row.item_no || '').trim();
      if (partNo && !bucket.part_nos.includes(partNo)) bucket.part_nos.push(partNo);
      bucket.count += 1;
      bucket.quantity += Number(row.quantity || 0) || 0;
      bucket.amount += Number(row.total_price || 0) || 0;
      const orderDate = row.order_date ? String(row.order_date).slice(0, 10) : null;
      const deliveryDate = row.delivery_date ? String(row.delivery_date).slice(0, 10) : null;
      if (orderDate && (!bucket.order_date || orderDate < bucket.order_date)) bucket.order_date = orderDate;
      if (deliveryDate && (!bucket.delivery_date || deliveryDate > bucket.delivery_date)) {
        bucket.delivery_date = deliveryDate;
      }
      bucket.items.push({
        id: row.id,
        part_no: partNo,
        material: row.material || '',
        surface_treatment: row.surface_treatment || '',
        quantity: Number(row.quantity || 0) || 0,
        unit_price: Number(row.unit_price || 0) || 0,
        total_price: Number(row.total_price || 0) || 0,
        order_date: orderDate,
        delivery_date: deliveryDate,
        status: row.status || '',
        progress: Number(row.progress || 0) || 0,
      });
    }
    return summary;
  }
}

function supplierFallback(items: OrderItemRow[]): string {
  const supplier = items.find((i) => i.supplier)?.supplier;
  return supplier || '未填写客户';
}

/** dataURL -> Buffer（用于把 Excel 内嵌图片转存对象存储） */
function parseDataUrlImage(dataUrl: string): { buffer: Buffer; contentType: string; ext: string } | null {
  const matched = /^data:([^;]+);base64,(.+)$/.exec(dataUrl.trim());
  if (!matched) return null;
  const contentType = matched[1];
  const meta = Object.values(ALLOWED_IMAGE_MIME).find((item) => item.contentType === contentType);
  const buffer = Buffer.from(matched[2], 'base64');
  if (!buffer.length || buffer.length > MAX_EMBED_IMAGE_BYTES) return null;
  return { buffer, contentType, ext: meta?.ext || 'png' };
}

/** 对象存储文件名安全化 */
function sanitizeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60);
}

/**
 * 缩略图展示地址：优先对象存储签名 URL；
 * 服务器环境可能没有对象存储凭证（拿不到 x-storage-token），此时回退表内内联 dataURL。
 */
async function resolveThumbnailUrl(row: OrderItemRow): Promise<string | null> {
  if (row.thumbnail_key) {
    const url = await getStorage()
      .generatePresignedUrl({ key: row.thumbnail_key, expireTime: THUMB_URL_EXPIRE })
      .catch(() => null);
    if (url) return url;
  }
  return row.thumbnail_data || null;
}
