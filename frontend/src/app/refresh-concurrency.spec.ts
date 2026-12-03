import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { authInterceptor } from './interceptors/auth.interceptor';
import { AuthService } from './services/auth/auth.service';
import { authGuard } from './guards/auth.guard';
import { adminGuard } from './guards/admin.guard';
import { HasRoleDirective } from './shared/directives/has-role.directive';
import { UserNavbar } from './pages/user-dashboard/user-navbar/user-navbar';

@Component({
  imports: [UserNavbar, HasRoleDirective],
  template: '<app-user-navbar/><span *appHasRole="\'admin\'" class="privileged">Acción</span>',
})
class ConcurrentSessionHost {}

describe('CRM-056 concurrent refresh with real Angular auth and controlled HTTP only', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [ConcurrentSessionHost],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorage.clear();
  });
  for (const successfulResponseFirst of [true, false]) {
    it(`keeps a rejected session closed when refresh success arrives ${successfulResponseFirst ? 'before' : 'after'} rejection`, () => {
      const auth = TestBed.inject(AuthService),
        client = TestBed.inject(HttpClient),
        http = TestBed.inject(HttpTestingController);
      // No real backend: one-use rotation is represented by one 200 and one 401 for the same refresh.
      auth.setSession('initial-access', 'single-use-refresh', 'ADMIN');
      const fixture = TestBed.createComponent(ConcurrentSessionHost);
      fixture.detectChanges();
      const privilegedCount = () => fixture.nativeElement.querySelectorAll('.privileged').length;
      const adminLinks = () =>
        [...fixture.nativeElement.querySelectorAll('.topbar-link')].filter((node: any) =>
          /Usuarios|Contactos/.test(node.textContent)
        ).length;
      expect(privilegedCount()).toBe(1);
      expect(adminLinks()).toBe(2);
      const statuses: number[] = [];
      const reject = (error: { status: number }) => statuses.push(error.status);
      client
        .get('http://localhost:8080/api/clients')
        .subscribe({ next: () => statuses.push(200), error: reject });
      client
        .get('http://localhost:8080/api/tasks')
        .subscribe({ next: () => statuses.push(200), error: reject });
      const first = http.expectOne('http://localhost:8080/api/clients'),
        second = http.expectOne('http://localhost:8080/api/tasks');
      expect(first.request.headers.get('Authorization')).toBe('Bearer initial-access');
      expect(second.request.headers.get('Authorization')).toBe('Bearer initial-access');
      first.flush(null, { status: 401, statusText: 'Unauthorized' });
      second.flush(null, { status: 401, statusText: 'Unauthorized' });
      const refreshes = http.match('http://localhost:8080/api/auth/refresh');
      expect(refreshes).toHaveLength(2); // Observes current independent refreshes; does not require single-flight.
      for (const refresh of refreshes)
        expect(refresh.request.body).toEqual({ refresh: 'single-use-refresh' });
      const succeed = () => {
        refreshes[0].flush({ access: 'rotated-access', refresh: 'rotated-refresh', role: 'ADMIN' });
        const retry = http.expectOne('http://localhost:8080/api/clients');
        expect(retry.request.headers.get('Authorization')).toBe('Bearer rotated-access');
        retry.flush([]);
      };
      const deny = () => refreshes[1].flush(null, { status: 401, statusText: 'Unauthorized' });
      if (successfulResponseFirst) {
        succeed();
        deny();
      } else {
        deny();
        succeed();
      }
      fixture.detectChanges();
      // Existing logout/denial oracle: a late pending refresh must not reopen a closed session.
      const state = {
        accessPresent: localStorage.getItem('crm_access_token') !== null,
        refreshPresent: auth.getRefreshToken() !== null,
        storedRolePresent: localStorage.getItem(AuthService.ROLE_KEY) !== null,
        role: auth.role(),
        admin: auth.isAdmin(),
        authenticated: auth.isAuthenticated(),
        authAllowed: TestBed.runInInjectionContext(() => authGuard()) === true,
        adminAllowed: TestBed.runInInjectionContext(() => adminGuard()) === true,
        privileged: privilegedCount(),
        navbarAdminLinks: adminLinks(),
      };
      expect(statuses.slice().sort()).toEqual([200, 401]);
      expect(state).toEqual({
        accessPresent: false,
        refreshPresent: false,
        storedRolePresent: false,
        role: null,
        admin: false,
        authenticated: false,
        authAllowed: false,
        adminAllowed: false,
        privileged: 0,
        navbarAdminLinks: 0,
      });
      fixture.destroy();
    });
  }
});
