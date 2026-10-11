import { expect, Page, Route, test } from '@playwright/test';

const client = {
  id: 'c1', name: 'Ana', lastname: 'Lopez', email: 'ana@test.local', dni: '12345678',
  dateOfBirth: '1990-01-01', phone: '3513513513', companyId: 'co1', responsibleUserId: 'u1',
  responsibleUsername: 'ana', responsibleName: 'Ana', responsibleLastname: 'Lopez',
  status: 'ACTIVE', enabled: true, createdAt: '2026-01-01', updatedAt: '2026-01-02',
};
const company = {
  id: 'co1', name: 'Acme', cuit: '30-12345678-9', email: 'acme@test.local', phone: '3511234567',
  enabled: true, createdAt: '2026-01-01', updatedAt: '2026-01-02',
};
const user = {
  id: 'u1', username: 'ana', name: 'Ana', lastname: 'Lopez', email: 'ana@test.local',
  role: 'ADMIN', enabled: true,
};
const task = {
  id: 't1', title: 'Seguimiento', description: 'Llamar al cliente', dueDate: '2099-01-01',
  status: 'PENDING', assignedUserId: 'u1', clientId: 'c1', assignedUserName: 'Ana Lopez',
  clientName: 'Ana Lopez', companyName: 'Acme', enabled: true,
};
const contact = {
  id: 'm1', name: 'Ana', email: 'ana@test.local', company: 'Acme', subject: 'Consulta',
  message: 'Necesito información', createdAt: '2026-01-01T10:00:00',
};

