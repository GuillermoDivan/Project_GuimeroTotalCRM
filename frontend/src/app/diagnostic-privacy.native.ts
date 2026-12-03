import { computed, signal, Type } from '@angular/core';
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
import { of, Subject } from 'rxjs';
import {
  FrontendDiagnosticCapture,
  frontendCanaries,
  frontendCheck as check,
  privacyFrontendSuite,
} from '../../../scripts/qa-privacy-frontend-contract.mjs';
import { ClientListView } from './pages/user-dashboard/client/client-list-view/client-list-view';
import { CompanyListView } from './pages/user-dashboard/company/company-list-view/company-list-view';
import { TasksView } from './pages/user-dashboard/tasks/tasks-view/tasks-view';
import { ContactListView } from './pages/user-dashboard/contact/contact-list-view/contact-list-view';
import { UsersView } from './pages/user-dashboard/user/users-view/users-view';
import { ClientForm } from './pages/user-dashboard/client/client-form/client-form';
import { Contact } from './pages/landing/contact/contact';
import { ClientService } from './services/client/client-service';
import { CompanyService } from './services/company/company-service';
import { TaskService } from './services/task/task-service';
import { ContactService } from './services/contact/contact-service';
import { UserService } from './services/users/user-service';
import { AuthService } from './services/auth/auth.service';
import { RateLimitService, retryAfterDeadline } from './services/rate-limit.service';
import { ToastService } from './shared/toast/toast.service';
import { Toast } from './shared/toast/toast';
import { authInterceptor } from './interceptors/auth.interceptor';
import { rateLimitInterceptor } from './interceptors/rate-limit.interceptor';

