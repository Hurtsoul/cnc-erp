import * as bcrypt from 'bcryptjs'
import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'
import { JwtService } from './jwt.service'

const BCRYPT_PREFIX = '$2'

function isHash(value: string): boolean {
  return typeof value === 'string' && value.startsWith(BCRYPT_PREFIX)
}

export interface PublicEmployee {
  id: number
  name: string
  employee_no: string
  position: string | null
  phone: string | null
  is_active: boolean
  role: string
  can_manage: boolean | null
  has_password: boolean
  avatar_key?: string | null
}

@Injectable()
export class AuthService {
  constructor(private readonly jwtService: JwtService) {}

  /**
   * 员工登录验证（支持 bcrypt 哈希 + 兼容明文自动升级）
   */
  async login(employeeNo: string, password: string) {
    const supabase = getSupabaseClient()

    const { data: employee, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, position, phone, is_active, role, can_manage, password, avatar_key')
      .eq('employee_no', employeeNo)
      .eq('is_active', true)
      .single()

    if (error || !employee) {
      throw new UnauthorizedException('工号或密码错误，或账号已停用')
    }

    const storedPassword = employee.password || ''
    const valid = isHash(storedPassword)
      ? await bcrypt.compare(password, storedPassword)
      : storedPassword === password

    // 明文密码比对成功 → 无感升级为哈希存储
    if (valid && !isHash(storedPassword)) {
      const hashed = await bcrypt.hash(password, 10)
      await supabase.from('employees').update({ password: hashed, updated_at: new Date().toISOString() }).eq('id', employee.id)
    }

    if (!valid) {
      throw new UnauthorizedException('工号或密码错误，或账号已停用')
    }

    const token = this.jwtService.signAccess({
      employee_id: employee.id,
      employee_no: employee.employee_no,
      role: employee.role || 'employee',
      can_manage: !!employee.can_manage,
    })

    const safeEmployee: PublicEmployee = {
      id: employee.id,
      name: employee.name,
      employee_no: employee.employee_no,
      position: employee.position,
      phone: employee.phone,
      is_active: employee.is_active,
      role: employee.role || 'employee',
      can_manage: employee.can_manage,
      has_password: true,
      avatar_key: employee.avatar_key || null,
    }

    return {
      employee: safeEmployee,
      token,
    }
  }

  /**
   * 生成下一个工号（从010开始递增）
   */
  async generateNextEmployeeNo(): Promise<string> {
    const supabase = getSupabaseClient()
    
    // 查询所有纯数字工号的员工
    const { data: employees, error } = await supabase
      .from('employees')
      .select('employee_no')
    
    if (error) {
      console.error('[查询工号失败]', error)
      return '010'
    }
    
    // 过滤出纯数字工号并找到最大值
    const numericEmployeeNos = (employees || [])
      .map(e => e.employee_no)
      .filter(no => /^\d+$/.test(no)) // 只保留纯数字
      .map(no => parseInt(no, 10))
    
    if (numericEmployeeNos.length === 0) {
      // 没有纯数字工号，从010开始
      return '010'
    }
    
    const maxNo = Math.max(...numericEmployeeNos)
    // 格式化为3位数字（前面补0）
    const nextNo = (maxNo + 1).toString().padStart(3, '0')
    return nextNo
  }

  /**
   * 生成6位数字密码（固定为123456）
   */
  generatePassword(): string {
    return '123456'
  }

  /**
   * 员工注册（自动生成工号和密码）
   */
  async registerAuto(name: string, phone?: string, position?: string) {
    const supabase = getSupabaseClient()
    
    // 自动生成工号
    const employeeNo = await this.generateNextEmployeeNo()
    
    // 自动生成6位数字密码
    const password = this.generatePassword()
    
    // 创建新员工
    const passwordHash = await bcrypt.hash(password, 10)
    const { data: newEmployee, error: createError } = await supabase
      .from('employees')
      .insert({
        name,
        employee_no: employeeNo,
        password: passwordHash,
        phone: phone || null,
        position: position || '操作员',
        team: 'B',
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select('id, name, employee_no, position, phone, is_active, role')
      .single()

    if (createError || !newEmployee) {
      console.error('[注册失败]', createError)
      throw new Error('注册失败，请稍后重试')
    }

    const token = this.jwtService.signAccess({
      employee_id: newEmployee.id,
      employee_no: newEmployee.employee_no,
      role: newEmployee.role || 'employee',
      can_manage: false,
    })

    return {
      employee: newEmployee,
      employee_no: employeeNo,
      password, // 仅注册成功时返回一次明文，便于告知员工初始密码
      token,
    }
  }

  /**
   * 员工注册（手动指定工号密码）
   */
  async register(name: string, employeeNo: string, password: string, phone?: string, position?: string) {
    const supabase = getSupabaseClient()
    
    // 检查工号是否已存在
    const { data: existingEmployee } = await supabase
      .from('employees')
      .select('id')
      .eq('employee_no', employeeNo)
      .single()

    if (existingEmployee) {
      throw new BadRequestException('工号已存在，请更换工号')
    }

    // 创建新员工
    const passwordHash = await bcrypt.hash(password, 10)
    const { data: newEmployee, error: createError } = await supabase
      .from('employees')
      .insert({
        name,
        employee_no: employeeNo,
        password: passwordHash,
        phone: phone || null,
        position: position || '操作员',
        team: 'B',
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select('id, name, employee_no, position, phone, is_active, role')
      .single()

    if (createError || !newEmployee) {
      console.error('[注册失败]', createError)
      throw new Error('注册失败，请稍后重试')
    }

    const token = this.jwtService.signAccess({
      employee_id: newEmployee.id,
      employee_no: newEmployee.employee_no,
      role: newEmployee.role || 'employee',
      can_manage: false,
    })

    return {
      employee: newEmployee,
      token,
    }
  }

  /**
   * 获取所有员工列表（安全脱敏，不返回明文密码）
   */
  async getAllEmployees() {
    const supabase = getSupabaseClient()
    
    const { data: employees, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, password, position, phone, is_active, role, can_manage, avatar_key, created_at')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('[获取员工列表失败]', error)
      throw new Error('获取员工列表失败')
    }

    // 安全脱敏：不返回明文密码，仅返回是否已设置密码
    return (employees || []).map((e: any) => ({
      id: e.id,
      name: e.name,
      employee_no: e.employee_no,
      position: e.position,
      phone: e.phone,
      is_active: e.is_active,
      role: e.role || 'employee',
      can_manage: e.can_manage,
      avatar_key: e.avatar_key || null,
      created_at: e.created_at,
      password: undefined,
      has_password: !!e.password && isHash(e.password),
    }))
  }

  /**
   * 获取当前登录员工信息（鉴权后由 token 定位，不再依赖明文）
   */
  async getCurrentEmployee(employeeId: number) {
    const supabase = getSupabaseClient()
    
    const { data: employee, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, position, phone, is_active, role, can_manage, avatar_key')
      .eq('id', employeeId)
      .single()

    if (error || !employee) {
      throw new UnauthorizedException('员工不存在')
    }

    return employee
  }

  /**
   * 修改密码（支持旧密码为哈希或明文，改后统一存哈希）
   */
  async changePassword(employeeId: number, oldPassword: string, newPassword: string) {
    const supabase = getSupabaseClient()
    
    // 获取存储的（可能为哈希的）密码用于安全比对
    const { data: employee, error } = await supabase
      .from('employees')
      .select('id, password')
      .eq('id', employeeId)
      .single()

    if (error || !employee) {
      throw new UnauthorizedException('员工不存在')
    }

    const storedPassword = employee.password || ''
    const valid = isHash(storedPassword)
      ? await bcrypt.compare(oldPassword, storedPassword)
      : storedPassword === oldPassword

    if (!valid) {
      throw new UnauthorizedException('原密码错误')
    }

    // 更新密码（存储哈希）
    const passwordHash = await bcrypt.hash(newPassword, 10)
    const { error: updateError } = await supabase
      .from('employees')
      .update({ password: passwordHash, updated_at: new Date().toISOString() })
      .eq('id', employeeId)

    if (updateError) {
      throw new Error('密码修改失败')
    }

    return { success: true, message: '密码修改成功' }
  }

  /**
   * 更新员工角色
   */
  async updateEmployeeRole(employeeId: number, role: string) {
    const supabase = getSupabaseClient()
    
    const { data, error } = await supabase
      .from('employees')
      .update({ role, updated_at: new Date().toISOString() })
      .eq('id', employeeId)
      .select('id, name, employee_no, role')
      .single()

    if (error) {
      throw new Error('角色更新失败')
    }

    return data
  }

  /**
   * 批量更新员工角色 / 启用状态 / 管理权限（仅管理员）
   */
  async batchUpdateEmployees(ids: number[], patch: Record<string, unknown>) {
    const supabase = getSupabaseClient()
    if (!ids || !ids.length) {
      throw new BadRequestException('请选择要修改的员工')
    }

    const allowed = ['role', 'is_active', 'can_manage', 'position', 'department', 'name', 'phone']
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    Object.keys(patch || {}).forEach((key) => {
      if (allowed.includes(key) && patch[key] !== undefined) payload[key] = patch[key]
    })
    if (Object.keys(payload).length <= 1) {
      throw new BadRequestException('没有可批量修改的字段')
    }

    const { data, error } = await supabase
      .from('employees')
      .update(payload)
      .in('id', ids)
      .select('id, name, employee_no, role, is_active, can_manage, position')

    if (error) {
      throw new Error(`批量更新失败：${error.message}`)
    }

    return { count: (data || []).length, items: data || [] }
  }

  /**
   * 检查用户是否为管理员
   */
  async checkAdmin(employeeId: number) {
    const supabase = getSupabaseClient()
    
    const { data, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, role, can_manage')
      .eq('id', employeeId)
      .single()

    if (error) {
      return { isAdmin: false, role: 'employee', canManage: false, can_manage: false }
    }

    return {
      isAdmin: data?.role === 'admin',
      role: data?.role || 'employee',
      canManage: data?.can_manage || false,
      can_manage: data?.can_manage || false
    }
  }

  /**
   * 检查用户是否有管理权限（管理员或被授权的人员）
   */
  async checkManagePermission(employeeId: number) {
    const supabase = getSupabaseClient()
    
    const { data, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, role, can_manage')
      .eq('id', employeeId)
      .single()

    if (error || !data) {
      return { 
        canManage: false, 
        hasPermission: false,
        reason: '用户不存在',
        role: 'employee',
        can_manage: false
      }
    }

    // 管理员或有管理权限的人员
    const hasPermission = data.role === 'admin' || data.can_manage === true

    return {
      canManage: hasPermission,
      hasPermission,
      reason: hasPermission ? null : '您没有管理权限，请联系管理员',
      role: data.role || 'employee',
      can_manage: data.can_manage || false,
      employee: data
    }
  }

  /**
   * 检查用户是否有管理权限（管理员或被授权的人员）
   */
  async checkManagerPermission(employeeId: number) {
    return this.checkManagePermission(employeeId)
  }

  /**
   * 授权/取消授权管理权限
   */
  async setManagePermission(employeeId: number, canManage: boolean) {
    const supabase = getSupabaseClient()
    
    const { data, error } = await supabase
      .from('employees')
      .update({ can_manage: canManage })
      .eq('id', employeeId)
      .select()
      .single()

    if (error) {
      throw new Error('权限更新失败')
    }

    return data
  }

  /**
   * 删除员工（仅管理员可操作）
   * 注意：不能删除管理员账号
   */
  async deleteEmployee(employeeId: number) {
    const supabase = getSupabaseClient()
    
    // 先检查员工是否存在及其角色
    const { data: employee, error: checkError } = await supabase
      .from('employees')
      .select('id, name, employee_no, role')
      .eq('id', employeeId)
      .single()

    if (checkError || !employee) {
      throw new BadRequestException('员工不存在')
    }

    // 不能删除管理员
    if (employee.role === 'admin') {
      throw new BadRequestException('不能删除管理员账号')
    }

    // 先删除员工的相关记录
    // 1. 删除打卡记录
    await supabase
      .from('attendance_records')
      .delete()
      .eq('employee_id', employeeId)
    
    // 2. 删除机台操作记录
    await supabase
      .from('employee_machines')
      .delete()
      .eq('employee_id', employeeId)
    
    // 3. 删除排程记录
    await supabase
      .from('schedules')
      .delete()
      .eq('employee_id', employeeId)

    // 最后删除员工
    const { error: deleteError } = await supabase
      .from('employees')
      .delete()
      .eq('id', employeeId)

    if (deleteError) {
      console.error('[删除员工失败]', deleteError)
      throw new Error('删除员工失败')
    }


    return { success: true, message: `员工 ${employee.name} (${employee.employee_no}) 已删除` }
  }

  /**
   * 批量新增员工：工号重复自动跳过，默认初始密码 123456
   */
  async bulkCreateEmployees(rows: Array<{ name?: string; employee_no?: string; password?: string; phone?: string; position?: string; role?: string }>) {
    const created: any[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || {}
      const name = (row.name || '').trim()
      const employeeNo = (row.employee_no || '').trim()
      if (!name || !employeeNo) {
        failed.push({ index: index + 1, reason: '姓名与工号均不能为空' })
        continue
      }
      try {
        const employee = await this.register(
          name,
          employeeNo,
          (row.password || '').trim() || '123456',
          (row.phone || '').trim() || undefined,
          (row.position || '').trim() || undefined,
        )
        const role = (row.role || '').trim()
        const employeeId = (employee as any)?.employee?.id
        if (role && ['admin', 'employee'].includes(role) && employeeId) {
          const supabase = getSupabaseClient()
          await supabase.from('employees').update({ role }).eq('id', Number(employeeId))
        }
        created.push(employee)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '创建失败' })
      }
    }
    return { created: created.length, failed, items: created }
  }

  /**
   * 批量删除员工：自动跳过管理员与自己
   */
  async bulkDeleteEmployees(ids: number[], operatorId?: number) {
    const deleted: number[] = []
    const failed: Array<{ index: number; reason: string }> = []
    for (let index = 0; index < ids.length; index += 1) {
      const employeeId = Number(ids[index])
      if (!Number.isFinite(employeeId) || employeeId <= 0) {
        failed.push({ index: index + 1, reason: 'ID 无效' })
        continue
      }
      if (operatorId && employeeId === Number(operatorId)) {
        failed.push({ index: index + 1, reason: '不能删除自己的账户' })
        continue
      }
      try {
        const target = await this.getCurrentEmployee(employeeId)
        if (target && target.role === 'admin') {
          failed.push({ index: index + 1, reason: `${target.name} 是管理员，不能删除` })
          continue
        }
        await this.deleteEmployee(employeeId)
        deleted.push(employeeId)
      } catch (error: any) {
        failed.push({ index: index + 1, reason: error?.message || '删除失败' })
      }
    }
    return { deleted: deleted.length, failed }
  }

  /**
   * 更新个人资料（员工自己）
   */
  async updateProfile(
    employeeId: number,
    data: { name?: string; phone?: string; position?: string }
  ) {
    const supabase = getSupabaseClient()
    
    // 先获取当前员工信息
    const { data: currentEmployee, error: fetchError } = await supabase
      .from('employees')
      .select('*')
      .eq('id', employeeId)
      .single()

    if (fetchError || !currentEmployee) {
      throw new Error('员工不存在')
    }

    // 构建更新对象（只更新非空字段）
    const updateData: Record<string, any> = {}
    if (data.name !== undefined && data.name.trim()) {
      updateData.name = data.name.trim()
    }
    if (data.phone !== undefined) {
      updateData.phone = data.phone
    }
    if (data.position !== undefined) {
      updateData.position = data.position
    }

    if (Object.keys(updateData).length === 0) {
      return { success: true, message: '没有需要更新的字段', employee: currentEmployee }
    }

    const { data: updatedEmployee, error: updateError } = await supabase
      .from('employees')
      .update(updateData)
      .eq('id', employeeId)
      .select()
      .single()

    if (updateError) {
      console.error('[更新个人资料失败]', updateError)
      throw new Error('更新失败: ' + updateError.message)
    }


    return { success: true, message: '资料更新成功', employee: updatedEmployee }
  }

  /**
   * 更新员工头像 key（头像文件由上传接口存入对象存储后回传 key）
   */
  async updateEmployeeAvatar(employeeId: number, avatarKey: string | null) {
    const supabase = getSupabaseClient()

    const { data, error } = await supabase
      .from('employees')
      .update({ avatar_key: avatarKey, updated_at: new Date().toISOString() })
      .eq('id', employeeId)
      .select('id, name, employee_no, avatar_key')
      .single()

    if (error) {
      // PGRST116：更新 0 行（目标员工不存在），返回明确错误而非 500
      if ((error as any)?.code === 'PGRST116') {
        throw new Error('EMPLOYEE_NOT_FOUND')
      }
      console.error('[更新头像失败]', error)
      throw new Error('头像更新失败')
    }

    return data
  }

  /**
   * 读取应用设置项（如公司 logo key）
   */
  async getAppSetting(key: string) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('app_settings')
      .select('setting_value')
      .eq('setting_key', key)
      .maybeSingle()

    if (error) {
      console.error('[读取应用设置失败]', error)
      return null
    }
    return data?.setting_value ?? null
  }

  /**
   * 写入应用设置项（如公司 logo key）
   */
  async setAppSetting(key: string, value: string | null) {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase
      .from('app_settings')
      .upsert(
        { setting_key: key, setting_value: value, updated_at: new Date().toISOString() },
        { onConflict: 'setting_key' }
      )
      .select()
      .single()

    if (error) {
      console.error('[写入应用设置失败]', error)
      throw new Error('设置保存失败')
    }
    return data
  }
}
