import { computed, Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment.development';
import { CreateUserRequest } from '../../model/user.model';
import { LoginResponse, MessageResponse, RefreshResponse } from '../../model/auth-response.model';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly baseUrl = `${environment.apiUrl}/auth`;
  private readonly TOKEN_KEY = 'crm_access_token';
  private readonly REFRESH_KEY = 'crm_refresh_token';
  public static readonly ROLE_KEY = 'crm_role';

  private http = inject(HttpClient);
  private router = inject(Router);

  private _role = signal<string | null>(null);
  private sessionGeneration = {};
  readonly role = this._role.asReadonly();
  readonly isAdmin = computed(() => this.role() === 'admin');

  constructor() {
    if (typeof localStorage !== 'undefined') {
      this._role.set(localStorage.getItem(AuthService.ROLE_KEY));
    }
  }

  register(data: CreateUserRequest): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${this.baseUrl}/register`, data);
  }

  verifyEmail(token: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${this.baseUrl}/verify-email`, { token });
  }

  resendVerification(email: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${this.baseUrl}/resend-verification`, { email });
  }

  login(email: string, password: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.baseUrl}/login`, { email, password }).pipe(
      tap((response) => {
        this.setSession(response.access, response.refresh, response.role);
      })
    );
  }

  logout(): void {
    this.sessionGeneration = {};
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.REFRESH_KEY);
    localStorage.removeItem(AuthService.ROLE_KEY);
    this._role.set(null);
  }

  getRefreshToken(): string | null {
    return localStorage.getItem(this.REFRESH_KEY);
  }

  revokeRefreshToken(refresh: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/logout`, { refresh });
  }

  setSession(access: string, refresh: string, role: string): void {
    this.sessionGeneration = {};
    localStorage.setItem(this.TOKEN_KEY, access);
    localStorage.setItem(this.REFRESH_KEY, refresh);
    const normalizedRole = role.toLowerCase();
    localStorage.setItem(AuthService.ROLE_KEY, normalizedRole);
    this._role.set(normalizedRole);
  }

  logoutAndRedirect(): void {
    this.logout();
    void this.router.navigate(['/iniciar-sesion']);
  }

  isAuthenticated(): boolean {
    return !!localStorage.getItem(this.TOKEN_KEY);
  }

  refreshToken(refresh: string): Observable<RefreshResponse> {
    const generation = this.sessionGeneration;
    return this.http.post<RefreshResponse>(`${this.baseUrl}/refresh`, { refresh }).pipe(
      tap((response) => {
        // Preserve the HTTP response, but never restore a replaced or closed session.
        if (generation === this.sessionGeneration) {
          this.setSession(response.access, response.refresh, response.role);
        }
      })
    );
  }
}
