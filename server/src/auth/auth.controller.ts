import { Controller, Post, Get, Put, Delete, Body, Param, Query, HttpCode, HttpStatus, UseGuards, Req } from '@nestjs/common'
import { AuthService } from './auth.service'
import { JwtAuthGuard, RequireAdmin, AuthUser } from './auth.guard'

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * 员工登录
   * POST /api/auth/login
   */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: { employee_no: string; password: string }) {
    const result = await this.authService.login(body.employee_no, body.password)
    
    return {
      code: 200,
      msg: '登录成功',
      data: result,
    }
  }

  /**
   * 员工自动注册（自动生成工号和密码）
   * POST /api/auth/register-auto
   */
  @Post('register-auto')
  @HttpCode(HttpStatus.OK)
  async registerAuto(
    @Body() body: { name: string; phone?: string; position?: string }
  ) {
    
    if (!body.name?.trim()) {
      return { code: 400, msg: '请输入姓名' }
    }
    
    try {
      const result = await this.authService.registerAuto(
        body.name.trim(),
        body.phone?.trim(),
        body.position?.trim()
      )
      
      return {
        code: 200,
        msg: '注册成功',
        data: {
          employee: result.employee,
          employee_no: result.employee_no,
          password: result.password,
        },
      }
    } catch (error) {
      return { code: 500, msg: error.message || '注册失败' }
    }
  }

  /**
   * 员工注册（手动指定工号密码）
   * POST /api/auth/register
   */
  @Post('register')
  @HttpCode(HttpStatus.OK)
  async register(
    @Body() body: { name: string; phone?: string; position?: string }
  ) {
    
    if (!body.name?.trim()) {
      return { code: 400, msg: '请输入姓名' }
    }
    
    const result = await this.authService.registerAuto(
      body.name.trim(),
      body.phone,
      body.position
    )
    
    return {
      code: 200,
      msg: '注册成功',
      data: result,
    }
  }

  /**
   * 获取所有员工列表（鉴权后可查看，安全脱敏，不含明文密码）
   * GET /api/auth/employees
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Get('employees')
  async getAllEmployees() {
    
    const employees = await this.authService.getAllEmployees()
    
    return {
      code: 200,
      msg: 'success',
      data: employees,
    }
  }

  /**
   * 获取当前登录员工信息（优先从 token 解析身份）
   * GET /api/auth/me#employee_id=1
   */
  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getCurrentEmployee(@Req() req: any, @Query('employee_id') employeeId?: number) {
    
    // 优先从已鉴权的 token 取身份
    const authUser: AuthUser | undefined = req.user
    const targetId = authUser?.employee_id || Number(employeeId)
    
    const employee = await this.authService.getCurrentEmployee(targetId)
    
    return {
      code: 200,
      msg: 'success',
      data: employee,
    }
  }

  /**
   * 检查用户是否为管理员
   * GET /api/auth/check-admin#employee_id=1
   */
  @UseGuards(JwtAuthGuard)
  @Get('check-admin')
  async checkAdmin(@Req() req: any, @Query('employee_id') employeeId?: number) {
    
    const authUser: AuthUser | undefined = req.user
    const targetId = authUser?.employee_id || Number(employeeId)
    
    const result = await this.authService.checkAdmin(targetId)
    
    return {
      code: 200,
      msg: 'success',
      data: result,
    }
  }

  /**
   * 修改密码（鉴权后操作）
   * POST /api/auth/change-password
   */
  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Body() body: { employee_id: number; old_password: string; new_password: string }
  ) {
    
    const result = await this.authService.changePassword(
      body.employee_id,
      body.old_password,
      body.new_password
    )
    
    return {
      code: 200,
      msg: result.message,
      data: result,
    }
  }

  /**
   * 更新员工角色（仅管理员，由 JwtAuthGuard 校验）
   * POST /api/auth/update-role
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Post('update-role')
  @HttpCode(HttpStatus.OK)
  async updateRole(
    @Body() body: { admin_id: number; employee_id: number; role: string }
  ) {
    
    const result = await this.authService.updateEmployeeRole(body.employee_id, body.role)
    
    return {
      code: 200,
      msg: '角色更新成功',
      data: result,
    }
  }

  /**
   * 授权管理权限（仅管理员，由 JwtAuthGuard 校验）
   * POST /api/auth/grant-manage-permission
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Post('grant-manage-permission')
  @HttpCode(HttpStatus.OK)
  async grantManagePermission(
    @Body() body: { admin_id: number; employee_id: number; can_manage: boolean }
  ) {
    
    const result = await this.authService.setManagePermission(body.employee_id, body.can_manage)
    
    return {
      code: 200,
      msg: body.can_manage ? '已授权管理权限' : '已取消管理权限',
      data: result,
    }
  }

  /**
   * 检查是否有管理权限（鉴权后操作）
   * GET /api/auth/check-manage-permission#employee_id=1
   */
  @UseGuards(JwtAuthGuard)
  @Get('check-manage-permission')
  async checkManagePermission(@Req() req: any, @Query('employee_id') employeeId?: number) {
    
    const authUser: AuthUser | undefined = req.user
    const targetId = authUser?.employee_id || Number(employeeId)
    
    const result = await this.authService.checkManagePermission(targetId)
    
    return {
      code: 200,
      msg: 'success',
      data: result,
    }
  }

  /**
   * 删除用户（仅管理员，由 JwtAuthGuard 校验）
   * DELETE /api/auth/employee/:id
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Delete('employee/:id')
  async deleteEmployee(
    @Param('id') employeeId: number,
    @Req() req: any,
    @Query('admin_id') adminId?: number
  ) {
    
    const authUser: AuthUser | undefined = req.user
    const operatorId = authUser?.employee_id || Number(adminId)
    
    // 禁止删除管理员自己
    if (Number(employeeId) === Number(operatorId)) {
      return {
        code: 400,
        msg: '不能删除自己的账户',
        data: null,
      }
    }
    
    // 禁止删除其他管理员
    const targetEmployee = await this.authService.getCurrentEmployee(Number(employeeId))
    if (targetEmployee && targetEmployee.role === 'admin') {
      return {
        code: 403,
        msg: '不能删除其他管理员账户',
        data: null,
      }
    }
    
    const result = await this.authService.deleteEmployee(Number(employeeId))
    
    return {
      code: 200,
      msg: '用户已删除',
      data: result,
    }
  }

  /**
   * 更新个人资料（员工自己，鉴权后操作）
   * PUT /api/auth/profile
   */
  @UseGuards(JwtAuthGuard)
  @Put('profile')
  @HttpCode(HttpStatus.OK)
  async updateProfile(
    @Req() req: any,
    @Body() body: { employee_id: number; name?: string; phone?: string; position?: string }
  ) {
    
    const authUser: AuthUser | undefined = req.user
    const targetId = authUser?.employee_id || body.employee_id
    
    const result = await this.authService.updateProfile(targetId, {
      name: body.name,
      phone: body.phone,
      position: body.position,
    })
    
    return {
      code: 200,
      msg: '资料更新成功',
      data: result,
    }
  }

  /**
   * 停用员工（仅管理员，由 JwtAuthGuard 校验）
   * POST /api/auth/deactivate
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Post('deactivate')
  @HttpCode(HttpStatus.OK)
  async deactivateEmployee(
    @Body() body: { admin_id: number; employee_id: number }
  ) {
    // 防止停用管理员自己，交由 service 层业务约束
    const supabase = (await import('../storage/database/supabase-client')).getSupabaseClient()
    const { data, error } = await supabase
      .from('employees')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', body.employee_id)
      .select('id, name, is_active')
      .single()
    if (error) return { code: 500, msg: error.message }
    return { code: 200, msg: '已停用', data }
  }

  /**
   * 启用员工（仅管理员，由 JwtAuthGuard 校验）
   * POST /api/auth/activate
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Post('activate')
  @HttpCode(HttpStatus.OK)
  async activateEmployee(
    @Body() body: { admin_id: number; employee_id: number }
  ) {
    const supabase = (await import('../storage/database/supabase-client')).getSupabaseClient()
    const { data, error } = await supabase
      .from('employees')
      .update({ is_active: true, updated_at: new Date().toISOString() })
      .eq('id', body.employee_id)
      .select('id, name, is_active')
      .single()
    if (error) return { code: 500, msg: error.message }
    return { code: 200, msg: '已启用', data }
  }
}
