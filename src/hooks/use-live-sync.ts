import { useEffect, useRef } from 'react';
import { Network } from '@/network';

interface LiveSyncOptions {
  /** 轮询间隔（毫秒），默认 8000 */
  interval?: number;
  /** 是否启用，弹窗编辑中可临时关闭，避免刷新覆盖表单 */
  enabled?: boolean;
  /**
   * 静默标志：刷新期间置为 true，页面可据此跳过 setLoading 骨架闪烁
   * （用法：const silentRef = useRef(false)，fetch 内 if (!silentRef.current) setLoading(true)）
   */
  silentRef?: { current: boolean };
}

const isDocumentVisible = (): boolean => {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
};

/**
 * 多端近实时同步
 *
 * 以轻量「版本号探测」替代全量轮询：
 * 1. 每 interval 毫秒请求 /api/sync/version（响应仅几十字节）
 * 2. 版本号变化（任意端写入数据）才触发 onChange 静默刷新
 * 3. 页面不可见时跳过探测；切回页面 / 窗口聚焦时立即探测一次
 *
 * @param scope 需要监听的表名，如 ['orders', 'order_processes']
 * @param onChange 版本变化时的回调（通常是页面的 fetch 函数）
 */
export function useLiveSync(
  scope: string[],
  onChange: () => void | Promise<void>,
  options?: LiveSyncOptions,
) {
  const callbackRef = useRef(onChange);
  callbackRef.current = onChange;

  const scopeKey = scope.join(',');
  const interval = options?.interval ?? 8000;
  const enabled = options?.enabled !== false;
  const silentRef = options?.silentRef;
  const silentRefHolder = useRef(silentRef);
  silentRefHolder.current = silentRef;

  useEffect(() => {
    if (!enabled || !scopeKey) return;

    let stopped = false;
    let baseline: string | null = null;
    let running = false;

    const check = async () => {
      if (stopped || running || !isDocumentVisible()) return;
      running = true;
      try {
        const res = await Network.request({
          url: `/api/sync/version?scope=${scopeKey}`,
          method: 'GET',
        });
        const version: string | undefined = res?.data?.data?.version;
        if (!version) return;
        if (baseline === null) {
          baseline = version;
          return;
        }
        if (baseline !== version) {
          baseline = version;
          const flag = silentRefHolder.current;
          if (flag) flag.current = true;
          try {
            await callbackRef.current?.();
          } finally {
            if (flag) flag.current = false;
          }
        }
      } catch {
        // 静默失败：网络波动不影响页面
      } finally {
        running = false;
      }
    };

    const timer = setInterval(check, interval);

    const handleWake = () => {
      if (isDocumentVisible()) void check();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleWake);
      document.addEventListener('visibilitychange', handleWake);
    }

    return () => {
      stopped = true;
      clearInterval(timer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWake);
        document.removeEventListener('visibilitychange', handleWake);
      }
    };
  }, [scopeKey, interval, enabled]);
}

export default useLiveSync;
