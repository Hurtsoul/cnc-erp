import { Injectable, UnauthorizedException } from '@nestjs/common'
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
      .select('id, name, employee_no, position, phone, is_active')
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
   * 获取当前登录员工信息
   */
  async getCurrentEmployee(employeeId: number) {
    const supabase = getSupabaseClient()
    
    const { data: employee, error } = await supabase
      .from('employees')
      .select('id, name, employee_no, position, phone, is_active')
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
}
