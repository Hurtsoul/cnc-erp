import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

/**
 * 全局请求日志中间件
 * 记录每个请求的方法、路径、状态码与耗时，用于生产可观测性排查。
 * 日志格式统一、易检索，不包含请求体/响应体（避免敏感信息泄漏与日志过大）。
 */
@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const start = Date.now();
    const { method, originalUrl } = req;

    res.on('finish', () => {
      const duration = Date.now() - start;
      const { statusCode } = res;
      // 只记录 API 请求，忽略静态资源与心跳
      if (originalUrl.startsWith('/api/')) {
        console.log(`[req] ${method} ${originalUrl} ${statusCode} ${duration}ms`);
      }
    });

    next();
  }
}