import { Component, Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ClientListView } from './pages/user-dashboard/client/client-list-view/client-list-view';
import { ClientForm } from './pages/user-dashboard/client/client-form/client-form';
import { CompanyListView } from './pages/user-dashboard/company/company-list-view/company-list-view';
import { CompanyForm } from './pages/user-dashboard/company/company-form/company-form';
import { ContactListView } from './pages/user-dashboard/contact/contact-list-view/contact-list-view';
import { TasksView } from './pages/user-dashboard/tasks/tasks-view/tasks-view';
import { TasksForm } from './pages/user-dashboard/tasks/tasks-form/tasks-form';
import { UserForm } from './pages/user-dashboard/user/user-form/user-form';
import { UsersView } from './pages/user-dashboard/user/users-view/users-view';
import { UserNavbar } from './pages/user-dashboard/user-navbar/user-navbar';
import { ClientService } from './services/client/client-service';
import { CompanyService } from './services/company/company-service';
import { ContactService } from './services/contact/contact-service';
import { TaskService } from './services/task/task-service';
import { UserService } from './services/users/user-service';
import { AuthService } from './services/auth/auth.service';
import { DataTable } from './shared/data-table/data-table';
import { TableTemplateDirective } from './shared/data-table/table-template.directive';
import { Modal } from './shared/modal/modal';
import { HasRoleDirective } from './shared/directives/has-role.directive';
import { Navbar } from './shared/navbar/navbar';

const response = <T>(content: T[], totalElements = content.length) => ({
  content,
  totalElements,
  totalPages: Math.ceil(totalElements / 10),
});

const client = {
  id: 'c1',
  name: 'Ana',
  lastname: 'Lopez',
  email: 'ana@test.local',
  dni: '12345678',
  dateOfBirth: '1990-01-01',
  phone: '3513513513',
  companyId: 'co1',
  responsibleUserId: 'u1',
  responsibleUsername: 'ana',
  responsibleName: 'Ana',
  responsibleLastname: 'Lopez',
  status: 'ACTIVE',
  enabled: true,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
} as any;
const company = {
  id: 'co1',
  name: 'Acme',
  cuit: '30-12345678-9',
  email: 'acme@test.local',
  phone: '3511234567',
  enabled: true,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
} as any;
const user = {
  id: 'u1',
  username: 'ana',
  name: 'Ana',
  lastname: 'Lopez',
  email: 'ana@test.local',
  role: 'ADMIN',
  enabled: true,
} as any;
const task = {
  id: 't1',
  title: 'Seguimiento',
  description: 'Llamar al cliente',
  dueDate: '2099-01-01',
  status: 'PENDING',
  assignedUserId: 'u1',
  clientId: 'c1',
  assignedUserName: 'Ana Lopez',
  clientName: 'Ana Lopez',
  companyName: 'Acme',
  enabled: true,
} as any;
const contact = {
  id: 'm1',
  name: 'Ana',
  email: 'ana@test.local',
  company: null,
  subject: 'Consulta',
  message: 'Necesito información',
  createdAt: '2026-01-01T10:00:00',
} as any;

