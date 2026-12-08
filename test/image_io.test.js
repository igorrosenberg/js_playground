const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('../test-server');

const docs = path.join(__dirname, '..', 'docs');
let server, browser, base;

test.before(async () => {
    ({ server, base } = await serve(docs));
    browser = await chromium.launch();
});

test.after(async () => {
    await browser?.close();
    server?.close();
});

// Drags across the canvas, from and to points given in canvas pixels.
async function drag(tab, from, to) {
    const box = await tab.locator('#canvas').boundingBox();
    const size = await tab.$eval('#canvas', (c) => ({ width: c.width, height: c.height }));
    const at = (p) => [box.x + (p.x * box.width) / size.width, box.y + (p.y * box.height) / size.height];
    await tab.mouse.move(...at(from));
    await tab.mouse.down();
    await tab.mouse.move(...at(to), { steps: 5 });
    await tab.mouse.up();
}

test('the sample keeps its shape and a drag extracts the region at full resolution', async () => {
    const tab = await browser.newPage();
    try {
        await tab.goto(base + 'image_io.html', { waitUntil: 'load' });
        await tab.click('#sample_image');
        await tab.waitForSelector('#log p:has-text("800 × 600")');
        // 800 × 600 shrunk by half to fit 400 × 300.
        assert.deepStrictEqual(await tab.$eval('#canvas', (c) => [c.width, c.height]), [400, 300]);

        await drag(tab, { x: 50, y: 40 }, { x: 150, y: 90 });
        const region = await tab.$eval('#region', (c) => [c.hidden, c.width, c.height]);
        assert.strictEqual(region[0], false);
        // 100 × 50 canvas pixels are 200 × 100 image pixels, give or take the canvas border.
        assert.ok(Math.abs(region[1] - 200) <= 4, `width ${region[1]}`);
        assert.ok(Math.abs(region[2] - 100) <= 4, `height ${region[2]}`);
        await tab.waitForSelector('#download:not([hidden])');
        assert.match(await tab.getAttribute('#download', 'href'), /^blob:/);
    } finally {
        await tab.close();
    }
});

test('an uploaded file is shown and a cancelled dialog changes nothing', async () => {
    const tab = await browser.newPage();
    const errors = [];
    tab.on('pageerror', (err) => errors.push(err.message));
    try {
        await tab.goto(base + 'image_io.html', { waitUntil: 'load' });
        await tab.setInputFiles('#input_file', path.join(docs, 'images', 'hex.jpg'));
        await tab.waitForSelector('#log p:has-text("hex.jpg:")');
        await tab.setInputFiles('#input_file', []);
        assert.deepStrictEqual(errors, []);
    } finally {
        await tab.close();
    }
});
