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
    console.log(`[生成工号] 当前最大工号: ${maxNo}, 下一个工号: ${nextNo}`)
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
      employee_no: employeeNo,
      password, // 返回生成的密码，方便告知员工
      token: `emp_${newEmployee.id}_${Date.now()}`,
    }
  }

  /**
   * 员工注册（手动指定工号密码）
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
   * 获取所有员工列表（管理员可查看密码）
   */
  async getAllEmployees(includePassword = false) {
    const supabase = getSupabaseClient()
    
    const selectFields = includePassword 
      ? 'id, name, employee_no, password, position, phone, is_active, role, can_manage, created_at'
      : 'id, name, employee_no, position, phone, is_active, role, can_manage, created_at'
    
    const { data: employees, error } = await supabase
      .from('employees')
      .select(selectFields)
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

    console.log('[删除员工成功]', { employee_id: employeeId, name: employee.name, employee_no: employee.employee_no })

    return { success: true, message: `员工 ${employee.name} (${employee.employee_no}) 已删除` }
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

    console.log('[更新个人资料成功]', { employee_id: employeeId, updated_fields: Object.keys(updateData) })

    return { success: true, message: '资料更新成功', employee: updatedEmployee }
  }
}
