import { expect, test, type Page } from '@playwright/test';

/**
 * M1 user flow with two residents at once (seeded local dev users), requirement v2.1 §7:
 * Ann (Mahogany) writes without choosing a place; Ben (Auburn Bay) reads it in Fort Calgary,
 * narrows by community and category, marks it Helpful and comments; Ann sees both; a signed-out
 * visitor can read but is asked to sign in to react.
 */

/** First visit: the Mohkinstsis prologue shows once; enter the Fort Era. */
async function enter(page: Page, url: string) {
  await page.goto(url);
  const prologue = page.getByRole('dialog', { name: 'Mohkinstsis' });
  await expect(prologue).toBeVisible();
  await prologue.getByRole('button', { name: 'Enter the Fort Era' }).click();
  await expect(prologue).toHaveCount(0);
  await passArrival(page);
}

/**
 * When the local city has already reached the Railway Era, a resident who was here before it came
 * sees its arrival cutscene once (requirement v2.5 §5.3): skip it and close the card. In CI (no
 * seed, few residents) it never shows.
 */
async function passArrival(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip' });
  // Wait for the era status (the app's dev hook), then only for a cutscene the server says is due.
  const due = await page
    .waitForFunction(() => {
      const eras = (globalThis as unknown as { __eras?: { getState: () => { status: { arrival: unknown } | null; playing: number | null } } }).__eras;
      const st = eras?.getState();
      return st?.status ? { arrival: st.status.arrival !== null, playing: st.playing !== null } : null;
    }, undefined, { timeout: 15000 })
    .then((h) => h.jsonValue())
    .catch(() => null);
  if (!due || (!due.arrival && !due.playing)) return;
  const shown = await skip.waitFor({ timeout: 6000 }).then(() => true, () => false);
  if (!shown) return;
  await skip.click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(skip).toHaveCount(0);
}

async function ready(page: Page, devuser: '1' | '2', name: string, community: string) {
  await enter(page, `/?devuser=${devuser}`);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  const nameForm = page.getByText('What should neighbours call you?');
  const communityForm = page.getByText('Which community do you live in?');
  const done = page.getByText('Change community').or(page.getByText(/You can change your community again/));
  // Home loads the house, journal and account together; on a busy headless run this takes a while.
  await expect(nameForm.or(communityForm).or(done)).toBeVisible({ timeout: 30_000 });
  if (await nameForm.isVisible()) {
    await page.getByPlaceholder('e.g. Mina').fill(name);
    await page.getByRole('button', { name: 'Save my name' }).click();
    await expect(communityForm.or(done)).toBeVisible();
  }
  if (await communityForm.isVisible()) {
    await page.getByLabel('Search communities').fill(community);
    await page.getByRole('button', { name: new RegExp(`^${community}`) }).click();
  }
  await expect(page.getByText(`Community ${community}`)).toBeVisible();
}

/** Opens the Fort Calgary board through the places list (the accessible way in). */
async function openFort(page: Page) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Map' }).click();
  // The arrival plays on the map tab; it may only start now if the era status loaded late.
  await passArrival(page);
  await page.getByRole('button', { name: 'Places list' }).click();
  await page.getByRole('dialog', { name: 'Places' }).getByRole('button', { name: /Fort Calgary/ }).click();
}