// Native-only include, not the implicit legacy *.spec.ts glob. All HTTP is mock I/O, never browser/MySQL acceptance.
describe(privacyFrontendSuite, () => {
  const nonce = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } })
    .process?.env['CRM_QA_PRIVACY_NONCE'];
  check(typeof nonce === 'string', 'CRM052_RUNNER_REQUIRED');
  const c = frontendCanaries(nonce),
    values = Object.values(c),
    api = 'http://localhost:8080/api';
  let capture: FrontendDiagnosticCapture,
    calls: { kind: string; args: unknown[] }[],
    storage: [string, string][];
  const router = { navigate: vi.fn() };
  beforeEach(() => {
    vi.useFakeTimers();
    router.navigate.mockReset();
    storage = Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)!]);
    localStorage.clear();
    capture = new FrontendDiagnosticCapture();
    calls = [];
    for (const kind of ['error', 'warn', 'log', 'info', 'debug', 'trace'] as const)
      vi.spyOn(console, kind).mockImplementation((...args: unknown[]) => {
        calls.push({ kind, args });
        capture.value(args);
      });
    console.debug('CRM052_CAPTURE_READY'); // Actual hook witness, not an empty oracle.
  });
  afterEach(() => {
    try {
      const http = TestBed.inject(HttpTestingController, null, { optional: true });
      try {
        http?.verify();
      } catch {
        check(false, 'CRM052_HTTP_PENDING');
      }
    } finally {
      try {
        TestBed.resetTestingModule();
      } finally {
        vi.clearAllTimers();
        vi.useRealTimers();
        localStorage.clear();
        for (const [key, value] of storage) localStorage.setItem(key, value);
        vi.restoreAllMocks();
      }
    }
    check(capture.clean(values), 'CRM052_PRIVACY_LEAK_OR_INCOMPLETE');
  });
  function poison() {
    const error = new HttpErrorResponse({
      status: 500,
      statusText: c.refresh,
      url: `${api}/fixture?token=${c.verification}&email=${c.email}`,
      headers: new HttpHeaders({ 'X-Fixture': c.access }),
      error: { message: c.body, errors: { email: [c.email] }, password: c.password },
    });
    Object.defineProperty(error, 'cause', { value: new Error(c.verification), enumerable: false });
    return error;
  }
  function literal(expected: string) {
    const errors = calls.filter((row) => row.kind === 'error');
    check(errors.length === 1 && errors[0].args.length === 1 && errors[0].args[0] === expected);
  }
  const lists = [
    {
      id: 'F01',
      type: ClientListView,
      service: ClientService,
      list: 'getClientList',
      search: 'searchClients',
      load: 'loadClients',
      busy: 'loadingClients',
      text: 'No se pudo cargar la lista de clientes.',
    },
    {
      id: 'F02',
      type: CompanyListView,
      service: CompanyService,
      list: 'getCompanyList',
      search: 'searchCompanies',
      load: 'loadCompanies',
      busy: 'loadingCompanies',
      text: 'No se pudo cargar la lista de empresas.',
    },
    {
      id: 'F03',
      type: TasksView,
      service: TaskService,
      list: 'getTasks',
      search: 'searchTasks',
      load: 'loadTasks',
      busy: 'loadingTasks',
      text: 'No se pudo cargar la lista de tareas.',
    },
    {
      id: 'F04',
      type: ContactListView,
      service: ContactService,
      list: 'getContactList',
      search: 'searchContacts',
      load: 'loadContacts',
      busy: 'loadingContacts',
      text: 'No se pudieron cargar los mensajes de contacto.',
    },
    {
      id: 'F05',
      type: UsersView,
      service: UserService,
      list: 'getUserList',
      search: 'getUserList',
      load: 'loadUsers',
      busy: 'loadingUsers',
      text: 'No se pudo cargar la lista de usuarios.',
    },
  ];
  function mountList(config: (typeof lists)[number]) {
    const pending = new Subject<unknown>();
    const request = vi.fn(() => pending);
    const role = signal('admin');
    TestBed.configureTestingModule({
      imports: [config.type],
      providers: [
        { provide: CompanyService, useValue: { getCompanyOptions: () => of([]) } },
        { provide: AuthService, useValue: { role, isAdmin: computed(() => role() === 'admin') } },
        { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
        {
          provide: config.service,
          useValue: {
            [config.list]: request,
            [config.search]: request,
            getCompanyOptions: () => of([]),
          },
        },
      ],
    });
    TestBed.overrideComponent(config.type as Type<unknown>, { set: { template: '' } });
    const fixture = TestBed.createComponent(config.type as Type<any>);
    fixture.detectChanges();
    vi.advanceTimersByTime(300);
    return { fixture, view: fixture.componentInstance as any, pending, request };
  }
  for (const config of lists)
    it(config.id, () => {
      const { fixture, view, pending, request } = mountList(config);
      check(pending.observed);
      pending.error(poison());
      literal(config.text);
      capture.value(view.toastMessage());
      check(!view[config.busy]());
      vi.advanceTimersByTime(60_000);
      check(request.mock.calls.length === 1);
      fixture.destroy();
    });
  for (const [id, hard] of [
    ['F06', true],
    ['F07', false],
  ] as const)
    it(id, () => {
      const failure = new Subject<void>();
      const role = signal('admin');
      TestBed.configureTestingModule({
        imports: [UsersView],
        providers: [
          {
            provide: UserService,
            useValue: { hardDeleteUser: () => failure, softDeleteUser: () => failure },
          },
          { provide: AuthService, useValue: { role, isAdmin: computed(() => true) } },
          { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
        ],
      });
      TestBed.overrideComponent(UsersView, { set: { template: '' } });
      const fixture = TestBed.createComponent(UsersView);
      const view = fixture.componentInstance;
      view.userToDeleteId.set('fixture-user');
      view.isHardDelete.set(hard);
      view.deleteUser();
      failure.error(poison());
      literal(hard ? 'No se pudo eliminar el usuario.' : 'No se pudo ocultar el usuario.');
      capture.value(view.toastMessage()); // Diagnostic Toast is NOT a blanket allowance for a free backend message.
      check(capture.clean(values), 'CRM052_PRIVACY_LEAK_OR_INCOMPLETE');
      fixture.destroy();
    });
  it('F08', () => {
    const pending = new Subject<unknown>();
    const send = vi.fn((_data: { email: string; message: string }) => pending);
    TestBed.configureTestingModule({
      imports: [Contact],
      providers: [
        { provide: ContactService, useValue: { createContact: send } },
        { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
      ],
    });
    TestBed.overrideComponent(Contact, { set: { template: '' } });
    const fixture = TestBed.createComponent(Contact);
    const view = fixture.componentInstance;
    view.formData = { name: 'Fixture', email: c.email, subject: 'Consulta', message: c.body };
    const form = { valid: true, resetForm: vi.fn() };
    view.handleSubmit(form as any);
    check(
      send.mock.calls.length === 1 &&
        send.mock.calls[0][0].email === c.email &&
        send.mock.calls[0][0].message === c.body
    ); // Functional request allowed.
    pending.error(poison());
    literal('No se pudo enviar el mensaje de contacto.');
    capture.value(view.toastMessage());
    check(!view.isSubmitting() && form.resetForm.mock.calls.length === 0);
    fixture.destroy();
  });
  for (const [id, companies] of [
    ['F09', true],
    ['F10', false],
  ] as const)
    it(id, () => {
      const pending = new Subject<unknown>();
      TestBed.configureTestingModule({
        imports: [ClientForm],
        providers: [
          { provide: ClientService, useValue: {} },
          {
            provide: CompanyService,
            useValue: { getCompanyOptions: () => (companies ? pending : of([])) },
          },
          {
            provide: UserService,
            useValue: { getUserOptions: () => (companies ? of([]) : pending) },
          },
          { provide: Router, useValue: router },
          { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
        ],
      });
      TestBed.overrideComponent(ClientForm, { set: { template: '' } });
      const fixture = TestBed.createComponent(ClientForm);
      fixture.detectChanges();
      pending.error(poison());
      literal(companies ? 'Error fetching companies' : 'Error fetching users');
      fixture.destroy();
    });
  function setupHttp(interceptors = true) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          ...(interceptors ? [withInterceptors([rateLimitInterceptor, authInterceptor])] : [])
        ),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
    const http = TestBed.inject(HttpTestingController),
      client = TestBed.inject(HttpClient),
      auth = TestBed.inject(AuthService);
    const take = (path: string, method = 'POST') => {
      const rows = http.match((request) => request.url === path && request.method === method);
      check(rows.length === 1, 'CRM052_HTTP_SELECTION');
      return rows[0];
    };
    const none = () => {
      check(http.match(() => true).length === 0, 'CRM052_UNEXPECTED_HTTP');
    };
    return { http, client, auth, take, none };
  }
  it('F11', () => {
    const { auth, take } = setupHttp();
    let received = false;
    auth
      .register({
        name: 'Real',
        lastname: 'Fixture',
        username: c.username,
        email: c.email,
        password: c.password,
      })
      .subscribe((value) => {
        received = !!value.message;
      });
    const registration = take(`${api}/auth/register`);
    check(
      registration.request.body.password === c.password &&
        registration.request.body.email === c.email
    );
    registration.flush({ message: 'Cuenta creada.' });
    check(received);
    auth.verifyEmail(c.verification).subscribe();
    const verify = take(`${api}/auth/verify-email`);
    check(verify.request.body.token === c.verification);
    verify.flush({ message: 'Confirmado.' });
    auth.resendVerification(c.email).subscribe();
    const resend = take(`${api}/auth/resend-verification`);
    check(resend.request.body.email === c.email);
    resend.flush({ message: 'Procesado.' });
    auth.login(c.email, c.password).subscribe();
    take(`${api}/auth/login`).flush({ access: c.access, refresh: c.refresh, role: 'USER' });
    check(localStorage.getItem('crm_access_token') === c.access && auth.role() === 'user');
    auth.revokeRefreshToken(c.refresh).subscribe();
    const logout = take(`${api}/auth/logout`);
    check(logout.request.body.refresh === c.refresh);
    logout.flush(null);
    auth.logout();
    check(!auth.isAuthenticated() && auth.getRefreshToken() === null);
  });
  it('F12', () => {
    const { client, auth, take } = setupHttp();
    auth.setSession(c.access, c.refresh, 'USER');
    client.get('https://external.invalid/fixture').subscribe();
    const external = take('https://external.invalid/fixture', 'GET');
    check(!external.request.headers.has('Authorization'));
    external.flush({});
    client.post(`${api}/auth/login`, {}).subscribe();
    const publicRequest = take(`${api}/auth/login`);
    check(!publicRequest.request.headers.has('Authorization'));
    publicRequest.flush({});
    client.get(`${api}/clients`).subscribe();
    const protectedRequest = take(`${api}/clients`, 'GET');
    check(protectedRequest.request.headers.get('Authorization') === `Bearer ${c.access}`);
    protectedRequest.flush([]);
  });
  it('F13', () => {
    const { client, auth, take } = setupHttp();
    auth.setSession(c.access, c.refresh, 'USER');
    let success = false;
    client.get(`${api}/clients`).subscribe(() => {
      success = true;
    });
    take(`${api}/clients`, 'GET').flush({}, { status: 401, statusText: 'Unauthorized' });
    const refresh = take(`${api}/auth/refresh`);
    check(refresh.request.body.refresh === c.refresh);
    refresh.flush({ access: `${c.access}x`, refresh: `${c.refresh}x`, role: 'USER' });
    const retry = take(`${api}/clients`, 'GET');
    check(retry.request.headers.get('Authorization') === `Bearer ${c.access}x`);
    retry.flush([]);
    check(
      success &&
        auth.getRefreshToken() === `${c.refresh}x` &&
        router.navigate.mock.calls.length === 0
    );
  });
  it('F14', () => {
    const { client, auth, take } = setupHttp();
    auth.setSession(c.access, c.refresh, 'USER');
    localStorage.removeItem('crm_refresh_token');
    let rejected = false;
    client.get(`${api}/clients`).subscribe({
      error: () => {
        rejected = true;
      },
    });
    take(`${api}/clients`, 'GET').flush({}, { status: 401, statusText: 'Unauthorized' });
    check(rejected && !auth.isAuthenticated() && router.navigate.mock.calls.length === 1);
  });
  it('F15', () => {
    const { client, auth, take, none } = setupHttp();
    auth.setSession(c.access, c.refresh, 'USER');
    const toast = TestBed.inject(ToastService);
    const notice = vi.spyOn(toast, 'info');
    client.get(`${api}/clients`).subscribe({ error: () => undefined });
    take(`${api}/clients`, 'GET').flush({}, { status: 401, statusText: 'Unauthorized' });
    take(`${api}/auth/refresh`).flush(
      { message: c.body },
      { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '3' } }
    );
    check(
      notice.mock.calls.length === 1 &&
        auth.getRefreshToken() === c.refresh &&
        router.navigate.mock.calls.length === 0
    );
    capture.value(toast.message());
    none();
  });
  it('F16', () => {
    const { client, take, none } = setupHttp();
    const toast = TestBed.inject(ToastService);
    const request = () =>
      client
        .post(`${api}/auth/register`, { email: c.email, password: c.password })
        .subscribe({ error: () => undefined });
    request();
    take(`${api}/auth/register`).flush(
      { message: c.body },
      { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '3' } }
    );
    capture.value(toast.message());
    request();
    none();
    vi.advanceTimersByTime(3000);
    none();
    request();
    take(`${api}/auth/register`).flush({});
  });
  it('F17', () => {
    const now = Date.now();
    check(
      retryAfterDeadline('3', now) === now + 3000 &&
        retryAfterDeadline(new Date(now + 3000).toUTCString(), now) ===
          Math.floor((now + 3000) / 1000) * 1000
    );
    for (const value of [null, '', '-1', '1.5', 'NaN', 'Infinity', 'Sat, 31 Feb 2026 12:00:00 GMT'])
      check(retryAfterDeadline(value, now) === null);
    check(retryAfterDeadline('99999999999999999', now) === Number.MAX_SAFE_INTEGER);
  });
  it('F18', () => {
    TestBed.configureTestingModule({ imports: [Toast] });
    const fixture = TestBed.createComponent(Toast);
    fixture.componentRef.setInput('isOpen', true);
    fixture.componentRef.setInput('message', 'Solicitud no disponible.');
    fixture.componentRef.setInput('type', 'error');
    fixture.detectChanges();
    check(fixture.nativeElement.textContent.includes('Solicitud no disponible.'));
    let closed = 0;
    fixture.componentInstance.close.subscribe(() => {
      closed++;
    });
    fixture.nativeElement.querySelector('button').click();
    check(closed === 1);
    const service = TestBed.inject(ToastService);
    service.info('Solicitud no disponible.');
    capture.value(service.message());
    service.close();
    check(!service.isOpen());
    fixture.destroy();
  });
  it('F19', () => {
    const original = new FrontendDiagnosticCapture();
    original.value(poison());
    check(!original.invalid && !original.clean(values));
    const headers = new FrontendDiagnosticCapture();
    headers.value(new HttpHeaders({ 'X-Fixture': c.access }));
    check(!headers.invalid && !headers.clean(values));
    for (const value of values) {
      const error = new Error('fixed');
      Object.defineProperty(error, 'cause', { value, enumerable: false });
      const own = new FrontendDiagnosticCapture();
      own.value(error);
      check(!own.invalid && !own.clean(values));
    }
  });
  it('F20', () => {
    console.error('CRM052_NEGATIVE_CONTROL');
    literal('CRM052_NEGATIVE_CONTROL');
    check(capture.events > 1 && capture.clean(values));
  });
  it('F21', () => {
    const { client, take } = setupHttp();
    const url = `${api}/clients?query=${c.verification}`;
    let received: HttpErrorResponse | undefined;
    client.get(url).subscribe({
      error: (error) => {
        received = error;
      },
    });
    take(url, 'GET').flush(
      { message: c.body },
      { status: 400, statusText: 'Bad Request', headers: { 'X-Fixture': c.access } }
    );
    // The subscriber's functional error response is preserved. It must not be copied to an incidental diagnostic sink.
    check(
      received instanceof HttpErrorResponse &&
        received.error.message === c.body &&
        received.headers.get('X-Fixture') === c.access &&
        received.url === url
    );
  });
  it('F22', () => {
    const { auth, take } = setupHttp();
    auth.setSession(c.access, c.refresh, 'USER');
    auth.refreshToken(c.refresh).subscribe();
    const pending = take(`${api}/auth/refresh`);
    auth.logout();
    pending.flush({ access: `${c.access}x`, refresh: `${c.refresh}x`, role: 'USER' });
    check(!auth.isAuthenticated() && auth.getRefreshToken() === null);
  });
  it('F23', () => {
    for (const config of lists) {
      const previous = calls.filter((row) => row.kind === 'error').length;
      const { fixture, view, pending, request } = mountList(config);
      pending.error(new HttpErrorResponse({ status: 429, error: { message: c.body } }));
      vi.advanceTimersByTime(60_000);
      check(
        calls.filter((row) => row.kind === 'error').length === previous &&
          !view[config.busy]() &&
          request.mock.calls.length === 1
      );
      fixture.destroy();
      TestBed.resetTestingModule();
    }
  });
  it('F24', () => {
    const { client, auth, take } = setupHttp();
    auth.setSession(c.access, c.refresh, 'USER');
    client.get(`${api}/clients`).subscribe({ error: () => undefined });
    take(`${api}/clients`, 'GET').flush({}, { status: 401, statusText: 'Unauthorized' });
    take(`${api}/auth/refresh`).flush({
      access: `${c.access}x`,
      refresh: `${c.refresh}x`,
      role: 'USER',
    });
    take(`${api}/clients`, 'GET').flush({}, { status: 401, statusText: 'Unauthorized' });
    check(!auth.isAuthenticated() && router.navigate.mock.calls.length === 1);
  });
  it('F25', () => {
    const overflow = new FrontendDiagnosticCapture(4);
    overflow.value('too long');
    check(overflow.invalid && !overflow.clean(values));
    const utf8 = new FrontendDiagnosticCapture();
    utf8.utf8(new Uint8Array([0xc3]));
    check(utf8.invalid && !utf8.clean(values));
    const cycle: any = {};
    cycle.self = cycle;
    const cyclic = new FrontendDiagnosticCapture();
    cyclic.value(cycle);
    check(cyclic.invalid && !cyclic.clean(values));
  });
});
