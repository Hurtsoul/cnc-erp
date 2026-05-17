/**
 * 工时计算工具 - 排除休息时间
 * 
 * 休息时间段：
 * - 12:00-12:30 (午休 30分钟)
 * - 17:30-18:00 (傍晚休息 30分钟)
 * - 00:00-01:00 (凌晨休息 60分钟)
 */

interface TimeRange {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
}

// 定义休息时间段
const REST_PERIODS: TimeRange[] = [
  { startHour: 12, startMinute: 0, endHour: 12, endMinute: 30 },  // 午休
  { startHour: 17, startMinute: 30, endHour: 18, endMinute: 0 },  // 傍晚休息
  { startHour: 0, startMinute: 0, endHour: 1, endMinute: 0 },     // 凌晨休息
];

/**
 * 将时间转换为分钟数（从00:00开始计算）
 */
function timeToMinutes(hour: number, minute: number): number {
  return hour * 60 + minute;
}

/**
 * 检查某个时间点是否在休息时间内
 */
function isInRestPeriod(hour: number, minute: number): boolean {
  const totalMinutes = timeToMinutes(hour, minute);
  
  for (const period of REST_PERIODS) {
    const startMinutes = timeToMinutes(period.startHour, period.startMinute);
    const endMinutes = timeToMinutes(period.endHour, period.endMinute);
    
    if (totalMinutes >= startMinutes && totalMinutes < endMinutes) {
      return true;
    }
  }
  
  return false;
}

/**
 * 计算两个时间点之间的有效工作分钟数（排除休息时间）
 * @param startTime 开始时间
 * @param endTime 结束时间
 * @returns 有效工作分钟数
 */
export function calculateEffectiveWorkMinutes(startTime: Date, endTime: Date): number {
  // 如果结束时间早于开始时间，返回0
  if (endTime <= startTime) {
    return 0;
  }

  let effectiveMinutes = 0;
  const current = new Date(startTime);
  
  // 逐分钟计算（优化：按时间段计算）
  while (current < endTime) {
    const hour = current.getHours();
    const minute = current.getMinutes();
    
    // 如果不在休息时间内，计入有效工时
    if (!isInRestPeriod(hour, minute)) {
      effectiveMinutes++;
    }
    
    // 前进一分钟
    current.setMinutes(current.getMinutes() + 1);
  }
  
  return effectiveMinutes;
}

/**
 * 优化版本：按时间段计算有效工时（性能更好）
 */
export function calculateEffectiveWorkMinutesOptimized(startTime: Date, endTime: Date): number {
  if (endTime <= startTime) {
    return 0;
  }

  // 总分钟数
  const totalMinutes = Math.floor((endTime.getTime() - startTime.getTime()) / (1000 * 60));
  
  // 计算跨越的天数
  const startDay = new Date(startTime);
  startDay.setHours(0, 0, 0, 0);
  const endDay = new Date(endTime);
  endDay.setHours(0, 0, 0, 0);
  const daysDiff = Math.floor((endDay.getTime() - startDay.getTime()) / (24 * 60 * 60 * 1000));
  
  // 每天的休息时间总分钟数
  const dailyRestMinutes = 30 + 30 + 60; // 午休30 + 傍晚30 + 凌晨60 = 120分钟
  
  // 计算完整的休息时间
  let totalRestMinutes = daysDiff * dailyRestMinutes;
  
  // 处理开始当天的不完整时间段
  if (daysDiff === 0) {
    // 同一天内
    totalRestMinutes = calculateRestMinutesInPeriod(startTime, endTime);
  } else {
    // 跨天：处理开始当天剩余部分
    const endOfStartDay = new Date(startTime);
    endOfStartDay.setHours(23, 59, 59, 999);
    totalRestMinutes += calculateRestMinutesInPeriod(startTime, endOfStartDay);
    
    // 处理结束当天开始部分
    const startOfEndDay = new Date(endTime);
    startOfEndDay.setHours(0, 0, 0, 0);
    totalRestMinutes += calculateRestMinutesInPeriod(startOfEndDay, endTime);
  }
  
  return Math.max(0, totalMinutes - totalRestMinutes);
}

/**
 * 计算时间段内的休息分钟数
 */
function calculateRestMinutesInPeriod(start: Date, end: Date): number {
  let restMinutes = 0;
  
  for (const period of REST_PERIODS) {
    const restStart = new Date(start);
    restStart.setHours(period.startHour, period.startMinute, 0, 0);
    
    const restEnd = new Date(start);
    restEnd.setHours(period.endHour, period.endMinute, 0, 0);
    
    // 处理跨天情况（00:00-01:00）
    if (period.startHour === 0 && period.startMinute === 0) {
      // 凌晨休息时间在当天开始
      if (start < restEnd && end > restStart) {
        const overlapStart = start > restStart ? start : restStart;
        const overlapEnd = end < restEnd ? end : restEnd;
        restMinutes += Math.floor((overlapEnd.getTime() - overlapStart.getTime()) / (1000 * 60));
      }
    } else {
      // 其他休息时间
      if (start < restEnd && end > restStart) {
        const overlapStart = start > restStart ? start : restStart;
        const overlapEnd = end < restEnd ? end : restEnd;
        restMinutes += Math.floor((overlapEnd.getTime() - overlapStart.getTime()) / (1000 * 60));
      }
    }
  }
  
  return restMinutes;
}

/**
 * 格式化工时显示（小时:分钟）
 */
export function formatWorkHours(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}小时${mins > 0 ? mins + '分钟' : ''}`;
}
