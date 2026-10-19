import Taro from '@tarojs/taro';
import { Network } from '@/network';

/**
 * 轻量埋点 SDK
 * - 仅记录性能指标与通用用户行为（页面访问、关键操作），不采集任何业务敏感内容（姓名/工号明文等）
 * - 事件先入内存队列，达到阈值或应用隐藏/定时时批量上报，失败静默丢弃，绝不影响业务
 * - 单次事件做大小与数量裁剪，避免异常情况下刷量
 */

export interface AnalyticsEvent {
  eventType: 'performance' | 'behavior' | 'page_view';
  eventName: string;
  pagePath?: string;
  durationMs?: number;
  payload?: Record<string, unknown>;
  timestamp: string;
}

const APP_VERSION = '1.0.0';
const FLUSH_SIZE = 10;
const FLUSH_INTERVAL = 15000;
const MAX_QUEUE = 50;
const PAYLOAD_MAX_KEYS = 20;

let queue: AnalyticsEvent[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let started = false;
let lastPagePath = '';

function getCurrentPagePath(): string {
  try {
    const pages = Taro.getCurrentPages();
    const last = pages[pages.length - 1] as { route?: string } | undefined;
    return last?.route || 'unknown';
  } catch {
    return 'unknown';
  }
}

function sanitizePayload(payload?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!payload) return undefined;
  // 白名单式裁剪：只保留基础类型，且限制 key 数量；绝不透传对象/数组里可能的敏感信息
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [key, value] of Object.entries(payload)) {
    if (count >= PAYLOAD_MAX_KEYS) break;
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      // 字符串超长截断
      out[key] = typeof value === 'string' && value.length > 100 ? value.slice(0, 100) : value;
      count += 1;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function track(
  eventType: AnalyticsEvent['eventType'],
  eventName: string,
  extra?: { durationMs?: number; payload?: Record<string, unknown>; pagePath?: string },
): void {
  try {
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push({
      eventType,
      eventName: eventName.slice(0, 60),
      pagePath: extra?.pagePath || getCurrentPagePath(),
      durationMs: typeof extra?.durationMs === 'number' ? Math.round(extra.durationMs) : undefined,
      payload: sanitizePayload(extra?.payload),
      timestamp: new Date().toISOString(),
    });
    if (queue.length >= FLUSH_SIZE) {
      void flush();
    }
  } catch {
    /* 埋点本身永不影响业务 */
  }
}

/** 页面访问 */
export function trackPageView(pagePath?: string): void {
  track('page_view', 'page_view', { pagePath });
}

/** 用户行为（关键按钮/操作），只传动作名与非敏感维度 */
export function trackAction(eventName: string, payload?: Record<string, unknown>): void {
  track('behavior', eventName, { payload });
}

/** 性能指标（接口耗时、首屏等） */
export function trackPerformance(eventName: string, durationMs: number, payload?: Record<string, unknown>): void {
  track('performance', eventName, { durationMs, payload });
}

export async function flush(): Promise<void> {
  if (queue.length === 0) return;
  const events = queue.splice(0, queue.length);
  try {
    const platform = Taro.getEnv();
    await Network.request({
      url: '/api/notification/track',
      method: 'POST',
      data: {
        events: events.map((e) => ({ ...e, platform, appVersion: APP_VERSION })),
      },
    });
  } catch {
    // 失败静默：丢弃这批，避免堆积与重试风暴
  }
}

export function initAnalytics(): void {
  if (started) return;
  started = true;
  lastPagePath = getCurrentPagePath();
  if (lastPagePath && lastPagePath !== 'unknown') {
    track('page_view', 'page_view', { pagePath: lastPagePath });
  }

  timer = setInterval(() => {
    // 顺带检测当前页面变化，自动上报页面访问（复用同一定时器，零额外开销，覆盖 switchTab/navigateTo/redirectTo）
    const current = getCurrentPagePath();
    if (current && current !== 'unknown' && current !== lastPagePath) {
      lastPagePath = current;
      track('page_view', 'page_view', { pagePath: current });
    }
    void flush();
  }, FLUSH_INTERVAL);

  // 应用进入后台时 flush 一次
  Taro.onAppHide?.(() => {
    void flush();
  });
}

export function destroyAnalytics(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  started = false;
}
