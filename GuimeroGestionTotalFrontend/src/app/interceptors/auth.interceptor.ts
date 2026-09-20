import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth/auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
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

      return authService.refreshToken(refresh).pipe(
        switchMap(response => {
           return next(req.clone({
            setHeaders: { Authorization: `Bearer ${response.access}` },
          }));
        }),
        catchError(refreshError => {
           authService.logoutAndRedirect();
          return throwError(() => refreshError);
        })
      );
    })
  );
};
