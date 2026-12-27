import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const SCREENS = ['ruth', 'daniel', 'check', 'archive', 'memory'];
const SIZES = [
  [1366, 650],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [390, 844],
] as const;

/** Fails the test when the page logs an error. */
function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  return errors;
}

for (const screen of SCREENS) {
  test(`${screen}: loads, fits every window, and passes the accessibility rules`, async ({ page }) => {
    const errors = watch(page);
    await page.goto(`/#/${screen}`);
    await expect(page.locator('h1')).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(over, `${width} px wide`).toBeLessThanOrEqual(0);
    }
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((item) => `${item.id}: ${item.nodes[0].target}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('Ruth: from the hole in the file to the letter, the lesson and Daniel', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('One page is missing from Ruth’s appeal.');
  await expect(page.locator('.hole')).toBeInViewport();
  const ask = page.getByRole('button', { name: 'Ask Harbor Street Cardiology for it' });
  await expect(ask).toBeInViewport();
  await ask.click();
  await expect(page.locator('h1')).toHaveText('Ruth’s file is complete.', { timeout: 6000 });
  await expect(page.locator('.hole')).toHaveCount(0);
  await expect(page.locator('.sheet mark').first()).toBeVisible();
  await page.getByRole('button', { name: 'Write the appeal' }).click();
  expect(await page.locator('.letter li').count()).toBeGreaterThanOrEqual(6);
  for (const source of await page.locator('.letter .sources').allTextContents()) expect(source).not.toBe('');
  await page.getByRole('button', { name: 'Share this lesson' }).click();
  await page.getByRole('button', { name: 'See what it changes for Daniel' }).click();
  await expect(page.getByRole('heading', { name: 'Helped by an earlier patient' })).toBeVisible();
});

test('a page opens under the row, with the words that prove something highlighted', async ({ page }) => {
  await page.goto('/#/ruth');
  await page.getByRole('button', { name: 'Cholesterol blood test' }).click();
  await expect(page.locator('.opened mark').first()).toContainText('128');
  await page.getByRole('button', { name: 'Denial letter' }).click();
  await expect(page.locator('.opened')).toContainText('It counts as no evidence.');
});

test('a quoted decision opens to the reviewer’s full text, with the quoted words highlighted', async ({ page }) => {
  await page.goto('/#/ruth');
  await page.getByRole('button', { name: 'decision MN19-30486' }).click();
  await expect(page.locator('.ruling')).toContainText('the Health Plan’s denial should be upheld');
  await expect(page.locator('.ruling mark')).toContainText('do not document an adequate trial of multi-drug therapy');
});

test('every agent step opens to its decision trace, with the SQL it ran', async ({ page }) => {
  await page.goto('/#/ruth');
  await page.getByRole('button', { name: 'Examiner' }).first().click();
  await expect(page.locator('.trace .sql').first()).toContainText('FROM finding');
  await expect(page.locator('.trace')).toContainText('count what lost files lacked');
  await page.getByRole('button', { name: 'Clinic', exact: true }).click();
  await expect(page.locator('.trace')).toContainText('ruth-pharmacy-history.md');
});

test('the archive filters, and a treatment opens to its real decisions', async ({ page }) => {
  await page.goto('/#/archive');
  await page.getByLabel('Filter treatments').fill('repatha');
  await expect(page.locator('tr.pick')).toHaveCount(1);
  await page.getByRole('button', { name: 'Evolocumab (Repatha)' }).click();
  await expect(page.locator('.row-open')).toContainText(/decision MN\d\d-\d+/);
});

test.describe('your own denial', () => {
  const recorded = JSON.parse(readFileSync(new URL('./recorded.json', import.meta.url), 'utf8'));

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/read', async (route) => {
      const { text } = route.request().postDataJSON();
      const answer = recorded.read.find((item: { text: string }) => item.text === text.trim());
      await route.fulfill(answer ? { json: answer } : { status: 502, json: { error: 'This page could not be read.' } });
    });
    await page.route('**/api/letter', (route) => route.fulfill({ json: recorded.letter }));
    await page.route('**/api/memory/*', (route) => route.fulfill({ json: recorded.memory }));
    await page.route('**/api/memory/*/learn', (route) => route.fulfill({ json: recorded.learned }));
    await page.goto('/#/check');
  });

  test('goes from the letter to the missing page, and from the page to the appeal', async ({ page }) => {
    await page.getByRole('button', { name: 'Growth hormone for a child' }).click();
    await expect(page.locator('h1')).toHaveText('Add this page before you appeal.');
    await expect(page.locator('.lead')).toContainText('the lab or genetic result');
    await page.getByRole('button', { name: 'Copy this message' }).click();
    await page.getByRole('button', { name: 'Add the page that came back' }).click();
    await expect(page.locator('h1')).toHaveText('Your file is ready to send.');
    await page.getByRole('button', { name: 'Write the letter' }).click();
    await expect(page.locator('.letter li').first()).toBeVisible();
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('h1')).toHaveText('Check your own denial.');
  });

  test('says so when the file already has the page reviewers miss most', async ({ page }) => {
    for (const { text } of recorded.read) {
      await page.getByLabel('Text of the page').fill(text);
      await page.getByRole('button', { name: 'Read this page' }).click();
      await expect(page.locator('.hole.reading')).toHaveCount(0);
    }
    await expect(page.locator('h1')).toHaveText('Your file has the page reviewers miss most.');
    await expect(page.getByRole('button', { name: 'Write the letter' })).toBeVisible();
  });

  test('shows the memory learning a treatment nobody had asked about', async ({ page }) => {
    await page.getByLabel('What was refused?').fill('taltz');
    await page.getByRole('button', { name: /Ixekizumab \(Taltz\)/ }).click();
    await page.getByRole('button', { name: /^Ask Meko about/ }).click();
    await expect(page.locator('.live')).toContainText('the match is now high');
  });

  test('opens a PDF and a photo, and reads each page as a picture', async ({ page, browser }) => {
    const maker = await browser.newPage({ viewport: { width: 600, height: 800 } });
    await maker.setContent(
      '<p>We have denied Genotropin.</p><div style="break-before:page"></div><p>Height 119.5 cm</p>',
    );
    const pdf = await maker.pdf();
    const photo = await maker.screenshot({ type: 'jpeg' });
    await maker.close();
    const images: string[] = [];
    await page.route('**/api/read', async (route) => {
      images.push(route.request().postDataJSON().image);
      await route.fulfill({ json: recorded.read[0] });
    });
    await page.locator('input[type=file]').setInputFiles([
      { name: 'denial.pdf', mimeType: 'application/pdf', buffer: pdf },
      { name: 'page.jpg', mimeType: 'image/jpeg', buffer: photo },
    ]);
    await expect(page.locator('.sheet')).toHaveCount(3);
    expect(images.every((image) => image.startsWith('data:image/jpeg;base64,'))).toBe(true);
  });

  test('says so when a file cannot be opened', async ({ page }) => {
    const buffer = Buffer.from('not a picture');
    await page.locator('input[type=file]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer });
    await expect(page.getByRole('alert')).toHaveText('That file could not be opened. Add a photo or a PDF.');
  });

  test('says what went wrong when a page cannot be read, and keeps the list', async ({ page }) => {
    await page.getByLabel('Text of the page').fill('Some letter that the recordings do not contain at all.');
    await page.getByRole('button', { name: 'Read this page' }).click();
    await expect(page.getByRole('alert')).toHaveText('This page could not be read.');
    await expect(page.getByLabel('What was refused?')).toBeVisible();
  });

  test('ticking what the file shows changes the answer', async ({ page }) => {
    await page.getByLabel('What was refused?').fill('repatha');
    await page.getByRole('button', { name: /Evolocumab/ }).click();
    await expect(page.locator('.lead')).toContainText('proof of the diagnosis');
    await page.getByText('Your file shows more than these pages?').click();
    await page.getByLabel('Proof of the diagnosis').check();
    await expect(page.locator('.lead')).toContainText('treatments already tried');
  });
});
