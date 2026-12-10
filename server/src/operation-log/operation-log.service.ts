import { Injectable, Logger } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'

export interface OperatorContext {
  id: number | null
  name: string
  role: string
  source: 'token' | 'header' | 'legacy' | 'system'
}

export interface OperationLogEntry {
  entity_type: string
  entity_id?: string | number | null
  entity_no?: string | null
  action: string
  summary?: string | null
  field_changes?: Record<string, { before: unknown; after: unknown }> | null
  batch_id?: string | null
  source?: string
}

export interface OperationLogQuery {
  entityType?: string
  entityNo?: string
  operatorId?: number
  action?: string
  keyword?: string
  startTime?: string
  endTime?: string
  page?: number
  pageSize?: number
}

/** 环节名称映射（前端/导出共用） */
export const ENTITY_TYPE_LABELS: Record<string, string> = {
  order: '订单',
  schedule: '排程',
  process: '工艺',
  outsource: '外发',
  delivery: '包装发货',
  shipment: '出货',
  invoice: '开票',
  'customer-stock': '在库对账',
  part: '零件',
  warehouse: '仓库',
  purchase: '采购',
  employee: '员工',
  customer: '客户',
  system: '系统',
}

/** 动作名称映射 */
export const ACTION_LABELS: Record<string, string> = {
  create: '新建',
  update: '修改',
  delete: '删除',
  claim: '领取',
  release: '释放',
  confirm: '确认',
  reconcile: '确认对账',
  sync: '同步',
  import: '导入',
  export: '导出',
}

@Injectable()
export class OperationLogService {
  private readonly logger = new Logger('OperationLog')
  private readonly nameCache = new Map<number, { name: string; role: string; at: number }>()

  /**
   * 解析当前操作人：优先 JWT（后端可信），其次兼容 header / body 明文（标记 legacy）
   */
  async resolveOperator(request?: {
    user?: { employee_id?: number; role?: string }
    headers?: Record<string, unknown>
    body?: Record<string, unknown>
    query?: Record<string, unknown>
    ip?: string
  }): Promise<OperatorContext> {
    const user = request?.user
    if (user?.employee_id) {
      const cached = this.nameCache.get(user.employee_id)
      const headerName = this.headerValue(request, 'x-operator-name')
      if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
        return { id: user.employee_id, name: headerName || cached.name, role: cached.role, source: 'token' }
      }
      const profile = await this.loadEmployee(user.employee_id)
      if (profile) {
        return { id: user.employee_id, name: headerName || profile.name, role: profile.role, source: 'token' }
      }
      return { id: user.employee_id, name: headerName || `员工#${user.employee_id}`, role: user.role || 'employee', source: 'token' }
    }

    const headerId = Number(this.headerValue(request, 'x-operator-id') || '')
    if (headerId) {
      const profile = await this.loadEmployee(headerId)
      return {
        id: headerId,
        name: this.headerValue(request, 'x-operator-name') || profile?.name || `员工#${headerId}`,
        role: profile?.role || 'employee',
        source: 'header',
      }
    }

    const bodyId = Number(
      (request?.body?.operator_id as number | string | undefined) ??
        (request?.query?.operator_id as number | string | undefined) ??
        0,
    )
    if (bodyId) {
      const profile = await this.loadEmployee(bodyId)
      return {
        id: bodyId,
        name:
          ((request?.body?.operator_name || request?.query?.operator_name) as string | undefined) ||
          profile?.name ||
          `员工#${bodyId}`,
        role: profile?.role || 'employee',
        source: 'legacy',
      }
    }

