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

/**
 * 工时计算 - 扣除休息时段
 * 
 * 休息时段规则：
 * - 12:00-12:30 中午休息30分钟
 * - 17:30-18:00 下午休息30分钟
 * - 00:00-01:00 凌晨休息60分钟
 * 
 * @param startTime 开始时间 (Date或ISO字符串)
 * @param endTime 结束时间 (Date或ISO字符串)
 * @returns 实际工时（小时），扣除休息时间
 */
export function calculateWorkingHours(
  startTime: Date | string | null | undefined,
  endTime: Date | string | null | undefined
): number {
  if (!startTime || !endTime) return 0;
  
  try {
    const start = typeof startTime === 'string' ? new Date(startTime) : startTime;
    const end = typeof endTime === 'string' ? new Date(endTime) : endTime;
    
    // 基础工时（毫秒）
    const totalMs = end.getTime() - start.getTime();
    if (totalMs <= 0) return 0;
    
    // 基础工时（小时）
    const baseHours = totalMs / (1000 * 60 * 60);
    
    // 扣除休息时段
    const restMinutes = calculateRestMinutes(start, end);
    
    // 实际工时 = 基础工时 - 休息时间(小时)
    const actualHours = baseHours - restMinutes / 60;
    
    return Math.max(0, actualHours);
  } catch (e) {
    return 0;
  }
}

/**
 * 计算跨越的休息时段分钟数
 * 
 * 休息时段（北京时间）：
 * - 12:00-12:30 (30分钟)
 * - 17:30-18:00 (30分钟)  
 * - 00:00-01:00 (60分钟)
 */
function calculateRestMinutes(start: Date, end: Date): number {
  let restMinutes = 0;
  
  // 定义休息时段（小时:分钟 - 小时:分钟）
  const restPeriods = [
    { startHour: 12, startMin: 0, endHour: 12, endMin: 30, minutes: 30 },  // 中午
    { startHour: 17, startMin: 30, endHour: 18, endMin: 0, minutes: 30 },  // 下午
    { startHour: 0, startMin: 0, endHour: 1, endMin: 0, minutes: 60 },     // 凌晨
  ];
  
  // 将时间转换为北京时间的小时和分钟
  const getBeijingHourMin = (date: Date): { hour: number; min: number; dayOffset: number } => {
    // 获取北京时间
    const beijingTime = new Date(date.getTime() + 8 * 60 * 60 * 1000); // UTC+8
    const hour = beijingTime.getUTCHours();
    const min = beijingTime.getUTCMinutes();
    const dayOffset = Math.floor((date.getTime() + 8 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));
    return { hour, min, dayOffset };
  };
  
  const startInfo = getBeijingHourMin(start);
  const endInfo = getBeijingHourMin(end);
  
  // 计算跨越的天数
  const daysSpan = endInfo.dayOffset - startInfo.dayOffset + 1;
  
  // 检查每个休息时段是否被跨越
  for (let day = 0; day < daysSpan; day++) {
    for (const period of restPeriods) {
      // 当前天的休息时段开始和结束时间点（用分钟表示）
      const periodStart = period.startHour * 60 + period.startMin;
      const periodEnd = period.endHour * 60 + period.endMin;
      
      // 工作时段的开始和结束时间点（用分钟表示，考虑天数偏移）
      const workStart = startInfo.hour * 60 + startInfo.min + (day === 0 ? 0 : 0);
      const workEnd = endInfo.hour * 60 + endInfo.min + (day === daysSpan - 1 ? 0 : 24 * 60);
      
      // 对于跨天的计算，需要特殊处理
      if (daysSpan > 1) {
        // 第一天：从开始时间到24:00
        if (day === 0) {
          const firstDayEnd = 24 * 60;
          if (period.startHour === 0) {
            // 凌晨休息时段（00:00-01:00）属于新的一天，不计入第一天
          } else {
            // 其他休息时段
            if (workStart <= periodStart && firstDayEnd >= periodEnd) {
              // 整个休息时段在工作时段内
              restMinutes += period.minutes;
            } else if (workStart < periodEnd && workStart > periodStart) {
              // 工作开始时间在休息时段中间，只扣除部分
              restMinutes += periodEnd - workStart;
            } else if (firstDayEnd > periodStart && firstDayEnd < periodEnd) {
              // 工作结束时间在休息时段中间，只扣除部分
              restMinutes += firstDayEnd - periodStart;
            }
          }
        }
        // 中间的天数：全天工作
        else if (day > 0 && day < daysSpan - 1) {
          // 全天跨越，扣除所有休息时段（凌晨时段属于这天的开始）
          restMinutes += period.minutes;
        }
        // 最后一天：从00:00到结束时间
        else if (day === daysSpan - 1) {
          const lastDayStart = 0;
          if (period.startHour === 0) {
            // 凌晨休息时段（00:00-01:00）
            if (lastDayStart <= periodStart && workEnd >= periodEnd) {
              restMinutes += period.minutes;
            } else if (workEnd > periodStart && workEnd < periodEnd) {
              restMinutes += workEnd - periodStart;
            }
          } else {
            // 其他休息时段
            if (lastDayStart <= periodStart && workEnd >= periodEnd) {
              restMinutes += period.minutes;
            } else if (workEnd > periodStart && workEnd < periodEnd) {
              restMinutes += workEnd - periodStart;
            }
          }
        }
      } else {
        // 单天内的计算
        const workStartMinutes = startInfo.hour * 60 + startInfo.min;
        const workEndMinutes = endInfo.hour * 60 + endInfo.min;
        
        // 特殊处理凌晨休息时段（00:00-01:00）
        if (period.startHour === 0) {
          // 凌晨时段从0点到1点
          if (workStartMinutes <= periodStart && workEndMinutes >= periodEnd) {
            restMinutes += period.minutes;
          } else if (workStartMinutes < periodEnd && workStartMinutes > periodStart) {
            restMinutes += periodEnd - workStartMinutes;
          } else if (workEndMinutes > periodStart && workEndMinutes < periodEnd) {
            restMinutes += workEndMinutes - periodStart;
          }
        } else {
          // 其他时段（12:00-12:30, 17:30-18:00）
          if (workStartMinutes <= periodStart && workEndMinutes >= periodEnd) {
            restMinutes += period.minutes;
          } else if (workStartMinutes < periodEnd && workStartMinutes > periodStart) {
            restMinutes += periodEnd - workStartMinutes;
          } else if (workEndMinutes > periodStart && workEndMinutes < periodEnd) {
            restMinutes += workEndMinutes - periodStart;
          }
        }
      }
    }
  }
  
  return restMinutes;
}

/**
 * 格式化工时为小时字符串（保留1位小数）
 * @param hours 工时数值
 * @returns 格式化后的工时字符串，如 "8.5"
 */
export function formatWorkingHours(hours: number): string {
  return hours.toFixed(1);
}