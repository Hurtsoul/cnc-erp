// 必须放在最前面：小程序 JS 引擎没有 Intl，先注入兜底再加载其它模块
import '@/utils/intl-shim';
import { useEffect, PropsWithChildren } from 'react';
import Taro from '@tarojs/taro';
import { LucideTaroProvider } from 'lucide-react-taro';
import { Network } from '@/network';
import { initAnalytics, track } from '@/utils/analytics';
import '@/app.css';
import { Toaster } from '@/components/ui/toast';
import { Preset } from './presets';

// 防止短时间内重复发送崩溃告警
let lastCrashAlertTime = 0;
const CRASH_ALERT_INTERVAL = 60000; // 1分钟内只发一次

// 这些属于用户主动操作或正常交互，并非程序崩溃，不应上报为异常
const IGNORE_ERROR_PATTERNS = [
  'fail cancel', // showActionSheet / chooseImage / scanCode 等用户点取消
  'cancel auth deny', // 用户拒绝授权
  'auth deny',
  'request:fail', // 网络请求失败已由业务层提示
];

function shouldIgnoreError(message: string): boolean {
  if (!message) return true;
  const lower = String(message).toLowerCase();
  return IGNORE_ERROR_PATTERNS.some((p) => lower.includes(p));
}

/**
 * 统一提取错误文案。
 * H5 端 Taro 内部会以 CustomEvent 派发错误，直接 String() 只能拿到 "[object CustomEvent]"，
 * 属于无信息量噪音，需要下钻 detail/reason 后仍无内容则返回空串由上层忽略。
 */
function normalizeErrorMessage(error: any): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object') {
    const detail = (error as any).detail;
    if (detail && typeof detail === 'object') {
      const inner = detail.message ?? detail.reason?.message ?? detail.reason;
      if (typeof inner === 'string' && inner) return inner;
    }
    const msg = (error as any).message;
    if (typeof msg === 'string' && msg && !/^\[object \w+\]$/.test(msg)) return msg;
  }
  const str = String(error);
  return /^\[object \w+\]$/.test(str) ? '' : str;
}

function reportCrash(errorType: string, errorMessage: string, errorStack?: string) {
  const now = Date.now();
  if (now - lastCrashAlertTime < CRASH_ALERT_INTERVAL) return;
  lastCrashAlertTime = now;

  const pages = Taro.getCurrentPages();
  const currentPage = pages.length > 0 ? pages[pages.length - 1]?.route : 'unknown';

  Network.request({
    url: '/api/notification/crash-alert',
    method: 'POST',
    data: {
      errorType,
      errorMessage: errorMessage?.substring(0, 500),
      errorStack: errorStack?.substring(0, 500),
      page: currentPage,
      platform: Taro.getEnv(),
      timestamp: new Date().toISOString(),
    },
  }).catch(() => { /* 静默失败，避免死循环 */ });
}

const App = ({ children }: PropsWithChildren) => {
  useEffect(() => {
    // 初始化轻量埋点（性能 + 用户行为，失败静默）
    initAnalytics();

    // 监听小程序全局错误
    Taro.onError((error) => {
      console.error('[全局错误]', error);
      const msg = normalizeErrorMessage(error);
      if (shouldIgnoreError(msg)) return;
      track('behavior', 'app_error', { payload: { errorType: 'AppError' } });
      reportCrash('AppError', msg);
    });

    // 监听未处理的Promise拒绝
    Taro.onUnhandledRejection?.((res) => {
      console.error('[未处理Promise拒绝]', res);
      const reason = res?.reason;
      const errMsg = normalizeErrorMessage(reason);
      if (shouldIgnoreError(errMsg)) return;
      const errStack = typeof reason === 'object' && reason !== null ? (reason as Error).stack : undefined;
      track('behavior', 'app_error', { payload: { errorType: 'UnhandledRejection' } });
      reportCrash(
        'UnhandledRejection',
        errMsg,
        errStack,
      );
    });

    // 页面不存在时兜底回首页，避免白屏
    Taro.onPageNotFound?.(() => {
      Taro.switchTab({ url: '/pages/index/index' }).catch(() => {
        Taro.reLaunch({ url: '/pages/index/index' }).catch(() => {});
      });
    });

    // 全局断网监听：进入时检测一次，网络变化时统一提示（各页面已有局部失败兜底）
    Taro.getNetworkType?.()
      .then((res) => {
        if (res && res.networkType === 'none') {
          Taro.showToast({ title: '当前无网络连接', icon: 'none', duration: 2000 });
        }
      })
      .catch(() => { /* 静默 */ });
    const networkHandler = (res: { isConnected?: boolean; networkType?: string }) => {
      if (res && res.isConnected === false) {
        Taro.showToast({ title: '网络已断开，请检查网络', icon: 'none', duration: 2000 });
      }
    };
    Taro.onNetworkStatusChange?.(networkHandler);

    return () => {
      (Taro.offNetworkStatusChange as unknown as ((cb: typeof networkHandler) => void) | undefined)?.(networkHandler);
    };
  }, []);

  return (
    <LucideTaroProvider defaultColor="#000" defaultSize={24}>
      <Preset>{children}</Preset>
      <Toaster />
    </LucideTaroProvider>
  );
};

export default App;
