import { signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './services/auth/auth.service';
import { ToastService } from './shared/toast/toast.service';
import { RateLimitService } from './services/rate-limit.service';
import { rateLimitInterceptor } from './interceptors/rate-limit.interceptor';
import { authInterceptor } from './interceptors/auth.interceptor';
import { VerifyEmail } from './pages/auth/verify-email/verify-email';
import { ClientListView } from './pages/user-dashboard/client/client-list-view/client-list-view';
import { CompanyListView } from './pages/user-dashboard/company/company-list-view/company-list-view';
import { TasksView } from './pages/user-dashboard/tasks/tasks-view/tasks-view';
import { UsersView } from './pages/user-dashboard/user/users-view/users-view';
import { ContactListView } from './pages/user-dashboard/contact/contact-list-view/contact-list-view';
import { ClientForm } from './pages/user-dashboard/client/client-form/client-form';
import { CompanyForm } from './pages/user-dashboard/company/company-form/company-form';
import { TasksForm } from './pages/user-dashboard/tasks/tasks-form/tasks-form';
import { UserForm } from './pages/user-dashboard/user/user-form/user-form';

describe('429 dashboard actions and confirmation remount', () => {
  const api = 'http://localhost:8080/api';
  const id = '11111111-1111-1111-1111-111111111111';
  let http: HttpTestingController;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T12:00:00Z'));
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([rateLimitInterceptor, authInterceptor])),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: () => 'synthetic-token' } } },
        },
      ],
    });
    TestBed.inject(AuthService).setSession('synthetic-access', 'synthetic-refresh', 'ADMIN');
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
      vi.useRealTimers();
      localStorage.clear();
    }
  });
  const limited = (request: ReturnType<HttpTestingController['expectOne']>) =>
    request.flush(
      { status: 429, code: 'RATE_LIMIT_EXCEEDED', message: 'Esperá', errors: {} },
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { 'Retry-After': '3' },
      }
    );
  const create = <T>(component: Type<T>) => TestBed.createComponent(component);

  it('remounts verification during the root cooldown without a false spinner and only resends after a manual click', () => {
    const first = create(VerifyEmail);
    first.detectChanges();
    limited(http.expectOne(`${api}/auth/verify-email`));
    first.destroy();
    const second = create(VerifyEmail);
    second.detectChanges();
    expect(second.componentInstance.state()).toBe('error');
    expect(second.componentInstance.retryable()).toBe(true);
    expect(second.nativeElement.querySelector('.spinner-border')).toBeNull();
    const button = second.nativeElement.querySelector('button.btn-purple') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    second.componentInstance.verify();
    http.expectNone(`${api}/auth/verify-email`);
    vi.advanceTimersByTime(3000);
    second.detectChanges();
    expect(button.disabled).toBe(false);
    http.expectNone(`${api}/auth/verify-email`);
    button.click();
    const retry = http.expectOne(`${api}/auth/verify-email`);
    retry.flush({ message: 'Correo confirmado' });
    expect(second.componentInstance.state()).toBe('success');
    second.destroy();
  });

  const lists: [string, Type<any>, string, string, string, string][] = [
    ['clients', ClientListView, 'loadingClients', 'loadClients', 'clientList', 'deleteClient'],
    [
      'companies',
      CompanyListView,
      'loadingCompanies',
      'loadCompanies',
      'companyList',
      'deleteCompany',
    ],
    ['tasks', TasksView, 'loadingTasks', 'loadTasks', 'tasks', 'deleteTask'],
    ['users', UsersView, 'loadingUsers', 'loadUsers', 'users', 'deleteUser'],
    ['contact-message', ContactListView, 'loadingContacts', 'loadContacts', 'contacts', ''],
  ];
  it.each([
    ['clients', ClientForm, 'clientIdInput', 'companyId', 'companies'],
    ['clients', ClientForm, 'clientIdInput', 'responsibleUserId', 'users'],
    ['tasks', TasksForm, 'taskIdInput', 'assignedUserId', 'users'],
    ['tasks', TasksForm, 'taskIdInput', 'clientId', 'clients'],
  ] as const)(
    'keeps %s.%s detail429 local state unverified with one shared notice and no retry/logout',
    (resource, component, input, field, target) => {
      const fixture = create(component as Type<any>);
      const view = fixture.componentInstance;
      const related = '22222222-2222-4222-8222-222222222222';
      fixture.componentRef.setInput(input, id);
      const notice = vi.spyOn(TestBed.inject(ToastService), 'info');
      fixture.detectChanges();
      // Satisfy the other relation, leaving only the selected out-of-page ID for detail lookup.
      http
        .match((request) => request.params.get('size') === '1000')
        .forEach((request) =>
          request.flush({ content: [{ id, enabled: true, name: 'Ana', lastname: 'Gomez' }] })
        );
      const values =
        resource === 'clients'
          ? {
              name: 'Ana',
              lastname: 'Gomez',
              email: 'ana@example.test',
              dni: '12345678',
              dateOfBirth: '1990-01-01',
              phone: '1234567890',
              companyId: null,
              responsibleUserId: id,
              status: 'LEAD',
            }
          : {
              title: 'Fixture',
              description: 'Fixture',
              dueDate: '2099-01-01',
              clientId: id,
              assignedUserId: id,
              status: 'PENDING',
            };
      http
        .expectOne(`${api}/${resource}/${id}`)
        .flush({ ...values, [field]: related, enabled: true });
      limited(http.expectOne(`${api}/${target}/${related}`));
      fixture.detectChanges();
      expect(notice).toHaveBeenCalledOnce();
      expect(view.serverError()).toBe('');
      expect(
        fixture.nativeElement.querySelector(`[formControlName="${field}"]`).selectedOptions[0]
          .textContent
      ).toContain('sin verificar');
      expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
      view[resource === 'clients' ? 'submit' : 'saveTask']();
      http.expectNone((request) => request.method === 'PUT');
      vi.advanceTimersByTime(60000);
      http.expectNone(`${api}/${target}/${related}`);
      http.expectNone(`${api}/auth/refresh`);
      expect(localStorage.getItem('crm_access_token')).toBe('synthetic-access');
      fixture.destroy();
    }
  );
  it.each(lists)(
    'handles %s collection/search 429 with actual HTTP pipeline and manual retry',
    (resource, component, loading, load, data) => {
      const fixture = create(component);
      const view: any = fixture.componentInstance;
      const notice = vi.spyOn(TestBed.inject(ToastService), 'info');
      fixture.detectChanges();
      http
        .match((request) => request.url === `${api}/companies`)
        .forEach((request) => request.flush({ content: [], totalPages: 0, totalElements: 0 }));
      vi.advanceTimersByTime(300);
      limited(http.expectOne((request) => request.url === `${api}/${resource}`));
      expect(view[loading]()).toBe(false);
      expect(view[data]()).toEqual([]);
      expect(view.toastOpen()).toBe(false);
      expect(notice).toHaveBeenCalledOnce();
      view[load]('', 1);
      vi.advanceTimersByTime(300);
      http.expectNone((request) => request.url === `${api}/${resource}`);
      vi.advanceTimersByTime(3000);
      http.expectNone((request) => request.url === `${api}/${resource}`);
      view[load]('fixture', 1);
      vi.advanceTimersByTime(300);
      const search = http.expectOne((request) => request.url === `${api}/${resource}/search`);
      limited(search);
      expect(view[loading]()).toBe(false);
      expect(view.toastOpen()).toBe(false);
      vi.advanceTimersByTime(3000);
      view[load]('fixture', 1);
      vi.advanceTimersByTime(300);
      http
        .expectOne((request) => request.url === `${api}/${resource}/search`)
        .flush({ content: [], totalPages: 0, totalElements: 0 });
      http.expectNone(`${api}/auth/refresh`);
      fixture.destroy();
    }
  );

  it.each(lists.filter((row) => row[5]))(
    'does not report success or change %s data on deletion429',
    (resource, component, loading, load, data, remove) => {
      const fixture = create(component);
      const view: any = fixture.componentInstance;
      const notice = vi.spyOn(TestBed.inject(ToastService), 'info');
      fixture.detectChanges();
      http
        .match(
          (request) => request.url === `${api}/companies` && request.params.get('size') === '1000'
        )
        .forEach((request) => request.flush({ content: [], totalPages: 0, totalElements: 0 }));
      vi.advanceTimersByTime(300);
      http
        .expectOne((request) => request.url === `${api}/${resource}`)
        .flush({ content: [], totalPages: 0, totalElements: 0 });
      view[data].set([{ id, enabled: true }]);
      const confirm = (
        {
          clients: 'confirmDeleteClient',
          companies: 'confirmDeleteCompany',
          tasks: 'confirmDeleteTask',
          users: 'confirmDeleteUser',
        } as any
      )[resource];
      view[confirm](id, true);
      view[remove]();
      limited(
        http.expectOne(
          (request) => request.url === `${api}/${resource}/${id}` && request.method === 'DELETE'
        )
      );
      expect(view[data]()).toHaveLength(1);
      expect(view.isDeleteModalOpen()).toBe(true);
      expect(view.toastOpen()).toBe(false);
      expect(notice).toHaveBeenCalledOnce();
      view[remove]();
      http.expectNone(
        (request) => request.url === `${api}/${resource}/${id}` && request.method === 'DELETE'
      );
      vi.advanceTimersByTime(3000);
      http.expectNone(
        (request) => request.url === `${api}/${resource}/${id}` && request.method === 'DELETE'
      );
      view[remove]();
      http
        .expectOne(
          (request) => request.url === `${api}/${resource}/${id}` && request.method === 'DELETE'
        )
        .flush(null);
      expect(view.isDeleteModalOpen()).toBe(false);
      http.expectNone(`${api}/auth/refresh`);
      fixture.destroy();
    }
  );

  it.each(['clients', 'companies', 'tasks', 'users'])(
    'releases %s update loading without saved/error duplication/session loss',
    (resource) => {
      const components: Record<string, Type<any>> = {
        clients: ClientForm,
        companies: CompanyForm,
        tasks: TasksForm,
        users: UserForm,
      };
      const fixture = create(components[resource]);
      const view: any = fixture.componentInstance;
      fixture.componentRef.setInput(
        (
          {
            clients: 'clientIdInput',
            companies: 'companyIdInput',
            tasks: 'taskIdInput',
            users: 'userIdInput',
          } as any
        )[resource],
        id
      );
      view.isEditMode = true;
      const values: any = {
        clients: {
          name: 'Ana',
          lastname: 'Gomez',
          email: 'ana@example.test',
          dni: '12345678',
          dateOfBirth: '1990-01-01',
          phone: '1234567890',
          companyId: null,
          responsibleUserId: id,
          status: 'LEAD',
        },
        companies: {
          name: 'Acme',
          cuit: '20-12345678-3',
          email: 'acme@example.test',
          phone: '123456',
        },
        tasks: {
          title: 'Fixture',
          description: 'Fixture',
          dueDate: '2099-01-01',
          clientId: id,
          assignedUserId: id,
          status: 'PENDING',
        },
        users: {
          name: 'Ana',
          lastname: 'Gomez',
          username: 'ana',
          email: 'ana@example.test',
          password: 'secret123',
          role: 'USER',
        },
      };
      fixture.detectChanges();
      http
        .match((request) => request.method === 'GET')
        .forEach((request) =>
          request.flush(
            request.request.url === `${api}/${resource}/${id}`
              ? { ...values[resource], id, enabled: true }
              : {
                  content: [{ id, enabled: true, name: 'Ana', lastname: 'Gomez' }],
                  totalPages: 1,
                  totalElements: 1,
                }
          )
        );
      view.form.setValue(values[resource]);
      expect(view.form.valid).toBe(true);
      const save = resource === 'tasks' ? 'saveTask' : resource === 'users' ? 'saveUser' : 'submit';
      const saved = vi.spyOn(view.saved, 'emit');
      const notice = vi.spyOn(TestBed.inject(ToastService), 'info');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      view[save]();
      limited(http.expectOne(`${api}/${resource}/${id}`));
      expect(view.isCreating()).toBe(false);
      expect(saved).not.toHaveBeenCalled();
      expect(notice).toHaveBeenCalledOnce();
      expect(navigate).not.toHaveBeenCalled();
      if (view.serverError) expect(view.serverError()).toBe('');
      view[save]();
      http.expectNone(`${api}/${resource}/${id}`);
      vi.advanceTimersByTime(3000);
      http.expectNone(`${api}/${resource}/${id}`);
      expect(localStorage.getItem('crm_access_token')).toBe('synthetic-access');
      http.expectNone(`${api}/auth/refresh`);
      fixture.destroy();
    }
  );
});
