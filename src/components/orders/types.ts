// 订单相关类型定义

export interface Order {
  id: number
  order_no: string
  customer_name: string
  product_name?: string
  part_number?: string
  quantity: number
  priority: number
  status: string
  deadline?: string
  description?: string
  created_at: string
  updated_at: string
  processes?: Process[]
  progress?: number
  // 新增字段
  tracking_no?: string
  material_status?: 'pending_arrival' | 'arrived' | 'in_production' | 'completed'
  arrival_date?: string
  completed_quantity?: number
  /** 零件缩略图（dataURL 或对象存储签名地址） */
  thumbnail?: string
  /** 订单金额（导入明细时按 Σ总价 汇总） */
  total_amount?: number
  /** 主接单人（兼容旧报表：等于最早接取的人） */
  claimed_by_id?: number | null
  claimed_by_name?: string | null
  claimed_at?: string | null
  /** 接取名单（多人协作）：同一订单可被多人接取 */
  claimers?: OrderClaimer[]
  claimer_ids?: number[]
  claimer_names?: string[]
  /** 交期（拆单模型下以 delivery_date 为准，deadline 为兼容字段） */
  delivery_date?: string | null
  order_date?: string | null
  /** 来料对账结果（应到 / 实到 / 差异 / 说明 / 对账人 / 对账时间） */
  material_expected_quantity?: number | null
  material_received_quantity?: number | null
  material_diff_quantity?: number | null
  material_reconcile_note?: string | null
  material_reconciled_by?: string | null
  material_reconciled_at?: string | null
}

/** 订单接取人（多人协作） */
export interface OrderClaimer {
  employeeId: number
  employeeName: string
  claimedAt?: string | null
}

/** 追踪码摘要（GET /api/trace/codes 返回结构） */
export interface TraceSummary {
  code: string
  seq?: number
  status?: string | null
  stage?: string | null
  quantity?: number
  itemNo?: string | null
  itemName?: string | null
  deliveryDate?: string | null
  qualifiedQuantity?: number
  defectiveQuantity?: number
  stockedQuantity?: number
  firstArticleStatus?: string | null
  currentProcess?: string | null
}

export interface Process {
  id: number
  process_name: string
  status: string
  output_quantity: number
  planned_quantity: number
  order_id: number
  sequence: number
  created_at: string
  updated_at: string
  // 新增字段
  exception_note?: string
  exception_quantity?: number
  operator_name?: string
  machine_id?: number
  machine_name?: string
  start_time?: string
  end_time?: string
  requirement_checked?: boolean
  requirement_note?: string
  requirement_checked_at?: string | null
  requirement_checked_by?: string | null
  reports?: ProcessReport[]
}

export interface ProcessReport {
  id: string
  process_id: number
  report_type: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'EXCEPTION' | 'OUTPUT'
  operator_name?: string
  operator_id?: number
  machine_name?: string
  machine_id?: number
  quantity: number
  defective_quantity: number
  notes?: string
  reported_at: string
}

export interface OrderStats {
  total: number
  pending: number
  producing: number
  completed: number
  overdue: number
}

export type OrderStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'overdue'

export type MaterialStatus = 'pending_arrival' | 'arrived' | 'in_production' | 'completed'

export type ReportType = 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'EXCEPTION' | 'OUTPUT'

export type ProcessActionType = 'start' | 'output' | 'complete' | 'exception'

export interface ProcessActionData {
  operator_name?: string
  machine_name?: string
  quantity?: number
  defective_quantity?: number
  notes?: string
}

export interface TimelineEvent {
  id: string
  type: string
  title: string
  description: string
  order_id: number
  order_no: string
  time: string
  icon: string
  color: string
}
