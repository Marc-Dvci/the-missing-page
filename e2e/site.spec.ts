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

test('the missing page stays as tall as the pages beside it, whatever the window', async ({ page }) => {
  for (const screen of ['ruth', 'daniel']) {
    await page.goto(`/#/${screen}`);
    await expect(page.locator('h1')).toContainText(screen, { ignoreCase: true });
    await expect(page.locator('.pages .hole')).toBeVisible();
    for (const width of [1100, 1200, 1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const heights = await page
        .locator('.pages .sheet, .pages .hole')
        .evaluateAll((all) => all.map((e) => e.clientHeight + e.clientTop * 2));
      expect(heights.length).toBeGreaterThan(5);
      expect(Math.max(...heights) - Math.min(...heights), `${screen}, ${width} px wide`).toBeLessThanOrEqual(1);
    }
  }
});

test('Ruth: from the hole in the file to the letter, the lesson and Daniel', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('One document is missing from Ruth’s appeal.');
  await expect(page.locator('.hole')).toBeInViewport();
  const ask = page.getByRole('button', { name: 'Ask Harbor Street Cardiology for it' });
  await expect(ask).toBeInViewport();
  await ask.click();
  await expect(page.locator('h1')).toHaveText('Ruth’s file is complete.', { timeout: 6000 });
  await expect(page.locator('.hole')).toHaveCount(0);
  await expect(page.locator('.sheet mark').first()).toBeVisible();
  await page.getByRole('button', { name: 'Write the appeal' }).click();
  await expect(page.getByRole('heading', { name: 'The appeal letter' })).toBeInViewport();
  expect(await page.locator('.letter ol li').count()).toBeGreaterThanOrEqual(6);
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
  await page.getByRole('button', { name: 'decision MN22-37104' }).click();
  await expect(page.locator('.ruling')).toContainText('Health Plan’s denial should be upheld');
  await expect(page.locator('.ruling mark')).toContainText('an adequate trial of treatment with ezetimibe');
});

test('every agent step opens to its decision trace, with the SQL it ran', async ({ page }) => {
  await page.goto('/#/ruth');
  await page.getByRole('button', { name: 'Examiner' }).first().click();
  await expect(page.locator('.trace .sql').first()).toContainText('FROM finding');
  await expect(page.locator('.trace')).toContainText('count what lost files lacked');
});

test('a recorded run shows its date, and only the steps that have happened so far', async ({ page }) => {
  await page.goto('/#/ruth');
  await expect(page.getByRole('link', { name: /^Recorded on 27 December 2026/ })).toHaveAttribute(
    'href',
    '#/check/ruth',
  );
  await expect(page.locator('tr.pick')).toHaveCount(3);
  await page.getByRole('button', { name: /^Ask Harbor/ }).click();
  await expect(page.locator('tr.pick')).toHaveCount(5, { timeout: 6000 });
  await page.getByRole('button', { name: 'Clinic', exact: true }).click();
  await expect(page.locator('.trace')).toContainText('pharmacy-history.md');
});

test('the archive filters, and a treatment opens to its real decisions', async ({ page }) => {
  await page.goto('/#/archive');
  await page.getByLabel('Filter treatments').fill('back mri');
  await expect(page.locator('tr.pick').first()).toContainText('MRI');
  await page.getByLabel('Filter treatments').fill('growth');
  await expect(page.locator('tr.pick').first()).toContainText('Growth hormone');
  await page.getByLabel('Filter treatments').fill('repatha');
  await expect(page.locator('tr.pick')).toHaveCount(1);
  await page.getByRole('button', { name: 'Evolocumab (Repatha)' }).click();
  await expect(page.locator('.row-open')).toContainText(/decision MN\d\d-\d+/);
});

/** Answers the live parts from recordings of the real API. `decide` is the stream, line by line. */
async function replay(page: Page) {
  const recorded = JSON.parse(readFileSync(new URL('./recorded.json', import.meta.url), 'utf8'));
  await page.route('**/api/read', async (route) => {
    const { text } = route.request().postDataJSON();
    const answer = recorded.read.find((item: { text: string }) => item.text === text.trim());
    await route.fulfill(answer ? { json: answer } : { status: 502, json: { error: 'This page could not be read.' } });
  });
  await page.route('**/api/decide', (route) =>
    route.fulfill({ body: recorded.decide.map((line: unknown) => `${JSON.stringify(line)}\n`).join('') }),
  );
  await page.route('**/api/letter', (route) => route.fulfill({ json: recorded.letter }));
  await page.route('**/api/lesson', (route) => route.fulfill({ json: recorded.lesson }));
  await page.route('**/api/lesson/share', (route) => route.fulfill({ json: { shared: true, lessons: [] } }));
  await page.route('**/api/memory', (route) => route.fulfill({ json: recorded.memory }));
  await page.route('**/api/memory/*', (route) => route.fulfill({ json: recorded.learned }));
  return recorded;
}

test('a visitor teaches the live memory a treatment nobody had asked about', async ({ page }) => {
  const { memory } = await replay(page);
  await page.goto('/#/memory');
  await page.getByRole('button', { name: memory.unknown[0].name }).click();
  await expect(page.locator('.live')).toContainText('The Librarian wrote the card');
  await page.getByText('Read the new card').click();
  await expect(page.locator('.card')).toContainText('What the lost files did not show');
});

