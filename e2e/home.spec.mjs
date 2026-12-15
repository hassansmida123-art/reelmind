import { test, expect } from '@playwright/test';
import { startServer, randomEmail, randomPassword } from '../server/scripts/isolatedServer.js';

let server;
test.beforeAll(async () => { server = await startServer({ classroom: true }); });
test.afterAll(async () => { await server?.stop(); });

test('homepage layouts fit phones, tablets and desktop screens', async ({ page }, info) => {
  for (const concept of ['poster', 'studio', 'contact']) {
    await page.goto(server.base + '/home/' + concept);
    await expect(page.locator('.rm-home h1')).toBeVisible();
    for (const [width, height] of [[1440,900], [1024,768], [768,1024], [390,844], [320,640]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async () => {
        await Promise.all([...document.images].map(img => img.decode()));
        await document.fonts.ready;
      });
      await page.screenshot({ path: info.outputPath(concept + '-' + width + '.png'), fullPage: true });
      const cutOff = await page.locator('header, main, h1, .rm-home button, .rm-tools, .rm-sheet, .rm-header nav').evaluateAll(els =>
        els.filter(e => e.offsetWidth && e.scrollWidth > e.clientWidth + 2).map(e => e.className));
      expect.soft(cutOff, concept + ' at ' + width).toEqual([]);
    }
  }
});

test('switch designs, play the film and bring the draft through registration', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(server.base + '/home/poster');
  const button = name => page.getByRole('button', { name });
  await button('Next scene').click();
  await expect(page.getByText('The Signal', { exact: true })).toBeVisible();
  await button('Previous scene').click();
  await button('Watch film').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link', { name: 'Studio' }).click();
  await button('The last orbit').click();
  await expect(page.getByLabel('Video idea')).toHaveValue('The last orbit');
  await button('Select Anime').click();
  await expect(page.getByLabel('Visual style')).toHaveValue('anime');
  await page.getByLabel('Aspect ratio').selectOption('16:9');
  await button('Continue to editor').click();
  await page.locator('input[name=email]').fill(randomEmail());
  await page.locator('input[name=password]').fill(randomPassword());
  await button('Create account').click();
  await expect(page).toHaveURL(server.base + '/create');
  await expect(page.locator('textarea')).toHaveValue('The last orbit');
  await expect(button(/Landscape/)).toHaveAttribute('aria-pressed', 'true');
  await expect(button(/Anime/)).toHaveAttribute('aria-pressed', 'true');
  await page.goto(server.base + '/home/contact');
  await button(/Storybook/).click();
  await button('Use this style').click();
  await expect(button(/Storybook/)).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('header keeps a mobile draft when comparing pages and signing in', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(server.base + '/home/studio');
  await page.getByLabel('Video idea').fill('An island above the clouds');
  await page.getByRole('link', { name: 'Poster' }).click();
  await page.getByRole('link', { name: 'Studio' }).click();
  await expect(page.getByLabel('Video idea')).toHaveValue('An island above the clouds');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.locator('input[name=email]').fill(server.secrets.adminEmail);
  await page.locator('input[name=password]').fill(server.secrets.adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('textarea')).toHaveValue('An island above the clouds');
});

test('the root opens Poster before and after sign-up without the preview switcher', async ({ page }, info) => {
  await page.goto(server.base);
  await expect(page.getByRole('heading', { name: /One line in/ })).toBeVisible();
  await expect(page).toHaveURL(server.base + '/');
  await expect(page.getByRole('navigation', { name: 'Homepage designs' })).toHaveCount(0);
  await expect(page.locator('.rm-scene.is-active')).toHaveAttribute('src', '/art/first-light.webp');
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(img => img.decode()));
    await document.fonts.ready;
  });
  for (const [width, height] of [[1440,900], [1280,720], [768,1024], [390,844], [320,640]]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Get started' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('home-' + width + '.png'), fullPage: true });
  }
  await page.getByRole('button', { name: 'Start creating' }).click();
  await page.locator('input[name=email]').fill(randomEmail());
  await page.locator('input[name=password]').fill(randomPassword());
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(server.base + '/create');
  await page.goto(server.base);
  await expect(page.getByRole('heading', { name: /One line in/ })).toBeVisible();
  await expect(page).toHaveURL(server.base + '/');
  await page.getByRole('button', { name: 'Open studio' }).click();
  await expect(page).toHaveURL(server.base + '/create');
});

test('compare plans, start a trial and see credits carried into Premium', async ({ page }, info) => {
  await page.goto(server.base);
  const plans = page.locator('#plans');
  const go = page.getByRole('link', { name: 'Plans', exact: true });
  for (const [width, height] of [[1440,900], [768,1024], [390,844], [341,700], [320,640]]) {
    await page.setViewportSize({ width, height });
    await expect(go).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const brand = await page.locator('.brand').boundingBox();
    expect(brand.x + brand.width).toBeLessThanOrEqual((await go.boundingBox()).x);
    await go.click();
    await expect(page.getByRole('heading', { name: 'Free Trial' })).toBeInViewport();
    await expect(plans).toHaveAccessibleName('One studio. Two plans.');
    const trial = plans.getByRole('article').filter({ hasText: 'Free Trial' });
    const premium = plans.getByRole('article').filter({ hasText: 'Premium' });
    await expect(trial.getByText('$0', { exact: true })).toBeVisible();
    await expect(premium.getByText('$9.99', { exact: true })).toBeVisible();
    await expect(premium).toContainText(/one.time/i);
    for (const card of [trial, premium]) {
      // The artwork intentionally extends outside the card. Check the visible content.
      expect(await card.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return [...el.children].every(child => {
          const box = child.getBoundingClientRect();
          return box.left >= bounds.left && box.right <= bounds.right && child.scrollWidth <= child.clientWidth + 1;
        });
      })).toBe(true);
    }
    await expect(plans.getByText('3 video credits')).toBeVisible();
    await expect(plans.getByText('20 video credits')).toBeVisible();
    await expect(plans.getByRole('heading', { name: 'Premium' })).toBeVisible();
    await plans.screenshot({ path: info.outputPath('plans-' + width + '.png') });
    expect(await plans.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole('link', { name: 'Back to top' }).click();
    await expect(go).toBeInViewport();
  }
  await page.goto(server.base + '/#plans');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Free Trial' })).toBeInViewport();
  await page.getByText('How do video credits work?').click();
  await expect(plans.getByText(/Stopping a render/)).toBeVisible();
  await page.getByRole('button', { name: 'How to get Premium' }).click();
  await expect(page.getByRole('dialog')).toContainText('$9.99');
  await expect(page.getByRole('dialog')).toContainText('17 of 20 left');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start free trial' }).click();
  const email = randomEmail();
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(randomPassword());
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(server.base + '/create');
  await page.goto(server.base + '/#plans');
  await expect(plans).toContainText('3 of 3 credits left');
  await server.db.collection('users').updateOne({ email }, { $set: { videosUsed: 2, role: 'premium' } });
  await page.reload();
  await expect(plans).toContainText('18 of 20 credits left');
  await expect(plans.getByRole('button', { name: 'How to get Premium' })).toHaveCount(0);
  await plans.getByRole('button', { name: 'Go to studio' }).click();
  await expect(page).toHaveURL(server.base + '/create');
});
