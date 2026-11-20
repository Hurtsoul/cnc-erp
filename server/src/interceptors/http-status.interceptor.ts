import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class HttpStatusInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    // 如果是 POST 请求且状态码为 201，改为 200
    if (request.method === 'POST' && response.statusCode === 201) {
      response.status(200);
    }

    // 业务接口一律禁止浏览器/代理缓存，保证多端数据即时可见
    if (!response.getHeader('Cache-Control')) {
      response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      response.setHeader('Pragma', 'no-cache');
    }

    return next.handle();
  }
}
