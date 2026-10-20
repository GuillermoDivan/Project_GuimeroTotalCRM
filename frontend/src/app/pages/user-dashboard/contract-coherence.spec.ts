import { Component, computed, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject } from 'rxjs';
import { ClientListView } from './client/client-list-view/client-list-view';
import { CompanyListView } from './company/company-list-view/company-list-view';
import { TasksView } from './tasks/tasks-view/tasks-view';
import { UsersView } from './user/users-view/users-view';
import { ContactListView } from './contact/contact-list-view/contact-list-view';
import { ClientForm } from './client/client-form/client-form';
import { CompanyForm } from './company/company-form/company-form';
import { TasksForm } from './tasks/tasks-form/tasks-form';
import { UserForm } from './user/user-form/user-form';
import { ClientService } from '../../services/client/client-service';
import { CompanyService } from '../../services/company/company-service';
import { TaskService } from '../../services/task/task-service';
import { UserService } from '../../services/users/user-service';
import { ContactService } from '../../services/contact/contact-service';
import { AuthService } from '../../services/auth/auth.service';
import { RateLimitService } from '../../services/rate-limit.service';
import { HasRoleDirective } from '../../shared/directives/has-role.directive';
import { authGuard } from '../../guards/auth.guard';
import { adminGuard } from '../../guards/admin.guard';

const listCases = [
  { type: ClientListView, load: 'loadClients', rows: 'clientList', total: 'totalClients', busy: 'loadingClients', delay: 100, service: ClientService, list: 'getClientList', search: 'searchClients', saved: 'handleClientSaved' },
  { type: CompanyListView, load: 'loadCompanies', rows: 'companyList', total: 'totalCompanies', busy: 'loadingCompanies', delay: 100, service: CompanyService, list: 'getCompanyList', search: 'searchCompanies', saved: 'handleCompanySaved' },
  { type: TasksView, load: 'loadTasks', rows: 'tasks', total: 'totalTasks', busy: 'loadingTasks', delay: 100, service: TaskService, list: 'getTasks', search: 'searchTasks', saved: 'handleTaskSaved' },
  { type: UsersView, load: 'loadUsers', rows: 'users', total: 'totalUsers', busy: 'loadingUsers', delay: 100, service: UserService, list: 'getUserList', search: 'getUserList', saved: 'handleUserSaved' },
  { type: ContactListView, load: 'loadContacts', rows: 'contacts', total: 'totalContacts', busy: 'loadingContacts', delay: 250, service: ContactService, list: 'getContactList', search: 'searchContacts', saved: null },
];

describe('CRM-056 active criteria, not just request parameters', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });
  for (const config of listCases) {
    function mount() {
      const pending: Subject<any>[] = [];
      const request = vi.fn(() => { const source = new Subject<any>(); pending.push(source); return source; });
      const limits = { remainingOperation: vi.fn(() => 0) };
      const role = signal('admin');
      TestBed.configureTestingModule({ imports: [config.type], providers: [
        { provide: CompanyService, useValue: { getCompanyOptions: () => of([]) } },
        { provide: AuthService, useValue: { role, isAdmin: computed(() => role() === 'admin') } },
        { provide: RateLimitService, useValue: limits },
        { provide: config.service, useValue: { [config.list]: request, [config.search]: request, getCompanyOptions: () => of([]) } },
      ] });
      TestBed.overrideComponent(config.type as Type<any>, { set: { template: '' } });
      const fixture = TestBed.createComponent(config.type as Type<any>);
      fixture.detectChanges();
      return { fixture, view: fixture.componentInstance, pending, request, limits };
    }
    it(`${config.type.name}: cancels A immediately, ignores late A and keeps B metadata`, () => {
      const { fixture, view, pending, request } = mount();
      view[config.load](' A ', 1); vi.advanceTimersByTime(config.delay);
      expect(pending[0].observed).toBe(true);
      view[config.load](' B ', 2);
      expect(pending[0].observed).toBe(false); // BEFORE B debounce expires.
      pending[0].next({ content: [{ id: 'stale-A' }], totalElements: 999 });
      expect(view[config.rows]()).toEqual([]);
      vi.advanceTimersByTime(config.delay - 1); expect(request).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(request).toHaveBeenLastCalledWith('B', 1, 10);
      pending[1].next({ content: [{ id: 'current-B' }], totalElements: 21 }); pending[1].complete();
      pending[0].next({ content: [{ id: 'late-A' }], totalElements: 999 });
      expect(view[config.rows]()).toEqual([{ id: 'current-B' }]);
      expect(view[config.total]()).toBe(21); expect(view.currentPage()).toBe(2); expect(view.searchTerm()).toBe('B');
      expect(view[config.busy]()).toBe(false);
      if (config.saved) view[config.saved](); else view[config.load]();
      vi.advanceTimersByTime(config.delay);
      expect(request).toHaveBeenLastCalledWith('B', 1, 10);
      expect(pending[2].observed).toBe(true);
      fixture.destroy(); expect(pending[2].observed).toBe(false);
    });
    it(`${config.type.name}: cancels pending timers and never retries a 429 automatically`, () => {
      const { fixture, view, pending, request, limits } = mount();
      vi.advanceTimersByTime(config.delay); pending[0].error({ status: 429 });
      vi.advanceTimersByTime(60_000); expect(request).toHaveBeenCalledTimes(1);
      expect(view[config.busy]()).toBe(false);
      limits.remainingOperation.mockReturnValue(500);
      view[config.load]('blocked', 3); vi.advanceTimersByTime(config.delay);
      expect(request).toHaveBeenCalledTimes(1);
      limits.remainingOperation.mockReturnValue(0);
      view[config.load]('new', 1); fixture.destroy(); vi.advanceTimersByTime(config.delay);
      expect(request).toHaveBeenCalledTimes(1);
    });
  }
});

