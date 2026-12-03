import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';
import { RateLimitService } from '../../../services/rate-limit.service';

@Component({
  selector: 'app-user-navbar',

  imports: [RouterLink, RouterLinkActive, ThemeToggle],
  templateUrl: './user-navbar.html',
  styleUrl: './user-navbar.css',
})
export class UserNavbar {
  readonly limits = inject(RateLimitService);
  private router = inject(Router);
  auth = inject(AuthService);

  logout(): void {
    if (this.limits.remainingOperation('auth/logout')) return;
    const refresh = this.auth.getRefreshToken();
    const finishLogout = () => {
      this.auth.logout();
      void this.router.navigate(['/iniciar-sesion']);
    };

    if (!refresh) {
      finishLogout();
      return;
    }

    this.auth.revokeRefreshToken(refresh).subscribe({
      next: finishLogout,
      error: (error) => {
        if (error.status !== 429) finishLogout();
      },
    });
  }
}
