import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let http: HttpTestingController;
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
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('restores an admin session and reports authentication from storage', () => {
    service.setSession('access', 'refresh', 'AdMiN');
    expect(service.isAdmin()).toBe(true);
    expect(service.isAuthenticated()).toBe(true);
    expect(service.getRefreshToken()).toBe('refresh');

    service.logout();
    expect(service.isAdmin()).toBe(false);
    expect(service.isAuthenticated()).toBe(false);

  });

  it('initializes the admin signal from an existing role', () => {
    TestBed.resetTestingModule();
    localStorage.setItem(AuthService.ROLE_KEY, 'admin');
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
    expect(TestBed.inject(AuthService).isAdmin()).toBe(true);
  });

  it('registers and stores the session returned by login', () => {
    service.register({ username: 'ana' } as any).subscribe();
    let request = http.expectOne('http://localhost:8080/api/auth/register');
    expect(request.request.method).toBe('POST');
    request.flush({ message: 'Cuenta creada' });

    service.login('ana@test.local', 'secret').subscribe();
    request = http.expectOne('http://localhost:8080/api/auth/login');
    expect(request.request.body).toEqual({ email: 'ana@test.local', password: 'secret' });
    request.flush({ access: 'a1', refresh: 'r1', role: 'USER' });
    expect(localStorage.getItem('crm_access_token')).toBe('a1');
    expect(localStorage.getItem('crm_refresh_token')).toBe('r1');
    expect(localStorage.getItem(AuthService.ROLE_KEY)).toBe('user');
  });

  it('refreshes the session and revokes tokens through the API', () => {
    service.refreshToken('old-refresh').subscribe();
    let request = http.expectOne('http://localhost:8080/api/auth/refresh');
    expect(request.request.body).toEqual({ refresh: 'old-refresh' });
    request.flush({ access: 'a2', refresh: 'r2', role: 'ADMIN' });
    expect(service.isAdmin()).toBe(true);

    service.revokeRefreshToken('r2').subscribe();
    request = http.expectOne('http://localhost:8080/api/auth/logout');
    expect(request.request.body).toEqual({ refresh: 'r2' });
    request.flush(null);
  });

  it('confirms an email and requests verification resend', () => {
    service.verifyEmail('verification-token').subscribe();
    let request = http.expectOne('http://localhost:8080/api/auth/verify-email');
    expect(request.request.body).toEqual({ token: 'verification-token' });
    request.flush({ message: 'Correo confirmado' });

    service.resendVerification('ana@test.local').subscribe();
    request = http.expectOne('http://localhost:8080/api/auth/resend-verification');
    expect(request.request.body).toEqual({ email: 'ana@test.local' });
    request.flush({ message: 'Correo reenviado' });
  });

  it('logs out and redirects to the login screen', () => {
    service.setSession('a', 'r', 'USER');
    service.logoutAndRedirect();
    expect(service.isAuthenticated()).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/iniciar-sesion']);
  });
});
