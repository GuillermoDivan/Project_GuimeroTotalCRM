import { expect, test } from '@playwright/test';

test.describe('rutas públicas y autenticación', () => {
  test('redirige el dashboard protegido al login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/iniciar-sesion$/);
    await expect(page.getByRole('heading', { name: 'Bienvenido' })).toBeVisible();
  });

  test('valida el formulario de registro y permite completar el flujo', async ({ page }) => {
    await page.route('**/api/auth/register', async (route) => {
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'u1' }) });
    });
    await page.goto('/registrarse');
    await page.locator('[formcontrolname="username"]').fill('ana');
    await page.locator('[formcontrolname="email"]').fill('ana@test.local');
    await page.locator('[formcontrolname="name"]').fill('Ana');
    await page.locator('[formcontrolname="lastname"]').fill('Lopez');
    await page.locator('[formcontrolname="password"]').fill('secret');
    await page.locator('[formcontrolname="confirmPassword"]').fill('secret');
    await page.getByRole('button', { name: 'Crear Cuenta' }).click();
    await expect(page.getByText(/Cuenta creada exitosamente/)).toBeVisible();
  });

  test('muestra el error de login del backend', async ({ page }) => {
    await page.route('**/api/auth/login', async (route) => {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
    });
    await page.goto('/iniciar-sesion');
    await page.getByLabel('Email').fill('ana@test.local');
    await page.getByLabel('Contraseña').fill('bad');
    await page.getByRole('button', { name: /Iniciar Sesión/ }).click();
    await expect(page.getByText(/Credenciales inválidas/)).toBeVisible();
  });
});

test.describe('área autenticada', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('crm_access_token', 'access');
      localStorage.setItem('crm_refresh_token', 'refresh');
      localStorage.setItem('crm_role', 'admin');
    });
    await page.route('**/api/users?page=0&size=10', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [], totalElements: 0, totalPages: 0 }) });
    });
    await page.route('**/api/contact-message?page=0&size=10', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [], totalElements: 0, totalPages: 0 }) });
    });
  });

  test('admin lands on users and sees administrative navigation', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/dashboard\/usuarios$/);
    await expect(page.getByRole('heading', { name: 'Usuarios' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Contactos' })).toBeVisible();
  });

  test('renders the client list and performs a search request', async ({ page }) => {
    await page.route('**/api/clients?page=0&size=10', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [], totalElements: 0, totalPages: 0 }) });
    });
    await page.route('**/api/clients/search**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [], totalElements: 0, totalPages: 0 }) });
    });
    await page.goto('/dashboard/clientes');
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
    await page.getByPlaceholder(/Buscar por cliente/).fill('Ana');
    await expect(page.getByText(/No se encontraron/)).toBeVisible();
  });
});