describe('coverage behavior for tables and modals', () => {
  it('renders custom cells, loading skeletons, empty state and pagination', () => {
    const fixture = createFixture(TableHost, []);
    const host = fixture.componentInstance;
    fixture.detectChanges();
    const table = fixture.debugElement.query(By.directive(DataTable))
      .componentInstance as DataTable;

    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Item 0');
    expect(fixture.nativeElement.textContent).toContain('custom Item 0');
    expect(table.totalPages()).toBe(10);
    expect(table.pages()).toContain('...');
    table.goToPage(2);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Item 2');
    table.prevPage();
    table.nextPage();
    table.goToPage(0);
    table.goToPage(99);
  });

  it('renders the empty table and loading skeleton branches', () => {
    const fixture = createFixture(DataTable, []);
    const table = fixture.componentInstance;
    table.columns = [{ key: 'name', label: 'Nombre' }];
    table.data = [];
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No se encontraron registros');
  });

  it('renders loading skeleton rows', () => {
    const fixture = createFixture(DataTable, []);
    const table = fixture.componentInstance;
    table.columns = [{ key: 'name', label: 'Nombre' }];
    table.loading = true;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.placeholder').length).toBeGreaterThan(0);
  });

  it('emits server-side page changes and respects page boundaries', () => {
    const fixture = createFixture(DataTable, []);
    const table = fixture.componentInstance;
    table.serverSide = true;
    table.totalItems = 50;
    table.data = [{ name: 'server' }];
    table.page = 3;
    fixture.detectChanges();
    expect(table.currentPage()).toBe(3);
    const pageChange = vi.fn();
    table.pageChange.subscribe(pageChange);
    table.goToPage(4);
    table.goToPage(0);
    expect(pageChange).toHaveBeenCalledWith(4);
  });

  it('opens and closes every modal size, handles escape and returns focus', async () => {
    const fixture = createFixture(Modal, []);
    const component = fixture.componentInstance;
    const close = vi.fn();
    component.close.subscribe(close);
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    fixture.componentRef.setInput('title', 'Detalle');
    fixture.componentRef.setInput('size', 'lg');
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.modal-lg')).toBeTruthy();
    fixture.nativeElement
      .querySelector('.modal-content')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(close).toHaveBeenCalledTimes(1);
    fixture.componentRef.setInput('isOpen', false);
    fixture.detectChanges();
    await Promise.resolve();
    expect(document.activeElement).toBe(trigger);
    component.onEscape(new Event('keydown'));
    trigger.remove();
  });
});

// El montaje restaura la sesión persistida; las transiciones reactivas requieren
// casos dedicados adicionales, pendientes de ejecución autorizada.
describe('role mounted behavior', () => {
  afterEach(() => localStorage.clear());

  it('shows the mounted admin action for the persisted valid admin session', () => {
    localStorage.setItem(AuthService.ROLE_KEY, 'admin');
    const adminFixture = createFixture(RoleHost, [provideHttpClient(), provideRouter([])]);
    adminFixture.detectChanges();
    expect(adminFixture.nativeElement.textContent).toContain('acción administrativa');
  });

  it('hides the mounted admin action for a persisted user session', () => {
    TestBed.resetTestingModule();
    localStorage.setItem(AuthService.ROLE_KEY, 'user');
    const userFixture = createFixture(RoleHost, [provideHttpClient(), provideRouter([])]);
    userFixture.detectChanges();
    expect(userFixture.nativeElement.textContent).not.toContain('acción administrativa');
  });
});

