import { Routes } from '@angular/router';
import { inject } from '@angular/core';
import { authGuard } from './guards/auth.guard';
import { AuthService } from './services/auth/auth.service';
import { adminGuard } from './guards/admin.guard';

export const routes: Routes = [
  {
    path: 'iniciar-sesion',
    loadComponent: () => import('./pages/auth/login/login').then((module) => module.Login),
  },
  {
    path: 'registrarse',
    loadComponent: () => import('./pages/auth/register/register').then((module) => module.Register),
  },
  {
    path: 'verificar-email',
    loadComponent: () =>
      import('./pages/auth/verify-email/verify-email').then((module) => module.VerifyEmail),
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/user-dashboard/user-dashboard').then((module) => module.UserDashboard),
    children: [
      {
        path: '',
        redirectTo: () => (inject(AuthService).isAdmin() ? 'usuarios' : 'clientes'),
        pathMatch: 'full',
      },
      {
        path: 'clientes',
        loadComponent: () =>
          import('./pages/user-dashboard/client/client-list-view/client-list-view').then(
            (module) => module.ClientListView
          ),
      },
      {
        path: 'usuarios',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./pages/user-dashboard/user/users-view/users-view').then(
            (module) => module.UsersView
          ),
      },
      {
        path: 'contactos',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./pages/user-dashboard/contact/contact-list-view/contact-list-view').then(
            (module) => module.ContactListView
          ),
      },
      {
        path: 'empresas',
        loadComponent: () =>
          import('./pages/user-dashboard/company/company-list-view/company-list-view').then(
            (module) => module.CompanyListView
          ),
      },
      {
        path: 'tareas',
        loadComponent: () =>
          import('./pages/user-dashboard/tasks/tasks-view/tasks-view').then(
            (module) => module.TasksView
          ),
      },
    ],
  },
  {
    path: '',
    loadComponent: () => import('./pages/landing/home/home').then((module) => module.Home),
  },
  {
    path: '**',
    loadComponent: () => import('./shared/not-found/not-found').then((module) => module.NotFound),
  },
];
