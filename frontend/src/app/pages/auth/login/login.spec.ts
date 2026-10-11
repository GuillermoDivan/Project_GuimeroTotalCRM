import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { Login } from './login';
import { AuthService } from '../../../services/auth/auth.service';

describe('Login', () => {
  let fixture: ComponentFixture<Login>;
  let component: Login;
  const auth = { login: vi.fn() };
  let router: Router;

  beforeEach(async () => {
    auth.login.mockReset();
    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
      ],
    }).compileComponents();
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(Login);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('does not submit an invalid form', () => {
    component.onSubmit();
    expect(auth.login).not.toHaveBeenCalled();
    expect(component.loginForm.controls.email.touched).toBe(true);
  });

  it('navigates after a successful login', () => {
    auth.login.mockReturnValue(of({ access: 'a', refresh: 'r', role: 'USER' }));
    component.loginForm.setValue({ email: 'user@test.local', password: 'secret' });
    component.onSubmit();
    expect(auth.login).toHaveBeenCalledWith('user@test.local', 'secret');
    expect(component.isLoading()).toBe(false);
    expect(component.errorMessage()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/dashboard']);
  });

  it('shows the authentication error', () => {
    auth.login.mockReturnValue(throwError(() => new Error('bad credentials')));
    component.loginForm.setValue({ email: 'user@test.local', password: 'secret' });
    component.onSubmit();
    expect(component.isLoading()).toBe(false);
    expect(component.errorMessage()).toContain('Credenciales inválidas');
  });
});
