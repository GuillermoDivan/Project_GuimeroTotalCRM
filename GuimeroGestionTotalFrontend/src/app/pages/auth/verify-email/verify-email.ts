import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';

@Component({
  selector: 'app-verify-email',
  imports: [RouterLink, ThemeToggle],
  templateUrl: './verify-email.html',
  styleUrl: './verify-email.css',
})
export class VerifyEmail implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);

  state = signal<'loading' | 'success' | 'error'>('loading');
  message = signal('Confirmando tu dirección de email...');

  ngOnInit(): void {
    const token = this.route.snapshot.queryParamMap.get('token');
    if (!token) {
      this.state.set('error');
      this.message.set('El enlace de confirmación está incompleto.');
      return;
    }

    this.authService.verifyEmail(token).subscribe({
      next: (response) => {
        this.state.set('success');
        this.message.set(response.message);
      },
      error: (error) => {
        this.state.set('error');
        this.message.set(error.error?.message ?? 'El enlace no es válido o ya venció.');
      },
    });
  }
}
