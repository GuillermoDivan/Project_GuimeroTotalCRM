import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { Toast } from '../../../shared/toast/toast';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';
import { notBlankValidator } from '../../../validators/not-blank.validator';

@Component({
  selector: 'app-register',
  imports: [CommonModule, ReactiveFormsModule, Toast, RouterLink, ThemeToggle],
  templateUrl: './register.html',
  styleUrl: './register.css'
})
export class Register {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private router = inject(Router);

  loading = signal(false);
  showPassword = signal(false);
  showConfirmPassword = signal(false);

  toastOpen = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error' | 'info' | 'danger'>('success');

  registerForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)]],
    lastname: ['', [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)]],
    username: ['', [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)]],
    email: ['', [Validators.required, notBlankValidator, Validators.email, Validators.maxLength(25)]],
    password: ['', [Validators.required, notBlankValidator, Validators.minLength(6), Validators.maxLength(50)]],
    confirmPassword: ['', [Validators.required, notBlankValidator]]
  }, { validators: this.passwordsMatch });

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
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    this.loading.set(true);

    const { name, lastname, username, email, password } = this.registerForm.getRawValue();

    this.authService.register({ name, lastname, username, email, password }).subscribe({
      next: () => {
        this.loading.set(false);
        this.toastMessage.set('¡Cuenta creada exitosamente! Redirigiendo al inicio de sesión...');
        this.toastType.set('success');
        this.toastOpen.set(true);
        setTimeout(() => this.router.navigate(['/iniciar-sesion']), 2500);
      },
      error: (err) => {
        this.loading.set(false);
        let message = 'Error al conectar con el servidor.';
        try {
          let errorBody = err.error;
          if (typeof errorBody === 'string') {
            errorBody = JSON.parse(errorBody);
          }
          if (errorBody && typeof errorBody === 'object') {
            const messages = Object.values(errorBody)
              .flat()
              .filter((v): v is string => typeof v === 'string')
              .join('. ');
            message = messages || err.message || message;
          }
        } catch {
          message = err.message || message;
        }
        this.toastMessage.set(message);
        this.toastType.set('danger');
        this.toastOpen.set(true);
      }
    });
  }
}