test.describe('your own denial', () => {
  let recorded: Awaited<ReturnType<typeof replay>>;
  test.beforeEach(async ({ page }) => {
    recorded = await replay(page);
    await page.goto('/#/check');
  });

  test('goes from the letter to the document, the appeal and the lesson', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: 'Growth hormone for a child' }).click();
    await expect(page.locator('h1')).toHaveText('Start with this document.');
    await expect(page.locator('.ask .typed')).toContainText('stimulation test');
    await expect(page.locator('.hole')).toBeInViewport();
    await expect(page.locator('.live')).toContainText('Examiner');
    await page.getByText('Read the card', { exact: true }).click();
    await expect(page.locator('.card')).toContainText('What the lost files did not show');
    await page.getByRole('button', { name: 'Copy this message' }).click();
    await page.getByRole('button', { name: 'Add the page that came back' }).click();
    await expect(page.locator('h1')).toHaveText('Your file is ready to send.');
    await page.getByRole('button', { name: 'Write the letter' }).click();
    await expect(page.getByRole('heading', { name: 'Your appeal letter' })).toBeInViewport();
    await expect(page.locator('.letter ol li').first()).toBeVisible();
    await page.getByRole('button', { name: 'Write the lesson' }).click();
    await page.getByRole('button', { name: 'Share it with every patient' }).click();
    await expect(page.getByText('The next patient’s agents read it from now on.')).toBeVisible();
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('h1')).toHaveText('Check your own denial.');
  });

  test('opens the SQL that YugabyteDB ran for the answer', async ({ page }) => {
    await page.getByRole('button', { name: 'Growth hormone for a child' }).click();
    await page.getByText('YugabyteDB counted for it').click();
    await expect(page.getByText('count what lost files lacked')).toBeVisible();
    await expect(page.locator('.live .sql').first()).toContainText('FROM finding');
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((item) => `${item.id}: ${item.nodes[0].target}`)).toEqual([]);
  });

  test('says what to do when the step was never taken', async ({ page }) => {
    await page.getByRole('button', { name: 'Growth hormone for a child' }).click();
    await page.getByRole('button', { name: 'It never happened' }).click();
    await expect(page.getByText('the step comes before the appeal')).toBeVisible();
  });

  test('puts the plan’s own words first when its letter says what is missing', async ({ page }) => {
    const asks = [{ kind: 'lab', detail: '', quote: 'send the stimulation test' }];
    await page.route('**/api/read', (route) => route.fulfill({ json: { ...recorded.read[0], asks } }));
    await page.getByLabel('Text of the page').fill(recorded.read[0].text);
    await page.getByRole('button', { name: 'Read this page' }).click();
    await expect(page.locator('h1')).toHaveText('Your plan’s letter says what is missing.');
    await expect(page.locator('.lead')).toContainText('“send the stimulation test”');
  });

  test('answers from the count when the agents are away', async ({ page }) => {
    await page.route('**/api/decide', (route) =>
      route.fulfill({ status: 503, json: { error: 'The agents are away.' } }),
    );
    await page.getByRole('button', { name: 'Growth hormone for a child' }).click();
    await expect(page.getByText('The agents are away. The answer above comes from the count.')).toBeVisible();
    await expect(page.locator('.ask .typed')).toContainText('the lab report with the value');
  });

  test('runs a patient’s own file live', async ({ page }) => {
    const sent: string[] = [];
    await page.route('**/api/read', (route) => {
      sent.push(route.request().postDataJSON().text);
      return route.fulfill({ json: recorded.read[1] });
    });
    await page.goto('/#/check/ruth');
    await expect(page.locator('.sheet')).toHaveCount(6);
    expect(sent.some((text) => text.includes('Ruth Alvarez'))).toBe(true);
    expect(sent.some((text) => text.includes('ALDER PHARMACY'))).toBe(false);
  });

  test('asks which treatment it is when the archive has no such name', async ({ page }) => {
    const unknown = { ...recorded.read[0], treatment: 'cochlear sound processor', topic: null };
    await page.route('**/api/read', (route) => route.fulfill({ json: unknown }));
    await page.getByLabel('Text of the page').fill(recorded.read[0].text);
    await page.getByRole('button', { name: 'Read this page' }).click();
    await expect(page.getByRole('status')).toContainText('The letter names “cochlear sound processor”');
    await expect(page.getByLabel('What was refused?')).toBeVisible();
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
    await page.route('**/api/decide', (route) =>
      route.fulfill({ status: 503, json: { error: 'The agents are away.' } }),
    );
    await page.getByLabel('What was refused?').fill('repatha');
    await page.getByRole('button', { name: /Evolocumab/ }).click();
    await expect(page.locator('.lead')).toContainText('treatments already tried');
    await page.getByText('Your file shows more than these pages?').click();
    await page.getByLabel('Treatments already tried').check();
    await expect(page.locator('.lead')).toContainText('proof of the diagnosis');
  });
});
