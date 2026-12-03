import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { TasksForm } from './tasks-form';
import { TaskService } from '../../../../services/task/task-service';
import { UserService } from '../../../../services/users/user-service';
import { ClientService } from '../../../../services/client/client-service';

describe('TasksForm', () => {
  let fixture: ComponentFixture<TasksForm>;
  let component: TasksForm;
  const taskService = {
    getTaskById: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
  };
  const userService = { getUserOptions: vi.fn() };
  const clientService = { getClientOptions: vi.fn() };
  const futureDate = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  beforeEach(async () => {
    taskService.getTaskById.mockReset();
    taskService.createTask.mockReset();
    taskService.updateTask.mockReset();
    userService.getUserOptions.mockReset().mockReturnValue(of([{ id: 'u1', enabled: true }]));
    clientService.getClientOptions.mockReset().mockReturnValue(of([{ id: 'c1', enabled: true }]));
    await TestBed.configureTestingModule({
      imports: [TasksForm],
      providers: [
        { provide: TaskService, useValue: taskService },
        { provide: UserService, useValue: userService },
        { provide: ClientService, useValue: clientService },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TasksForm);
    component = fixture.componentInstance;
  });

  it('loads options and rejects past dates for pending tasks', () => {
    fixture.detectChanges();
    expect(userService.getUserOptions).toHaveBeenCalled();
    expect(clientService.getClientOptions).toHaveBeenCalled();
    component.form.patchValue({
      title: 'Follow up',
      description: 'Call client',
      dueDate: '2000-01-01',
      status: 'PENDING',
      assignedUserId: 'u1',
      clientId: 'c1',
    });
    expect(component.form.controls.dueDate.hasError('minDate')).toBe(true);
    component.form.controls.status.setValue('DONE');
    expect(component.form.controls.dueDate.hasError('minDate')).toBe(true); // Create is always PENDING.
  });

  it('creates a task, resets the form and emits saved', () => {
    fixture.detectChanges();
    taskService.createTask.mockReturnValue(of({ id: 't1' }));
    const saved = vi.fn();
    component.saved.subscribe(saved);
    component.form.setValue({
      title: 'Follow up',
      description: 'Call client',
      dueDate: futureDate(),
      status: 'PENDING',
      assignedUserId: 'u1',
      clientId: 'c1',
    });
    component.saveTask();
    expect(taskService.createTask).toHaveBeenCalledWith({
      title: 'Follow up',
      description: 'Call client',
      dueDate: futureDate(),
      assignedUserId: 'u1',
      clientId: 'c1',
    });
    expect(saved).toHaveBeenCalled();
    expect(component.form.controls.title.value).toBe('');
    expect(component.isCreating()).toBe(false);
  });

  it('loads and updates an existing task, including the enabled flag', () => {
    taskService.getTaskById.mockReturnValue(
      of({
        id: 't1',
        title: 'Old',
        description: 'Description',
        dueDate: futureDate(),
        status: 'IN_PROGRESS',
        assignedUserId: 'u1',
        clientId: 'c1',
        enabled: false,
      })
    );
    fixture.componentRef.setInput('taskIdInput', 't1');
    fixture.detectChanges();
    expect(component.form.controls.title.value).toBe('Old');
    expect(component.editingEnabled()).toBe(false);

    taskService.updateTask.mockReturnValue(of({ id: 't1' }));
    const saved = vi.fn();
    component.saved.subscribe(saved);
    component.form.controls.title.setValue('Updated');
    component.saveTask();
    expect(taskService.updateTask).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({
        title: 'Updated',
        status: 'IN_PROGRESS',
        enabled: false,
      })
    );
    expect(saved).toHaveBeenCalled();
  });

  it('reports loading and save errors without leaving the creating state', () => {
    userService.getUserOptions.mockReturnValue(throwError(() => new Error('users')));
    clientService.getClientOptions.mockReturnValue(throwError(() => new Error('clients')));
    fixture.detectChanges();
    expect(component.serverError()).toContain('clientes disponibles');
    // Failed option loads cannot authorize a write. Explicitly reload successful enabled options.
    userService.getUserOptions.mockReturnValue(of([{ id: 'u1', enabled: true }]));
    clientService.getClientOptions.mockReturnValue(of([{ id: 'c1', enabled: true }]));
    component.loadUsers();
    component.loadClients();
    component.form.setValue({
      title: 'Follow up',
      description: 'Call client',
      dueDate: futureDate(),
      status: 'PENDING',
      assignedUserId: 'u1',
      clientId: 'c1',
    });
    taskService.createTask.mockReturnValue(throwError(() => new Error('save')));
    component.saveTask();
    expect(component.serverError()).toContain('crear la tarea');
    expect(component.isCreating()).toBe(false);
  });
});
