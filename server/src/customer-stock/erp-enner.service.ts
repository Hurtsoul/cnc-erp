import { Injectable, Logger } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

/** 恩耐尔 ERP（加工供应商管理系统）连接配置 */
export interface ErpEnnerConfig {
  baseUrl: string;
  user: string;
  password: string;
  cus: string;
  userType: string;
  dept: string;
}

/** ERP「在制查看」导出的单条记录（一条 = 一个托工单 + 一个料号） */
export interface ErpStockRow {
  customer_name: string;
  vendor_name: string | null;
  tw_no: string;
  tw_date: string | null;
  deliver_from: string | null;
  deliver_to: string | null;
  part_number: string;
  part_spec: string | null;
  pickup_part: string | null;
  pickup_spec: string | null;
  issue_qty: number;
  actual_issue_qty: number;
  material_sets: number;
  shipped_qty: number;
  shipped_pending: number;
  return_pending: number;
  balance_qty: number;
  can_ship_qty: number;
  can_return_qty: number;
  allowed_defect: number;
  returned_defect: number;
  returnable_defect: number;
  extra_process: string | null;
  source: string;
}

/**
 * 默认配置（可在 app_settings 中用 erp_enner_* 覆盖）：
 * erp_enner_base_url / erp_enner_user / erp_enner_password / erp_enner_cus
 * 也可用环境变量 ERP_ENNER_* 覆盖。凭据只保存在服务端，不会下发给前端。
 */
const DEFAULT_CONFIG: ErpEnnerConfig = {
  baseUrl: 'http://116.6.240.162:2026',
  user: 'HM',
  password: 'HM2036',
  cus: '2036HM',
  userType: '加工供应商',
  dept: '0000',
};

const SETTING_KEYS = {
  baseUrl: 'erp_enner_base_url',
  user: 'erp_enner_user',
  password: 'erp_enner_password',
  cus: 'erp_enner_cus',
};

function cellToText(cell: string): string {
  const withoutTags = cell
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  return withoutTags.replace(/\s+/g, ' ').trim();
}

function pick(cells: string[], index: number): string {
  if (index < 0 || index >= cells.length) return '';
  return cells[index] ?? '';
}

