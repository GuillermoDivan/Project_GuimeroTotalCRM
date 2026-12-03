import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { RateLimitService } from '../services/rate-limit.service';

export const rateLimitInterceptor: HttpInterceptorFn = (request, next) => {
  const limits = inject(RateLimitService);
  const blocked = limits.blocked(request.method, request.url);
  if (blocked) return throwError(() => blocked);
  return next(request).pipe(
    catchError((error: HttpErrorResponse) => {
      limits.notify(request.method, request.url, error);
      return throwError(() => error);
    })
  );
};
