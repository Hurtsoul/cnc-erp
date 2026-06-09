/**
 * 时间格式化工具 - 统一使用北京时间 (UTC+8)
 */

/**
 * 格式化时间为北京时间 HH:mm 格式
 * @param timeStr ISO时间字符串
 * @returns 北京时间字符串，如 "08:30"
 */
export function formatBeijingTime(timeStr: string | null | undefined): string {
  if (!timeStr) return '';
  
  try {
    // 解析ISO时间字符串，添加北京时间偏移
    const date = new Date(timeStr);
    // 使用北京时间格式化
    return date.toLocaleTimeString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  } catch (e) {
    return '';
  }
}

/**
 * 格式化日期时间为北京时间 YYYY-MM-DD HH:mm:ss 格式
 * @param dateStr ISO时间字符串
 * @returns 北京时间字符串
 */
export function formatBeijingDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  
  try {
    const date = new Date(dateStr);
    return date.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  } catch (e) {
    return '';
  }
}

/**
 * 格式化日期为北京时间 YYYY-MM-DD 格式
 * @param dateStr ISO时间字符串或日期字符串
 * @returns 北京时间日期字符串
 */
export function formatBeijingDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  
  try {
    const date = new Date(dateStr);
    return date.toLocaleDateString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).replace(/\//g, '-');
  } catch (e) {
    return '';
  }
}

/**
 * 获取当前北京时间日期 (YYYY-MM-DD)
 * @returns 北京时间日期字符串
 */
export function getTodayBeijingDate(): string {
  const now = new Date();
  return now.toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).replace(/\//g, '-');
}

/**
 * 获取当前北京时间时间 (HH:mm:ss)
 * @returns 北京时间时间字符串
 */
export function getNowBeijingTime(): string {
  const now = new Date();
  return now.toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

/**
 * 格式化日期带星期（北京时间）
 * @param dateStr 日期字符串 (YYYY-MM-DD)
 * @returns 格式化后的日期字符串，如 "6月8日 周一"
 */
export function formatBeijingDateWithWeek(dateStr: string): string {
  if (!dateStr) return '';
  
  try {
    // 将日期字符串转换为北京时间
    const date = new Date(dateStr + 'T00:00:00+08:00');
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const weekDays = ['日', '一', '二', '三', '四', '五', '六'];
    const weekDay = weekDays[date.getDay()];
    return `${month}月${day}日 周${weekDay}`;
  } catch (e) {
    return '';
  }
}