import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { VerifyEmail } from './verify-email';
import { AuthService } from '../../../services/auth/auth.service';

describe('VerifyEmail', () => {
  let fixture: ComponentFixture<VerifyEmail>;
  let component: VerifyEmail;
  const auth = { verifyEmail: vi.fn() };
  const route = { snapshot: { queryParamMap: { get: vi.fn() } } };

  beforeEach(async () => {
    auth.verifyEmail.mockReset();
    route.snapshot.queryParamMap.get.mockReset();
    await TestBed.configureTestingModule({
      imports: [VerifyEmail],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: ActivatedRoute, useValue: route },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(VerifyEmail);
    component = fixture.componentInstance;
  });

  it('confirms the token and shows success', () => {
    route.snapshot.queryParamMap.get.mockReturnValue('token');
    auth.verifyEmail.mockReturnValue(of({ message: 'Correo confirmado' }));

    component.ngOnInit();

    expect(auth.verifyEmail).toHaveBeenCalledWith('token');
    expect(component.state()).toBe('success');
    expect(component.message()).toBe('Correo confirmado');
  });

  it('shows an error when the link has no token', () => {
    route.snapshot.queryParamMap.get.mockReturnValue(null);

    component.ngOnInit();

    expect(auth.verifyEmail).not.toHaveBeenCalled();
    expect(component.state()).toBe('error');
  });

  it('shows the API message when confirmation fails', () => {
    route.snapshot.queryParamMap.get.mockReturnValue('expired');
    auth.verifyEmail.mockReturnValue(throwError(() => ({ error: { message: 'Enlace vencido' } })));

    component.ngOnInit();

    expect(component.state()).toBe('error');
    expect(component.message()).toBe('Enlace vencido');
  });
});
