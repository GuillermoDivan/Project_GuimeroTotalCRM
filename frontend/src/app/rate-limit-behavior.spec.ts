import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { RateLimitService, retryAfterDeadline } from './services/rate-limit.service';
import { ToastService } from './shared/toast/toast.service';
import { rateLimitInterceptor } from './interceptors/rate-limit.interceptor';
import { authInterceptor } from './interceptors/auth.interceptor';
import { AuthService } from './services/auth/auth.service';
import { UserNavbar } from './pages/user-dashboard/user-navbar/user-navbar';

describe('429 shared handling and in-memory operation cooldown', () => {
  const api = 'http://localhost:8080/api';
  const router = { navigate: vi.fn() };
  let http: HttpTestingController;
  let client: HttpClient;
  let limits: RateLimitService;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T12:00:00Z'));
    localStorage.clear();
    router.navigate.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([rateLimitInterceptor, authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    limits = TestBed.inject(RateLimitService);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
    localStorage.clear();
  });
  const subscribeError = (url: string, method = 'POST') =>
    client.request(method, url, { body: {} }).subscribe({ error: () => undefined });
  const reject = (url: string, retry: string | undefined = '3') =>
    http.expectOne(url).flush(
      { code: 'RATE_LIMIT_EXCEEDED' },
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: retry ? { 'Retry-After': retry } : {},
      }
    );

  it('parses seconds, HTTP date, missing/invalid/past and huge values safely', () => {
    const now = Date.now();
    expect(retryAfterDeadline('3', now)).toBe(now + 3000);
    expect(retryAfterDeadline('0', now)).toBe(now);
    expect(retryAfterDeadline(new Date(now + 3000).toUTCString(), now)).toBe(now + 3000);
    expect(retryAfterDeadline(new Date(now - 3000).toUTCString(), now)).toBe(now);
    expect(retryAfterDeadline('Sunday, 06-Nov-94 08:49:37 GMT', now)).toBe(now);
    expect(retryAfterDeadline('Sun Nov  6 08:49:37 1994', now)).toBe(now);
    for (const header of [
      null,
      '',
      '-1',
      '1.5',
      'NaN',
      'Infinity',
      '2026',
      'Sat, 31 Feb 2026 12:00:00 GMT',
    ]) {
      // Numeric 2026 is legitimate delta-seconds, not a date.
      if (header === '2026') expect(retryAfterDeadline(header, now)).toBe(now + 2026000);
      else expect(retryAfterDeadline(header, now)).toBeNull();
    }
    expect(retryAfterDeadline('99999999999999999', now)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([
    'auth/login',
    'auth/register',
    'auth/verify-email',
    'auth/resend-verification',
    'contact-message',
    'users',
    'clients',
  ])('notifies %s without refresh/retry and only allows a manual resend after expiry', (path) => {
    const url = `${api}/${path}`;
    TestBed.inject(AuthService).setSession('access', 'refresh', 'USER');
    const notice = vi.spyOn(TestBed.inject(ToastService), 'info');
    subscribeError(url);
    reject(url);
    expect(notice).toHaveBeenCalledOnce();
    subscribeError(url);
    http.expectNone(url);
    expect(TestBed.inject(ToastService).message()).toContain('Esperá');
    subscribeError(`${api}/auth/logout`);
    http.expectOne(`${api}/auth/logout`).flush(null);
    vi.advanceTimersByTime(3000);
    http.expectNone(url);
    subscribeError(url);
    http.expectOne(url).flush({});
    http.expectNone(`${api}/auth/refresh`);
    expect(localStorage.getItem('crm_access_token')).toBe('access');
  });

  it('does not shorten deadlines or extend them on a blocked manual attempt', () => {
    const url = `${api}/auth/login`;
    limits.notify(
      'POST',
      url,
      new HttpErrorResponse({ status: 429, headers: new HttpHeaders({ 'Retry-After': '5' }) })
    );
    vi.advanceTimersByTime(100);
    limits.blocked('POST', url);
    limits.notify(
      'POST',
      url,
      new HttpErrorResponse({ status: 429, headers: new HttpHeaders({ 'Retry-After': '1' }) })
    );
    vi.advanceTimersByTime(4900);
    expect(limits.remaining('POST', url)).toBe(0);
  });

  it('401 → refresh429 preserves session and avoids original resend or another refresh during cooldown', () => {
    TestBed.inject(AuthService).setSession('old', 'refresh', 'ADMIN');
    const notice = vi.spyOn(TestBed.inject(ToastService), 'info');
    subscribeError(`${api}/clients`, 'GET');
    http.expectOne(`${api}/clients`).flush({}, { status: 401, statusText: 'Unauthorized' });
    reject(`${api}/auth/refresh`);
    expect(notice).toHaveBeenCalledOnce();
    expect(localStorage.getItem('crm_access_token')).toBe('old');
    expect(router.navigate).not.toHaveBeenCalled();
    http.expectNone(`${api}/clients`);
    subscribeError(`${api}/tasks`, 'GET');
    http.expectOne(`${api}/tasks`).flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectNone(`${api}/auth/refresh`);
    expect(localStorage.getItem('crm_refresh_token')).toBe('refresh');
  });

  it('401 → refresh200 → original429 keeps the new session, while refresh401 logs out', () => {
    TestBed.inject(AuthService).setSession('old', 'refresh', 'USER');
    subscribeError(`${api}/clients`, 'GET');
    http.expectOne(`${api}/clients`).flush({}, { status: 401, statusText: 'Unauthorized' });
    http
      .expectOne(`${api}/auth/refresh`)
      .flush({ access: 'new', refresh: 'new-refresh', role: 'USER' });
    reject(`${api}/clients`);
    expect(localStorage.getItem('crm_access_token')).toBe('new');
    expect(router.navigate).not.toHaveBeenCalled();
    subscribeError(`${api}/clients/id`, 'GET');
    http.expectOne(`${api}/clients/id`).flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne(`${api}/auth/refresh`).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(localStorage.getItem('crm_access_token')).toBeNull();
    expect(router.navigate).toHaveBeenCalledOnce();
  });

  it('logout429 does not clear session or navigate', () => {
    TestBed.inject(AuthService).setSession('access', 'refresh', 'USER');
    const navbar = TestBed.runInInjectionContext(() => new UserNavbar());
    navbar.logout();
    reject(`${api}/auth/logout`);
    expect(localStorage.getItem('crm_access_token')).toBe('access');
    expect(router.navigate).not.toHaveBeenCalled();
    navbar.logout();
    http.expectNone(`${api}/auth/logout`);
  });

  it('does not handle third-party URLs and uses bounded keys without IDs, queries or secrets', () => {
    expect(limits.operation('GET', 'https://example.test/api/clients')).toBeNull();
    expect(limits.operation('GET', `${api}/clients/id?token=secret`)).toBe('clients/read');
    expect(limits.operation('GET', `${api}/clients/other`)).toBe('clients/read');
    expect(limits.operation('GET', `${api}/clients/search/?query=secret`)).toBe('clients/search');
    limits.notify('POST', `${api}/contact-message`, new HttpErrorResponse({ status: 429 }));
    expect(TestBed.inject(ToastService).message()).not.toContain('NaN');
    expect(limits.remainingOperation('contact')).toBe(0);
  });

  it('does not block a different resource or action when one protected operation is waiting', () => {
    subscribeError(`${api}/clients`, 'GET');
    reject(`${api}/clients`);
    expect(limits.remaining('GET', `${api}/clients/search?query=other`)).toBe(3);
    subscribeError(`${api}/companies`, 'GET');
    http.expectOne(`${api}/companies`).flush({});
    subscribeError(`${api}/clients`, 'POST');
    http.expectOne(`${api}/clients`).flush({});
    subscribeError(`${api}/clients/123`, 'GET');
    http.expectOne(`${api}/clients/123`).flush({});
  });
});
