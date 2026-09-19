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
      const msg = typeof error === 'string' ? error : error?.message || String(error);
      track('behavior', 'app_error', { payload: { errorType: 'AppError' } });
      reportCrash('AppError', msg);
    });

    // 监听未处理的Promise拒绝
    Taro.onUnhandledRejection?.((res) => {
      console.error('[未处理Promise拒绝]', res);
      const reason = res?.reason;
      const errMsg = typeof reason === 'object' && reason !== null ? (reason as Error).message || String(reason) : String(reason);
      const errStack = typeof reason === 'object' && reason !== null ? (reason as Error).stack : undefined;
      track('behavior', 'app_error', { payload: { errorType: 'UnhandledRejection' } });
      reportCrash(
        'UnhandledRejection',
        errMsg,
        errStack,
      );
    });
  }, []);

  return (
    <LucideTaroProvider defaultColor="#000" defaultSize={24}>
      <Preset>{children}</Preset>
      <Toaster />
    </LucideTaroProvider>
  );
};

export default App;
