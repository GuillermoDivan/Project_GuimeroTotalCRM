import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';
import { RateLimitService } from '../../../services/rate-limit.service';

@Component({
  selector: 'app-verify-email',
  imports: [RouterLink, ThemeToggle],
  templateUrl: './verify-email.html',
  styleUrl: './verify-email.css',
})
export class VerifyEmail implements OnInit {
  readonly limits = inject(RateLimitService);
  retryable = signal(false);
  private verifying = false;
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);

  state = signal<'loading' | 'success' | 'error'>('loading');
  message = signal('Confirmando tu dirección de email...');

  ngOnInit(): void {
    this.verify();
  }

  verify(): void {
    if (this.verifying) return;
    const token = this.route.snapshot.queryParamMap.get('token');
    if (!token) {
      this.state.set('error');
      this.message.set('El enlace de confirmación está incompleto.');
      return;
    }

    if (this.limits.remainingOperation('auth/verify-email')) {
      this.state.set('error');
      this.retryable.set(true);
      this.message.set('Confirmación pendiente. Esperá y volvé a intentar manualmente.');
      return;
    }

    this.verifying = true;
    this.retryable.set(false);
    this.state.set('loading');
    this.authService.verifyEmail(token).subscribe({
      next: (response) => {
        this.verifying = false;
        this.state.set('success');
        this.message.set(response.message);
      },
      error: (error) => {
        this.verifying = false;
        this.state.set('error');
        if (error.status === 429) {
          this.retryable.set(true);
          this.message.set('Confirmación pendiente. Esperá y volvé a intentar manualmente.');
          return;
        }
        this.message.set(error.error?.message ?? 'El enlace no es válido o ya venció.');
      },
    });
  }
}