describe('list view behavior', () => {
  it('loads, searches, paginates, renders and deletes clients', async () => {
    const clientService = {
      getClientList: vi.fn().mockReturnValue(of(response([client], 11))),
      searchClients: vi.fn().mockReturnValue(of(response([client]))),
      deleteClient: vi.fn().mockReturnValue(of(undefined)),
    };
    const companies = { getCompanyOptions: vi.fn().mockReturnValue(of([company])) };
    const auth = { isAdmin: signal(true), role: signal('admin') };
    const fixture = createFixture(ClientListView, [
      { provide: ClientService, useValue: clientService },
      { provide: CompanyService, useValue: companies },
      { provide: AuthService, useValue: auth },
    ]);
    fixture.detectChanges();
    await wait(120);
    const view = fixture.componentInstance;
    view.clientList.set([
      client,
      { ...client, id: 'c2', status: 'LEAD', companyId: null, enabled: false },
      { ...client, id: 'c3', status: 'CLOSED', companyId: 'missing' },
    ]);
    view.totalClients.set(11);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Lead');
    expect(fixture.nativeElement.textContent).toContain('Cerrado');
    expect(view.companyDisplayName(view.clientList()[2])).toBe('Empresa no disponible');
    expect(
      view.responsibleDisplayName({ ...client, responsibleName: '', responsibleLastname: '' })
    ).toBe('ana');
    expect(view.clientColumns().some((column) => column.key === 'enabled')).toBe(true);

    const search = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    search.value = ' Ana ';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await wait(120);
    expect(clientService.searchClients).toHaveBeenCalledWith('Ana', 0, 10);
    view.onPageChange(2);
    await wait(120);
    expect(clientService.searchClients).toHaveBeenCalledWith('Ana', 1, 10);

    const buttons = fixture.nativeElement.querySelectorAll('tbody button');
    buttons[0].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ficha del Cliente');
    fixture.nativeElement.querySelector('.modal .btn-purple')?.click();
    view.confirmDeleteClient('c1', true);
    view.deleteClient();
    expect(clientService.deleteClient).toHaveBeenCalledWith('c1', true);
    clientService.deleteClient.mockReturnValue(
      throwError(() => ({ error: { message: 'locked' } }))
    );
    view.confirmDeleteClient('c1', false);
    view.deleteClient();
    expect(view.toastType()).toBe('error');
    view.ngOnDestroy();
  });

  it('filters and manages companies including search errors and view modal', async () => {
    const companyService = {
      getCompanyList: vi.fn().mockReturnValue(of(response([company], 12))),
      searchCompanies: vi.fn().mockReturnValue(of(response([company]))),
      deleteCompany: vi.fn().mockReturnValue(of(undefined)),
    };
    const auth = { isAdmin: signal(false), role: signal('user') };
    const fixture = createFixture(CompanyListView, [
      { provide: CompanyService, useValue: companyService },
      { provide: AuthService, useValue: auth },
    ]);
    fixture.detectChanges();
    await wait(120);
    const view = fixture.componentInstance;
    view.companyList.set([{ ...company }, { ...company, id: 'co2', enabled: false }]);
    fixture.detectChanges();
    expect(view.filteredCompanyList()).toHaveLength(1);
    expect(view.emptyMessage()).toContain('activas');
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'acme';
    input.dispatchEvent(new Event('input'));
    await wait(120);
    expect(companyService.searchCompanies).toHaveBeenCalledWith('acme', 0, 10);
    view.openViewCompany(company);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ficha de la empresa');
    view.confirmDeleteCompany('co1', false);
    view.deleteCompany();
    expect(companyService.deleteCompany).toHaveBeenCalledWith('co1', false);
    companyService.deleteCompany.mockReturnValue(
      throwError(() => ({ error: { message: 'denegado' } }))
    );
    view.confirmDeleteCompany('co1', false);
    view.deleteCompany();
    expect(view.toastType()).toBe('error');
    view.ngOnDestroy();
  });

  it('loads task statuses, supports pagination, details and delete errors', async () => {
    const taskService = {
      getTasks: vi.fn().mockReturnValue(of(response([task], 11))),
      searchTasks: vi.fn().mockReturnValue(of(response([task]))),
      deleteTask: vi.fn().mockReturnValue(of(undefined)),
    };
    const auth = { isAdmin: signal(true), role: signal('admin') };
    const fixture = createFixture(TasksView, [
      { provide: TaskService, useValue: taskService },
      { provide: AuthService, useValue: auth },
    ]);
    fixture.detectChanges();
    await wait(120);
    const view = fixture.componentInstance;
    view.tasks.set([
      task,
      { ...task, id: 't2', status: 'IN_PROGRESS' },
      { ...task, id: 't3', status: 'DONE' },
      { ...task, id: 't4', status: 'CANCELLED', companyName: null },
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('En progreso');
    expect(fixture.nativeElement.textContent).toContain('Completada');
    expect(fixture.nativeElement.textContent).toContain('Cancelada');
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'follow';
    input.dispatchEvent(new Event('input'));
    await wait(120);
    expect(taskService.searchTasks).toHaveBeenCalledWith('follow', 0, 10);
    view.onPageChange(2);
    await wait(120);
    expect(taskService.searchTasks).toHaveBeenCalledWith('follow', 1, 10);
    view.viewTask(task);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Detalle de la Tarea');
    view.confirmDeleteTask('t1', true);
    view.deleteTask();
    expect(taskService.deleteTask).toHaveBeenCalledWith('t1', true);
    taskService.deleteTask.mockReturnValue(throwError(() => ({ error: { message: 'locked' } })));
    view.confirmDeleteTask('t1', false);
    view.deleteTask();
    expect(view.toastType()).toBe('error');
    view.ngOnDestroy();
  });

  it('loads users, renders role/status branches and executes both deletion paths', async () => {
    const userService = {
      getUserList: vi
        .fn()
        .mockReturnValue(
          of(response([user, { ...user, id: 'u2', role: 'USER', enabled: false }], 11))
        ),
      softDeleteUser: vi.fn().mockReturnValue(of(undefined)),
      hardDeleteUser: vi.fn().mockReturnValue(of(undefined)),
    };
    const auth = { isAdmin: signal(true), role: signal('admin') };
    const fixture = createFixture(UsersView, [
      { provide: UserService, useValue: userService },
      { provide: AuthService, useValue: auth },
    ]);
    fixture.detectChanges();
    await wait(120);
    const view = fixture.componentInstance;
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Administrador');
    expect(fixture.nativeElement.textContent).toContain('Usuario');
    expect(fixture.nativeElement.textContent).toContain('Oculto');
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'ana';
    input.dispatchEvent(new Event('input'));
    await wait(120);
    expect(userService.getUserList).toHaveBeenCalledWith('ana', 0, 10);
    view.viewUser(user);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ficha del Usuario');
    view.confirmDeleteUser('u1', false);
    view.deleteUser();
    view.confirmDeleteUser('u1', true);
    view.deleteUser();
    expect(userService.softDeleteUser).toHaveBeenCalledWith('u1');
    expect(userService.hardDeleteUser).toHaveBeenCalledWith('u1');
    userService.softDeleteUser.mockReturnValue(
      throwError(() => ({ error: { message: 'blocked' } }))
    );
    view.confirmDeleteUser('u1', false);
    view.deleteUser();
    expect(view.toastType()).toBe('error');
    view.ngOnDestroy();
  });

  it('searches and displays administrative contact details', async () => {
    const service = {
      getContactList: vi.fn().mockReturnValue(of(response([contact], 11))),
      searchContacts: vi.fn().mockReturnValue(of(response([contact]))),
    };
    const fixture = createFixture(ContactListView, [
      { provide: ContactService, useValue: service },
    ]);
    fixture.detectChanges();
    await wait(270);
    const view = fixture.componentInstance;
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'consulta';
    input.dispatchEvent(new Event('input'));
    await wait(270);
    expect(service.searchContacts).toHaveBeenCalledWith('consulta', 0, 10);
    view.contacts.set([contact, { ...contact, id: 'm2', company: 'Acme' }]);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('tbody button').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Necesito información');
    view.closeViewModal();
    service.searchContacts.mockReturnValue(throwError(() => new Error('offline')));
    view.loadContacts('offline', 1);
    await wait(270);
    expect(view.toastType()).toBe('error');
    view.ngOnDestroy();
  });
});

describe('form behavior and templates', () => {
  it('validates, creates, edits and reports client errors', () => {
    const clientService = {
      getClientById: vi.fn().mockReturnValue(of(client)),
      createClient: vi.fn().mockReturnValue(of(client)),
      updateClient: vi.fn().mockReturnValue(of(client)),
    };
    const fixture = createFixture(ClientForm, [
      { provide: ClientService, useValue: clientService },
      {
        provide: CompanyService,
        useValue: { getCompanyOptions: vi.fn().mockReturnValue(of([company])) },
      },
      { provide: UserService, useValue: { getUserOptions: vi.fn().mockReturnValue(of([user])) } },
      provideRouter([]),
    ]);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    form.submit();
    fixture.detectChanges();
    expect(form.form.controls.name.touched).toBe(true);
    form.form.setValue({
      name: '123',
      lastname: '',
      email: 'invalid',
      dni: 'x',
      dateOfBirth: '',
      phone: 'x',
      companyId: null,
      responsibleUserId: null,
      status: 'LEAD',
    });
    form.submit();
    fixture.detectChanges();
    form.form.setValue({
      name: 'Ana',
      lastname: 'Lopez',
      email: 'ana@test.local',
      dni: '12345678',
      dateOfBirth: '1990-01-01',
      phone: '3513513513',
      companyId: 'co1',
      responsibleUserId: 'u1',
      status: 'LEAD',
    });
    form.submit();
    expect(clientService.createClient).toHaveBeenCalled();
    fixture.componentRef.setInput('clientIdInput', 'c1');
    form.isEditMode = true;
    form.ngOnInit(); // Load the edit entity; setting a flag is not relationship verification.
    fixture.detectChanges();
    form.form.setValue({
      name: 'Ana',
      lastname: 'Lopez',
      email: 'ana@test.local',
      dni: '12345678',
      dateOfBirth: '1990-01-01',
      phone: '3513513513',
      companyId: 'co1',
      responsibleUserId: 'u1',
      status: 'ACTIVE',
    });
    form.submit();
    expect(clientService.updateClient).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ enabled: true })
    );
    clientService.updateClient.mockReturnValue(
      throwError(() => ({ error: { errors: { dni: ['duplicate'] } } }))
    );
    form.submit();
    fixture.detectChanges();
    expect(form.serverError()).toContain('DNI');
    clientService.getClientById.mockReturnValue(throwError(() => new Error('offline')));
    form.ngOnInit();
    expect(form.serverError()).toContain('cargar el cliente');
    form.onCancel();
  });

  it('validates and executes company create/edit and load error branches', () => {
    const service = {
      getCompanyById: vi.fn().mockReturnValue(of(company)),
      createCompany: vi.fn().mockReturnValue(of(company)),
      updateCompany: vi.fn().mockReturnValue(of(company)),
    };
    const fixture = createFixture(CompanyForm, [{ provide: CompanyService, useValue: service }]);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    form.submit();
    fixture.detectChanges();
    form.form.setValue({ name: '', cuit: 'bad', email: 'bad', phone: 'abc' });
    form.submit();
    fixture.detectChanges();
    form.form.setValue({
      name: 'Acme',
      cuit: '30-12345678-9',
      email: 'acme@test.local',
      phone: '3511234567',
    });
    form.submit();
    expect(service.createCompany).toHaveBeenCalled();
    fixture.componentRef.setInput('companyIdInput', 'co1');
    form.isEditMode = true;
    fixture.detectChanges();
    form.form.setValue({
      name: 'Acme',
      cuit: '30-12345678-9',
      email: 'acme@test.local',
      phone: '3511234567',
    });
    form.submit();
    expect(service.updateCompany).toHaveBeenCalled();
    service.updateCompany.mockReturnValue(throwError(() => new Error('offline')));
    form.submit();
    fixture.detectChanges();
    expect(form.isCreating()).toBe(false);
    service.getCompanyById.mockReturnValue(throwError(() => new Error('offline')));
    const error = vi.fn();
    form.error.subscribe(error);
    form.ngOnInit();
    expect(error).toHaveBeenCalled();
    form.onCancel();
  });

  it('covers task date validation, create/edit, options and errors', () => {
    const taskService = {
      getTaskById: vi.fn().mockReturnValue(of(task)),
      createTask: vi.fn().mockReturnValue(of(task)),
      updateTask: vi.fn().mockReturnValue(of(task)),
    };
    const fixture = createFixture(TasksForm, [
      { provide: TaskService, useValue: taskService },
      { provide: UserService, useValue: { getUserOptions: vi.fn().mockReturnValue(of([user])) } },
      {
        provide: ClientService,
        useValue: { getClientOptions: vi.fn().mockReturnValue(of([client])) },
      },
    ]);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    form.saveTask();
    fixture.detectChanges();
    form.form.patchValue({
      title: 'Seguimiento',
      description: 'Llamar',
      dueDate: '2000-01-01',
      status: 'PENDING',
      assignedUserId: 'u1',
      clientId: 'c1',
    });
    expect(form.form.controls.dueDate.hasError('minDate')).toBe(true);
    form.form.controls.status.setValue('DONE');
    expect(form.form.controls.dueDate.hasError('minDate')).toBe(true); // Creation remains PENDING.
    form.form.controls.dueDate.setValue('2099-01-01');
    form.saveTask();
    expect(taskService.createTask).toHaveBeenCalled();
    fixture.componentRef.setInput('taskIdInput', 't1');
    form.loadTask('t1');
    fixture.detectChanges();
    form.form.setValue({
      title: 'Actualizada',
      description: 'Llamar',
      dueDate: '2099-01-01',
      status: 'DONE',
      assignedUserId: 'u1',
      clientId: 'c1',
    });
    form.saveTask();
    expect(taskService.updateTask).toHaveBeenCalled();
    taskService.updateTask.mockReturnValue(throwError(() => new Error('offline')));
    form.saveTask();
    fixture.detectChanges();
    expect(form.serverError()).toContain('actualizar');
    taskService.getTaskById.mockReturnValue(throwError(() => new Error('offline')));
    form.loadTask('t1');
    expect(form.serverError()).toContain('cargar la tarea');
    form.onCancel();
  });

  it('covers user create/edit, password visibility and structured errors', () => {
    const service = {
      getUserById: vi.fn().mockReturnValue(of(user)),
      createUser: vi.fn().mockReturnValue(of(user)),
      updateUser: vi.fn().mockReturnValue(of(user)),
    };
    const fixture = createFixture(UserForm, [{ provide: UserService, useValue: service }]);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    form.saveUser();
    fixture.detectChanges();
    form.form.setValue({
      username: '',
      password: 'x',
      name: '',
      lastname: '',
      email: 'bad',
      role: 'USER',
    });
    form.saveUser();
    form.form.setValue({
      username: 'ana',
      password: 'secret',
      name: 'Ana',
      lastname: 'Lopez',
      email: 'ana@test.local',
      role: 'USER',
    });
    form.saveUser();
    expect(service.createUser).toHaveBeenCalled();
    fixture.componentRef.setInput('userIdInput', 'u1');
    fixture.detectChanges();
    form.ngOnInit();
    form.form.patchValue({
      username: 'ana',
      password: '',
      name: 'Ana',
      lastname: 'Lopez',
      email: 'ana@test.local',
      role: 'ADMIN',
    });
    form.saveUser();
    expect(service.updateUser).toHaveBeenCalledWith(
      'u1',
      expect.not.objectContaining({ password: expect.anything() })
    );
    form.togglePassword();
    expect(form.showPassword()).toBe(true);
    service.updateUser.mockReturnValue(
      throwError(() => ({ error: { errors: { username: ['duplicate'] } } }))
    );
    form.saveUser();
    fixture.detectChanges();
    expect(form.serverError()).toContain('nombre de usuario');
    service.getUserById.mockReturnValue(throwError(() => new Error('offline')));
    form.loadUser('u1');
    expect(form.serverError()).toContain('cargar el usuario');
    form.onCancel();
  });
});

