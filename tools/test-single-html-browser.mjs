import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { readVersion, readSources } from './build-single-html.mjs';

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ offline: true, acceptDownloads: true,
    viewport: { width: 1280, height: 720 }, colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const remote = [];
  const errors = [];
  page.on('request', request => { if (/^https?:/i.test(request.url())) remote.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(resolve('dist/PCSkillUp.html')).href);
  await page.locator('#editGrid .cell').first().waitFor({ state: 'visible' });
  assert.equal(await page.locator('#editGrid .cell').count(), 256);
  assert.match(await page.locator('#stageName').textContent(), /STAGE 1/);

  // Use the actual UI, including native keyboard copy and paste.
  for (let i = 0; i < 256 && await page.locator('#editGrid .hint').count(); i++) {
    await page.locator('#editGrid .hint').first().click();
  }
  assert.equal(await page.locator('#editGrid .hint').count(), 0);
  assert.equal(await page.locator('#dotArtStatus').isVisible(), true);
  await page.locator('#copySource').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Control+C');
  await page.locator('#pasteArea').click();
  await page.keyboard.press('Control+V');
  assert.equal(await page.locator('#pasteArea').inputValue(), await page.locator('#copySource').inputValue());
  await page.locator('#stage2Btn').waitFor({ state: 'visible' });
  const naturalScroll = await page.evaluate(() => window.scrollY);
  console.log('Stage 1 scroll after normal copy/paste: ' + naturalScroll);
  // Test a user entering Stage 2 while the lesson is scrolled down.
  if (naturalScroll <= 0) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  }
  assert.ok(await page.evaluate(() => window.scrollY) > 0, 'precondition: page is scrolled');
  await page.locator('#stage2Btn').click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const stage2Scroll = await page.evaluate(() => window.scrollY);
  console.log('Stage 2 initial scroll: ' + stage2Scroll);
  assert.equal(stage2Scroll, 0, 'Stage 2 must start at page top');
  assert.match(await page.locator('#stageName').textContent(), /STAGE 2/);
  assert.equal(await page.locator('#editGrid .cell').count(), 1024);
  await page.locator('#palette [data-color="3"]').click();
  await page.locator('#editGrid .cell').first().click();
  assert.match(await page.locator('#editGrid .cell').first().getAttribute('class'), /shade-3/);
  await page.locator('#themeToggle').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.match(await page.locator('#editGrid .cell').first().getAttribute('class'), /shade-3/);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pngDownloadBtn').click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.png$/);
  const png = await readFile(await download.path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 320);
  assert.equal(png.readUInt32BE(20), 320);

  const footer = page.locator('footer details').first();
  assert.equal(await footer.getAttribute('open'), null);
  await footer.locator('summary').first().click();
  assert.equal(await footer.locator('#appVersion').innerText(), readVersion(readSources().html));
  await footer.locator('details summary').click();
  assert.match(await footer.locator('pre').innerText(), /Permission is hereby granted/);
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  console.log('PASS: file:// offline, both stages, copy/paste, Stage 2 scroll reset, theme state, 320x320 PNG, version and license, no HTTP(S) requests');
} finally {
  await browser.close();
}