test.describe('public access and authentication', () => {
  test('completes a successful login, opens the dashboard and logs out', async ({ page }) => {
    await installApi(page, 'ADMIN');
    await page.goto('/iniciar-sesion');
    await page.getByLabel('Email').fill('ana@test.local');
    await page.getByLabel('Contraseña').fill('secret');
    await page.getByRole('button', { name: /Iniciar Sesión/ }).click();
    await expect(page).toHaveURL(/\/dashboard\/usuarios$/);
    await expect(page.getByRole('heading', { name: 'Gesti' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Contactos' })).toBeVisible();
    await page.getByRole('button', { name: /Cerrar sesión/ }).click();
    await expect(page).toHaveURL(/\/iniciar-sesion$/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('crm_access_token'))).toBeNull();
  });

  test('submits the public contact form without external services', async ({ page }) => {
    await installApi(page, 'PUBLIC');
    await page.goto('/#contacto');
    await page.getByLabel('Nombre completo').fill(' Ana Lopez ');
    await page.getByLabel('Email').fill('ana@test.local');
    await page.getByLabel('Empresa').fill(' Acme ');
    await page.getByLabel('Asunto').fill(' Consulta ');
    await page.getByLabel('Mensaje').fill(' Necesito información ');
    await page.getByRole('button', { name: /Enviar Mensaje/ }).click();
    await expect(page.getByText(/Gracias por contactarnos/)).toBeVisible();
  });

  test('restricts administrative routes and navigation for USER', async ({ page }) => {
    await installApi(page, 'USER');
    await seedSession(page, 'USER');
    await page.goto('/dashboard/usuarios');
    await expect(page).toHaveURL(/\/dashboard\/clientes$/);
    await expect(page.getByRole('link', { name: 'Contactos' })).toHaveCount(0);
    await page.goto('/dashboard/contactos');
    await expect(page).toHaveURL(/\/dashboard\/clientes$/);
  });
});

test.describe('authenticated CRUD', () => {
  test.beforeEach(async ({ page }) => {
    await installApi(page, 'ADMIN');
    await seedSession(page, 'ADMIN');
  });

  test('refreshes an expired access token before logout revocation', async ({ page }) => {
    let expired = true;
    let retriedAuthorization = '';
    await page.route('**/api/clients?*', async (route) => {
      if (expired) {
        expired = false;
        await route.fulfill({ status: 401, body: '{}' });
        return;
      }
      retriedAuthorization = route.request().headers().authorization ?? '';
      await route.fallback();
    });
    await page.goto('/dashboard/clientes');
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
    await expect.poll(() => retriedAuthorization).toBe('Bearer refreshed-access');
    await page.getByRole('button', { name: /Cerrar sesión/ }).click();
    await expect(page).toHaveURL(/\/iniciar-sesion$/);
  });

  test('completes client CRUD, search, pagination, modal and hard delete', async ({ page }) => {
    await page.goto('/dashboard/clientes');
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
    await expect(page.getByText('Ana Lopez').first()).toBeVisible();

    await page.getByRole('button', { name: 'Nuevo Cliente' }).click();
    const create = page.getByRole('dialog').filter({ hasText: 'Crear Cliente' });
    await create.locator('[formcontrolname="name"]').fill('Bruno');
    await create.locator('[formcontrolname="lastname"]').fill('Perez');
    await create.locator('[formcontrolname="email"]').fill('bruno@test.local');
    await create.locator('[formcontrolname="dni"]').fill('23456789');
    await create.locator('[formcontrolname="dateOfBirth"]').fill('1991-02-02');
    await create.locator('[formcontrolname="phone"]').fill('3511111111');
    await create.locator('[formcontrolname="responsibleUserId"]').selectOption('u1');
    await create.getByRole('button', { name: 'Crear cliente' }).click();
    await expect(page.getByText(/cliente se registró exitosamente/)).toBeVisible();

    const row = page.locator('tbody tr').first();
    await row.getByRole('button').nth(0).click();
    await expect(page.getByRole('dialog').filter({ hasText: 'Ficha del Cliente' })).toBeVisible();
    await page.getByRole('dialog').filter({ hasText: 'Ficha del Cliente' }).getByRole('button', { name: 'Cerrar' }).click();
    await row.getByRole('button').nth(1).click();
    const edit = page.getByRole('dialog').filter({ hasText: 'Editar Cliente' });
    await expect(edit.locator('[formcontrolname="name"]')).toHaveValue('Ana');
    await edit.locator('[formcontrolname="name"]').fill('Ana Editada');
    await edit.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText(/cliente se actualizó exitosamente/)).toBeVisible();

    const searchResponse = page.waitForResponse((response) => response.url().includes('/api/clients/search?query=Ana'));
    await page.getByPlaceholder(/Buscar por cliente/).fill('Ana');
    await searchResponse;
    await expect(page.getByText('Ana Lopez').first()).toBeVisible();
    await expect(page.getByText('Siguiente')).toBeVisible();
    await page.getByText('Siguiente').click({ force: true });
    await expect(page).toHaveURL(/dashboard\/clientes$/);

    await page.locator('tbody tr').first().getByRole('button').nth(3).click();
    const confirm = page.getByRole('dialog').filter({ hasText: '¿Estás seguro?' });
    await expect(confirm).toContainText('para siempre');
    await confirm.getByRole('button', { name: /Eliminar/ }).click();
    await expect(page.getByText(/Cliente eliminado exitosamente/)).toBeVisible();
  });

  test('completes company CRUD, search, pagination and soft delete', async ({ page }) => {
    await page.goto('/dashboard/empresas');
    await expect(page.getByRole('heading', { name: 'Empresas' })).toBeVisible();
    await page.getByRole('button', { name: 'Nueva Empresa' }).click();
    const create = page.getByRole('dialog').filter({ hasText: 'Crear Empresa' });
    await create.locator('[formcontrolname="name"]').fill('Globex');
    await create.locator('[formcontrolname="cuit"]').fill('30-12345678-9');
    await create.locator('[formcontrolname="email"]').fill('globex@test.local');
    await create.locator('[formcontrolname="phone"]').fill('3512222222');
    await create.getByRole('button', { name: 'Crear empresa' }).click();
    await expect(page.getByText(/Empresa creada exitosamente/)).toBeVisible();

    const row = page.locator('tbody tr').first();
    await row.getByRole('button').nth(0).click();
    await expect(page.getByRole('dialog').filter({ hasText: 'Ficha de la empresa' })).toBeVisible();
    await page.getByRole('dialog').filter({ hasText: 'Ficha de la empresa' }).getByRole('button', { name: 'Cerrar' }).click();
    await row.getByRole('button').nth(1).click();
    const edit = page.getByRole('dialog').filter({ hasText: 'Editar Empresa' });
    await edit.locator('[formcontrolname="name"]').fill('Acme Editada');
    await edit.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText(/Empresa actualizada exitosamente/)).toBeVisible();

    const searchResponse = page.waitForResponse((response) => response.url().includes('/api/companies/search?query=Acme'));
    await page.getByPlaceholder('Buscar empresas...').fill('Acme');
    await searchResponse;
    await expect(page.getByText('Siguiente')).toBeVisible();
    await page.getByText('Siguiente').click({ force: true });
    await row.getByRole('button').nth(2).click();
    const confirm = page.getByRole('dialog').filter({ hasText: '¿Estás seguro?' });
    await expect(confirm).toContainText('oculta');
    await confirm.getByRole('button', { name: /Ocultar/ }).click();
    await expect(page.getByText(/Empresa eliminada exitosamente/)).toBeVisible();
  });

  test('completes task CRUD, search, pagination, status modal and soft delete', async ({ page }) => {
    await page.goto('/dashboard/tareas');
    await expect(page.getByRole('heading', { name: 'Gestión de Tareas' })).toBeVisible();
    await page.getByRole('button', { name: 'Nueva Tarea' }).click();
    const create = page.getByRole('dialog').filter({ hasText: 'Crear Tarea' });
    await create.locator('[formcontrolname="title"]').fill('Nueva tarea');
    await create.locator('[formcontrolname="description"]').fill('Descripción');
    await create.locator('[formcontrolname="dueDate"]').fill('2099-01-01');
    await create.locator('[formcontrolname="assignedUserId"]').selectOption('u1');
    await create.locator('[formcontrolname="clientId"]').selectOption('c1');
    await create.getByRole('button', { name: 'Crear tarea' }).click();
    await expect(page.getByText(/Tarea creada exitosamente/)).toBeVisible();

    const row = page.locator('tbody tr').first();
    await row.getByRole('button').nth(0).click();
    const detail = page.getByRole('dialog').filter({ hasText: 'Detalle de la Tarea' });
    await expect(detail).toContainText('Pendiente');
    await detail.getByRole('button', { name: 'Cerrar' }).click();
    await row.getByRole('button').nth(1).click();
    const edit = page.getByRole('dialog').filter({ hasText: 'Editar Tarea' });
    await edit.locator('[formcontrolname="status"]').selectOption('DONE');
    await edit.getByRole('button', { name: 'Actualizar tarea' }).click();
    await expect(page.getByText(/Tarea actualizada exitosamente/)).toBeVisible();

    const searchResponse = page.waitForResponse((response) => response.url().includes('/api/tasks/search?query=Seg'));
    await page.getByPlaceholder(/Buscar por título/).fill('Seg');
    await searchResponse;
    await expect(page.getByText('Siguiente')).toBeVisible();
    await page.getByText('Siguiente').click({ force: true });
    await row.getByRole('button').nth(2).click();
    const confirm = page.getByRole('dialog').filter({ hasText: '¿Estás seguro?' });
    await confirm.getByRole('button', { name: /Ocultar/ }).click();
    await expect(page.getByText(/Tarea eliminada exitosamente/)).toBeVisible();
  });

  test('completes user CRUD, search, pagination and hard delete', async ({ page }) => {
    await page.goto('/dashboard/usuarios');
    await expect(page.getByRole('heading', { name: 'Gesti' })).toBeVisible();
    await page.getByRole('button', { name: 'Nuevo Usuario' }).click();
    const create = page.getByRole('dialog').filter({ hasText: 'Crear Usuario' });
    await create.locator('[formcontrolname="username"]').fill('bruno');
    await create.locator('[formcontrolname="password"]').fill('secret');
    await create.locator('[formcontrolname="name"]').fill('Bruno');
    await create.locator('[formcontrolname="lastname"]').fill('Perez');
    await create.locator('[formcontrolname="email"]').fill('bruno@test.local');
    await create.getByRole('button', { name: 'Crear Usuario' }).click();
    await expect(page.getByText(/Usuario creado exitosamente/)).toBeVisible();

    const row = page.locator('tbody tr').first();
    await row.getByRole('button').nth(0).click();
    await expect(page.getByRole('dialog').filter({ hasText: 'Ficha del Usuario' })).toContainText('ADMIN');
    await page.getByRole('dialog').filter({ hasText: 'Ficha del Usuario' }).getByRole('button', { name: 'Cerrar' }).click();
    await row.getByRole('button').nth(1).click();
    const edit = page.getByRole('dialog').filter({ hasText: 'Editar Usuario' });
    await edit.locator('[formcontrolname="role"]').selectOption('USER');
    await edit.getByRole('button', { name: 'Actualizar Usuario' }).click();
    await expect(page.getByText(/Usuario actualizado exitosamente/)).toBeVisible();

    const searchResponse = page.waitForResponse((response) => response.url().includes('/api/users/search?query=ana'));
    await page.getByPlaceholder(/Buscar usuarios/).fill('ana');
    await searchResponse;
    await expect(page.getByText('Siguiente')).toBeVisible();
    await page.getByText('Siguiente').click({ force: true });
    await row.getByRole('button').nth(3).click();
    const confirm = page.getByRole('dialog').filter({ hasText: '¿Estás seguro?' });
    await confirm.getByRole('button', { name: /Eliminar/ }).click();
    await expect(page.getByText(/Usuario eliminado exitosamente/)).toBeVisible();
  });

  test('searches, paginates and reads administrative contacts', async ({ page }) => {
    await page.goto('/dashboard/contactos');
    await expect(page.getByRole('heading', { name: 'Mensajes de contacto' })).toBeVisible();
    const searchResponse = page.waitForResponse((response) => response.url().includes('/api/contact-message/search?query=Consulta'));
    await page.getByPlaceholder(/Buscar por nombre/).fill('Consulta');
    await searchResponse;
    await expect(page.getByText('Siguiente')).toBeVisible();
    await page.getByText('Siguiente').click({ force: true });
    await page.getByRole('button', { name: 'Leer mensaje' }).click();
    const detail = page.getByRole('dialog').filter({ hasText: 'Detalle del mensaje' });
    await expect(detail).toContainText('Necesito información');
    await detail.getByRole('button', { name: 'Cerrar' }).click();
  });
});

