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
}

export interface OrderStats {
  total: number
  pending: number
  producing: number
  completed: number
  overdue: number
}

export type OrderStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'overdue'
