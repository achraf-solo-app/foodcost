import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://127.0.0.1:8099';
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none']
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(BASE + '/#/ingredients', { waitUntil: 'networkidle2' });
await page.waitForSelector('.ing-row', { timeout: 15000 });
await sleep(400);
await page.screenshot({ path: '/downloads/fc-1-ingredients.png' });

await page.click('#addIng');
await page.waitForSelector('#fName');
await page.type('#fName', 'زيت أركان');
await page.select('#fUnit', 'L');
await page.type('#fPrice', '300');
await page.screenshot({ path: '/downloads/fc-2-modal.png' });
await page.click('#fSave');
await sleep(1200);
const added = await page.evaluate(() => Array.from(document.querySelectorAll('.ing-name')).some((e) => e.textContent.includes('زيت أركان')));
console.log('ingredient added in UI:', added);

await page.goto(BASE + '/#/recipes', { waitUntil: 'networkidle2' });
await page.waitForSelector('.rec-card');
await sleep(300);
await page.screenshot({ path: '/downloads/fc-3-recipes.png' });

await page.click('.rec-card');
await page.waitForSelector('.rd-title');
await sleep(500);
await page.screenshot({ path: '/downloads/fc-4-recipe.png', fullPage: true });

const shown = await page.evaluate(() => {
  const pick = (s) => (document.querySelector(s) || {}).textContent || '';
  return {
    name: pick('.rd-title'),
    big: pick('.res.big .v'),
    bigsub: pick('.res.big .s'),
    per: pick('.results .res:nth-child(2) .v'),
    marge: pick('.results .res:nth-child(3) .v'),
    total: pick('#vTotal'),
    ttc: pick('#vTtc'),
    rows: document.querySelectorAll('.item-row').length
  };
});
console.log('detail shown:', JSON.stringify(shown, null, 1));

await page.evaluate(() => { window.print = () => {}; });
await page.click('#printBtn');
await sleep(400);
await page.emulateMediaType('print');
await page.pdf({ path: '/downloads/fiche-a4.pdf', format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '10mm', left: '12mm', right: '12mm' } });
await page.screenshot({ path: '/downloads/fc-5-print.png', fullPage: true });
await page.emulateMediaType('screen');

await page.goto(BASE + '/#/recipes', { waitUntil: 'networkidle2' });
await page.click('#addRec');
await page.waitForSelector('#fName');
await page.type('#fName', 'طاجين كفتة');
await page.type('#fCat', 'أطباق رئيسية');
await page.evaluate(() => { document.querySelector('#fPortions').value = '4'; });
await page.click('#fSave');
await sleep(1500);
await page.waitForSelector('#addItem');

await page.click('#addItem');
await page.waitForSelector('#pickList .ing-row');
await page.evaluate(() => {
  Array.from(document.querySelectorAll('#pickList .ing-row')).find((x) => x.textContent.includes('لحم البقر')).click();
});
await sleep(1200);
await page.evaluate(() => {
  const q = document.querySelector('.qty');
  q.value = '500';
  q.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(1200);
await page.click('#addItem');
await page.waitForSelector('#pickList .ing-row');
await page.evaluate(() => {
  Array.from(document.querySelectorAll('#pickList .ing-row')).find((x) => x.textContent.includes('طماطم')).click();
});
await sleep(1200);
await page.evaluate(() => {
  const qs = Array.from(document.querySelectorAll('.qty'));
  const q = qs[qs.length - 1];
  q.value = '200';
  q.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(1400);
const newRecipe = await page.evaluate(() => {
  const pick = (s) => (document.querySelector(s) || {}).textContent || '';
  return {
    name: pick('.rd-title'),
    rows: Array.from(document.querySelectorAll('.item-row')).map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
    total: pick('#vTotal'), per: pick('.results .res:nth-child(2) .v'), ttc: pick('#vTtc')
  };
});
console.log('new recipe:', JSON.stringify(newRecipe, null, 1));
await page.screenshot({ path: '/downloads/fc-6-newrecipe.png', fullPage: true });

await page.goto(BASE + '/#/backup', { waitUntil: 'networkidle2' });
await sleep(400);
await page.screenshot({ path: '/downloads/fc-7-backup.png' });

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
