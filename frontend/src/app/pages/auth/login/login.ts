import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';
import { notBlankValidator } from '../../../validators/not-blank.validator';
import { RateLimitService } from '../../../services/rate-limit.service';

@Component({
  selector: 'app-login',
  imports: [CommonModule, ReactiveFormsModule, RouterLink, ThemeToggle],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {
  readonly limits = inject(RateLimitService);
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private router = inject(Router);

  isLoading = signal<boolean>(false);
  errorMessage = signal<string | null>(null);
  resendMessage = signal<string | null>(null);
  resendLoading = signal(false);
  emailNotVerified = signal(false);

  loginForm = this.fb.nonNullable.group({
    email: [
      '',
      [Validators.required, notBlankValidator, Validators.email, Validators.maxLength(150)],
    ],
    password: ['', [Validators.required, notBlankValidator, Validators.maxLength(50)]],
  });

  onSubmit() {
    if (this.limits.remainingOperation('auth/login')) return;
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    const { email, password } = this.loginForm.getRawValue();
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.resendMessage.set(null);
    this.emailNotVerified.set(false);

    this.authService.login(email, password).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.router.navigate(['/dashboard']);
      },
      error: (error: HttpErrorResponse) => {
        this.isLoading.set(false);
        if (error.status === 429) return; // Shared Toast owns the notification.
        this.emailNotVerified.set(error.error?.code === 'EMAIL_NOT_VERIFIED');
        this.errorMessage.set(
          error.error?.message ?? 'Credenciales inválidas. Verificá tu usuario y contraseña.'
        );
      },
    });
  }

  resendVerification(): void {
    if (this.limits.remainingOperation('auth/resend-verification')) return;
    const email = this.loginForm.controls.email.value.trim();
    if (!email || this.loginForm.controls.email.invalid) {
      this.loginForm.controls.email.markAsTouched();
      return;
    }

    this.resendLoading.set(true);
    this.resendMessage.set(null);
    this.authService.resendVerification(email).subscribe({
      next: (response) => {
        this.resendLoading.set(false);
        this.resendMessage.set(response.message);
      },
      error: (error) => {
        this.resendLoading.set(false);
        if (error.status === 429) return;
        this.resendMessage.set('No se pudo solicitar el reenvío. Intentá nuevamente más tarde.');
      },
    });
  }
}
