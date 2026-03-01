import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request } from 'express';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest<Request>();
    const { method, url, ip } = request;
    const requestId = (request.headers['x-request-id'] as string) || uuidv4();
    const userId = (request.user as any)?.sub || 'anonymous';
    const workspaceId = (request.user as any)?.wsId || '-';
    const start = Date.now();

    // Attach requestId for downstream use
    request.headers['x-request-id'] = requestId;

    return next.handle().pipe(
      tap({
        next: () => {
          const response = context.switchToHttp().getResponse();
          const duration = Date.now() - start;
          this.logger.log(
            `${method} ${url} → ${response.statusCode} | ${duration}ms | user:${userId} ws:${workspaceId} rid:${requestId}`,
          );
        },
        error: (error) => {
          const duration = Date.now() - start;
          this.logger.warn(
            `${method} ${url} → ERROR | ${duration}ms | user:${userId} ws:${workspaceId} rid:${requestId} | ${error.message}`,
          );
        },
      }),
    );
  }
}
