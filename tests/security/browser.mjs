// Local browser integration against the real Apps Script handlers with in-memory Sheets.
// All external requests are intercepted; no real accounts or farm data are touched.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { harness } from './sheets-harness.mjs';

process.env.VITE_SUPABASE_URL = 'https://security-test.supabase.co';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'test-public-key';
process.env.VITE_GOOGLE_SHEETS_WEB_APP_URL = 'https://security-test.invalid/exec';
const server = await createServer({ server: { host: '127.0.0.1', port: 5189, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  const h = harness();
  const user = {
    id: 'user-1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'owner@example.test',
    user_metadata: { name: 'Test Owner' },
    app_metadata: { provider: 'email', providers: ['email'] },
    created_at: new Date().toISOString(),
  };
  const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.testsignature`;
  const writes = [];
  const requests = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === '127.0.0.1') return route.continue();
    const fulfill = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(data),
      });
    if (url.hostname === 'security-test.supabase.co') {
      if (request.method() === 'OPTIONS')
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': '*',
            'access-control-allow-headers': '*',
          },
        });
      if (url.pathname.endsWith('/token'))
        return fulfill({
          access_token: token,
          refresh_token: 'test-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user,
        });
      if (url.pathname.endsWith('/user')) return fulfill(user);
      if (url.pathname.endsWith('/logout')) return fulfill({});
    }
    if (url.hostname === 'security-test.invalid') {
      requests.push(request.method());
      if (request.method() === 'GET')
        return fulfill(h.context.doGet({ parameter: Object.fromEntries(url.searchParams) }));
      const body = request.postDataJSON();
      if (body.action !== 'list') writes.push(body);
      const result = h.request(body);
      if (!result.ok) console.log(`Mock backend rejected ${body.action}: ${result.code}`);
      return fulfill(result);
    }
    return route.fulfill({ status: 200, body: '' });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:5189');
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  assert.equal(requests.length, 0, 'No Sheets requests before login');
  await page.getByPlaceholder('Username or email').fill(user.email);
  await page.getByPlaceholder('At least 8 characters').fill('test-password-123');
  await page
    .getByRole('button', { name: 'Sign in to Sinha Fisheries Dashboard', exact: true })
    .count()
    .then(async (count) => {
      if (count)
        await page
          .getByRole('button', { name: 'Sign in to Sinha Fisheries Dashboard', exact: true })
          .click();
      else await page.locator('button.login-submit').click();
    });
  await page.getByRole('heading', { name: 'Sinha Fisheries Dashboard', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Farm Expenses', exact: true }).first().click();
  await page.getByRole('button', { name: 'Add Expense', exact: true }).click();
  await page.getByPlaceholder('0.00', { exact: true }).fill('125');
  await page.locator('form button[type="submit"]').click();
  try {
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem('aquaflow_expenses') || '[]').some(
        (item) => item.amount === 125,
      ),
    );
  } catch (error) {
    console.log(
      'Writes:',
      writes.map((body) => body.action),
    );
    console.log('Page:', (await page.locator('body').innerText()).slice(-2200));
    console.log('Browser errors:', errors);
    throw error;
  }
  assert.equal(writes.filter((body) => body.action === 'addExpense').length, 1);
  await page
    .getByRole('button', { name: /Reports/, exact: false })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Farm Analytics & Operational Reports' }).waitFor();
  assert.equal(await page.locator('.report-charts-grid svg').count(), 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { name: 'Farm Analytics & Operational Reports' }).waitFor();
  await page.getByRole('button', { name: 'Signed in as Test Owner' }).click();
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('aquaflow_expenses')), null);
  assert.equal(await page.evaluate(() => localStorage.getItem('aquaflow_fish_cycles')), null);
  assert.deepEqual(errors, []);
  console.log(
    'Browser checks passed: no pre-login data access; login → expense → backend save → reports/charts; mobile render; logout cache clearing.',
  );
} finally {
  await browser?.close();
  await server.close();
}