function toNum(value: string): number {
  const cleaned = String(value ?? '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function toDate(value: string): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const m = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

@Injectable()
export class ErpEnnerService {
  private readonly logger = new Logger(ErpEnnerService.name);
  private cookie: string | null = null;
  private cookieAt = 0;
  private cachedConfig: ErpEnnerConfig | null = null;

  /** 读取配置：app_settings 优先 → 环境变量 → 内置默认 */
  async getConfig(): Promise<ErpEnnerConfig> {
    if (this.cachedConfig) return this.cachedConfig;
    try {
      const client = getSupabaseClient();
      const { data } = await client
        .from('app_settings')
        .select('setting_key, setting_value')
        .in('setting_key', Object.values(SETTING_KEYS));
      const map = new Map<string, string>(
        (data || []).map((row: Record<string, string>) => [row.setting_key, row.setting_value]),
      );
      this.cachedConfig = {
        baseUrl:
          map.get(SETTING_KEYS.baseUrl) || process.env.ERP_ENNER_BASE_URL || DEFAULT_CONFIG.baseUrl,
        user: map.get(SETTING_KEYS.user) || process.env.ERP_ENNER_USER || DEFAULT_CONFIG.user,
        password:
          map.get(SETTING_KEYS.password) ||
          process.env.ERP_ENNER_PASSWORD ||
          DEFAULT_CONFIG.password,
        cus: map.get(SETTING_KEYS.cus) || process.env.ERP_ENNER_CUS || DEFAULT_CONFIG.cus,
        userType: DEFAULT_CONFIG.userType,
        dept: DEFAULT_CONFIG.dept,
      };
    } catch (error) {
      this.logger.warn(`[恩耐尔ERP] 读取配置失败，使用默认配置: ${(error as Error).message}`);
      this.cachedConfig = { ...DEFAULT_CONFIG };
    }
    return this.cachedConfig;
  }

  /** 对外暴露的脱敏配置（不含密码） */
  async getPublicConfig() {
    const cfg = await this.getConfig();
    return {
      baseUrl: cfg.baseUrl,
      user: cfg.user,
      cus: cfg.cus,
      hasPassword: Boolean(cfg.password),
      source: '恩耐尔加工供应商管理系统',
    };
  }

  /** 登录并缓存 PHPSESSID */
  private async ensureCookie(cfg: ErpEnnerConfig, force = false): Promise<string> {
    if (!force && this.cookie && Date.now() - this.cookieAt < 10 * 60 * 1000) {
      return this.cookie;
    }
    const body = new URLSearchParams({
      vtelno: cfg.user,
      vpassword: cfg.password,
      vusertype: cfg.userType,
      vdept: cfg.dept,
    });
    const res = await fetch(`${cfg.baseUrl}/db/login.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const rawCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie') || ''];
    const sessionPair = rawCookies.map((c) => String(c).split(';')[0]).find((c) => c.includes('PHPSESSID='));
    const text = await res.text();
    // 登录成功后 ERP 会回写一个携带 cus（供应商代码）的表单
    const cusMatch = text.match(/name='cus'[^>]*value='([^']*)'/i) || text.match(/name="cus"[^>]*value="([^"]*)"/i);
    if (!sessionPair || !cusMatch?.[1]) {
      this.cookie = null;
      throw new Error('恩耐尔 ERP 登录失败，请检查账号或密码');
    }
    this.cookie = sessionPair;
    this.cookieAt = Date.now();
    this.logger.log(`[恩耐尔ERP] 登录成功，供应商代码 ${cusMatch[1]}`);
    return this.cookie;
  }

  /** 拉取「在制查看」全量导出（HTML 版 Excel，不分页） */
  async fetchStockHtml(): Promise<{ html: string; cfg: ErpEnnerConfig }> {
    const cfg = await this.getConfig();
    const url =
      `${cfg.baseUrl}/api/TW/export_main_excel.php?cus=${encodeURIComponent(cfg.cus)}` +
      `&tw_no=&mrp_no=&prd_no=&stock_op=gt&stock_val=0`;
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const cookie = await this.ensureCookie(cfg, attempt > 0);
      const res = await fetch(url, {
        headers: {
          Cookie: cookie,
          'User-Agent': 'Mozilla/5.0 (compatible; CNC-MES-Sync/1.0)',
        },
      });
      const html = await res.text();
      if (html.includes('托工单号') && html.includes('托外货品')) {
        return { html, cfg };
      }
      lastError = `HTTP ${res.status}`;
      this.logger.warn(`[恩耐尔ERP] 第 ${attempt + 1} 次拉取未得到有效数据（${lastError}），重试`);
    }
    throw new Error(`恩耐尔 ERP 导出失败（${lastError}），会话可能已失效`);
  }

  /** 解析导出内容为结构化记录 */
  parseRows(html: string, cfg: ErpEnnerConfig): ErpStockRow[] {
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '');
    const trs = cleaned.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const matrix = trs.map((tr) =>
      (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map((cell) => cellToText(cell)),
    );
    const headerIndex = matrix.findIndex(
      (cells) => cells.includes('托工单号') && cells.includes('托外货品'),
    );
    if (headerIndex < 0) return [];
    const headers = matrix[headerIndex];

    // 表头存在重名列（名称规格 出现两次：托外货品规格 / 提领件规格），用序号区分
    const findCol = (name: string, nth = 0) => {
      let seen = 0;
      for (let i = 0; i < headers.length; i += 1) {
        if (headers[i] === name) {
          if (seen === nth) return i;
          seen += 1;
        }
      }
      return -1;
    };

    const col = {
      vendor: findCol('厂商'),
      deliverFrom: findCol('可交日期从'),
      deliverTo: findCol('可交日期至'),
      twNo: findCol('托工单号'),
      twDate: findCol('托工日期'),
      part: findCol('托外货品'),
      partSpec: findCol('名称规格', 0),
      pickup: findCol('提领件'),
      pickupSpec: findCol('名称规格', 1),
      issue: findCol('应发数量'),
      actualIssue: findCol('实发数量'),
      sets: findCol('领料套数'),
      shipped: findCol('缴库数量'),
      shippedPending: findCol('缴库未审'),
      returnPending: findCol('退料未审'),
      balance: findCol('结存'),
      canShip: findCol('可缴数量'),
      canReturn: findCol('可退数量'),
      allowedDefect: findCol('可授不良'),
      returnedDefect: findCol('已退不良'),
      returnableDefect: findCol('可退不良'),
      extra: findCol('附加工艺'),
    };

    const rows: ErpStockRow[] = [];
    for (let r = headerIndex + 1; r < matrix.length; r += 1) {
      const cells = matrix[r];
      const twNo = pick(cells, col.twNo);
      const partNumber = pick(cells, col.part);
      if (!twNo || !partNumber) continue;
      rows.push({
        customer_name: '恩耐尔',
        vendor_name: pick(cells, col.vendor) || null,
        tw_no: twNo,
        tw_date: toDate(pick(cells, col.twDate)),
        deliver_from: toDate(pick(cells, col.deliverFrom)),
        deliver_to: toDate(pick(cells, col.deliverTo)),
        part_number: partNumber,
        part_spec: pick(cells, col.partSpec) || null,
        pickup_part: pick(cells, col.pickup) || null,
        pickup_spec: pick(cells, col.pickupSpec) || null,
        issue_qty: toNum(pick(cells, col.issue)),
        actual_issue_qty: toNum(pick(cells, col.actualIssue)),
        material_sets: toNum(pick(cells, col.sets)),
        shipped_qty: toNum(pick(cells, col.shipped)),
        shipped_pending: toNum(pick(cells, col.shippedPending)),
        return_pending: toNum(pick(cells, col.returnPending)),
        balance_qty: toNum(pick(cells, col.balance)),
        can_ship_qty: toNum(pick(cells, col.canShip)),
        can_return_qty: toNum(pick(cells, col.canReturn)),
        allowed_defect: toNum(pick(cells, col.allowedDefect)),
        returned_defect: toNum(pick(cells, col.returnedDefect)),
        returnable_defect: toNum(pick(cells, col.returnableDefect)),
        extra_process: pick(cells, col.extra) || null,
        source: 'erp',
      });
    }
    this.logger.log(`[恩耐尔ERP] 解析到 ${rows.length} 条在制记录（供应商 ${cfg.cus}）`);
    return rows;
  }
}
