import puppeteer from 'puppeteer-core';
import fs from 'fs';
const svg = fs.readFileSync('/downloads/foodcost-app/public/icon.svg', 'utf8');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'shell', args: ['--no-sandbox'] });
for (const size of [192, 512]) {
  const page = await browser.newPage();
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: `/downloads/foodcost-app/public/icon-${size}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
console.log('icons done');
