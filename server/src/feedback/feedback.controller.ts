import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { FeedbackService } from './feedback.service';
import { JwtAuthGuard, RequireAdmin, type AuthUser } from '../auth/auth.guard';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  /**
   * 提交反馈（登录员工）
   * POST /api/feedback
   */
  @Post()
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async create(
    @Req() req: { user?: AuthUser },
    @Body()
    body: {
      employee_id?: number;
      type?: string;
      content?: string;
      contact?: string | null;
      platform?: string;
      app_version?: string;
    },
  ) {
    // 以登录态为准，防止伪造他人身份提交
    const employeeId = req.user?.employee_id ?? Number(body.employee_id);
    if (!employeeId) {
      throw new ForbiddenException('未登录或登录已过期');
    }

    const data = await this.feedbackService.create({
      employee_id: employeeId,
      type: body.type,
      content: body.content,
      contact: body.contact,
      platform: body.platform,
      app_version: body.app_version,
    });

    return { code: 200, msg: '提交成功', data };
  }

  /**
   * 查询反馈
   * GET /api/feedback?employee_id=xx  员工查本人（默认）
   * GET /api/feedback/all=1          管理员查全部
   */
  @Get()
  @UseGuards(JwtAuthGuard)
  async list(
    @Req() req: { user?: AuthUser },
    @Query('employee_id') employeeId?: string,
    @Query('all') all?: string,
    @Query('status') status?: string,
  ) {
    // 管理员查看全部
    if (all === '1' || all === 'true') {
      if (req.user?.role !== 'admin') {
        throw new ForbiddenException('仅管理员可查看全部反馈');
      }
      const data = await this.feedbackService.listAll(status);
      return { code: 200, msg: 'success', data };
    }

    const targetId = req.user?.employee_id ?? Number(employeeId);
    if (!targetId) {
      throw new ForbiddenException('未登录或登录已过期');
    }
    const data = await this.feedbackService.listByEmployee(targetId);
    return { code: 200, msg: 'success', data };
  }

  /**
   * 管理员回复反馈
   * POST /api/feedback/reply
   */
  @Post('reply')
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @HttpCode(HttpStatus.OK)
  async reply(
    @Req() req: { user: AuthUser },
    @Body() body: { id?: number; reply?: string },
  ) {
    const data = await this.feedbackService.reply(
      Number(body.id),
      body.reply || '',
      req.user.employee_id,
    );
    return { code: 200, msg: '回复成功', data };
  }
}
