/// <reference lib="dom" />
import { expect, test, type Page, type TestInfo } from '@playwright/test';

/**
 * Sheet layout on every device of playwright.devices.config.ts (docs/ui-device-checklist.md).
 * For each sheet it checks what broke on a real iPhone (2026-12-20): the sheet is portalled to
 * <body>, fits the screen, is not covered by the bottom navigation, its close button and footer can
 * be tapped, touches in its body reach its own scroll area and scroll it without moving the page
 * behind, inputs are at least 16px (no iOS zoom), and the page never scrolls sideways.
 */

const PHONE_MAX = 767; // Tailwind `md` starts at 768: sheets dock left with no backdrop from there.

async function enter(page: Page, devuser: '1' | '2' = '2') {
  await page.goto(`/?devuser=${devuser}`);
  const prologue = page.getByRole('button', { name: 'Enter the Fort Era' });
  if (await prologue.waitFor({ timeout: 20_000 }).then(() => true, () => false)) await prologue.click();
  // The Railway arrival cutscene only shows when the server says it is due (dev hook __eras).
  const due = await page
    .waitForFunction(() => {
      const eras = (globalThis as unknown as { __eras?: { getState: () => { status: { arrival: unknown } | null; playing: number | null } } }).__eras;
      const st = eras?.getState();
      return st?.status ? st.status.arrival !== null || st.playing !== null : null;
    }, undefined, { timeout: 15_000 })
    .then((h) => h.jsonValue())
    .catch(() => false);
  if (due) {
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.waitFor({ timeout: 6000 }).then(() => true, () => false)) {
      await skip.click();
      await page.getByRole('button', { name: 'Close' }).click();
    }
  }
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

interface SheetFacts {
  inBody: boolean;
  viewport: { w: number; h: number };
  sheet: { top: number; bottom: number; left: number; right: number };
  closeHit: boolean;
  footerHit: boolean | null;
  bodyHitScroller: boolean;
  navCovers: boolean;
  navBlocked: string[];
  scrollable: boolean;
  scrolled: boolean;
  pageMoved: boolean;
  smallInputs: string[];
  pageOverflowX: number;
}

