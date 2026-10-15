import { Injectable, Logger, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

export type FeedbackType = 'suggestion' | 'bug' | 'data' | 'other';
export type FeedbackStatus = 'pending' | 'processing' | 'resolved' | 'closed';

const VALID_TYPES: FeedbackType[] = ['suggestion', 'bug', 'data', 'other'];
const MAX_CONTENT = 500;

export interface CreateFeedbackInput {
  employee_id: number;
  type?: string;
  content?: string;
  contact?: string | null;
  platform?: string | null;
  app_version?: string | null;
}

@Injectable()
export class FeedbackService {
  private readonly logger = new Logger(FeedbackService.name);

  async create(input: CreateFeedbackInput) {
    const employeeId = Number(input.employee_id);
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      throw new BadRequestException('缺少有效的员工信息');
    }

    const content = (input.content || '').trim();
    if (!content) {
      throw new BadRequestException('反馈内容不能为空');
    }
    if (content.length > MAX_CONTENT) {
      throw new BadRequestException(`反馈内容不能超过${MAX_CONTENT}字`);
    }

    const type = (VALID_TYPES.includes(input.type as FeedbackType)
      ? input.type
      : 'other') as FeedbackType;

    const contact = input.contact ? input.contact.trim().slice(0, 50) : null;

    const client = getSupabaseClient();

    // 校验员工存在
    const { data: emp, error: empError } = await client
      .from('employees')
      .select('id')
      .eq('id', employeeId)
      .maybeSingle();
    if (empError) {
      this.logger.error(`校验员工失败: ${empError.message}`);
      throw new BadRequestException('提交失败，请稍后重试');
    }
    if (!emp) {
      throw new NotFoundException('员工不存在');
    }

    const { data, error } = await client
      .from('user_feedback')
      .insert({
        employee_id: employeeId,
        type,
        content,
        contact,
        platform: input.platform || null,
        app_version: input.app_version || null,
        status: 'pending',
      })
      .select('id, employee_id, type, content, contact, status, reply, created_at')
      .single();

    if (error) {
      this.logger.error(`保存反馈失败: ${error.message}`);
      throw new BadRequestException('提交失败，请稍后重试');
    }

    return data;
  }

  // 查询某员工本人的反馈历史
  async listByEmployee(employeeId: number) {
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      throw new BadRequestException('缺少有效的员工信息');
    }

    const client = getSupabaseClient();
    const { data, error } = await client
      .from('user_feedback')
      .select('id, employee_id, type, content, contact, status, reply, created_at')
      .eq('employee_id', employeeId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      this.logger.error(`查询反馈历史失败: ${error.message}`);
      throw new BadRequestException('查询失败，请稍后重试');
    }

    return data || [];
  }

  // 管理端：查询全部反馈（仅管理员）
  async listAll(status?: string) {
    const client = getSupabaseClient();
    let query = client
      .from('user_feedback')
      .select(
        'id, employee_id, type, content, contact, status, reply, created_at, employees!user_feedback_employee_id_fkey(name, employee_no)',
      )
      .order('created_at', { ascending: false })
      .limit(200);

    if (status && ['pending', 'processing', 'resolved', 'closed'].includes(status)) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) {
      // 外键关联名可能不一致，降级为不带员工信息查询
      const fallback = client
        .from('user_feedback')
        .select('id, employee_id, type, content, contact, status, reply, created_at')
        .order('created_at', { ascending: false })
        .limit(200);
      const { data: fbData, error: fbError } = await (status
        ? fallback.eq('status', status)
        : fallback);
      if (fbError) {
        this.logger.error(`查询全部反馈失败: ${fbError.message}`);
        throw new BadRequestException('查询失败，请稍后重试');
      }
      return fbData || [];
    }

    return data || [];
  }

  // 管理端：回复反馈（仅管理员）
  async reply(feedbackId: number, replyText: string, adminId: number) {
    const id = Number(feedbackId);
    const reply = (replyText || '').trim();
    if (!Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('缺少有效的反馈ID');
    }
    if (!reply) {
      throw new BadRequestException('回复内容不能为空');
    }
    if (!Number.isInteger(adminId) || adminId <= 0) {
      throw new ForbiddenException('无操作权限');
    }

    const client = getSupabaseClient();
    const { data, error } = await client
      .from('user_feedback')
      .update({
        reply: reply.slice(0, 1000),
        status: 'resolved',
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('id, status, reply, updated_at')
      .single();

    if (error) {
      this.logger.error(`回复反馈失败: ${error.message}`);
      throw new BadRequestException('回复失败，请稍后重试');
    }

    return data;
  }
}