async function seedSession(page: Page, role: 'ADMIN' | 'USER'): Promise<void> {
  await page.addInitScript(({ role }) => {
    localStorage.setItem('crm_access_token', 'access');
    localStorage.setItem('crm_refresh_token', 'refresh');
    localStorage.setItem('crm_role', role.toLowerCase());
  }, { role });
}

async function installApi(page: Page, role: 'ADMIN' | 'USER' | 'PUBLIC'): Promise<void> {
  const state = {
    clients: [client],
    companies: [company],
    tasks: [task],
    users: [user],
    contacts: [contact],
  };
  let firstClientsRequest = true;

  await page.route('**/api/**', async (route) => {
    await handleApi(route, state, role, firstClientsRequest);
    if (route.request().url().includes('/api/clients?') && route.request().method() === 'GET') {
      firstClientsRequest = false;
    }
  });
}

async function handleApi(
  route: Route,
  state: { clients: Array<typeof client>; companies: Array<typeof company>; tasks: Array<typeof task>; users: Array<typeof user>; contacts: Array<typeof contact> },
  role: 'ADMIN' | 'USER' | 'PUBLIC',
  firstClientsRequest: boolean,
): Promise<void> {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  const method = request.method();
  const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const pageResponse = (content: unknown[], total = 21) => json({ content, totalElements: total, totalPages: Math.ceil(total / 10) });

  if (path === '/api/auth/login' && method === 'POST') return json({ access: 'access', refresh: 'refresh', role }, 200);
  if (path === '/api/auth/refresh' && method === 'POST') return json({ access: 'refreshed-access', refresh: 'refreshed-refresh', role }, 200);
  if (path === '/api/auth/logout' && method === 'POST') return route.fulfill({ status: 204 });
  if (path === '/api/contact-message' && method === 'POST') return json(contact, 201);

  if (path === '/api/clients' && method === 'GET') return pageResponse(state.clients, firstClientsRequest ? 21 : state.clients.length);
  if (path === '/api/clients/search' && method === 'GET') return pageResponse(state.clients, 21);
  if (path === '/api/clients' && method === 'POST') {
    const created = { ...client, id: `c${state.clients.length + 1}`, ...JSON.parse(request.postData() ?? '{}') };
    state.clients.push(created);
    return json(created, 201);
  }
  if (path.match(/^\/api\/clients\/[^/]+$/) && method === 'GET') return json(state.clients[0]);
  if (path.match(/^\/api\/clients\/[^/]+$/) && method === 'PUT') return json(state.clients[0]);
  if (path.match(/^\/api\/clients\/[^/]+$/) && method === 'DELETE') return route.fulfill({ status: 204 });

  if (path === '/api/companies' && method === 'GET') return pageResponse(state.companies, 21);
  if (path === '/api/companies/search' && method === 'GET') return pageResponse(state.companies, 21);
  if (path === '/api/companies' && method === 'POST') return json(company, 201);
  if (path.match(/^\/api\/companies\/[^/]+$/) && method === 'GET') return json(company);
  if (path.match(/^\/api\/companies\/[^/]+$/) && method === 'PUT') return json(company);
  if (path.match(/^\/api\/companies\/[^/]+$/) && method === 'DELETE') return route.fulfill({ status: 204 });

  if (path === '/api/tasks' && method === 'GET') return pageResponse(state.tasks, 21);
  if (path === '/api/tasks/search' && method === 'GET') return pageResponse(state.tasks, 21);
  if (path === '/api/tasks' && method === 'POST') return json(task, 201);
  if (path.match(/^\/api\/tasks\/[^/]+$/) && method === 'GET') return json(task);
  if (path.match(/^\/api\/tasks\/[^/]+$/) && method === 'PUT') return json(task);
  if (path.match(/^\/api\/tasks\/[^/]+$/) && method === 'DELETE') return route.fulfill({ status: 204 });

  if (path === '/api/users' && method === 'GET') return pageResponse(state.users, 21);
  if (path === '/api/users/search' && method === 'GET') return pageResponse(state.users, 21);
  if (path === '/api/users' && method === 'POST') return json(user, 201);
  if (path.match(/^\/api\/users\/[^/]+$/) && method === 'GET') return json(user);
  if (path.match(/^\/api\/users\/[^/]+$/) && method === 'PUT') return json(user);
  if (path.match(/^\/api\/users\/[^/]+$/) && method === 'DELETE') return route.fulfill({ status: 204 });

  if (path === '/api/contact-message' && method === 'GET') return pageResponse(state.contacts, 21);
  if (path === '/api/contact-message/search' && method === 'GET') return pageResponse(state.contacts, 21);
  return json({ message: `Unexpected mocked request: ${method} ${path}` }, 404);
}
