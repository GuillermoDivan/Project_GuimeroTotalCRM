import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Register } from './register';
import { AuthService } from '../../../services/auth/auth.service';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

describe('Register', () => {
  let component: Register;
  let fixture: ComponentFixture<Register>;
  const auth = { register: vi.fn() };
  let router: Router;

  beforeEach(async () => {
    auth.register.mockReset();
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
      ],
    }).compileComponents();
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(Register);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('validates matching passwords before submitting', () => {
    component.registerForm.patchValue({
      name: 'Ana', lastname: 'Lopez', username: 'ana', email: 'ana@test.local',
      password: 'secret', confirmPassword: 'different',
    });
    component.onSubmit();
    expect(component.registerForm.hasError('mismatch')).toBe(true);
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('shows success and redirects after registration', () => {
    vi.useFakeTimers();
    auth.register.mockReturnValue(of({ id: 'u1' }));
    component.registerForm.setValue({
      name: 'Ana', lastname: 'Lopez', username: 'ana', email: 'ana@test.local',
      password: 'secret', confirmPassword: 'secret',
    });
    component.onSubmit();
    expect(auth.register).toHaveBeenCalledWith({
      name: 'Ana', lastname: 'Lopez', username: 'ana', email: 'ana@test.local', password: 'secret',
    });
    expect(component.toastOpen()).toBe(true);
    expect(component.toastType()).toBe('success');
    vi.advanceTimersByTime(2500);
    expect(router.navigate).toHaveBeenCalledWith(['/iniciar-sesion']);
    vi.useRealTimers();
  });

  it('extracts structured, string and unparseable registration errors', () => {
    auth.register.mockReturnValue(throwError(() => ({ error: { email: ['Email ocupado'] }, message: 'fallback' })));
    component.registerForm.setValue({
      name: 'Ana', lastname: 'Lopez', username: 'ana', email: 'ana@test.local',
      password: 'secret', confirmPassword: 'secret',
    });
    component.onSubmit();
    expect(component.toastMessage()).toBe('Email ocupado');

    auth.register.mockReturnValue(throwError(() => ({ error: JSON.stringify({ message: 'Duplicado' }), message: 'fallback' })));
    component.onSubmit();
    expect(component.toastMessage()).toBe('Duplicado');

    auth.register.mockReturnValue(throwError(() => ({ error: 'not-json', message: 'Error de red' })));
    component.onSubmit();
    expect(component.toastMessage()).toBe('Error de red');
    expect(component.toastType()).toBe('danger');
  });
});
