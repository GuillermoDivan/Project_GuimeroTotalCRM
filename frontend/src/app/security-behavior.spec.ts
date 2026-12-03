import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { authGuard } from './guards/auth.guard';
import { adminGuard } from './guards/admin.guard';
import { authInterceptor } from './interceptors/auth.interceptor';
import { AuthService } from './services/auth/auth.service';

describe('route guards', () => {
  const router = { parseUrl: vi.fn((url: string) => url) };

  beforeEach(() => {
    localStorage.clear();
    router.parseUrl.mockClear();
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
  });

  it('allows authenticated users and redirects anonymous users', () => {
    expect(TestBed.runInInjectionContext(() => authGuard())).toBe('/iniciar-sesion');
    localStorage.setItem('crm_access_token', 'token');
    expect(TestBed.runInInjectionContext(() => authGuard())).toBe(true);
  });

  it('allows only admins into administrative routes', () => {
    expect(TestBed.runInInjectionContext(() => adminGuard())).toBe('/dashboard/clientes');
    TestBed.inject(AuthService).setSession('access', 'refresh', 'ADMIN');
    expect(TestBed.runInInjectionContext(() => adminGuard())).toBe(true);
  });
});

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  const router = { navigate: vi.fn() };

  beforeEach(() => {
    localStorage.clear();
    router.navigate.mockReset();
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('does not add authentication to public POST requests or requests without a token', () => {
    const next = vi.fn((request: HttpRequest<unknown>) =>
      of(new HttpResponse({ body: request.url }))
    );
    const publicRequest = new HttpRequest('POST', 'http://localhost:8080/api/contact-message', {});
    TestBed.runInInjectionContext(() => authInterceptor(publicRequest, next)).subscribe();
    expect(next).toHaveBeenCalledWith(publicRequest);

    const privateRequest = new HttpRequest('GET', 'http://localhost:8080/api/clients');
    TestBed.runInInjectionContext(() => authInterceptor(privateRequest, next)).subscribe();
    expect(next).toHaveBeenLastCalledWith(privateRequest);
  });

  it('adds the bearer token and refreshes once after a 401', () => {
    localStorage.setItem('crm_access_token', 'old-access');
    localStorage.setItem('crm_refresh_token', 'refresh');
    const firstRequest = new HttpRequest('GET', 'http://localhost:8080/api/clients');
    const calls: HttpRequest<unknown>[] = [];
    const next = vi.fn((request: HttpRequest<unknown>) => {
      calls.push(request);
      return calls.length === 1
        ? throwError(() => new HttpErrorResponse({ status: 401, url: request.url }))
        : of(new HttpResponse({ status: 200, body: [] }));
    });

    TestBed.runInInjectionContext(() => authInterceptor(firstRequest, next)).subscribe();
    expect(calls[0].headers.get('Authorization')).toBe('Bearer old-access');
    const refresh = http.expectOne('http://localhost:8080/api/auth/refresh');
    refresh.flush({ access: 'new-access', refresh: 'new-refresh', role: 'USER' });
    expect(calls[1].headers.get('Authorization')).toBe('Bearer new-access');
    expect(calls[1].url).toBe(firstRequest.url);
  });

  it('redirects when a 401 has no refresh token or when refresh fails', () => {
    localStorage.setItem('crm_access_token', 'old-access');
    const noRefresh = new HttpRequest('GET', 'http://localhost:8080/api/clients');
    const error = new HttpErrorResponse({ status: 401, url: noRefresh.url });
    const noRefreshNext = vi.fn(() => throwError(() => error));
    auth.logoutAndRedirect = vi.fn();
    TestBed.runInInjectionContext(() => authInterceptor(noRefresh, noRefreshNext)).subscribe({
      error: () => undefined,
    });
    expect(auth.logoutAndRedirect).toHaveBeenCalled();

    localStorage.setItem('crm_refresh_token', 'bad-refresh');
    const failedRefresh = new HttpRequest('GET', 'http://localhost:8080/api/tasks');
    auth.logoutAndRedirect = vi.fn();
    const failedNext = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 401 })));
    TestBed.runInInjectionContext(() => authInterceptor(failedRefresh, failedNext)).subscribe({
      error: () => undefined,
    });
    const refresh = http.expectOne('http://localhost:8080/api/auth/refresh');
    refresh.flush('invalid', { status: 401, statusText: 'Unauthorized' });
    expect(auth.logoutAndRedirect).toHaveBeenCalled();
  });

  it('passes through non-401 errors', () => {
    localStorage.setItem('crm_access_token', 'access');
    const request = new HttpRequest('GET', 'http://localhost:8080/api/tasks');
    const apiError = new HttpErrorResponse({ status: 500, url: request.url });
    const next = vi.fn(() => throwError(() => apiError));
    let received: unknown;
    TestBed.runInInjectionContext(() => authInterceptor(request, next)).subscribe({
      error: (error) => (received = error),
    });
    expect(received).toBe(apiError);
  });
});
