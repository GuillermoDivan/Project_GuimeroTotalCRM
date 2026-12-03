import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth/auth.service';
import { RateLimitService } from '../services/rate-limit.service';
import { environment } from '../../environments/environment.development';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const limits = inject(RateLimitService);
  const api = new URL(environment.apiUrl);
  const target = new URL(req.url, api);
  if (target.origin !== api.origin || !target.pathname.startsWith(api.pathname + '/'))
    return next(req);
  const token = localStorage.getItem('crm_access_token');
  const publicPaths = [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/refresh',
    '/api/auth/logout',
    '/api/auth/verify-email',
    '/api/auth/resend-verification',
    '/api/contact-message',
  ];
  const requestPath = new URL(req.url, 'http://localhost').pathname.replace(/\/+$/, '');
  const isPublicUrl = req.method === 'POST' && publicPaths.includes(requestPath);

  if (isPublicUrl || !token) {
    return next(req);
  }

  const authenticatedRequest = req.clone({
    setHeaders: { Authorization: `Bearer ${token}` },
  });

  return next(authenticatedRequest).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401) {
        return throwError(() => error);
      }

      const refresh = localStorage.getItem('crm_refresh_token');
      if (!refresh) {
        authService.logoutAndRedirect();
        return throwError(() => error);
      }

      const refreshUrl = `${environment.apiUrl}/auth/refresh`;
      const blocked = limits.blocked('POST', refreshUrl);
      if (blocked) return throwError(() => blocked);
      return authService.refreshToken(refresh).pipe(
        catchError((refreshError: HttpErrorResponse) => {
          if (refreshError.status !== 429) authService.logoutAndRedirect();
          else limits.notify('POST', refreshUrl, refreshError);
          return throwError(() => refreshError);
        }),
        switchMap((response) => {
          return next(
            req.clone({
              setHeaders: { Authorization: `Bearer ${response.access}` },
            })
          ).pipe(
            catchError((retryError: HttpErrorResponse) => {
              if (retryError.status === 401) authService.logoutAndRedirect();
              return throwError(() => retryError);
            })
          );
        })
      );
    })
  );
};