const formCases = [
  { type: ClientForm, input: 'clientIdInput', service: ClientService, read: 'getClientById', create: 'createClient', update: 'updateClient', save: 'submit', values: { name: 'Ana', lastname: 'Lopez', email: 'ana@example.invalid', dni: '12345678', dateOfBirth: '1990-01-01', phone: '1112223333', companyId: null, responsibleUserId: 'u1', status: 'LEAD' } },
  { type: CompanyForm, input: 'companyIdInput', service: CompanyService, read: 'getCompanyById', create: 'createCompany', update: 'updateCompany', save: 'submit', values: { name: 'Empresa', cuit: '20123456789', email: 'co@example.invalid', phone: '1112223333' } },
  { type: UserForm, input: 'userIdInput', service: UserService, read: 'getUserById', create: 'createUser', update: 'updateUser', save: 'saveUser', values: { username: 'usuario', password: 'Password123', name: 'Ana', lastname: 'Lopez', email: 'ana@example.invalid', role: 'USER' } },
  { type: TasksForm, input: 'taskIdInput', service: TaskService, read: 'getTaskById', create: 'createTask', update: 'updateTask', save: 'saveTask', values: { title: 'Tarea', description: 'Descripcion', dueDate: '2099-01-01', status: 'PENDING', assignedUserId: 'u1', clientId: 'c1' } },
];

describe('CRM-056 form lifecycle', () => {
  for (const config of formCases) for (const edit of [false, true]) {
    it(`${config.type.name} ${edit ? 'update' : 'create'}: destroys reads/options/write subscriptions without late callbacks`, () => {
      const loading = new Subject<any>(), saving = new Subject<any>(), options = new Subject<any>();
      const navigate = vi.fn();
      TestBed.configureTestingModule({ imports: [config.type], providers: [
        { provide: Router, useValue: { navigate } },
        { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
        { provide: CompanyService, useValue: { getCompanyOptions: () => options } },
        { provide: ClientService, useValue: { getClientOptions: () => options } },
        { provide: UserService, useValue: { getUserOptions: () => options } },
        { provide: config.service, useValue: { [config.read]: () => loading, [config.create]: () => saving, [config.update]: () => saving, getUserOptions: () => options, getCompanyOptions: () => options, getClientOptions: () => options } },
      ] });
      TestBed.overrideComponent(config.type as Type<any>, { set: { template: '' } });
      const fixture = TestBed.createComponent(config.type as Type<any>);
      if (edit) fixture.componentRef.setInput(config.input, 'editing-id');
      fixture.detectChanges();
      const view = fixture.componentInstance;
      // Eligibility now requires the actual edit entity and enabled options, not just patched IDs.
      if (edit) loading.next({ ...config.values, id: 'editing-id', enabled: true });
      options.next([{ id: 'u1', enabled: true }, { id: 'c1', enabled: true }]);
      view.form.patchValue(config.values); expect(view.form.valid).toBe(true);
      const saved = vi.fn(); view.saved.subscribe(saved);
      view[config.save](); expect(saving.observed).toBe(true);
      const original = view.form.getRawValue();
      fixture.destroy();
      expect(saving.observed).toBe(false); expect(loading.observed).toBe(false); expect(options.observed).toBe(false);
      saving.next({ id: 'late-write' }); loading.next({ ...config.values, name: 'late-read' }); options.next([{ id: 'late-option' }]);
      expect(saved).not.toHaveBeenCalled(); expect(navigate).not.toHaveBeenCalled(); expect(view.form.getRawValue()).toEqual(original);
      if (config.type === TasksForm) {
        const validate = vi.spyOn(view.form.controls.dueDate, 'updateValueAndValidity');
        view.form.controls.status.setValue('DONE'); expect(validate).not.toHaveBeenCalled();
      }
    });
  }
});

@Component({ imports: [HasRoleDirective], template: '<span *appHasRole="required()" class="privileged">Acción</span>' })
class RoleTransitionHost { required = signal('admin'); }

describe('CRM-056 reactive session, directive and guards', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());
  it('adds only one view on promotion, follows input changes and clears privileges on logout', () => {
    TestBed.configureTestingModule({ imports: [RoleTransitionHost], providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { parseUrl: (url: string) => url, navigate: vi.fn() } }] });
    const fixture = TestBed.createComponent(RoleTransitionHost), auth = TestBed.inject(AuthService);
    fixture.detectChanges(); expect(fixture.nativeElement.querySelectorAll('.privileged')).toHaveLength(0);
    auth.setSession('access', 'refresh', 'ADMIN'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.privileged')).toHaveLength(1);
    expect(TestBed.runInInjectionContext(() => adminGuard())).toBe(true);
    auth.setSession('next-access', 'next-refresh', 'ADMIN'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.privileged')).toHaveLength(1);
    fixture.componentInstance.required.set('user'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.privileged')).toHaveLength(0);
    auth.setSession('user-access', 'user-refresh', 'USER'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.privileged')).toHaveLength(1);
    auth.logout(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.privileged')).toHaveLength(0);
    expect(TestBed.runInInjectionContext(() => authGuard())).toBe('/iniciar-sesion');
    expect(TestBed.runInInjectionContext(() => adminGuard())).not.toBe(true);
    expect(localStorage.getItem(AuthService.ROLE_KEY)).toBeNull();
  });
});
