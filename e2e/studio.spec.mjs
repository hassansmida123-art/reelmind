import { test, expect } from '@playwright/test';
import { startServer, randomEmail, randomPassword } from '../server/scripts/isolatedServer.js';

let server;
test.beforeAll(async () => { server = await startServer({ classroom: true, worker: true }); });
test.afterAll(async () => { await server?.stop(); });

const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const link = (page, name) => page.getByRole('link', { name });
async function snapshot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: test.info().outputPath(name + '.png'), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow, name).toBeLessThanOrEqual(1);
}
async function credentials(page, email, password) {
  await page.getByLabel('Email', {exact: true}).fill(email);
  await page.locator('input[name=password]').fill(password);
}
async function register(page) {
  const email = randomEmail();
  await button(page, 'Create account').click();
  await credentials(page, email, randomPassword());
  await button(page, 'Create account').click();
  return email;
}

test('protected deep link, mobile RBAC and immediate admin changes', async ({ page, browser }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(server.base + '/library');
  await expect(page).toHaveURL(/\/login$/);
  await snapshot(page, 'mobile-login');
  const email = await register(page);
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  await page.goto(server.base + '/admin/accounts');
  await expect(page).toHaveURL(/\/create$/);
  await expect(link(page, 'Accounts')).toHaveCount(0);
  await expect(button(page, 'Generate video')).toBeVisible();
  await button(page, 'Generate video').click();
  await expect(page.locator('textarea')).toHaveAttribute('aria-invalid', 'true');
  await snapshot(page, 'mobile-editor');
  for (const width of [320, 768, 1024, 1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await snapshot(page, 'editor-' + width);
  }
  const admin = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await admin.goto(server.base + '/admin/accounts');
  await credentials(admin, server.secrets.adminEmail, server.secrets.adminPassword);
  await button(admin, 'Sign in').click();
  await expect(admin).toHaveURL(/\/admin\/accounts$/);
  const role = admin.getByLabel('Role for ' + email);
  await expect(role).toHaveValue('standard');
  await role.selectOption('premium');
  await expect(role).toHaveValue('premium');
  await snapshot(admin, 'accounts');
  await page.reload();
  await expect(page.getByText('premium', {exact: true})).toBeVisible();
  await role.selectOption('standard');
  await expect(role).toHaveValue('standard');
  await admin.close();
  await button(page, 'Sign out').click();
  await expect(page).toHaveURL(/\/login$/);
});

test('compose, render, download, rename, cancel deletion and confirm deletion', async ({ page }) => {
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(server.base);
  await link(page, 'Sign in').click();
  await expect(button(page, 'Sign in')).toBeVisible();
  await snapshot(page, 'login');
  await register(page);
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.locator('.composer')).toContainText('Offline');
  await snapshot(page, 'editor');
  await button(page, /16:9/).click();
  await button(page, /Anime/).click();
  await expect(page.locator('.frame img')).toHaveAttribute('src', /anime/);
  await snapshot(page, 'landscape');
  await button(page, 'The last orbit').click();
  await snapshot(page, 'sample');
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(button(page, 'Generate video')).toBeInViewport({ ratio: 0.9 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await button(page, 'Generate video').click();
  await expect(page).toHaveURL(/\/videos\/[a-f0-9]{24}$/);
  await expect(button(page, 'Stop')).toBeVisible();
  await snapshot(page, 'progress');
  const downloadLink = link(page, 'Download MP4');
  await expect(downloadLink).toBeVisible({ timeout: 90000 });
  await expect(page.locator('video')).toHaveJSProperty('videoWidth', 1080);
  await page.locator('video').evaluate(async video => {
    video.muted = true;
    await video.play();
  });
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBeGreaterThan(0.2);
  await page.locator('video').evaluate(video => video.pause());
  await snapshot(page, 'result');
  const downloaded = page.waitForEvent('download');
  await downloadLink.click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.mp4$/);
  await link(page, /Library/).click();
  await button(page, /^Rename /).click();
  const title = page.getByRole('dialog').getByRole('textbox');
  await expect(title).toBeFocused();
  await title.fill(' ');
  await expect(button(page, 'Save title')).toBeDisabled();
  await title.fill('x'.repeat(121));
  await expect(button(page, 'Save title')).toBeDisabled();
  await title.fill('Flight log');
  await button(page, 'Save title').click();
  await expect(link(page, /^Flight log$/)).toBeVisible();
  await page.reload();
  await expect(link(page, /^Flight log$/)).toBeVisible();
  await snapshot(page, 'library');
  await button(page, 'Delete Flight log').click();
  await expect(button(page, 'Cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Delete Flight log').click();
  await button(page, 'Delete video').click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a stopped render restores the credit and an invalid URL has a way back', async ({ page }) => {
  await page.goto(server.base + '/videos/missing');
  await register(page);
  await expect(page.getByRole('alert')).toContainText(/malformed|not found|could not/i);
  await page.goto(server.base + '/create');
  await button(page, 'The last orbit').click();
  await button(page, 'Generate video').click();
  await button(page, 'Stop').click();
  await expect(page.getByText(/credit was given back/i)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.credits')).toContainText('3/3');
});

test('library recovers from a server error and a revoked session returns to login', async ({ page }) => {
  await page.goto(server.base + '/login');
  await register(page);
  await expect(page).toHaveURL(/\/create$/);
  await page.route('**/api/videos', route => route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } }));
  await link(page, /Library/).click();
  await expect(page.getByText(/Temporarily unavailable/)).toBeVisible();
  await page.unroute('**/api/videos');
  await button(page, 'Try again').click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  await expect(button(page, 'Try again')).toHaveCount(0);
  await page.request.post(server.base + '/api/auth/logout');
  await link(page, /^Create$/).click();
  await link(page, /Library/).click();
  await expect(page.getByText(/session has ended/)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('malformed startup response is recoverable without reloading the page', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { message: 'wrong shape' } }), { times: 1 });
  await page.goto(server.base + '/create');
  await expect(page.getByRole('alert')).toContainText('malformed');
  await button(page, 'Try again').click();
  await expect(button(page, 'Sign in')).toBeVisible();
});

test('the library refreshes an active job and the finished deep link survives a reload', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(server.base);
  await link(page, 'Sign in').click();
  await register(page);
  await button(page, 'The last orbit').click();
  await button(page, /16:9/).click();
  await button(page, 'Generate video').click();
  await expect(button(page, 'Stop')).toBeInViewport();
  await link(page, /Library/).click();
  await expect(link(page, 'Watch progress')).toBeVisible();
  await expect(button(page, /^Rename /)).toBeVisible({ timeout: 90000 });
  await link(page, /^Open /).click();
  await page.reload();
  await expect(page.locator('video')).toHaveJSProperty('videoWidth', 1920, { timeout: 15000 });
  await snapshot(page, 'mobile-result');
});
