/// <reference lib="dom" />
import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Live trade chat (requirement v2.12 / v2.20 §13.3): with the chat open on both sides, the other side's
 * messages and deal bar changes appear without reopening anything. Needs the local Realtime service and
 * the market seed (supabase/dev/dev-seed-market-trades.sql; re-run it before each run, this test moves
 * "Kids hockey skates" forward). Runs once, on the iphone-13 project (Ben in Safari's engine) with Ann
 * in a desktop-sized page of the same browser.
 */

async function openChat(browser: Browser, devuser: '1' | '2', viewport: { width: number; height: number } | null, item: string) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`/?devuser=${devuser}`);
  const prologue = page.getByRole('button', { name: 'Enter the Fort Era' });
  if (await prologue.waitFor({ timeout: 20_000 }).then(() => true, () => false)) await prologue.click();
  const market = page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /Market/ });
  const open = await market.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  test.skip(!open, 'market closed: run supabase/dev/dev-seed-market-trades.sql');
  await market.click();
  await page.getByRole('tab', { name: /trades/i }).click();
  await page.getByText(item, { exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: item })).toBeVisible();
  return { page, errors };
}

async function send(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Trade message' }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

test('messages and deal steps arrive live while both chats are open', async ({ browser, page }, info) => {
  test.skip(info.project.name !== 'iphone-13', 'two-person check runs once');
  const item = 'Kids hockey skates';
  // Ben: this project's phone page; Ann: a desktop-sized page in the same browser.
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const ann = await openChat(browser, '1', { width: 1280, height: 800 }, item);
  await page.goto('/?devuser=2');
  const prologue = page.getByRole('button', { name: 'Enter the Fort Era' });
  if (await prologue.waitFor({ timeout: 20_000 }).then(() => true, () => false)) await prologue.click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /Market/ }).click();
  await page.getByRole('tab', { name: /trades/i }).click();
  await page.getByText(item, { exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: item })).toBeVisible();
  await page.waitForTimeout(1500); // both sockets joined

  const fromBen = `Live from Ben ${Date.now()}`;
  await send(page, fromBen);
  await expect(ann.page.getByText(fromBen, { exact: true }), 'Ann sees Ben’s message without reopening').toBeVisible({ timeout: 5000 });

  const fromAnn = `Live from Ann ${Date.now()}`;
  await send(ann.page, fromAnn);
  await expect(page.getByText(fromAnn, { exact: true }), 'Ben sees Ann’s message without reopening').toBeVisible({ timeout: 5000 });

  // Ann reserves it for Ben from the deal bar (v2.20); Ben's bar changes live. Then Ben sets a reminder time
  // from ⋯ and Ann's bar shows it live.
  await ann.page.getByRole('region', { name: 'Deal' }).getByRole('button', { name: 'Reserve', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Deal' }).getByText('🔖 Reserved for you'), 'Ben’s deal bar changes live').toBeVisible({ timeout: 5000 });
  await page.getByRole('button', { name: 'More trade options' }).click();
  await page.getByRole('menuitem', { name: /Set a reminder time/ }).click();
  const dayInput = page.getByLabel('Day (Calgary)');
  const today = await dayInput.inputValue();
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  await dayInput.fill(tomorrow);
  await page.getByRole('button', { name: 'Save time' }).click();
  await expect(ann.page.getByRole('region', { name: 'Deal' }).getByText(/📅/), 'Ann’s deal bar shows the time live').toBeVisible({ timeout: 5000 });

  await page.screenshot({ path: `../.playwright-mcp/device-checks/${info.project.name}/live-chat-ben.png` });
  await ann.page.screenshot({ path: `../.playwright-mcp/device-checks/${info.project.name}/live-chat-ann.png` });
  expect([...errors, ...ann.errors]).toEqual([]);
});
