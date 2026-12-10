import Taro from '@tarojs/taro'

export interface SessionUser {
  id: number | null
  employeeNo: string
  name: string
  role: string
  isAdmin: boolean
}

const EMPTY: SessionUser = { id: null, employeeNo: '', name: '', role: 'employee', isAdmin: false }

/** 读取本地登录员工信息（仅用于界面展示，服务端操作人以 JWT 为准） */
export function getSessionUser(): SessionUser {
  try {
    const raw = Taro.getStorageSync('userInfo')
    if (!raw) return EMPTY
    const info = typeof raw === 'string' ? JSON.parse(raw) : raw
    const id = Number(info?.id ?? info?.employee_id ?? 0)
    return {
      id: id > 0 ? id : null,
      employeeNo: info?.employee_no || info?.employeeNo || '',
      name: info?.name || info?.employee_name || (id > 0 ? `员工#${id}` : ''),
      role: info?.role || 'employee',
      isAdmin: info?.role === 'admin' || Number(info?.can_manage) === 1,
    }
  } catch {
    return EMPTY
  }
}

/** 是否有 token（决定接口能否拿到可信操作人） */
export function hasToken(): boolean {
  try {
    return Boolean(Taro.getStorageSync('token'))
  } catch {
    return false
  }
}
