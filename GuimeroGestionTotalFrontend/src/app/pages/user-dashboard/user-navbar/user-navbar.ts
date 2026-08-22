import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';
import { ThemeToggle } from '../../../shared/theme-toggle/theme-toggle';

@Component({
  selector: 'app-user-navbar',

  imports: [RouterLink, RouterLinkActive, ThemeToggle],
  templateUrl: './user-navbar.html',
  styleUrl: './user-navbar.css',
})
export class UserNavbar {
  private router = inject(Router);
  auth = inject(AuthService);

  logout(): void {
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
      error: finishLogout,
    });
  }
}
