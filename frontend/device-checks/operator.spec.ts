/// <reference lib="dom" />
import { expect, test, type Page, type TestInfo } from '@playwright/test';

/**
 * The operator dashboard (requirement v2.42 §20.1) on every device. The report queue and the actions
 * on it are answered here, not by the database, so the check never removes or bans anything and
 * always has a 24-character name, a long text and photos-free items to lay out.
 */
const NAME = 'ChristopherAlexanderJohn';
const item = (n: number, more = {}) => ({
  kind: 'post', id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, body: `Report ${n}. ${'A longer text about something in the neighbourhood. '.repeat(n === 1 ? 12 : 2)}`,
  author_name: NAME, community_name: 'Marlborough', day: '2026-12-30', hidden: n === 1, reports: n, other_reports: 1, reasons: ['hate'], details: [{ reason: 'hate', text: 'W'.repeat(120) }], photos: [], ...more,
});
const queue = (from: number) => ({ posts: Array.from({ length: 12 }, (_, i) => item(i + 1)).slice(from), listings: [], comments: [], entries: [], notes: [] });

interface Calls {
  moderate: unknown[];
  sanction: unknown[];
  market: unknown[];
}
async function answer(page: Page): Promise<Calls> {
  const calls: Calls = { moderate: [], sanction: [], market: [] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const on = (fn: string, reply: (body: Record<string, unknown>) => unknown) =>
    page.route(`**/rest/v1/rpc/${fn}`, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
      return route.fulfill({ status: 200, headers: cors, json: reply((route.request().postDataJSON() ?? {}) as Record<string, unknown>) });
    });
  await on('ops_queue', () => queue(calls.moderate.length));
  await on('ops_moderate', (b) => {
    calls.moderate.push(b);
    return queue(calls.moderate.length);
  });
  await on('ops_sanction', (b) => {
    calls.sanction.push(b);
    return { author_name: NAME };
  });
  await on('ops_market', (b) => {
    if (b.mode) calls.market.push(b);
    return { mode: b.mode ?? 'auto', open: b.mode !== 'off', railway_reached: true };
  });
  return calls;
}

async function fits(page: Page, info: TestInfo, shot: string) {
  await page.waitForTimeout(300);
  await page.screenshot({ path: `../.playwright-mcp/device-checks/${info.project.name}/operator-${shot}.png` });
  const f = await page.evaluate(() => {
    const shown = <T extends Element>(q: string) => [...document.querySelectorAll<T & HTMLElement>(q)].filter((e) => e.offsetParent !== null);
    const wide = shown('main section, main .overflow-y-auto').filter((e) => e.scrollWidth > e.clientWidth + 1);
    const inputs = shown<HTMLInputElement>('input, textarea, select').filter((e) => (e as HTMLInputElement).type !== 'radio' && (e as HTMLInputElement).type !== 'checkbox');
    return {
      pageX: document.documentElement.scrollWidth - innerWidth,
      wide: wide.map((e) => e.getAttribute('aria-label') ?? e.className),
      small: matchMedia('(pointer: coarse)').matches ? inputs.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length : 0,
      canvas: document.querySelectorAll('canvas').length,
    };
  });
  expect(f, `${info.project.name} ${shot}`).toEqual({ pageX: 0, wide: [], small: 0, canvas: 0 });
}

const menu = (page: Page, name: string) => page.getByRole('navigation', { name: 'Operator' }).getByRole('button', { name, exact: true });
const errorsOf = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
});
test.afterEach(({ page }) => {
  expect(errorsOf.get(page)).toEqual([]);
});

test('operator dashboard: every menu fits, drafts stay, actions ask first', async ({ page }, info) => {
  // Sign in first: WebKit cannot load the bot check's blob files while requests are answered here.
  await page.goto('/?operator=reports&devuser=1');
  await expect(page.getByRole('button', { name: 'Dev · Ann' })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('navigation', { name: 'Operator' })).toBeVisible();
  const calls = await answer(page);
  await page.goto('/?operator=reports');
  const first = page.getByRole('button', { name: /Report 1\./ });
  await first.click({ timeout: 40_000 });
  const reason = page.getByLabel('Reason for the author');
  await reason.fill('Please keep it kind.');
  await fits(page, info, 'reports');

  // Remove asks; going back sends nothing.
  await page.getByRole('button', { name: 'Remove post' }).click();
  await fits(page, info, 'remove-ask');
  await page.getByRole('button', { name: 'Go back' }).click();
  expect(calls.moderate).toEqual([]);

  // The draft survives another menu, and Back returns to it.
  for (const name of ['Suspensions', 'Calgary Today', 'Questions', 'Market', 'Buildings', 'Metrics']) {
    await menu(page, name).click();
    await expect(page.locator(`main section[aria-label="${name}"]`)).toBeVisible();
    await expect(page.getByText('Loading…').filter({ visible: true })).toHaveCount(0);
    if (name === 'Buildings') expect((await page.getByLabel(/^Name of /).first().boundingBox())!.width).toBeGreaterThan(100);
    await fits(page, info, name.toLowerCase().replace(' ', '-'));
  }
  expect(page.url()).toContain('operator=metrics');
  await page.goBack();
  await expect(page.locator('main section[aria-label="Buildings"]')).toBeVisible();
  await menu(page, 'Reports').click();
  await expect(reason).toHaveValue('Please keep it kind.');

  // Ban asks, then sends the written reason.
  await page.getByRole('button', { name: 'Ban', exact: true }).click();
  expect(calls.sanction).toEqual([]);
  await page.getByRole('group', { name: 'Ban the author?' }).getByRole('button', { name: 'Ban' }).click();
  await expect(page.getByText(`Banned ${NAME}.`)).toBeVisible();
  expect(calls.sanction).toEqual([expect.objectContaining({ sanction: 'ban', reason: 'Please keep it kind.', days: null })]);

  await page.getByRole('button', { name: 'Remove post' }).click();
  await page.getByRole('group', { name: 'Remove this post?' }).getByRole('button', { name: 'Remove' }).click();
  await expect(first).toHaveCount(0);
  expect(calls.moderate).toHaveLength(1);

  // The market switch asks; going back puts the choice back.
  await menu(page, 'Market').click();
  await page.getByLabel('Closed', { exact: true }).click();
  await page.getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByLabel('Automatic (opens with the Railway Era)')).toBeChecked();
  expect(calls.market).toEqual([]);
  await page.getByLabel('Closed', { exact: true }).click();
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.getByText('The marketplace is closed')).toBeVisible();
  expect(calls.market).toHaveLength(1);

  await page.reload();
  await expect(page.locator('main section[aria-label="Market"]')).toBeVisible({ timeout: 40_000 });
  await expect(menu(page, 'Market')).toBeInViewport({ ratio: 0.95 });
});

test('operator dashboard: a resident sees no tools', async ({ page }, info) => {
  await page.goto('/?operator=reports&devuser=2');
  await expect(page.getByText('This page is for operators only.')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('navigation', { name: 'Operator' })).toHaveCount(0);
  await fits(page, info, 'resident');
});

test('operator dashboard: a visitor sees the sign-in form', async ({ page }, info) => {
  await page.goto('/?operator=reports&devuser=visitor');
  await expect(page.getByText('Sign in with your operator account.')).toBeVisible({ timeout: 40_000 });
  await fits(page, info, 'visitor');
});
