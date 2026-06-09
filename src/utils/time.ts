/**
 * 时间格式化工具 - 统一使用北京时间 (UTC+8)
 */

/**
 * 将UTC时间转换为北京时间Date对象
 */
export function toBeijingDate(utcTimeStr: string | Date): Date {
  const date = typeof utcTimeStr === 'string' ? new Date(utcTimeStr) : utcTimeStr;
  // 北京时间 = UTC时间 + 8小时
  const beijingTime = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return beijingTime;
}

/**
 * 格式化时间显示 (北京时间)
 * @param timeStr UTC时间字符串
 * @returns HH:mm 格式的北京时间
 */
export function formatTime(timeStr: string | null | undefined): string {
  if (!timeStr) return '--:--';
  const beijingDate = toBeijingDate(timeStr);
  const hours = beijingDate.getUTCHours().toString().padStart(2, '0');
  const minutes = beijingDate.getUTCMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * 格式化日期显示 (北京时间)
 * @param dateStr UTC时间字符串或日期字符串
 * @returns YYYY-MM-DD 格式
 */
export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  // 如果已经是 YYYY-MM-DD 格式，直接返回
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }
  const beijingDate = toBeijingDate(dateStr);
  const year = beijingDate.getUTCFullYear();
  const month = (beijingDate.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = beijingDate.getUTCDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 格式化日期显示 (中文格式)
 * @param dateStr 日期字符串 (YYYY-MM-DD)
 * @returns X月X日 周X 格式
 */
export function formatDateChinese(dateStr: string): string {
  // 直接解析日期，不需要时区转换（日期字符串本身就是本地日期）
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  
  const year = parseInt(parts[0]);
  const month = parseInt(parts[1]);
  const day = parseInt(parts[2]);
  
  // 创建一个本地日期对象来获取星期
  const date = new Date(year, month - 1, day);
  const weekDays = ['日', '一', '二', '三', '四', '五', '六'];
  const weekDay = weekDays[date.getDay()];
  
  return `${month}月${day}日 周${weekDay}`;
}

/**
 * 格式化完整时间显示 (北京时间)
 * @param timeStr UTC时间字符串
 * @returns YYYY-MM-DD HH:mm 格式
 */
export function formatDateTime(timeStr: string | null | undefined): string {
  if (!timeStr) return '-';
  const beijingDate = toBeijingDate(timeStr);
  const year = beijingDate.getUTCFullYear();
  const month = (beijingDate.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = beijingDate.getUTCDate().toString().padStart(2, '0');
  const hours = beijingDate.getUTCHours().toString().padStart(2, '0');
  const minutes = beijingDate.getUTCMinutes().toString().padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

/**
 * 获取当前北京时间日期
 * @returns YYYY-MM-DD 格式
 */
export function getTodayBeijing(): string {
  const now = new Date();
  const beijingTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const year = beijingTime.getUTCFullYear();
  const month = (beijingTime.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = beijingTime.getUTCDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 计算两个时间之间的时长（分钟）
 * @param startTime 开始时间
 * @param endTime 结束时间
 * @returns 分钟数
 */
export function calculateDuration(startTime: string, endTime: string | null | undefined): number {
  const start = new Date(startTime);
  const end = endTime ? new Date(endTime) : new Date();
  return Math.floor((end.getTime() - start.getTime()) / (60 * 1000));
}

/**
 * 格式化时长显示
 * @param minutes 分钟数
 * @returns X小时X分钟 格式
 */
export function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes}分钟`;
  }
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (mins === 0) {
    return `${hours}小时`;
  }
  return `${hours}小时${mins}分钟`;
}