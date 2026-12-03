import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Register } from './register';
import { AuthService } from '../../../services/auth/auth.service';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

describe('Register', () => {
  let component: Register;
  let fixture: ComponentFixture<Register>;
  const auth = { register: vi.fn() };

  beforeEach(async () => {
    auth.register.mockReset();
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    }).compileComponents();
    fixture = TestBed.createComponent(Register);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('validates matching passwords before submitting', () => {
    component.registerForm.patchValue({
      name: 'Ana',
      lastname: 'Lopez',
      username: 'ana',
      email: 'ana@test.local',
      password: 'secret',
      confirmPassword: 'different',
    });
    component.onSubmit();
    expect(component.registerForm.hasError('mismatch')).toBe(true);
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('shows the email confirmation message after registration', () => {
    auth.register.mockReturnValue(of({ message: 'Cuenta creada. Revisá tu correo.' }));
    component.registerForm.setValue({
      name: 'Ana',
      lastname: 'Lopez',
      username: 'ana',
      email: 'ana@test.local',
      password: 'secret',
      confirmPassword: 'secret',
    });
    component.onSubmit();
    expect(auth.register).toHaveBeenCalledWith({
      name: 'Ana',
      lastname: 'Lopez',
      username: 'ana',
      email: 'ana@test.local',
      password: 'secret',
    });
    expect(component.toastOpen()).toBe(true);
    expect(component.toastType()).toBe('success');
    expect(component.toastMessage()).toBe(
      'Cuenta creada. Revisá tu correo para confirmar la dirección.'
    );
  });

  it('extracts structured and fallback registration errors', () => {
    auth.register.mockReturnValue(
      throwError(() => ({
        error: {
          message: 'Los datos enviados no son válidos',
          errors: { email: ['Email ocupado'] },
        },
        message: 'fallback',
      }))
    );
    component.registerForm.setValue({
      name: 'Ana',
      lastname: 'Lopez',
      username: 'ana',
      email: 'ana@test.local',
      password: 'secret',
      confirmPassword: 'secret',
    });
    component.onSubmit();
    expect(component.toastMessage()).toBe('Los datos enviados no son válidos. Email ocupado');

    auth.register.mockReturnValue(
      throwError(() => ({ error: { message: 'Duplicado', errors: {} }, message: 'fallback' }))
    );
    component.onSubmit();
    expect(component.toastMessage()).toBe('Duplicado');

    auth.register.mockReturnValue(throwError(() => ({ error: null, message: 'Error de red' })));
    component.onSubmit();
    expect(component.toastMessage()).toBe('Error de red');
    expect(component.toastType()).toBe('danger');
  });
});