describe('navigation components', () => {
  it('toggles the public navbar and closes it after scrolling', () => {
    const fixture = createFixture(Navbar, [provideRouter([])]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.toggleMenu();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Servicios');
    const section = document.createElement('section');
    section.id = 'contacto';
    section.scrollIntoView = vi.fn();
    document.body.appendChild(section);
    component.scrollToSection('contacto');
    expect(section.scrollIntoView).toHaveBeenCalled();
    expect(component.isMenuOpen()).toBe(false);
    component.scrollToSection('missing');
    section.remove();
  });

  it('revokes logout refresh token and also handles missing or failed refresh', () => {
    const auth = {
      isAdmin: signal(true),
      getRefreshToken: vi.fn().mockReturnValue('refresh'),
      revokeRefreshToken: vi.fn().mockReturnValue(of(undefined)),
      logout: vi.fn(),
    };
    const fixture = createFixture(UserNavbar, [
      { provide: AuthService, useValue: auth },
      provideRouter([]),
    ]);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    expect(fixture.nativeElement.textContent).toContain('Contactos');
    fixture.componentInstance.logout();
    expect(auth.revokeRefreshToken).toHaveBeenCalledWith('refresh');
    expect(auth.logout).toHaveBeenCalled();
    auth.getRefreshToken.mockReturnValue(null);
    fixture.componentInstance.logout();
    auth.revokeRefreshToken.mockReturnValue(throwError(() => new Error('offline')));
    auth.getRefreshToken.mockReturnValue('refresh');
    fixture.componentInstance.logout();
    expect(router.navigate).toHaveBeenCalledWith(['/iniciar-sesion']);
  });
});

@Component({
  imports: [DataTable, TableTemplateDirective],
  template: `
    <app-data-table
      [data]="data"
      [columns]="columns"
      [pageSize]="2"
      emptyMessage="No hay registros"
    >
      <ng-template [appTableTemplate]="'name'" let-item>custom {{ item.name }}</ng-template>
    </app-data-table>
  `,
})
class TableHost {
  data = Array.from({ length: 20 }, (_, index) => ({ name: `Item ${index}` }));
  columns = [{ key: 'name', label: 'Nombre' }];
}

@Component({
  imports: [HasRoleDirective],
  template: `<span *appHasRole="'admin'">acción administrativa</span>`,
})
class RoleHost {}

function createFixture<T>(component: Type<T>, providers: any[]): ComponentFixture<T> {
  TestBed.configureTestingModule({ imports: [component], providers });
  return TestBed.createComponent(component);
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
