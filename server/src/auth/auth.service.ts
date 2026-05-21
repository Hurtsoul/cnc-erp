import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common'
import { getSupabaseClient } from '../storage/database/supabase-client'

@Injectable()
export class AuthService {
  /**
   * 员工登录验证
   */
  async login(employeeNo: string, password: string) {
    const supabase = getSupabaseClient()
    
    const { data: employee, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, position, phone, is_active, role')
      .eq('employee_no', employeeNo)
      .eq('password', password)
      .eq('is_active', true)
      .single()

    if (error || !employee) {
      throw new UnauthorizedException('工号或密码错误，或账号已停用')
    }

    return {
      employee,
      token: `emp_${employee.id}_${Date.now()}`, // 简单token，实际项目应使用JWT
    }
  }

  /**
   * 员工注册
   */
  async register(name: string, employeeNo: string, password: string, phone?: string, position?: string) {
    const supabase = getSupabaseClient()
    
    // 检查工号是否已存在
    const { data: existingEmployee, error: checkError } = await supabase
      .from('employees')
      .select('id')
      .eq('employee_no', employeeNo)
      .single()

    if (existingEmployee) {
      throw new BadRequestException('工号已存在，请更换工号')
    }

    // 创建新员工
    const { data: newEmployee, error: createError } = await supabase
      .from('employees')
      .insert({
        name,
        employee_no: employeeNo,
        password,
        phone: phone || null,
        position: position || '操作员',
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

    return {
      employee: newEmployee,
      token: `emp_${newEmployee.id}_${Date.now()}`,
    }
  }

  /**
   * 获取所有员工列表
   */
  async getAllEmployees() {
    const supabase = getSupabaseClient()
    
    const { data: employees, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, position, phone, is_active, role, can_manage, created_at')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('[获取员工列表失败]', error)
      throw new Error('获取员工列表失败')
    }

    return employees
  }

  /**
   * 获取当前登录员工信息
   */
  async getCurrentEmployee(employeeId: number) {
    const supabase = getSupabaseClient()
    
    const { data: employee, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, position, phone, is_active, role')
      .eq('id', employeeId)
      .single()

    if (error || !employee) {
      throw new UnauthorizedException('员工不存在')
    }

    return employee
  }

  /**
   * 修改密码
   */
  async changePassword(employeeId: number, oldPassword: string, newPassword: string) {
    const supabase = getSupabaseClient()
    
    // 验证旧密码
    const { data: employee, error } = await supabase
      .from('employees')
      .select('id')
      .eq('id', employeeId)
      .eq('password', oldPassword)
      .single()

    if (error || !employee) {
      throw new UnauthorizedException('原密码错误')
    }

    // 更新密码
    const { error: updateError } = await supabase
      .from('employees')
      .update({ password: newPassword, updated_at: new Date().toISOString() })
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
}