/** Measures the open sheet named `name` in the page. */
async function measure(page: Page, name: string): Promise<SheetFacts> {
  return page.evaluate((title) => {
    const dialog = [...document.querySelectorAll<HTMLElement>('[role=dialog]')].find((d) => d.getAttribute('aria-label') === title);
    if (!dialog) throw new Error(`no dialog "${title}"`);
    const panel = dialog.querySelector<HTMLElement>('.panel')!;
    const scroller = panel.querySelector<HTMLElement>(':scope > .overflow-y-auto')!;
    const footer = panel.querySelector<HTMLElement>(':scope > .border-t');
    const close = dialog.querySelector<HTMLElement>('button[aria-label="Close"]')!;
    const r = panel.getBoundingClientRect();
    const hits = (el: HTMLElement) => {
      const b = el.getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return !!top && el.contains(top);
    };
    // Does the bottom navigation sit on top of the sheet anywhere they overlap?
    const nav = document.querySelector<HTMLElement>('nav[aria-label="Main"]');
    let navCovers = false;
    if (nav) {
      const n = nav.getBoundingClientRect();
      const x1 = Math.max(n.left, r.left), x2 = Math.min(n.right, r.right), y1 = Math.max(n.top, r.top), y2 = Math.min(n.bottom, r.bottom);
      if (x2 > x1 && y2 > y1) {
        const top = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2);
        navCovers = !!top && nav.contains(top);
      }
    }
    // From md the sheet docks beside the map: every navigation button must stay tappable.
    const navBlocked = window.innerWidth >= 768 && nav
      ? [...nav.querySelectorAll<HTMLElement>('button')].filter((btn) => {
          const b = btn.getBoundingClientRect();
          const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return !top || !btn.contains(top);
        }).map((btn) => btn.getAttribute('aria-label') ?? btn.textContent ?? '?')
      : [];
    const sb = scroller.getBoundingClientRect();
    const midTop = document.elementFromPoint(sb.left + sb.width / 2, sb.top + Math.min(sb.height / 2, 60));
    const main = document.querySelector<HTMLElement>('main');
    const mainBefore = main?.scrollTop ?? 0;
    const scrollable = scroller.scrollHeight - scroller.clientHeight > 4;
    const before = scroller.scrollTop;
    // Chats open scrolled to the bottom, so try down first, then up.
    scroller.scrollBy(0, 120);
    let scrolled = scroller.scrollTop !== before;
    if (!scrolled) {
      scroller.scrollBy(0, -120);
      scrolled = scroller.scrollTop !== before;
    }
    scroller.scrollTop = before;
    const smallInputs = [...dialog.querySelectorAll<HTMLElement>('input:not([type=radio]):not([type=checkbox]), textarea, select')]
      .filter((el) => el.offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? ''}] ${getComputedStyle(el).fontSize}`);
    return {
      inBody: dialog.parentElement === document.body,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      sheet: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
      closeHit: hits(close),
      footerHit: footer ? hits(footer) : null,
      bodyHitScroller: !!midTop && scroller.contains(midTop),
      navCovers,
      navBlocked,
      scrollable,
      scrolled,
      pageMoved: (main?.scrollTop ?? 0) !== mainBefore,
      smallInputs,
      pageOverflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  }, name);
}

async function checkSheet(page: Page, info: TestInfo, name: string, shot: string) {
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(400); // let fonts and data settle before measuring
  const f = await measure(page, name);
  await page.screenshot({ path: `../.playwright-mcp/device-checks/${info.project.name}/${shot}.png` });
  const where = `${info.project.name} ${f.viewport.w}x${f.viewport.h} "${name}"`;
  expect(f.inBody, `${where}: sheet is portalled to <body>`).toBe(true);
  expect(f.sheet.top, `${where}: sheet top on screen`).toBeGreaterThanOrEqual(0);
  expect(f.sheet.bottom, `${where}: sheet bottom on screen`).toBeLessThanOrEqual(f.viewport.h + 1);
  expect(f.sheet.left, `${where}: sheet left on screen`).toBeGreaterThanOrEqual(0);
  expect(f.sheet.right, `${where}: sheet right on screen`).toBeLessThanOrEqual(f.viewport.w + 1);
  expect(f.closeHit, `${where}: close button can be tapped`).toBe(true);
  if (f.footerHit !== null) expect(f.footerHit, `${where}: footer (composer) can be tapped`).toBe(true);
  expect(f.navCovers, `${where}: bottom navigation does not cover the sheet`).toBe(false);
  expect(f.navBlocked, `${where}: tablet/desktop navigation stays tappable beside the sheet`).toEqual([]);
  expect(f.bodyHitScroller, `${where}: touches in the sheet reach its scroll area`).toBe(true);
  if (f.scrollable) expect(f.scrolled, `${where}: sheet body scrolls`).toBe(true);
  expect(f.pageMoved, `${where}: page behind does not scroll`).toBe(false);
  expect(f.smallInputs, `${where}: inputs are at least 16px (no iOS zoom)`).toEqual([]);
  expect(f.pageOverflowX, `${where}: no sideways page scroll`).toBeLessThanOrEqual(0);
  if (f.viewport.w <= PHONE_MAX) {
    // Phones and small tablets: the sheet spans the width (8-12px gutters) up to its 560px cap, centred.
    const width = f.sheet.right - f.sheet.left;
    expect(width, `${where}: sheet uses the width up to 560px`).toBeGreaterThanOrEqual(Math.min(f.viewport.w - 40, 559));
    expect(Math.abs(f.sheet.left - (f.viewport.w - f.sheet.right)), `${where}: sheet is centred`).toBeLessThanOrEqual(2);
  }
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  (page as unknown as { __errors: string[] }).__errors = errors;
});

test.afterEach(async ({ page }) => {
  // Never filter console errors (CLAUDE.md mistake log 2026-11-19): explain or fix every one.
  expect((page as unknown as { __errors: string[] }).__errors).toEqual([]);
});

test('About sheet (long, scrolling content)', async ({ page }, info) => {
  await enter(page);
  await page.getByRole('button', { name: 'About MakeCalgaryTalk and era progression' }).click();
  await checkSheet(page, info, 'About MakeCalgaryTalk', 'about');
});

test('Write sheet (form inputs)', async ({ page }, info) => {
  await enter(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Write' }).click();
  await checkSheet(page, info, 'Write', 'write');
});

test('Places sheet', async ({ page }, info) => {
  await enter(page);
  await page.getByRole('button', { name: 'Places list' }).click();
  await checkSheet(page, info, 'Places', 'places');
});

test('Market listing and trade chat sheets (needs the market seed)', async ({ page }, info) => {
  // Four sheets on one page: about 1 minute alone, but over 2 minutes on a tablet under the full parallel run.
  test.setTimeout(180_000);
  await enter(page);
  const market = page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /Market/ });
  // The market tab appears once the era status loads; under parallel load that can take a while.
  const open = await market.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  test.skip(!open, 'market closed: run supabase/dev/dev-seed-market-trades.sql');
  await market.click();
  // Scroll the page down first: the original iPhone bug only showed with the list scrolled.
  await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 600));
  const listing = page.getByText('Snow shovel', { exact: true }).first();
  const seeded = await listing.waitFor({ state: 'attached', timeout: 15_000 }).then(() => true, () => false);
  test.skip(!seeded, 'no Snow shovel listing: re-run the market seed');
  await listing.click();
  await checkSheet(page, info, 'Snow shovel', 'listing');
  await page.getByRole('dialog', { name: 'Snow shovel' }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('tab', { name: /^Chats/ }).click();
  await page.getByText('Oak bookshelf', { exact: true }).first().click();
  await checkSheet(page, info, 'Oak bookshelf', 'trade-chat');
  // The deal strip (requirement v2.23): More with its guidance and options, and the app's question a day after reserving.
  await page.getByRole('dialog', { name: 'Oak bookshelf' }).getByRole('button', { name: 'More trade options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Cancel reservation' })).toBeVisible();
  await checkSheet(page, info, 'Oak bookshelf', 'trade-more');
  await page.getByRole('dialog', { name: 'Oak bookshelf' }).getByRole('button', { name: 'Back to market' }).click();
  await page.getByText('Coffee table', { exact: true }).first().click();
  await expect(page.getByRole('region', { name: 'Deal' }).getByText('Did you sell it to Ann?')).toBeVisible();
  await checkSheet(page, info, 'Coffee table', 'trade-question');
  // Chats holds chats in progress only; my listings and past trades are in Home → Market (requirement v2.28).
  await page.getByRole('dialog', { name: 'Coffee table' }).getByRole('button', { name: 'Back to market' }).click();
  await page.getByRole('button', { name: /My listings and past trades are in Home/ }).click();
  await expect(page.getByRole('tab', { name: /My listings \(/ })).toBeVisible();
  await page.getByRole('tab', { name: /Other trades \(/ }).click();
  await expect(page.getByText(/Bought from Ann/).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll on Home → Market').toBe(true);
  await page.screenshot({ path: `../.playwright-mcp/device-checks/${info.project.name}/home-market.png` });
});
