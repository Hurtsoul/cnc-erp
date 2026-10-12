import { Injectable } from '@nestjs/common'
import * as jwt from 'jsonwebtoken'

export interface JwtPayload {
  employee_id: number
  employee_no: string
  role: string
  can_manage: boolean
}

export interface RefreshPayload {
  employee_id: number
  is_refresh: true
}

const SECRET = (process.env.JWT_SECRET || 'cnc-factory-management-jwt-secret').trim()
const ACCESS_TTL = '12h'

@Injectable()
export class JwtService {
  signAccess(payload: JwtPayload): string {
    return jwt.sign({ ...payload, iss: 'cnc-factory' }, SECRET, {
      algorithm: 'HS256',
      expiresIn: ACCESS_TTL,
    })
  }

  verifyAccess(token: string): JwtPayload {
    try {
      const decoded = jwt.verify(token, SECRET, { algorithms: ['HS256'] }) as unknown as JwtPayload
      // 排除 refresh token 被误当 access token 使用
      if ((decoded as unknown as RefreshPayload).is_refresh) {
        throw new Error('invalid token type')
      }
      if (!decoded.employee_id) {
        throw new Error('invalid payload')
      }
      return decoded
    } catch {
      throw new Error('token invalid or expired')
    }
  }
}