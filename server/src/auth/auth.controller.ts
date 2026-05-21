import { Controller, Post, Get, Put, Body, Param, Query, HttpCode, HttpStatus } from '@nestjs/common'
import { AuthService } from './auth.service'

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
    console.log('[AuthController] 登录请求:', { employee_no: body.employee_no })
    
    const result = await this.authService.login(body.employee_no, body.password)
    
    console.log('[AuthController] 登录成功:', { 
      employee_id: result.employee.id,
      employee_name: result.employee.name 
    })
    
    return {
      code: 200,
      msg: '登录成功',
      data: result,
    }
  }

  /**
   * 员工注册
   * POST /api/auth/register
   */
  @Post('register')
  @HttpCode(HttpStatus.OK)
  async register(
    @Body() body: { name: string; employee_no: string; password: string; phone?: string; position?: string }
  ) {
    console.log('[AuthController] 注册请求:', { name: body.name, employee_no: body.employee_no })
    
    if (!body.name?.trim()) {
      return { code: 400, msg: '请输入姓名' }
    }
    if (!body.employee_no?.trim()) {
      return { code: 400, msg: '请输入工号' }
    }
    if (!body.password?.trim()) {
      return { code: 400, msg: '请输入密码' }
    }
    
    const result = await this.authService.register(
      body.name.trim(),
      body.employee_no.trim(),
      body.password,
      body.phone,
      body.position
    )
    
    console.log('[AuthController] 注册成功:', { 
      employee_id: result.employee.id,
      employee_name: result.employee.name 
    })
    
    return {
      code: 200,
      msg: '注册成功',
      data: result,
    }
  }

  /**
   * 获取所有员工列表
   * GET /api/auth/employees
   */
  @Get('employees')
  async getAllEmployees() {
    console.log('[AuthController] 获取员工列表')
    
    const employees = await this.authService.getAllEmployees()
    
    return {
      code: 200,
      msg: 'success',
      data: employees,
    }
  }

  /**
   * 获取当前员工信息
   * GET /api/auth/me?employee_id=1
   */
  @Get('me')
  async getCurrentEmployee(@Query('employee_id') employeeId: number) {
    console.log('[AuthController] 获取员工信息:', { employee_id: employeeId })
    
    const employee = await this.authService.getCurrentEmployee(employeeId)
    
    return {
      code: 200,
      msg: 'success',
      data: employee,
    }
  }

  /**
   * 检查用户是否为管理员
   * GET /api/auth/check-admin?employee_id=1
   */
  @Get('check-admin')
  async checkAdmin(@Query('employee_id') employeeId: number) {
    console.log('[AuthController] 检查管理员权限:', { employee_id: employeeId })
    
    const result = await this.authService.checkAdmin(employeeId)
    
    return {
      code: 200,
      msg: 'success',
      data: result,
    }
  }

  /**
   * 修改密码
   * POST /api/auth/change-password
   */
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Body() body: { employee_id: number; old_password: string; new_password: string }
  ) {
    console.log('[AuthController] 修改密码:', { employee_id: body.employee_id })
    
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
   * 更新员工角色（仅管理员）
   * POST /api/auth/update-role
   */
  @Post('update-role')
  @HttpCode(HttpStatus.OK)
  async updateRole(
    @Body() body: { admin_id: number; employee_id: number; role: string }
  ) {
    console.log('[AuthController] 更新员工角色:', body)
    
    // 验证操作者是否为管理员
    const admin = await this.authService.getCurrentEmployee(body.admin_id)
    if (!admin || admin.role !== 'admin') {
      return {
        code: 403,
        msg: '权限不足，只有管理员才能执行此操作',
        data: null,
      }
    }
    
    const result = await this.authService.updateEmployeeRole(body.employee_id, body.role)
    
    return {
      code: 200,
      msg: '角色更新成功',
      data: result,
    }
  }

  /**
   * 授权管理权限（仅管理员）
   * POST /api/auth/grant-manage-permission
   */
  @Post('grant-manage-permission')
  @HttpCode(HttpStatus.OK)
  async grantManagePermission(
    @Body() body: { admin_id: number; employee_id: number; can_manage: boolean }
  ) {
    console.log('[AuthController] 授权管理权限:', body)
    
    // 验证操作者是否为管理员
    const admin = await this.authService.getCurrentEmployee(body.admin_id)
    if (!admin || admin.role !== 'admin') {
      return {
        code: 403,
        msg: '权限不足，只有管理员才能执行此操作',
        data: null,
      }
    }
    
    const result = await this.authService.setManagePermission(body.employee_id, body.can_manage)
    
    return {
      code: 200,
      msg: body.can_manage ? '已授权管理权限' : '已取消管理权限',
      data: result,
    }
  }

  /**
   * 检查是否有管理权限（管理员或被授权人员）
   * GET /api/auth/check-manage-permission?employee_id=1
   */
  @Get('check-manage-permission')
  async checkManagePermission(@Query('employee_id') employeeId: number) {
    console.log('[AuthController] 检查管理权限:', { employee_id: employeeId })
    
    const result = await this.authService.checkManagePermission(employeeId)
    
    return {
      code: 200,
      msg: 'success',
      data: result,
    }
  }
}
