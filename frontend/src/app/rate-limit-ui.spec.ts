import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { throwError } from 'rxjs';
import { AuthService } from './services/auth/auth.service';
import { ContactService } from './services/contact/contact-service';
import { ClientService } from './services/client/client-service';
import { CompanyService } from './services/company/company-service';
import { UserService } from './services/users/user-service';
import { TaskService } from './services/task/task-service';
import { RateLimitService } from './services/rate-limit.service';
import { Login } from './pages/auth/login/login';
import { Register } from './pages/auth/register/register';
import { VerifyEmail } from './pages/auth/verify-email/verify-email';
import { Contact } from './pages/landing/contact/contact';
import { ClientForm } from './pages/user-dashboard/client/client-form/client-form';
import { CompanyForm } from './pages/user-dashboard/company/company-form/company-form';
import { UserForm } from './pages/user-dashboard/user/user-form/user-form';
import { TasksForm } from './pages/user-dashboard/tasks/tasks-form/tasks-form';

describe('429 UI loading and shared notification ownership', () => {
  const error = new HttpErrorResponse({
    status: 429,
    headers: new HttpHeaders({ 'Retry-After': '3' }),
  });
  const limited = () => vi.fn(() => throwError(() => error));
  let auth: {
    login: ReturnType<typeof limited>;
    register: ReturnType<typeof limited>;
    verifyEmail: ReturnType<typeof limited>;
    resendVerification: ReturnType<typeof limited>;
  };
  let contacts: { createContact: ReturnType<typeof limited> };
  let clients: { createClient: ReturnType<typeof limited> };
  let companies: { createCompany: ReturnType<typeof limited> };
  let users: { createUser: ReturnType<typeof limited> };
  let tasks: { createTask: ReturnType<typeof limited> };
  beforeEach(() => {
    auth = {
      login: limited(),
      register: limited(),
      verifyEmail: limited(),
      resendVerification: limited(),
    };
    contacts = { createContact: limited() };
    clients = { createClient: limited() };
    companies = { createCompany: limited() };
    users = { createUser: limited() };
    tasks = { createTask: limited() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: ContactService, useValue: contacts },
        { provide: ClientService, useValue: clients },
        { provide: CompanyService, useValue: companies },
        { provide: UserService, useValue: users },
        { provide: TaskService, useValue: tasks },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: () => 'token' } } },
        },
      ],
    });
  });
  const instance = <T>(type: new () => T): T => TestBed.runInInjectionContext(() => new type());

  it('releases login/register/resend/contact loading without local duplicate messages or success', () => {
    const login = instance(Login);
    login.loginForm.setValue({ email: 'user@example.test', password: 'secret123' });
    login.onSubmit();
    expect(login.isLoading()).toBe(false);
    expect(login.errorMessage()).toBeNull();
    login.resendVerification();
    expect(login.resendLoading()).toBe(false);
    expect(login.resendMessage()).toBeNull();
    const register = instance(Register);
    register.registerForm.setValue({
      name: 'Ana',
      lastname: 'Gomez',
      username: 'user',
      email: 'user@example.test',
      password: 'secret123',
      confirmPassword: 'secret123',
    });
    register.onSubmit();
    expect(register.loading()).toBe(false);
    expect(register.toastOpen()).toBe(false);
    const contact = instance(Contact);
    contact.formData = {
      name: 'Ana',
      email: 'user@example.test',
      subject: 'Consulta',
      message: 'Mensaje',
    };
    contact.handleSubmit({ valid: true, resetForm: vi.fn() } as any);
    expect(contact.isSubmitting()).toBe(false);
    expect(contact.toastOpen()).toBe(false);
  });

  it('keeps confirmation pending rather than successful or invalid-token and guards manual retry', () => {
    const verify = instance(VerifyEmail);
    verify.ngOnInit();
    expect(verify.state()).toBe('error');
    expect(verify.retryable()).toBe(true);
    expect(verify.message()).toContain('pendiente');
    TestBed.inject(RateLimitService).notify(
      'POST',
      'http://localhost:8080/api/auth/verify-email',
      error
    );
    verify.verify();
    expect(auth.verifyEmail).toHaveBeenCalledOnce();
  });

  it('releases every dashboard create loading without duplicate errors or emitting saved', () => {
    const client = instance(ClientForm);
    client.form.setValue({
      name: 'Ana',
      lastname: 'Gomez',
      email: 'user@example.test',
      dni: '12345678',
      dateOfBirth: '1990-01-01',
      phone: '1234567890',
      companyId: null,
      responsibleUserId: '11111111-1111-1111-1111-111111111111',
      status: 'LEAD',
    });
    const company = instance(CompanyForm);
    company.form.setValue({
      name: 'Acme',
      cuit: '20-12345678-3',
      email: 'acme@example.test',
      phone: '123456',
    });
    const user = instance(UserForm);
    user.form.setValue({
      name: 'Ana',
      lastname: 'Gomez',
      username: 'user',
      password: 'secret123',
      email: 'user@example.test',
      role: 'USER',
    });
    const task = instance(TasksForm);
    task.form.setValue({
      title: 'Tarea',
      description: 'Descripción',
      dueDate: '2099-01-01',
      assignedUserId: '11111111-1111-1111-1111-111111111111',
      clientId: '22222222-2222-2222-2222-222222222222',
      status: 'PENDING',
    });
    // This method-level test must satisfy relation eligibility before reaching the 429 write stub.
    const eligibleUser = { id: '11111111-1111-1111-1111-111111111111', enabled: true } as any;
    client.users.set([eligibleUser]);
    task.users.set([eligibleUser]);
    task.clients.set([{ id: '22222222-2222-2222-2222-222222222222', enabled: true } as any]);
    for (const form of [client, company, user, task]) {
      expect(form.form.valid).toBe(true);
      vi.spyOn(form.saved, 'emit');
    }
    client.submit();
    company.submit();
    user.saveUser();
    task.saveTask();
    for (const form of [client, company, user, task]) {
      expect(form.isCreating()).toBe(false);
      expect(form.saved.emit).not.toHaveBeenCalled();
    }
    expect(client.serverError()).toBe('');
    expect(user.serverError()).toBe('');
    expect(task.serverError()).toBe('');
    expect(clients.createClient).toHaveBeenCalledOnce();
    expect(companies.createCompany).toHaveBeenCalledOnce();
    expect(users.createUser).toHaveBeenCalledOnce();
    expect(tasks.createTask).toHaveBeenCalledOnce();
  });
});