test('residents write into one stream and read it through Fort Calgary', async ({ browser }) => {
  const text = `Rink by the lake is open again (${Date.now()})`;
  const ann = await (await browser.newContext()).newPage();
  const ben = await (await browser.newContext()).newPage();
  const visitor = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const p of [ann, ben, visitor]) {
    p.on('console', (m) => m.type() === 'error' && errors.push(`${m.text()} @ ${m.location().url}`));
    p.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    p.on('crash', () => errors.push('page crashed'));
  }

  // Ann writes: no place to choose; the sheet says who reads it; Fort Calgary opens with her post
  await ready(ann, '1', 'Ann', 'Mahogany');
  await ann.getByRole('button', { name: 'Write' }).click();
  const write = ann.getByRole('dialog', { name: 'Write' });
  await expect(write.getByTestId('audience')).toContainText('Everyone in Calgary can read this. It shows your community: Mahogany.');
  await write.getByRole('button', { name: 'Question' }).click();
  await write.getByLabel('Post text').fill(text);
  await write.getByRole('button', { name: 'Post', exact: true }).click();
  const annBoard = ann.getByRole('dialog', { name: 'Fort Calgary' });
  const annCard = annBoard.locator('article', { hasText: text });
  await expect(annCard).toBeVisible();
  await expect(annCard.getByText('Question', { exact: true })).toBeVisible();
  await expect(annCard.getByText('You', { exact: true })).toBeVisible();
  // The post shows under "My Talk" in Ann's house on Home, and her tent is at least a cabin
  await annBoard.getByRole('button', { name: 'Close' }).click();
  await ann.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  const house = ann.getByRole('region', { name: 'My house' });
  await expect(house.getByText(text)).toBeVisible();
  await expect(house.getByText(/^Level [2-8] · Mahogany$/)).toBeVisible();

  // Ben (Auburn Bay) opens Fort Calgary from the places list, marks it Helpful and comments
  await ready(ben, '2', 'Ben', 'Auburn Bay');
  await openFort(ben);
  const board = ben.getByRole('dialog', { name: 'Fort Calgary' });
  const benCard = board.locator('article', { hasText: text });
  await expect(benCard).toBeVisible();
  // The scope chip narrows to Ben's own community (Ann's Mahogany post disappears) and back
  await board.getByRole('button', { name: 'Auburn Bay' }).click();
  await expect(benCard).toHaveCount(0);
  await board.getByRole('button', { name: 'All Calgary' }).click();
  await expect(benCard).toBeVisible();
  // The category chip keeps questions
  await board.getByRole('button', { name: 'Question', exact: true }).click();
  await expect(benCard).toBeVisible();
  await benCard.getByRole('button', { name: /Helpful/ }).click();
  await expect(benCard.getByRole('button', { name: 'Helpful · 1' })).toHaveAttribute('aria-pressed', 'true');
  await benCard.getByRole('button', { name: /Comments/ }).click();
  const sheet = ben.getByRole('dialog', { name: 'Post' });
  await sheet.getByLabel('Comment', { exact: true }).fill('Thanks! Taking the kids there this weekend.');
  await sheet.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(sheet.getByText('1 comment')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();

  // Ann sees the Helpful and the comment
  await ann.reload();
  await openFort(ann);
  const annCard2 = ann.getByRole('dialog', { name: 'Fort Calgary' }).locator('article', { hasText: text });
  await expect(annCard2.getByText('Helpful · 1')).toBeVisible();
  await expect(annCard2.getByRole('button', { name: 'Comments · 1' })).toBeVisible();

  // A signed-out visitor can read, and is asked to sign in to react. (The other pages close first:
  // three 3D maps at once exhaust headless WebGL; a real visitor has one page.)
  await ann.context().close();
  await ben.context().close();
  await enter(visitor, '/?devuser=visitor');
  await openFort(visitor);
  const visitorCard = visitor.getByRole('dialog', { name: 'Fort Calgary' }).locator('article', { hasText: text });
  await expect(visitorCard).toBeVisible();
  await visitorCard.getByRole('button', { name: /Helpful/ }).click();
  await expect(visitor.getByText('Sign in on Home to join in.')).toBeVisible();

  expect(errors).toEqual([]);
});

test('the town crier asks, a resident answers and sees the Resident picks', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await enter(page, '/?devuser=2');
  await expect(page.getByText('Dev · Ben')).toBeVisible({ timeout: 30_000 });
  const card = page.getByRole('region', { name: "Today's question" });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: /^Answer/ }).click();
  const answer = `The beach by the lake (${Date.now()})`;
  const form = page.getByLabel('Your answer');
  if (await form.isVisible()) {
    await form.fill(answer);
    // The optional place field is collapsed behind a button; it offers 1-tap community place chips.
    await page.getByRole('button', { name: /Tag a neighbourhood place/ }).click();
    const chips = page.getByRole('group', { name: 'Suggested neighbourhood places' }).getByRole('button');
    await expect(chips.first()).toBeVisible();
    const chip = (await chips.first().textContent()) ?? '';
    await chips.first().click();
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Place', { exact: true })).toHaveValue(chip);
    // Typing replaces the chip choice.
    await page.getByLabel('Place', { exact: true }).fill('Auburn Bay beach');
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Answer', exact: true }).last().click();
    const thanks = page.getByRole('dialog', { name: 'Thanks for answering' });
    await expect(thanks.getByRole('status')).toBeVisible();
    await expect(thanks.getByRole('list', { name: 'Resident picks' }).getByText(answer)).toBeVisible();
    await expect(thanks.getByText('Place: Auburn Bay beach').first()).toBeVisible();
  } else {
    // Already answered on this machine: the picks are shown instead.
    await expect(page.getByText('Resident picks', { exact: false }).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});