    return { id: null, name: '未登录', role: 'anonymous', source: 'system' }
  }

  private headerValue(request: { headers?: Record<string, unknown> } | undefined, key: string): string | null {
    const headers = request?.headers
    if (!headers) return null
    const raw = headers[key] ?? headers[key.toLowerCase()] ?? headers[key.toUpperCase()]
    if (Array.isArray(raw)) return String(raw[0] || '') || null
    return raw ? String(raw) : null
  }

  private async loadEmployee(id: number): Promise<{ name: string; role: string } | null> {
    const cached = this.nameCache.get(id)
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) return { name: cached.name, role: cached.role }
    try {
      const supabase = getSupabaseClient()
      const { data } = await supabase.from('employees').select('name, role').eq('id', id).maybeSingle()
      if (!data) return null
      const name = String((data as { name?: string }).name || '')
      const role = String((data as { role?: string }).role || 'employee')
      this.nameCache.set(id, { name, role, at: Date.now() })
      return { name, role }
    } catch (error) {
      this.logger.warn(`解析员工 ${id} 失败: ${(error as Error).message}`)
      return null
    }
  }

  /** 写入一条留痕（失败不阻塞主流程） */
  async log(entry: OperationLogEntry, operator: OperatorContext): Promise<void> {
    try {
      const supabase = getSupabaseClient()
      const { error } = await supabase.from('operation_logs').insert({
        entity_type: entry.entity_type,
        entity_id: entry.entity_id ? String(entry.entity_id) : null,
        entity_no: entry.entity_no || null,
        action: entry.action,
        summary: entry.summary || null,
        field_changes: entry.field_changes || null,
        operator_id: operator.id,
        operator_name: operator.name,
        operator_role: operator.role,
        source: entry.source || operator.source,
        batch_id: entry.batch_id || null,
      })
      if (error) this.logger.warn(`留痕写入失败: ${error.message}`)
    } catch (error) {
      this.logger.warn(`留痕写入异常: ${(error as Error).message}`)
    }
  }

  /** 批量留痕（批量操作同 batch_id） */
  async logBatch(entries: OperationLogEntry[], operator: OperatorContext): Promise<void> {
    if (!entries.length) return
    try {
      const supabase = getSupabaseClient()
      const rows = entries.map((entry) => ({
        entity_type: entry.entity_type,
        entity_id: entry.entity_id ? String(entry.entity_id) : null,
        entity_no: entry.entity_no || null,
        action: entry.action,
        summary: entry.summary || null,
        field_changes: entry.field_changes || null,
        operator_id: operator.id,
        operator_name: operator.name,
        operator_role: operator.role,
        source: entry.source || operator.source,
        batch_id: entry.batch_id || null,
      }))
      const { error } = await supabase.from('operation_logs').insert(rows)
      if (error) this.logger.warn(`批量留痕写入失败: ${error.message}`)
    } catch (error) {
      this.logger.warn(`批量留痕写入异常: ${(error as Error).message}`)
    }
  }

  async query(filter: OperationLogQuery) {
    const supabase = getSupabaseClient()
    const page = Math.max(1, Number(filter.page) || 1)
    const pageSize = Math.min(200, Math.max(1, Number(filter.pageSize) || 20))
    const from = (page - 1) * pageSize
    const to = from + pageSize - 1

    let q = supabase.from('operation_logs').select('*', { count: 'exact' })
    if (filter.entityType) q = q.eq('entity_type', filter.entityType)
    if (filter.entityNo) q = q.eq('entity_no', filter.entityNo)
    if (filter.operatorId) q = q.eq('operator_id', filter.operatorId)
    if (filter.action) q = q.eq('action', filter.action)
    if (filter.keyword) {
      const kw = filter.keyword.trim()
      if (kw) q = q.or(`entity_no.ilike.%${kw}%,summary.ilike.%${kw}%,operator_name.ilike.%${kw}%`)
    }
    if (filter.startTime) q = q.gte('created_at', filter.startTime)
    if (filter.endTime) q = q.lte('created_at', filter.endTime)

    const { data, error, count } = await q.order('created_at', { ascending: false }).range(from, to)
    if (error) throw new Error(error.message)

    return {
      code: 200,
      msg: 'success',
      data: {
        list: data || [],
        total: count || 0,
        page,
        pageSize,
        entityLabels: ENTITY_TYPE_LABELS,
        actionLabels: ACTION_LABELS,
      },
    }
  }

  async stats(filter: OperationLogQuery) {
    const supabase = getSupabaseClient()
    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)

    const buildBase = () => {
      let q = supabase.from('operation_logs').select('id, entity_type, action, source, created_at', { count: 'exact', head: false })
      if (filter.entityType) q = q.eq('entity_type', filter.entityType)
      if (filter.operatorId) q = q.eq('operator_id', filter.operatorId)
      if (filter.action) q = q.eq('action', filter.action)
      if (filter.keyword) q = q.or(`entity_no.ilike.%${filter.keyword}%,summary.ilike.%${filter.keyword}%`)
      if (filter.startTime) q = q.gte('created_at', filter.startTime)
      if (filter.endTime) q = q.lte('created_at', filter.endTime)
      return q
    }

    const [totalRes, todayRes] = await Promise.all([
      buildBase().limit(1),
      buildBase().gte('created_at', startOfDay.toISOString()).limit(1),
    ])

    return {
      code: 200,
      msg: 'success',
      data: {
        total: totalRes.count || 0,
        today: todayRes.count || 0,
      },
    }
  }

  /** 操作人下拉列表（仅出现在留痕里的人） */
  /** 从请求中解析操作人后写留痕，业务侧无需重复处理账号 */
  async logFromRequest(
    request: {
      user?: { employee_id?: number; role?: string }
      headers?: Record<string, unknown>
      body?: Record<string, unknown>
      query?: Record<string, unknown>
      ip?: string
    },
    payload: {
      entity_type: string
      entity_id?: string | number | null
      entity_no?: string | null
      action: string
      summary: string
      field_changes?: OperationLogEntry['field_changes']
      batch_id?: string | null
    },
  ): Promise<void> {
    try {
      const operator = await this.resolveOperator(request)
      await this.log(payload, operator)
    } catch (err) {
      // 留痕失败不影响主业务
      console.error('[operation-log] 写入失败:', (err as Error)?.message)
    }
  }

  async operators() {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('operation_logs')
      .select('operator_id, operator_name')
      .not('operator_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000)
    if (error) throw new Error(error.message)
    const map = new Map<number, string>()
    for (const row of (data || []) as Array<{ operator_id: number; operator_name: string }>) {
      if (row.operator_id && !map.has(row.operator_id)) map.set(row.operator_id, row.operator_name)
    }
    return {
      code: 200,
      msg: 'success',
      data: Array.from(map.entries()).map(([id, name]) => ({ id, name })),
    }
  }
}
