import { Injectable, Logger } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'

/**
 * 表头映射模板
 *
 * 工厂的场景是"同一个客户反复发同一种表"，把映射存成模板后，
 * 下次上传同格式的表会自动命中并直接套用，不用每次都重新对列。
 */
@Injectable()
export class ImportTemplateService {
  private readonly logger = new Logger(ImportTemplateService.name)

  async list(scope: string) {
    const client = getSupabaseClient()
    const { data, error } = await client
      .from('import_header_templates')
      .select('*')
      .eq('scope', scope)
      .order('use_count', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(200)
    if (error) {
      this.logger.error(`读取导入模板失败: ${error.message}`)
      return { code: 500, msg: error.message, data: [] }
    }
    return { code: 200, msg: 'success', data: data || [] }
  }

  async findBySignature(scope: string, headerSignature: string, fuzzySignature?: string) {
    const client = getSupabaseClient()
    const { data: exact } = await client
      .from('import_header_templates')
      .select('*')
      .eq('scope', scope)
      .eq('header_signature', headerSignature)
      .order('use_count', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (exact) return exact

    if (fuzzySignature) {
      const { data: fuzzy } = await client
        .from('import_header_templates')
        .select('*')
        .eq('scope', scope)
        .eq('fuzzy_signature', fuzzySignature)
        .order('use_count', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (fuzzy) return fuzzy
    }
    return null
  }

  async save(payload: {
    id?: number
    scope?: string
    name: string
    headerSignature: string
    fuzzySignature?: string | null
    sheetNamePattern?: string | null
    mapping: Record<string, number>
    operatorId?: number | null
    operatorName?: string | null
    isShared?: boolean
  }) {
    const client = getSupabaseClient()
    if (!payload.name || !payload.name.trim()) {
      return { code: 400, msg: '请给模板起个名字，方便下次识别' }
    }
    if (!payload.headerSignature) {
      return { code: 400, msg: '缺少表头特征，无法保存模板' }
    }

    const now = new Date().toISOString()
    const row = {
      scope: payload.scope || 'orders',
      name: payload.name.trim(),
      header_signature: payload.headerSignature,
      fuzzy_signature: payload.fuzzySignature || null,
      sheet_name_pattern: payload.sheetNamePattern || null,
      mapping: payload.mapping || {},
      created_by: payload.operatorId ?? null,
      created_by_name: payload.operatorName ?? null,
      is_shared: payload.isShared !== false,
      updated_at: now,
    }

    if (payload.id) {
      const { data, error } = await client
        .from('import_header_templates')
        .update(row as any)
        .eq('id', payload.id)
        .select()
        .maybeSingle()
      if (error) return { code: 500, msg: error.message }
      return { code: 200, msg: '模板已更新', data }
    }

    // 同名 + 同签名则视为覆盖，避免模板列表里堆一堆重复项
    const { data: existing } = await client
      .from('import_header_templates')
      .select('id')
      .eq('scope', row.scope)
      .eq('name', row.name)
      .eq('header_signature', row.header_signature)
      .maybeSingle()

    if (existing?.id) {
      const { data, error } = await client
        .from('import_header_templates')
        .update(row as any)
        .eq('id', existing.id)
        .select()
        .maybeSingle()
      if (error) return { code: 500, msg: error.message }
      return { code: 200, msg: '模板已更新', data }
    }

    const { data, error } = await client
      .from('import_header_templates')
      .insert({ ...row, created_at: now } as any)
      .select()
      .maybeSingle()
    if (error) return { code: 500, msg: error.message }
    return { code: 200, msg: '模板已保存', data }
  }

  async remove(id: number) {
    const client = getSupabaseClient()
    const { error } = await client.from('import_header_templates').delete().eq('id', id)
    if (error) return { code: 500, msg: error.message }
    return { code: 200, msg: '模板已删除' }
  }

  async bumpUse(id: number) {
    try {
      const client = getSupabaseClient()
      const { data } = await client
        .from('import_header_templates')
        .select('use_count')
        .eq('id', id)
        .maybeSingle()
      const current = Number((data as any)?.use_count || 0)
      await client
        .from('import_header_templates')
        .update({ use_count: current + 1, updated_at: new Date().toISOString() } as any)
        .eq('id', id)
    } catch (err) {
      this.logger.warn(`模板使用计数失败: ${(err as Error)?.message}`)
    }
  }
}
