import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { JwtService } from './jwt.service'

export const IS_ADMIN_KEY = 'isAdmin'
export const RequireAdmin = () => SetMetadata(IS_ADMIN_KEY, true)

export interface AuthUser {
  employee_id: number
  employee_no: string
  role: string
  can_manage: boolean
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = this.getRequest(context)
    const requireAdmin = this.reflector.getAllAndOverride<boolean>(IS_ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ])

    const token = this.extractToken(request)

    // 管理接口：必须携带有效 token 且具备 admin 角色
    if (requireAdmin) {
      if (!token) {
        throw new UnauthorizedException('未登录或登录已过期')
      }
      let payload: AuthUser
      try {
        payload = this.jwtService.verifyAccess(token)
      } catch {
        throw new UnauthorizedException('未登录或登录已过期')
      }
      request.user = payload
      if (!(payload.role === 'admin')) {
        throw new ForbiddenException('权限不足，只有管理员才能执行此操作')
      }
      return true
    }

    // 普通鉴权接口：有 token 则校验并注入身份，缺失时兼容放行（保持现有端登录不失效）
    if (token) {
      try {
        const payload = this.jwtService.verifyAccess(token)
        request.user = payload
      } catch {
        // token 无效当作未登录处理
      }
    }

    return true
  }

  private extractToken(request: any): string | null {
    const authorization = request.headers?.authorization
    if (!authorization) return null
    const parts = authorization.split(' ')
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      return parts[1]
    }
    // 兼容直接传 token
    if (parts.length === 1 && parts[0]) return parts[0]
    return null
  }

  private getRequest(context: ExecutionContext): any {
    const type = context.getType()
    if (type === 'http') {
      return context.switchToHttp().getRequest()
    }
    // WebSocket / 其他平台：尝试从 args 获取 request
    const args = context.getArgs()
    return args[0]?.request || args[0]
  }
}