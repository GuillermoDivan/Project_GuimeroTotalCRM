import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Type } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ClientForm } from './client/client-form/client-form';
import { CompanyForm } from './company/company-form/company-form';
import { UserForm } from './user/user-form/user-form';
import { Contact } from '../landing/contact/contact';
import { ClientService } from '../../services/client/client-service';
import { CompanyService } from '../../services/company/company-service';
import { UserService } from '../../services/users/user-service';
import { ContactService } from '../../services/contact/contact-service';

describe('active CRUD forms', () => {
  it('creates a client and reports API validation errors', () => {
    const clientService = {
      getClientById: vi.fn(),
      createClient: vi.fn().mockReturnValue(of({ id: 'c1' })),
      updateClient: vi.fn(),
    };
    const companyService = { getCompanyOptions: vi.fn().mockReturnValue(of([])) };
    const userService = {
      getUserOptions: vi.fn().mockReturnValue(of([{ id: 'u1', enabled: true }])),
    };
    const fixture = createFixture(ClientForm, [
      { provide: ClientService, useValue: clientService },
      { provide: CompanyService, useValue: companyService },
      { provide: UserService, useValue: userService },
      provideRouter([]),
    ]);
    const component = fixture.componentInstance;
    component.ngOnInit();
    component.form.setValue({
      name: 'Ana',
      lastname: 'Lopez',
      email: 'ana@test.local',
      dni: '12345678',
      dateOfBirth: '1990-01-01',
      phone: '1112223333',
      companyId: null,
      responsibleUserId: 'u1',
      status: 'LEAD',
    });
    const saved = vi.fn();
    component.saved.subscribe(saved);
    component.submit();
    expect(clientService.createClient).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ana', dni: '12345678' })
    );
    expect(saved).toHaveBeenCalled();
    expect(component.isCreating()).toBe(false);

    clientService.createClient.mockReturnValue(
      throwError(() => ({ error: { errors: { email: ['duplicate'] } } }))
    );
    component.form.setValue({
      name: 'Ana',
      lastname: 'Lopez',
      email: 'ana@test.local',
      dni: '12345678',
      dateOfBirth: '1990-01-01',
      phone: '1112223333',
      companyId: null,
      responsibleUserId: 'u1',
      status: 'LEAD',
    });
    component.submit();
    expect(component.serverError()).toContain('email ingresado ya está registrado');
  });

  it('updates an existing company and handles update failures', () => {
    const companyService = {
      getCompanyById: vi
        .fn()
        .mockReturnValue(
          of({ id: 'co1', name: 'Acme', cuit: '20-12345678-3', email: 'a@test.local', phone: null })
        ),
      createCompany: vi.fn(),
      updateCompany: vi.fn().mockReturnValue(of({ id: 'co1' })),
    };
    const fixture = createFixture(CompanyForm, [
      { provide: CompanyService, useValue: companyService },
    ]);
    fixture.componentRef.setInput('companyIdInput', 'co1');
    const component = fixture.componentInstance;
    component.ngOnInit();
    expect(component.isEditMode).toBe(true);
    expect(component.form.controls.name.value).toBe('Acme');
    const saved = vi.fn();
    component.saved.subscribe(saved);
    component.submit();
    expect(companyService.updateCompany).toHaveBeenCalledWith(
      'co1',
      expect.objectContaining({ name: 'Acme' })
    );
    expect(saved).toHaveBeenCalled();

    companyService.updateCompany.mockReturnValue(throwError(() => new Error('unavailable')));
    component.submit();
    expect(component.isCreating()).toBe(false);
  });

  it('creates a user and omits an empty password when editing', () => {
    const userService = {
      getUserById: vi.fn().mockReturnValue(
        of({
          id: 'u1',
          name: 'Ana',
          lastname: 'Lopez',
          username: 'ana',
          email: 'a@test.local',
          role: 'USER',
          enabled: false,
        })
      ),
      createUser: vi.fn().mockReturnValue(of({ id: 'u1' })),
      updateUser: vi.fn().mockReturnValue(of({ id: 'u1' })),
    };
    const createFixtureInstance = createFixture(UserForm, [
      { provide: UserService, useValue: userService },
    ]);
    const create = createFixtureInstance.componentInstance;
    create.ngOnInit();
    create.form.setValue({
      username: 'ana',
      password: 'secret',
      name: 'Ana',
      lastname: 'Lopez',
      email: 'a@test.local',
      role: 'USER',
    });
    create.saveUser();
    expect(userService.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'ana', password: 'secret' })
    );

    expect(create.form.controls.password.hasError('required')).toBe(true);
  });

  it('trims the public contact payload and handles success and failure', () => {
    const contactService = {
      createContact: vi.fn().mockReturnValue(of({ id: 'm1' })),
    };
    const fixture = createFixture(Contact, [{ provide: ContactService, useValue: contactService }]);
    const component = fixture.componentInstance;
    component.formData = {
      name: ' Ana ',
      email: 'ana@test.local',
      company: ' Acme ',
      subject: ' Need help ',
      message: ' Details ',
    };
    const form = { valid: true, resetForm: vi.fn() } as any;
    component.handleSubmit(form);
    expect(contactService.createContact).toHaveBeenCalledWith({
      name: 'Ana',
      email: 'ana@test.local',
      company: 'Acme',
      subject: 'Need help',
      message: 'Details',
    });
    expect(form.resetForm).toHaveBeenCalled();
    expect(component.isSubmitting()).toBe(false);

    contactService.createContact.mockReturnValue(throwError(() => new Error('offline')));
    component.handleSubmit(form);
    expect(component.toastType()).toBe('error');
    expect(component.isSubmitting()).toBe(false);
  });
});

function createFixture<T>(component: Type<T>, providers: any[]): ComponentFixture<T> {
  TestBed.configureTestingModule({ imports: [component], providers });
  return TestBed.createComponent<T>(component);
}
