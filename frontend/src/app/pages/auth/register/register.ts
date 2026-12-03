import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { Toast } from '../../../shared/toast/toast';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';
import { notBlankValidator } from '../../../validators/not-blank.validator';
import { ApiError } from '../../../model/api-error.model';
import { RateLimitService } from '../../../services/rate-limit.service';

@Component({
  selector: 'app-register',
  imports: [CommonModule, ReactiveFormsModule, Toast, RouterLink, ThemeToggle],
  templateUrl: './register.html',
  styleUrl: './register.css',
})
export class Register {
  readonly limits = inject(RateLimitService);
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);

  loading = signal(false);
  showPassword = signal(false);
  showConfirmPassword = signal(false);

  toastOpen = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error' | 'info' | 'danger'>('success');

  registerForm = this.fb.nonNullable.group(
    {
      name: [
        '',
        [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)],
      ],
      lastname: [
        '',
        [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)],
      ],
      username: [
        '',
        [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)],
      ],
      email: [
        '',
        [Validators.required, notBlankValidator, Validators.email, Validators.maxLength(50)],
      ],
      password: [
        '',
        [Validators.required, notBlankValidator, Validators.minLength(6), Validators.maxLength(50)],
      ],
      confirmPassword: ['', [Validators.required, notBlankValidator]],
    },
    { validators: this.passwordsMatch }
  );

  private passwordsMatch(group: AbstractControl) {
    const password = group.get('password')?.value;
    const confirmPassword = group.get('confirmPassword')?.value;
    return password === confirmPassword ? null : { mismatch: true };
  }

  togglePassword() {
    this.showPassword.set(!this.showPassword());
  }

  toggleConfirmPassword() {
    this.showConfirmPassword.set(!this.showConfirmPassword());
  }

  onSubmit() {
    if (this.limits.remainingOperation('auth/register')) return;
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    this.loading.set(true);

    const { name, lastname, username, email, password } = this.registerForm.getRawValue();

    this.authService.register({ name, lastname, username, email, password }).subscribe({
      next: () => {
        this.loading.set(false);
        this.toastMessage.set('Cuenta creada. Revisá tu correo para confirmar la dirección.');
        this.toastType.set('success');
        this.toastOpen.set(true);
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        if (err.status === 429) return;
        let message = 'Error al conectar con el servidor.';
        const errorBody = err.error as Partial<ApiError> | null;
        if (errorBody?.message) {
          const fieldMessages = Object.values(errorBody.errors ?? {})
            .flat()
            .filter((value): value is string => typeof value === 'string');
          message = [errorBody.message, ...fieldMessages].join('. ');
        } else if (err.message) {
          message = err.message;
        }
        this.toastMessage.set(message);
        this.toastType.set('danger');
        this.toastOpen.set(true);
      },
    });
  }
}
