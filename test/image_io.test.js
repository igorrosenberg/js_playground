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

test('edge detection finds the receipt and straightens it', async () => {
    const tab = await browser.newPage();
    try {
        await tab.goto(base + 'image_io.html', { waitUntil: 'load' });
        await tab.click('#sample_image');
        await tab.waitForSelector('#log p:has-text("extracted")');
        // 800 × 600 shrunk by half to fit 400 × 300, not stretched.
        assert.deepStrictEqual(await tab.$eval('#canvas', (c) => [c.width, c.height]), [400, 300]);
        // The receipt in receipt.jpg is about 300 × 515 px, tilted, with corners near these points.
        const [hidden, width, height] = await tab.$eval('#region', (c) => [c.hidden, c.width, c.height]);
        assert.strictEqual(hidden, false);
        assert.ok(Math.abs(width - 300) <= 15, `width ${width}`);
        assert.ok(Math.abs(height - 515) <= 15, `height ${height}`);
        const corners = (await tab.textContent('#region_info'))
            .match(/\((\d+), (\d+)\)/g)
            .map((p) => p.match(/\d+/g).map(Number));
        const expected = [
            [292, 23],
            [588, 68],
            [508, 577],
            [212, 532],
        ];
        corners.forEach(([x, y], i) => {
            assert.ok(Math.hypot(x - expected[i][0], y - expected[i][1]) <= 12, `corner ${i}: ${x}, ${y}`);
        });
        await tab.waitForSelector('#download:not([hidden])');
        assert.match(await tab.getAttribute('#download', 'href'), /^blob:/);
    } finally {
        await tab.close();
    }
});

test('a drag replaces the detected region with a full-resolution crop', async () => {
    const tab = await browser.newPage();
    try {
        await tab.goto(base + 'image_io.html', { waitUntil: 'load' });
        await tab.click('#sample_image');
        await tab.waitForSelector('#log p:has-text("extracted")');
        await drag(tab, { x: 50, y: 40 }, { x: 150, y: 90 });
        // 100 × 50 canvas pixels are 200 × 100 image pixels, give or take the canvas border.
        const [width, height] = await tab.$eval('#region', (c) => [c.width, c.height]);
        assert.ok(Math.abs(width - 200) <= 4, `width ${width}`);
        assert.ok(Math.abs(height - 100) <= 4, `height ${height}`);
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
