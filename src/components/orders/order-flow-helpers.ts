// 小程序订单流程辅助函数：交期倒计时、进度分桶、关键进程条
import { formatBeijingDate, todayBeijingDate } from '@/utils/date'
import type { Order, TraceSummary } from './types'

/** 订单范围：我的接单 / 可接取 / 全部（多人协作口径） */
export type OrderScope = 'mine' | 'claimable' | 'all'

/** 进度筛选分桶 */
export type ProgressBucket = 'material' | 'working' | 'partial' | 'completed'
export type ProgressFilter = 'all' | ProgressBucket

/** 交期预警筛选 */
export type AlertFilter = null | 'overdue' | 'near' | 'material'

/** 订单是否已完成（不可再接取） */
export function isFinished(order: Order): boolean {
  return ['completed', 'shipped', 'cancelled'].includes(String(order.status))
}

/** 我已接取该订单（严格按接取名单判断，不看主接单人字段） */
export function isMyClaim(order: Order, meId?: number | null): boolean {
  if (!meId) return false
  const ids = order.claimer_ids || (order.claimers || []).map((c) => c.employeeId)
  return ids.some((id) => Number(id) === Number(meId))
}

/** 我还能接取：本人不在名单里，且订单未完工 */
export function isClaimable(order: Order, meId?: number | null): boolean {
  if (!meId) return false
  if (isFinished(order)) return false
  return !isMyClaim(order, meId)
}

/** 接取人名单文案 */
export function claimerText(order: Order): string {
  const names = order.claimer_names || (order.claimers || []).map((c) => c.employeeName).filter(Boolean)
  if (!names.length) return '暂无人接取'
  return names.join('、')
}

export const STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  review: '待审核',
  scheduled: '已排产',
  producing: '生产中',
  in_progress: '生产中',
  outsourced: '外协中',
  partial_stock: '部分入库',
  to_pack: '待包装',
  shipped: '已发货',
  completed: '已完成',
}

export const STATUS_COLORS: Record<string, string> = {
  pending: '#637089',
  review: '#637089',
  scheduled: '#2F6BFF',
  producing: '#8B5CF6',
  in_progress: '#8B5CF6',
  outsourced: '#F59E0B',
  partial_stock: '#0EA5E9',
  to_pack: '#0EA5E9',
  shipped: '#16A37B',
  completed: '#16A37B',
}

/** 交期：拆单模型下 delivery_date 为准，deadline 兼容旧数据 */
export function orderDeliveryDate(order: Order): string {
  return order.delivery_date || order.deadline || ''
}

/** 距离交期还有几天（负数=已超期，null=未设交期） */
export function daysToDelivery(order: Order): number | null {
  const dateStr = formatBeijingDate(orderDeliveryDate(order))
  if (!dateStr) return null
  const target = new Date(`${dateStr}T00:00:00+08:00`).getTime()
  const today = new Date(`${todayBeijingDate()}T00:00:00+08:00`).getTime()
  return Math.round((target - today) / 86400000)
}

export function isCompleted(order: Order): boolean {
  return order.status === 'completed'
}

/** 已超期：未完成且交期已过 */
export function isOverdue(order: Order): boolean {
  if (isCompleted(order)) return false
  const diff = daysToDelivery(order)
  return diff !== null && diff < 0
}

/** 临近交期：未完成且 ≤3 天（含今天） */
export function isNearDelivery(order: Order): boolean {
  if (isCompleted(order)) return false
  const diff = daysToDelivery(order)
  return diff !== null && diff >= 0 && diff <= 3
}

/** 待料超期：物料未到且建单超过 5 天 */
export function isMaterialOverdue(order: Order): boolean {
  if (isCompleted(order)) return false
  if (order.material_status === 'arrived') return false
  const created = formatBeijingDate(order.created_at)
  if (!created) return false
  const createdMs = new Date(`${created}T00:00:00+08:00`).getTime()
  const todayMs = new Date(`${todayBeijingDate()}T00:00:00+08:00`).getTime()
  return Math.round((todayMs - createdMs) / 86400000) >= 5
}

