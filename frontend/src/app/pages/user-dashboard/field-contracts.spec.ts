import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AbstractControl, NgForm } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { Register } from '../auth/register/register';
import { Login } from '../auth/login/login';
import { Contact } from '../landing/contact/contact';
import { UserForm } from './user/user-form/user-form';
import { ClientForm } from './client/client-form/client-form';
import { CompanyForm } from './company/company-form/company-form';
import { TasksForm } from './tasks/tasks-form/tasks-form';
import { AuthService } from '../../services/auth/auth.service';
import { UserService } from '../../services/users/user-service';
import { ClientService } from '../../services/client/client-service';
import { CompanyService } from '../../services/company/company-service';
import { TaskService } from '../../services/task/task-service';
import { ContactService } from '../../services/contact/contact-service';
import { RateLimitService } from '../../services/rate-limit.service';

function mount(type: Type<any>, realTemplate = false) {
  TestBed.configureTestingModule({
    imports: [type],
    providers: [
      { provide: AuthService, useValue: {} },
      { provide: UserService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: CompanyService, useValue: {} },
      { provide: TaskService, useValue: {} },
      { provide: ContactService, useValue: { createContact: () => of({}) } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
    ],
  });
  if (!realTemplate) TestBed.overrideComponent(type, { set: { template: '' } });
  return TestBed.createComponent(type);
}
function maximum(
  control: AbstractControl,
  size: number,
  sample: (size: number) => string = (size) => 'a'.repeat(size)
) {
  control.setValue(sample(size));
  expect(control.valid).toBe(true);
  control.setValue(sample(size + 1));
  expect(control.hasError('maxlength')).toBe(true);
}
function minimum(
  control: AbstractControl,
  size: number,
  sample: (size: number) => string = (size) => 'a'.repeat(size)
) {
  control.setValue(sample(size - 1));
  expect(control.hasError('minlength')).toBe(true);
  control.setValue(sample(size));
  expect(control.valid).toBe(true);
}
function email(size: number) {
  return size <= 70
    ? 'a'.repeat(size - 7) + '@x.test'
    : 'a'.repeat(size - 107) + '@' + 'd'.repeat(50) + '.' + 'e'.repeat(50) + '.test';
}

describe('CRM-056 current UI boundaries, not universal DTO parity', () => {
  for (const type of [Register, UserForm]) {
    for (const field of ['name', 'lastname', 'username'])
      it(`${type.name}.${field}: min3/max20 and blank rejection`, () => {
        const fixture = mount(type),
          control = (
            type === Register
              ? fixture.componentInstance.registerForm
              : fixture.componentInstance.form
          ).controls[field];
        minimum(control, 3);
        maximum(control, 20);
        control.setValue('   ');
        expect(control.hasError('required')).toBe(true);
        control.setValue(' Ana ');
        expect(control.valid).toBe(true);
        expect(control.value).toBe(' Ana '); // No implicit trim policy.
      });
    it(`${type.name}: password6–50 and email50`, () => {
      const fixture = mount(type),
        form =
          type === Register
            ? fixture.componentInstance.registerForm
            : fixture.componentInstance.form;
      minimum(form.controls.password, 6);
      maximum(form.controls.password, 50);
      maximum(form.controls.email, 50, email);
      form.controls.email.setValue('not-an-email');
      expect(form.controls.email.hasError('email')).toBe(true);
    });
  }
  it('registration confirmation is UI-only and mismatch does not alter the password', () => {
    const form = mount(Register).componentInstance.registerForm;
    form.patchValue({ password: 'sample123', confirmPassword: 'different123' });
    expect(form.hasError('mismatch')).toBe(true);
    form.controls.confirmPassword.setValue('sample123');
    expect(form.hasError('mismatch')).toBe(false);
    expect(form.controls.password.value).toBe('sample123');
  });
  it('login keeps its distinct email150 and no password minimum rule', () => {
    const form = mount(Login).componentInstance.loginForm;
    maximum(form.controls.email, 150, email);
    maximum(form.controls.password, 50);
    form.controls.password.setValue('x');
    expect(form.controls.password.valid).toBe(true);
    form.controls.password.setValue(' ');
    expect(form.controls.password.hasError('required')).toBe(true);
  });
  it('client keeps names20, email50, DNI7–8, phone min10 without an invented maximum', () => {
    const form = mount(ClientForm).componentInstance.form;
    maximum(form.controls.name, 20);
    maximum(form.controls.lastname, 20);
    maximum(form.controls.email, 50, email);
    for (const value of ['123456', '123456789', '123456a']) {
      form.controls.dni.setValue(value);
      expect(form.controls.dni.hasError('pattern')).toBe(true);
    }
    for (const value of ['1234567', '12345678']) {
      form.controls.dni.setValue(value);
      expect(form.controls.dni.valid).toBe(true);
    }
    minimum(form.controls.phone, 10, (size) => '1'.repeat(size));
    form.controls.phone.setValue('1'.repeat(100));
    expect(form.controls.phone.valid).toBe(true);
    form.controls.phone.setValue('123456789a');
    expect(form.controls.phone.hasError('pattern')).toBe(true);
    form.controls.companyId.setValue(null);
    expect(form.controls.companyId.valid).toBe(true);
    form.controls.responsibleUserId.setValue(null);
    expect(form.controls.responsibleUserId.hasError('required')).toBe(true);
    form.controls.name.setValue('Ána Ñúñez');
    expect(form.controls.name.valid).toBe(true);
    form.controls.name.setValue('Ana2');
    expect(form.controls.name.hasError('pattern')).toBe(true);
  });
  it('company phone is optional but capped20; CUIT accepts only the current digit/hyphen grammar', () => {
    const form = mount(CompanyForm).componentInstance.form;
    maximum(form.controls.name, 20);
    maximum(form.controls.email, 50, email);
    maximum(form.controls.phone, 20, (size) => '1'.repeat(size));
    form.controls.phone.setValue('');
    expect(form.controls.phone.valid).toBe(true);
    form.controls.phone.setValue('   ');
    expect(form.controls.phone.hasError('pattern')).toBe(true);
    for (const value of ['20123456789', '20-12345678-9']) {
      form.controls.cuit.setValue(value);
      expect(form.controls.cuit.valid).toBe(true);
    }
    for (const value of ['2012345678', '201234567890', '20--12345678-9', '20-1234567a-9']) {
      form.controls.cuit.setValue(value);
      expect(form.controls.cuit.hasError('pattern')).toBe(true);
    }
  });
  it('task title100, nonblank description without maximum, and required relations are unchanged', () => {
    const form = mount(TasksForm).componentInstance.form;
    maximum(form.controls.title, 100);
    form.controls.description.setValue('   ');
    expect(form.controls.description.hasError('required')).toBe(true);
    form.controls.description.setValue('a'.repeat(10000));
    expect(form.controls.description.valid).toBe(true);
    for (const key of ['dueDate', 'assignedUserId', 'clientId']) {
      form.controls[key].setValue('');
      expect(form.controls[key].hasError('required')).toBe(true);
    }
  });
  for (const type of [ClientForm, CompanyForm]) {
    it(`${type.name}: required profile fields reject spaces while one-character names stay valid`, () => {
      const form = mount(type).componentInstance.form;
      for (const key of type === ClientForm
        ? ['name', 'lastname', 'email', 'dni', 'phone']
        : ['name', 'email', 'cuit']) {
        form.controls[key].setValue('   ');
        expect(form.controls[key].hasError('required')).toBe(true);
      }
      for (const key of type === ClientForm ? ['name', 'lastname'] : ['name']) {
        form.controls[key].setValue('A');
        expect(form.controls[key].valid).toBe(true);
        form.controls[key].setValue(' A ');
        expect(form.controls[key].valid).toBe(true);
        expect(form.controls[key].value).toBe(' A ');
      }
    });
  }
  it('user update password stays optional and retains length boundaries when supplied', () => {
    TestBed.configureTestingModule({
      imports: [UserForm],
      providers: [
        {
          provide: UserService,
          useValue: {
            getUserById: () =>
              of({
                username: 'usuario',
                name: 'Ana',
                lastname: 'Lopez',
                email: 'ana@example.invalid',
                role: 'USER',
                enabled: true,
              }),
          },
        },
        { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
      ],
    });
    TestBed.overrideComponent(UserForm, { set: { template: '' } });
    const fixture = TestBed.createComponent(UserForm);
    fixture.componentRef.setInput('userIdInput', 'editing-user');
    fixture.detectChanges();
    const password = fixture.componentInstance.form.controls.password;
    password.setValue('');
    expect(password.valid).toBe(true);
    minimum(password, 6);
    maximum(password, 50);
    // Existing update rule has no notBlank validator: do not infer a product unification here.
    password.setValue(' '.repeat(6));
    expect(password.valid).toBe(true);
    fixture.destroy();
  });
  it('contact real template preserves UI-only min3, maxima and visible feedback', async () => {
    const fixture = mount(Contact, true);
    fixture.detectChanges();
    await fixture.whenStable();
    const form = fixture.debugElement.query(By.directive(NgForm)).injector.get(NgForm).form;
    for (const [field, size] of [
      ['name', 50],
      ['subject', 150],
      ['company', 50],
      ['message', 5000],
    ] as const)
      maximum(form.controls[field], size);
    maximum(form.controls['email'], 50, email);
    for (const field of ['name', 'subject']) {
      minimum(form.controls[field], 3);
      form.controls[field].setValue('ab');
      form.controls[field].markAsTouched();
    }
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#name').classList.contains('is-invalid')).toBe(
      true
    );
    expect(fixture.nativeElement.textContent).toContain(
      'El asunto debe tener al menos 3 caracteres.'
    );
    for (const field of ['name', 'subject', 'message']) {
      form.controls[field].setValue('   ');
      expect(form.controls[field].hasError('pattern')).toBe(true);
    }
    form.controls['company'].setValue('');
    expect(form.controls['company'].valid).toBe(true);
    // Backend contact DTO has no min3; this test intentionally makes no API-parity claim.
  });
});
