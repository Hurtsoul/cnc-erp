import { Controller, Post, Get, Body, Query, HttpCode, HttpStatus } from '@nestjs/common'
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
}
