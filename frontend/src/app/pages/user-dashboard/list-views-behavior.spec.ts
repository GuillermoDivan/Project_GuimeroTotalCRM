import { computed, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ClientListView } from './client/client-list-view/client-list-view';
import { CompanyListView } from './company/company-list-view/company-list-view';
import { TasksView } from './tasks/tasks-view/tasks-view';
import { UsersView } from './user/users-view/users-view';
import { ContactListView } from './contact/contact-list-view/contact-list-view';
import { ClientService } from '../../services/client/client-service';
import { CompanyService } from '../../services/company/company-service';
import { TaskService } from '../../services/task/task-service';
import { UserService } from '../../services/users/user-service';
import { ContactService } from '../../services/contact/contact-service';
import { AuthService } from '../../services/auth/auth.service';

describe('active list views', () => {
  it('filters clients for regular users and manages client modals/deletion', () => {
    const role = signal(false);
    const clientService = { deleteClient: vi.fn().mockReturnValue(of(undefined)) };
    const companyService = { getCompanyOptions: vi.fn() };
    const fixture = createListFixture(ClientListView, [
      { provide: ClientService, useValue: clientService },
      { provide: CompanyService, useValue: companyService },
      {
        provide: AuthService,
        useValue: { isAdmin: role, role: computed(() => (role() ? 'admin' : 'user')) },
      },
    ]);
    const view = fixture.componentInstance;
    view.clientList.set([
      {
        id: 'c1',
        name: 'Ana',
        lastname: 'Lopez',
        enabled: true,
        companyId: null,
        responsibleUsername: 'ana',
      } as any,
      { id: 'c2', enabled: false } as any,
    ]);
    expect(view.filteredClientList()).toHaveLength(1);
    expect(view.emptyMessage()).toContain('activos');
    expect(view.clientDisplayName(view.clientList()[0])).toBe('Ana Lopez');
    expect(view.companyDisplayName(view.clientList()[0])).toBe('Sin empresa');
    view.openNewClient();
    expect(view.isClientModalOpen()).toBe(true);
    view.confirmDeleteClient('c1', true);
    view.deleteClient();
    expect(clientService.deleteClient).toHaveBeenCalledWith('c1', true);
    role.set(true);
    expect(view.clientColumns().some((column) => column.key === 'enabled')).toBe(true);
  });

  it('manages company list visibility, selection and deletion', () => {
    const role = signal(true);
    const companyService = { deleteCompany: vi.fn().mockReturnValue(of(undefined)) };
    const fixture = createListFixture(CompanyListView, [
      { provide: CompanyService, useValue: companyService },
      {
        provide: AuthService,
        useValue: { isAdmin: role, role: computed(() => (role() ? 'admin' : 'user')) },
      },
    ]);
    const view = fixture.componentInstance;
    view.companyList.set([
      { id: 'co1', name: 'Acme', enabled: true } as any,
      { id: 'co2', enabled: false } as any,
    ]);
    expect(view.filteredCompanyList()).toHaveLength(2);
    view.openViewCompany(view.companyList()[0]);
    expect(view.selectedCompany()?.id).toBe('co1');
    view.confirmDeleteCompany('co1', false);
    view.deleteCompany();
    expect(companyService.deleteCompany).toHaveBeenCalledWith('co1', false);
  });

  it('manages task selection, visibility and deletion', () => {
    const role = signal(false);
    const taskService = { deleteTask: vi.fn().mockReturnValue(of(undefined)) };
    const fixture = createListFixture(TasksView, [
      { provide: TaskService, useValue: taskService },
      {
        provide: AuthService,
        useValue: { isAdmin: role, role: computed(() => (role() ? 'admin' : 'user')) },
      },
    ]);
    const view = fixture.componentInstance;
    view.tasks.set([{ id: 't1', enabled: true } as any, { id: 't2', enabled: false } as any]);
    expect(view.visibleTasks()).toHaveLength(1);
    view.editTask(view.tasks()[0]);
    expect(view.selectedTaskId()).toBe('t1');
    view.confirmDeleteTask('t1', true);
    view.deleteTask();
    expect(taskService.deleteTask).toHaveBeenCalledWith('t1', true);
  });

  it('supports soft and hard user deletion and user selection', () => {
    const role = signal(true);
    const userService = {
      softDeleteUser: vi.fn().mockReturnValue(of(undefined)),
      hardDeleteUser: vi.fn().mockReturnValue(of(undefined)),
    };
    const fixture = createListFixture(UsersView, [
      { provide: UserService, useValue: userService },
      {
        provide: AuthService,
        useValue: { isAdmin: role, role: computed(() => (role() ? 'admin' : 'user')) },
      },
    ]);
    const view = fixture.componentInstance;
    view.users.set([{ id: 'u1', enabled: true } as any]);
    view.viewUser(view.users()[0]);
    expect(view.selectedUser()?.id).toBe('u1');
    view.confirmDeleteUser('u1', false);
    view.deleteUser();
    expect(userService.softDeleteUser).toHaveBeenCalledWith('u1');
    view.confirmDeleteUser('u1', true);
    view.deleteUser();
    expect(userService.hardDeleteUser).toHaveBeenCalledWith('u1');
  });

  it('opens and closes a contact detail modal', () => {
    const fixture = createListFixture(ContactListView, [{ provide: ContactService, useValue: {} }]);
    const view = fixture.componentInstance;
    const contact = { id: 'm1', subject: 'Consulta' } as any;
    view.viewContact(contact);
    expect(view.isViewModalOpen()).toBe(true);
    expect(view.selectedContact()).toBe(contact);
    view.closeViewModal();
    expect(view.selectedContact()).toBeNull();
  });
});

function createListFixture<T>(component: Type<T>, providers: any[]) {
  TestBed.configureTestingModule({ imports: [component], providers });
  return TestBed.createComponent(component);
}
