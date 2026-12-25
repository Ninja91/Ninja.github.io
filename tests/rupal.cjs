// Run with Chrome and playwright-core installed: node --test tests/rupal.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const url = new URL("../rupal/index.html", pathToFileURL(__filename)).href;

test("Rupal's bakery stays usable during loading, tilt, resizing and ordering", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => {
        if (window.deny) throw new Error("Clipboard unavailable");
        window.copied = text;
      },
    }});
  });

  // Hold the illustration back while testing the first tap and reserved space.
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/rupal.webp", async route => { await gate; await route.continue(); });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const explore = page.locator(".intro a");
  const top = (await explore.boundingBox()).y;
  const menu = page.locator(".menu");
  await menu.click();
  assert(await page.locator("nav").isVisible());
  await page.keyboard.press("Tab");
  assert(await page.locator("nav a").first().evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  release();
  await page.waitForLoadState("load");
  await page.waitForFunction(() => [...document.querySelectorAll(".plate img")].every(img => img.naturalWidth));
  await page.waitForFunction(() => document.querySelectorAll(".plate.ready").length === 3);
  assert.equal((await explore.boundingBox()).y, top);
  assert.equal(await page.locator("header .veg").textContent(), "Vegetarian · Eggless");
  assert.match(await page.locator("#faq").textContent(), /without eggs.*dairy/);
  assert(await page.locator("a").evaluateAll(links => links.every(link => link.hash ?
    document.querySelector(link.hash) : link.href === "https://www.instagram.com/rupalkucheriya/")));

  for (const [width, height] of [[320,568],[361,640],[368,660],[390,844],[768,1024],[1280,720],[1366,768],[1440,810],[1536,768]]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), "overflow at " + width);
    assert((await page.locator("header").boundingBox()).height < 95, "header at " + width);
    const button = await explore.boundingBox();
    assert(button.y + button.height <= height, "Explore at " + width);
    if (width === 768) {
      const rows = await page.locator(".plate").evaluateAll(items => items.map(el => el.getBoundingClientRect().top));
      assert.equal(new Set(rows).size, 1);
    }
  }
  const stage = page.locator(".stage");
  assert.equal(await stage.evaluate(el => getComputedStyle(el).transform), "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await stage.hover({ position: { x: 40, y: 35 } });
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".stage")).transform.startsWith("matrix3d"));
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => !document.querySelector(".stage").style.transform);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  await explore.click();
  assert(page.url().endsWith("#bakes"));
  const dialog = page.locator("dialog");
  const message = dialog.locator("textarea");
  const products = await page.locator(".product").all();
  assert.equal(products.length, 3);
  for (const product of products) {
    const name = await product.innerText();
    await product.click();
    assert.equal(await dialog.locator("h2").innerText(), name);
    assert.match(await dialog.locator(".veg").textContent(), /Eggless.*dairy/);
    assert((await message.inputValue()).includes(name));
    for (const el of [message, dialog]) assert(await el.evaluate(e => e.scrollHeight <= e.clientHeight), name);
    await message.fill("Please send " + name);
    await dialog.locator(".copy").click();
    assert.equal(await page.evaluate(() => window.copied), "Please send " + name);
    assert(await dialog.evaluate(e => e.scrollHeight <= e.clientHeight));
    await page.keyboard.press("Escape");
    assert(await product.evaluate(el => el === document.activeElement));
  }
  await page.evaluate(() => window.deny = true);
  await products[0].press("Enter");
  assert.equal(await message.inputValue(), "Please send " + await products[0].innerText());
  await dialog.locator(".copy").click();
  assert(await message.evaluate(e => e.selectionStart === 0 && e.selectionEnd === e.value.length));
  await dialog.locator(".close").click();
  assert.deepEqual(errors, []);

  // Without JavaScript the cards are Instagram links and navigation stays open.
  const plain = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await plain.goto(url);
  assert(await plain.locator("nav").isVisible());
  assert(!(await plain.locator(".menu").isVisible()));
  assert.equal(await plain.locator('a.product[href="https://www.instagram.com/rupalkucheriya/"]').count(), 3);
  assert(await plain.locator(".story img").last().evaluate(img => img.naturalWidth > 0));
  assert(await plain.locator(".canvas").isDisabled());
});
