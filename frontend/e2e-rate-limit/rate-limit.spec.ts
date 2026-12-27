import { test, expect } from '@playwright/test';

test('real single-instance CORS header, visible wait and manual resend without automatic HTTP', async ({ page }) => {
  test.setTimeout(45000);
  await page.goto('/iniciar-sesion');
  await expect(page.locator('#btn-login-submit')).toBeVisible();
  const url = 'http://localhost:8080/api/auth/login';
  // Real browser fetch, not routing/mocking: proves CORS exposes Retry-After to JavaScript.
  const headers = await page.evaluate(async (url) => {
    const request = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'missing@example.test', password: 'secret123' }) });
    const initial = await request();
    const limited = await request();
    return { initial: initial.status, status: limited.status, retry: limited.headers.get('Retry-After'), body: await limited.json() };
  }, url);
  expect(headers.initial).toBe(401);
  expect(headers.status).toBe(429);
  expect(Number(headers.retry)).toBeGreaterThan(0);
  expect(headers.body.code).toBe('RATE_LIMIT_EXCEEDED');
  let requests = 0;
  page.on('request', request => { if (request.url() === url && request.method() === 'POST') requests++; });
  await page.locator('#email').fill('missing@example.test');
  await page.locator('#password').fill('secret123');
  const submit = page.locator('#btn-login-submit');
  await submit.click();
  await expect(page.getByText(/Demasiadas solicitudes\. Esperá/)).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(requests).toBe(1);
  await expect(submit).toBeEnabled({ timeout: 22000 });
  expect(requests).toBe(1); // Expiry only enables the manual action.
  const manualResponse = page.waitForResponse(response => response.url() === url && response.request().method() === 'POST');
  await submit.click();
  const admitted = await manualResponse;
  expect(admitted.status()).toBe(401);
  expect((await admitted.json()).code).toBe('AUTHENTICATION_FAILED');
  await expect(page.getByText('Autenticación inválida', { exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

test('confirmation remount keeps a visible manual retry during cooldown without automatic HTTP', async ({ page }) => {
  test.setTimeout(45000);
  await page.goto('/iniciar-sesion');
  await expect(page.locator('#btn-login-submit')).toBeVisible();
  const url = 'http://localhost:8080/api/auth/verify-email';
  const status = await page.evaluate(async url => {
    const request = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'synthetic-missing-token' }) });
    await request();
    return (await request()).status;
  }, url);
  expect(status).toBe(429);
  let requests = 0;
  page.on('request', request => { if (request.url() === url && request.method() === 'POST') requests++; });
  await page.goto('/verificar-email?token=synthetic-missing-token');
  await expect(page.getByRole('button', { name: 'Volver a intentar confirmación' })).toBeDisabled();
  expect(requests).toBe(1);
  await page.getByRole('link', { name: 'Volver al inicio de sesión' }).click();
  await expect(page).toHaveURL(/\/iniciar-sesion$/);
  await expect(page.locator('#btn-login-submit')).toBeVisible();
  await page.goBack(); // SPA remount: root RateLimitService remains, component instance is new.
  const retry = page.getByRole('button', { name: 'Volver a intentar confirmación' });
  await expect(retry).toBeDisabled();
  await expect(page.locator('.spinner-border')).toHaveCount(0);
  expect(requests).toBe(1);
  await expect(retry).toBeEnabled({ timeout: 22000 });
  expect(requests).toBe(1);
  const response = page.waitForResponse(response => response.url() === url && response.request().method() === 'POST');
  await retry.click();
  expect((await response).status()).toBe(400); // Missing token reaches ordinary business validation only after manual action.
  expect(requests).toBe(2);
});
