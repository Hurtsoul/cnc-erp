import { Controller, Post, Get, Put, Delete, Body, Param, Query, HttpCode, HttpStatus, UseGuards, Req, UseInterceptors, UploadedFile, HttpException } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { memoryStorage } from 'multer'
import { S3Storage } from 'coze-coding-dev-sdk'
import * as fs from 'fs'
import { AuthService } from './auth.service'
import { JwtAuthGuard, RequireAdmin, AuthUser } from './auth.guard'

const AVATAR_URL_EXPIRE = 7 * 24 * 3600

let storageClient: S3Storage | null = null
function getStorage(): S3Storage {
  if (!storageClient) {
    storageClient = new S3Storage({
      endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
      accessKey: '',
      secretKey: '',
      bucketName: process.env.COZE_BUCKET_NAME,
      region: 'cn-beijing',
    })
  }
  return storageClient
}

const ALLOWED_MIME: Record<string, { ext: string; contentType: string }> = {
  'image/jpeg': { ext: 'jpg', contentType: 'image/jpeg' },
  'image/png': { ext: 'png', contentType: 'image/png' },
  'image/webp': { ext: 'webp', contentType: 'image/webp' },
  'image/gif': { ext: 'gif', contentType: 'image/gif' },
}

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
   * 批量更新员工（角色 / 启用状态 / 管理权限，仅管理员）
   * POST /api/auth/batch-update-employees
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  /**
   * 批量新增员工 POST /api/auth/bulk-employees
   */
  @Post('bulk-employees')
  @HttpCode(HttpStatus.OK)
  async bulkCreateEmployees(@Body() body: { rows?: Array<Record<string, string>> }) {
    const data = await this.authService.bulkCreateEmployees(body.rows || [])
    return { code: 200, msg: `新增 ${data.created} 名员工`, data }
  }

  /**
   * 批量删除员工 POST /api/auth/batch-delete-employees
   */
  @Post('batch-delete-employees')
  @HttpCode(HttpStatus.OK)
  async bulkDeleteEmployees(@Body() body: { ids?: number[]; admin_id?: number }, @Req() req: any) {
    const authUser: AuthUser | undefined = req.user
    const operatorId = authUser?.employee_id || Number(body.admin_id) || undefined
    const data = await this.authService.bulkDeleteEmployees(body.ids || [], operatorId)
    return { code: 200, msg: `已删除 ${data.deleted} 名员工`, data }
  }

  @Post('batch-update-employees')
  @HttpCode(HttpStatus.OK)
  async batchUpdateEmployees(
    @Body() body: { admin_id?: number; ids?: number[]; patch?: Record<string, unknown> }
  ) {
    const result = await this.authService.batchUpdateEmployees(body.ids || [], body.patch || {})

    return {
      code: 200,
      msg: '批量更新成功',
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

  /**
   * 上传员工头像（本人或管理员），返回头像 key 与签名 URL
   * POST /api/auth/avatar  multipart: file + employee_id? + target_id?
   */
  @UseGuards(JwtAuthGuard)
  @Post('avatar')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadAvatar(
    @Req() req: any,
    @UploadedFile() file: any,
    @Body() body: { employee_id?: string; target_id?: string }
  ) {
    const authUser: AuthUser | undefined = req.user
    const operatorId = authUser?.employee_id || Number(body.employee_id)
    const targetId = body.target_id ? Number(body.target_id) : operatorId

    if (!file) throw new HttpException('未接收到图片文件', HttpStatus.BAD_REQUEST)

    // 非本人需管理员权限
    if (targetId !== operatorId) {
      const check = await this.authService.checkAdmin(operatorId)
      if (!check.isAdmin) throw new HttpException('无权修改他人头像', HttpStatus.FORBIDDEN)
    }

    const buffer: Buffer = file.path ? await fs.promises.readFile(file.path) : file.buffer
    const meta = ALLOWED_MIME[file.mimetype]
    if (!meta) throw new HttpException('仅支持 JPG/PNG/WEBP/GIF 图片', HttpStatus.BAD_REQUEST)

    const key = await getStorage().uploadFile({
      fileContent: buffer,
      fileName: `avatars/employee_${targetId}_${Date.now()}.${meta.ext}`,
      contentType: meta.contentType,
    })
    const updated = await this.authService.updateEmployeeAvatar(targetId, key).catch((e) => {
      if (e?.message === 'EMPLOYEE_NOT_FOUND') {
        throw new HttpException('目标员工不存在', HttpStatus.BAD_REQUEST)
      }
      throw e
    })
    const url = await getStorage().generatePresignedUrl({ key, expireTime: AVATAR_URL_EXPIRE })

    return { code: 200, msg: '头像上传成功', data: { avatar_key: key, avatar_url: url, employee: updated } }
  }

  /**
   * 上传公司 Logo（仅管理员），作为无头像员工的默认头像
   * POST /api/auth/company-logo  multipart: file + admin_id
   */
  @UseGuards(JwtAuthGuard)
  @RequireAdmin()
  @Post('company-logo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadCompanyLogo(@Req() req: any, @UploadedFile() file: any, @Body() body: { admin_id?: string }) {
    const authUser: AuthUser | undefined = req.user
    const adminId = authUser?.employee_id || Number(body.admin_id)
    const check = await this.authService.checkAdmin(adminId)
    if (!check.isAdmin) throw new HttpException('仅管理员可配置公司 Logo', HttpStatus.FORBIDDEN)

    if (!file) throw new HttpException('未接收到图片文件', HttpStatus.BAD_REQUEST)
    const buffer: Buffer = file.path ? await fs.promises.readFile(file.path) : file.buffer
    const meta = ALLOWED_MIME[file.mimetype]
    if (!meta) throw new HttpException('仅支持 JPG/PNG/WEBP/GIF 图片', HttpStatus.BAD_REQUEST)

    const key = await getStorage().uploadFile({
      fileContent: buffer,
      fileName: `company/logo_${Date.now()}.${meta.ext}`,
      contentType: meta.contentType,
    })
    await this.authService.setAppSetting('company_logo_key', key)
    const url = await getStorage().generatePresignedUrl({ key, expireTime: AVATAR_URL_EXPIRE })

    return { code: 200, msg: '公司 Logo 已更新', data: { logo_key: key, logo_url: url } }
  }

  /**
   * 获取公司 Logo 签名 URL（登录后即可访问，作为默认头像）
   * GET /api/auth/company-logo
   */
  @UseGuards(JwtAuthGuard)
  @Get('company-logo')
  async getCompanyLogo() {
    const key = await this.authService.getAppSetting('company_logo_key')
    if (!key) return { code: 200, msg: 'success', data: { logo_key: null, logo_url: null } }
    const url = await getStorage().generatePresignedUrl({ key, expireTime: AVATAR_URL_EXPIRE })
    return { code: 200, msg: 'success', data: { logo_key: key, logo_url: url } }
  }

  /**
   * 批量解析头像 key 为签名 URL（供员工列表渲染默认头像）
   * POST /api/auth/avatar-urls { keys: string[] }
   */
  @UseGuards(JwtAuthGuard)
  @Post('avatar-urls')
  @HttpCode(HttpStatus.OK)
  async getAvatarUrls(@Body() body: { keys?: string[] }) {
    const keys = Array.from(new Set((body.keys || []).filter(Boolean)))
    const entries = await Promise.all(
      keys.map(async (key) => {
        try {
          const url = await getStorage().generatePresignedUrl({ key, expireTime: AVATAR_URL_EXPIRE })
          return [key, url]
        } catch {
          return [key, null]
        }
      })
    )
    return { code: 200, msg: 'success', data: { url_map: Object.fromEntries(entries) } }
  }
}