/** 交期徽标文案与配色 */
export function deliveryBadge(order: Order): { text: string; color: string; bg: string } {
  const diff = daysToDelivery(order)
  if (isCompleted(order)) return { text: '已完成', color: '#16A37B', bg: 'rgba(22,163,123,0.12)' }
  if (diff === null) return { text: '未设交期', color: '#637089', bg: 'rgba(99,112,137,0.10)' }
  if (diff < 0) return { text: `超期 ${Math.abs(diff)} 天`, color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
  if (diff === 0) return { text: '今天到期', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
  if (diff <= 3) return { text: `剩 ${diff} 天`, color: '#B45309', bg: 'rgba(245,158,11,0.15)' }
  return { text: `剩 ${diff} 天`, color: '#637089', bg: 'rgba(99,112,137,0.10)' }
}

/** 进度分桶（用于顶部进度快捷筛选） */
export function progressBucket(order: Order): ProgressBucket {
  if (isCompleted(order)) return 'completed'
  if (order.status === 'partial_stock') return 'partial'
  if (['producing', 'in_progress', 'outsourced', 'to_pack', 'shipped'].includes(order.status)) return 'working'
  return 'material'
}

export const PROGRESS_FILTER_LABELS: Record<ProgressFilter, string> = {
  all: '全部',
  material: '待来料/对账',
  working: '生产/外协中',
  partial: '部分入库',
  completed: '已完成',
}

/** 关键进程条步骤 */
export type FlowStepKey = 'created' | 'material' | 'produce' | 'outsource' | 'inbound' | 'done'
export type FlowStepState = 'done' | 'active' | 'todo'

export interface FlowStep {
  key: FlowStepKey
  label: string
  state: FlowStepState
}

const FLOW_STEPS: Array<{ key: FlowStepKey; label: string }> = [
  { key: 'created', label: '建单' },
  { key: 'material', label: '对账' },
  { key: 'produce', label: '加工' },
  { key: 'outsource', label: '外协' },
  { key: 'inbound', label: '入库' },
  { key: 'done', label: '完成' },
]

/** 依据订单 + 追踪码推断当前所处环节（0~5） */
export function flowStepIndex(order: Order, trace?: TraceSummary | null): number {
  const stocked = Number(trace?.stockedQuantity ?? 0)
  const qualified = Number(trace?.qualifiedQuantity ?? 0)
  if (isCompleted(order)) return 5
  if (order.status === 'partial_stock' || stocked > 0) return 4
  if (order.status === 'outsourced') return 3
  const firstPassed = trace?.firstArticleStatus === 'passed'
  if (order.material_status === 'arrived' && (firstPassed || qualified > 0)) return 2
  if (order.material_status === 'arrived') return 1
  return 0
}

export function buildFlowSteps(order: Order, trace?: TraceSummary | null): FlowStep[] {
  const current = flowStepIndex(order, trace)
  return FLOW_STEPS.map((step, index) => ({
    ...step,
    state: index < current ? 'done' : index === current ? 'active' : 'todo',
  }))
}

/** 物料状态文案 */
export function materialInfo(order: Order): { text: string; color: string; bg: string } {
  if (order.material_status === 'arrived') {
    const date = formatBeijingDate(order.arrival_date)
    return {
      text: date ? `已到货 ${date.slice(5)}` : '已到货',
      color: '#16A37B',
      bg: 'rgba(22,163,123,0.12)',
    }
  }
  if (order.material_status === 'completed') return { text: '已完工', color: '#16A37B', bg: 'rgba(22,163,123,0.12)' }
  if (order.material_status === 'in_production') return { text: '生产中', color: '#8B5CF6', bg: 'rgba(139,92,246,0.12)' }
  return { text: '未到料', color: '#B45309', bg: 'rgba(245,158,11,0.14)' }
}

/** 当前卡在哪个环节的文案（工序 / 外协 / 待入库） */
export function currentStageText(order: Order, trace?: TraceSummary | null): string {
  if (isCompleted(order)) return '已完工'
  if (order.status === 'partial_stock') return '部分入库，可继续入库'
  if (order.status === 'outsourced') return '外协加工中'
  if (trace?.currentProcess) return `当前工序：${trace.currentProcess}`
  if (order.material_status === 'arrived') return '待开工 / 首件确认'
  return '待来料'
}

/** 数量进度百分比（以合格数 / 需求数为准） */
export function quantityProgress(order: Order, trace?: TraceSummary | null): number {
  const total = Number(order.quantity) || 0
  if (total <= 0) return 0
  const done = Math.max(Number(trace?.stockedQuantity ?? 0), Number(order.completed_quantity ?? 0))
  const qualified = Number(trace?.qualifiedQuantity ?? 0)
  const base = done > 0 ? done : qualified
  return Math.min(100, Math.round((base / total) * 100))
}
