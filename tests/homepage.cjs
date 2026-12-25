// Requires Chrome.
// npm install --no-save --package-lock=false playwright-core && node --test tests/homepage.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { gzipSync } = require("node:zlib");
const { join } = require("node:path");
const { chromium } = require("playwright-core");

const home = "https://portfolio.test/";
const localFile = (url) => join(__dirname, "..", new URL(url).pathname.slice(1) || "index.html");

// Exercise real same-origin font and image loading without a server or external requests.
async function portfolioPage(browser, options, onAsset, origin = home) {
  const page = await browser.newPage(options);
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const path = localFile(url);
    if (onAsset) await onAsset(url.slice(origin.length) || "index.html", path);
    await route.fulfill({ path });
  });
  return page;
}

test("day, projects, night, and keyboard return", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, { reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(home);
  const visible = (selector) => page.locator(selector).isVisible();
  const evidence = page.locator("#work article a");
  assert.equal(await evidence.count(), 3);
  const sources = [
    "about.fb.com/news/",
    "patents.google.com/patent/US11527237B1",
    "github.com/pytorch/executorch/pull/13801",
  ];
  for (const [i, source] of sources.entries()) {
    assert.ok(await evidence.nth(i).isVisible(), "Work sources are one click away");
    assert.ok((await evidence.nth(i).getAttribute("href")).startsWith("https://" + source));
  }
  assert.equal(await visible("#projects"), false);
  assert.equal(await page.locator('a[href="mailto:hi@nitinjain.me"]').count(), 2);
  assert.equal(
    requests.some((url) => url.includes("rainier-night")),
    false,
  );
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  assert.equal(await page.locator('[role="status"]').textContent(), "Projects");
  assert.ok(await visible("#projects"));
  assert.equal(await visible("#work"), false);
  assert.equal(await page.locator("#projects article a:visible").count(), 4);
  for (const url of await page.locator("a").evaluateAll((links) => links.map((a) => a.href))) {
    if (url.startsWith(home)) assert.ok(existsSync(localFile(url)), url);
  }
  await page.getByText("After hours", { exact: true }).click();
  assert.ok(await visible("#piano[open] .more"));
  assert.ok(
    await page
      .locator("#questions summary")
      .first()
      .evaluate((el) => el === document.activeElement),
  );
  await page.getByText("Back to day", { exact: true }).click();
  assert.ok(await visible("#work"));
  assert.ok(await visible('.tabs a[href="#work"]:focus'));
  await page.goto(home + "#projects");
  await page.locator("#projects").waitFor({ state: "visible" });
  await page.locator('a[href="#piano"]').press("Enter");
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  assert.ok(await visible('a[href="#piano"]:focus'), "Back restores the question link");
  await page.getByRole("link", { name: /^Night,/ }).press("Enter");
  await page.getByRole("link", { name: /^Day,/ }).press("Enter");
  assert.ok(await visible("#work"), "Work always opens Selected work");
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("link", { name: /^Night,/ }).press("Enter");
  assert.ok(await visible("#questions"));
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 320, height: 700 });
  const [demo, source] = await page
    .locator("#projects article").filter({ hasText: "Expense Explorer" })
    .locator("a")
    .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().toJSON()));
  assert.ok(demo.right <= source.left || demo.bottom <= source.top, "Project links have separate tap targets");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('.modes a[href="#night"]').click();
  const question = await page.locator("#piano summary").boundingBox();
  assert.ok(question.y + question.height <= 569, "Questions are in view on a short phone");
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  await page.locator('.modes a[href="#night"]').press("Enter");
  assert.ok(await visible("#piano summary:focus"), "Keyboard reveals the first question on a short phone");
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  assert.ok(await visible('.modes a[href="#night"]:focus'), "Back restores the originating header link");
  await page.keyboard.press("Tab");
  assert.ok(await visible('.actions a[href^="mailto:"]:focus'), "The next Tab stays in the portfolio");
  await page.goForward();
  await page.locator("#piano summary:focus").waitFor({ state: "visible" });
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.locator('a[href="#piano"]').press("Enter");
  await page.locator('.modes a[href="#day"]').press("Enter");
  await page.goBack();
  await page.locator("#questions").waitFor({ state: "visible" });
  assert.ok(await visible(".modes a:focus"), "Back keeps focus in the header when switching modes there");
  await page.goForward();
  await page.locator("#work").waitFor({ state: "visible" });
  assert.ok(await visible(".modes a:focus"), "Forward keeps focus in the header");
  for (const width of [320, 369, 370, 390, 640, 641, 850, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    for (const mode of ["Night", "Day"]) {
      await page.getByRole("link", { name: new RegExp("^" + mode + ",") }).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), mode + width);
    }
  }
  const direct = await portfolioPage(browser, {
    viewport: { width: 390, height: 700 },
    deviceScaleFactor: 2,
  });
  direct.on("pageerror", (error) => errors.push(error.message));
  const images = [];
  direct.on("request", (request) => {
    if (request.url().includes("rainier-")) images.push(request.url());
  });
  await direct.goto(home + "#night");
  assert.equal(images.length, 1, "Only the requested illustration should load");
  assert.match(images[0], /rainier-night-mobile\.webp$/);
  assert.equal(await direct.evaluate(() => window.scrollY), 0);
  for (const hash of ["#work", "#about", "#projects", "#resume", "#contact"]) {
    await direct.goto(home + hash);
    await direct.locator(hash).waitFor({ state: "visible" });
  }
  await direct.waitForFunction(() => history.state?.portfolioView === "#projects");
  await direct.reload();
  assert.ok(
    await direct.locator("#projects article a").first().isVisible(),
    "Reload remembers Projects at contact",
  );
  await direct.locator('a[href="#piano"]').press("Enter");
  await direct.goBack();
  await direct.locator("#projects").waitFor({ state: "visible" });
  assert.equal(new URL(direct.url()).hash, "#contact");
  assert.ok(
    await direct.locator('a[href="#piano"]:focus').isVisible(),
    "Back restores the question link at contact",
  );
  await direct.goto(home + "#ideas");
  await direct.locator("#ideas").waitFor({ state: "visible", timeout: 2500 });
  await direct.setViewportSize({ width: 1280, height: 320 });
  await direct.goto(home + "#resume");
  const resume = await direct.locator("#resume").boundingBox();
  assert.ok(resume.y >= 0 && resume.y + resume.height <= 320, "Résumé bookmark stays in view");
  assert.deepEqual(errors, []);
  const plain = await portfolioPage(browser, { javaScriptEnabled: false });
  await plain.goto(home);
  assert.equal(await plain.locator(".navlink:visible").count(), 1);
  for (const id of ["work", "projects", "questions"]) {
    assert.ok(
      await plain
        .locator("#" + id + " :is(summary, a)")
        .first()
        .isVisible(),
      id,
    );
  }
  assert.equal(await plain.locator(".takes-copy").isVisible(), false);
  const production = await portfolioPage(browser, {}, null, "https://nitinjain.me/");
  const external = [];
  production.on("request", (request) => {
    if (new URL(request.url()).hostname !== "nitinjain.me") external.push(request.url());
  });
  await production.goto("https://nitinjain.me/");
  await production.waitForSelector(".sky-switch");
  await production.waitForTimeout(300);
  const trackers = external.filter((url) => /googletagmanager\.com|google-analytics\.com/.test(url));
  assert.deepEqual(trackers, [], "Google Analytics should stay removed");
  const saver = await portfolioPage(browser, { viewport: { width: 390, height: 844 } });
  await saver.addInitScript(() => Object.defineProperty(navigator.connection, "saveData", { value: true }));
  await saver.goto(home);
  await saver.getByRole("button", { name: "Resume animation" }).waitFor();
  assert.ok(await saver.locator("figure").evaluate((el) =>
    el.getAnimations({ subtree: true }).every((a) => a.playState === "paused")));
  await saver.getByRole("button", { name: "Switch to Night" }).click();
  await saver.waitForSelector("html.night.dark:not(.turning)");
});

test("piano takes play only on request and stop on close or navigation", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, { reducedMotion: "reduce" });
  await page.addInitScript(() => {
    window.starts = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (time) {
      if (this.frequency.value < 1000) window.starts.push([time, this.frequency.value]);
      return start.call(this, time);
    };
  });
  await page.goto(home + "#piano");
  assert.deepEqual(await page.evaluate(() => window.starts), []);
  const pressed = page.locator('.takes [aria-label^="Stop"]');
  await page.getByRole("button", { name: "Play even timing" }).press("Enter");
  await page.waitForFunction(() => window.starts.length >= 5);
  await page.getByRole("button", { name: "Play late fourth note" }).click();
  await page.waitForFunction(() => window.starts.length >= 10);
  assert.equal(await pressed.count(), 1);
  assert.ok(await page.getByRole("button", { name: "Stop late fourth note" }).isVisible());
  assert.equal(await pressed.evaluate((b) => b.getAnimations({ subtree: true }).length), 0);
  const times = await page.evaluate(() => {
    const notes = window.starts.filter(([, hz]) => [293.66, 440, 493.88, 659.26, 587.33].some((f) => Math.abs(f - hz) < 0.001));
    return notes.map(([t], i, a) => Math.round(1000 * (t - a[i - i % 5][0])));
  });
  assert.deepEqual(times, [0, 400, 800, 1200, 1600, 0, 400, 800, 1360, 1600]);
  await page.locator("#piano summary").click();
  await pressed.waitFor({ state: "detached" });
  await page.locator("#piano summary").click();
  await page.getByRole("button", { name: "Play even timing" }).click();
  await page.getByRole("link", { name: /^Day,/ }).click();
  assert.equal(await pressed.count(), 0);
});

test("tapping the sun and moon changes light and tapping the lake reveals a glint", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await page.goto(home);
  await page.waitForSelector(".sky-switch");
  const scene = await page.locator("figure").boundingBox();
  const tap = (x, y) => page.touchscreen.tap(scene.x + x * scene.width, scene.y + y * scene.height);
  await tap(0.68, 0.24);
  await page.waitForSelector("html.night.dark:not(.turning)");
  assert.equal(await page.locator(".stars circle").first().evaluate((el) => getComputedStyle(el).stroke), "none");
  await tap(0.55, 0.74);
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".surface")).opacity) > 0.5);
  await tap(0.65, 0.25);
  await page.waitForSelector("html:not(.night, .dark, .turning)");
});

test("Rainier changes light and a moving pointer disturbs only the lake", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, {
    viewport: { width: 728, height: 1000 },
    reducedMotion: "no-preference",
  });
  const prints = [];
  page.on("request", (request) => {
    if (request.url().includes("rainier-")) prints.push(request.url().split("/").pop());
  });
  await page.goto(home);
  page.setDefaultTimeout(5000);
  const scene = page.locator("figure");
  await page.waitForFunction(
    () => document.querySelector(".passage")?.getAnimations()[0]?.playState === "running",
  );
  assert.deepEqual(prints, ["rainier-day.webp"]);
  for (const mode of ["day", "night"]) {
    if (mode === "night") {
      await page.getByRole("button", { name: "Switch to Night" }).click();
      assert.ok(await page.locator("#ideas").isVisible(), "Questions are usable before sunset finishes");
      assert.equal(await page.locator("#ideas").evaluate((el) => getComputedStyle(el).opacity), "1");
      const initialOpacity = await page.locator("#piano").evaluate((row) => {
        row.open = true;
        const opacity = getComputedStyle(row.querySelector(".more")).opacity;
        row.open = false;
        return opacity;
      });
      assert.equal(initialOpacity, "1", "Opening a question should preserve text contrast");
      await page.waitForFunction(
        () => Number(getComputedStyle(document.querySelector(".afterglow")).opacity) > 0.6,
      );
      await page.locator("html.night:not(.turning)").waitFor({ state: "attached" });
      assert.equal(await scene.locator(".afterglow").evaluate((el) => getComputedStyle(el).opacity), "0");
      assert.deepEqual(prints, ["rainier-day.webp", "rainier-night.webp"]);
      assert.equal(await page.locator(".stars circle").count(), 8);
    }
    // Hold the boat, birds and stars so only the water can change.
    await page.mouse.move(0, 0);
    await scene.evaluate(async (el) => {
      const animations = el.getAnimations({ subtree: true });
      for (const animation of animations) animation.pause();
      await Promise.all(animations.map((animation) => animation.ready));
    });
    const { x, y, width, height } = await scene.boundingBox();
    const clip = { x: x + width * 0.48, y: y + height * 0.66, width: width * 0.4, height: height * 0.2 };
    const water = () => page.screenshot({ clip });
    const rest = await water();
    await page.mouse.move(x + width * 0.49, y + height * 0.75);
    await page.mouse.move(x + width * 0.68, y + height * 0.75, { steps: 48 });
    const moving = await water();
    const changed = await page.evaluate(
      async (images) => {
        const pixels = await Promise.all(
          images.map(async (data) => {
            const image = new Image();
            image.src = "data:image/png;base64," + data;
            await image.decode();
            const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
            canvas.drawImage(image, 0, 0);
            return canvas.getImageData(0, 0, image.width, image.height).data;
          }),
        );
        let count = 0;
        for (let i = 0; i < pixels[0].length; i += 4) {
          if (Math.abs(pixels[0][i + 1] - pixels[1][i + 1]) >= 8) count++;
        }
        return count;
      },
      [rest, moving].map((png) => png.toString("base64")),
    );
    assert(changed > 50, mode + " sweep did not visibly change the lake");
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector(".surface").getAnimations().length);
    assert((await water()).equals(rest), mode + " water did not settle");
  }
  await page.getByRole("button", { name: "Pause animation" }).click();
  assert.ok(
    await scene.evaluate((el) => el.getAnimations({ subtree: true }).every((a) => a.playState === "paused")),
  );
  await page.getByRole("button", { name: "Switch to Day" }).click();
  await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  assert.ok(
    await page.locator("#resume").evaluate(
      (el) => getComputedStyle(el).color === getComputedStyle(document.body).color,
    ),
    "Paused navigation should switch link colors with the paper",
  );
  await page.getByRole("button", { name: "Switch to Night" }).click();
  await page.locator("html.dark").waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Resume animation" }).press("Enter");
  await page.getByRole("button", { name: "Switch to Day" }).click();
  await page.waitForFunction(() => {
    const animation = document.querySelector(".solar").getAnimations()[0];
    return animation && animation.currentTime > 1000 && animation.currentTime < 1800;
  });
  await page.getByRole("button", { name: "Switch to Night" }).click();
  await page.locator("html.night.dark:not(.turning)").waitFor({ state: "attached" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Switch to Day" }).click();
  assert.equal(await page.locator("html.turning, html.night").count(), 0);
  assert.ok(
    await scene.evaluate((el) => el.getAnimations({ subtree: true }).every((a) => a.playState === "paused")),
  );
  await page.emulateMedia({ forcedColors: "active" });
  const print = await scene.locator(".daylight").evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.notEqual(print, "none", "Forced colors should keep the landscape behind the boat");
});

test("mobile loads one print and navigation works while the second is pending", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const prints = [];
  let bytes = 0;
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const page = await portfolioPage(
    browser,
    {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      reducedMotion: "no-preference",
    },
    async (file, path) => {
      const data = readFileSync(path);
      bytes += /\.(html|css|js|svg)$/.test(file) ? gzipSync(data).length : data.length;
      if (file.includes("rainier-")) prints.push(file);
      if (file.includes("rainier-night")) await pending;
    },
  );
  page.setDefaultTimeout(5000);
  await page.goto(home);
  await page.waitForSelector(".motion-toggle");
  await page.waitForFunction(
    () => document.querySelector(".passage").getAnimations()[0].playState === "running",
  );
  assert.deepEqual(prints, ["images/rainier-day-mobile.webp"]);
  assert.ok(bytes < 75 * 1024, "First-party mobile transfer including idle JS, gzip estimate " + bytes);
  const request = page.waitForRequest(/rainier-night/);
  const questions = page.locator('.modes a[href="#night"]');
  await questions.hover();
  await request;
  assert.ok(await page.locator("#work").isVisible());
  await questions.click();
  assert.equal(await page.locator('[role="status"]').textContent(), "Questions I’m exploring");
  await page.locator("#piano summary").press("Enter");
  await page.locator("#piano[open] .more").waitFor({ state: "visible" });
  const fadeOnHold = () =>
    document.body
      .getAnimations({ subtree: true })
      .some((a) => a.effect.target === document.querySelector(".night-paper") && a.playState === "paused");
  await page.waitForFunction(fadeOnHold);
  // Reverse twice while the night print is pending. It must not expose an empty layer.
  await page.evaluate(() => {
    document.querySelector('.modes a[href="#day"]').click();
    document.querySelector('.modes a[href="#night"]').click();
  });
  await page.locator("html.night:not(.turning)").waitFor({ state: "attached" });
  assert.ok(await page.locator(".fallback").isVisible(), "A stalled print keeps a landscape in the requested palette");
  const day = page.locator('.modes a[href="#day"]');
  await day.hover();
  await day.click();
  await questions.click();
  await page.waitForFunction(fadeOnHold, null, { timeout: 1800 });
  await day.click();
  const response = page.waitForResponse(/rainier-night/);
  release();
  await (await response).finished();
  await page.locator("html:not(.turning)").waitFor({ state: "attached" });
  assert.ok(await page.locator("#work").isVisible());
  assert.equal(
    await page.locator("html.turning, html.dark").count(),
    0,
    "Late images cannot change the view",
  );

  await questions.click();
  await page.waitForSelector("html.turning");
  await page.setViewportSize({ width: 390, height: 300 });
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(
    () => document.querySelector(".passage").getAnimations()[0].playState === "paused",
  );
  assert.ok(await page.locator("html.turning").count(), "Scrolling pauses the boat but preserves dusk");
  await page.locator("html.dark:not(.turning)").waitFor({ state: "attached" });
});

test("a blocked font and a late print do not prevent night motion", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const page = await portfolioPage(browser, { reducedMotion: "no-preference" }, (file) => {
    if (file.endsWith(".woff2") || file.includes("rainier-night")) return pending;
  });
  await page.goto(home, { waitUntil: "domcontentloaded" });
  const night = page.waitForRequest(/rainier-night/);
  await page.evaluate(() => document.querySelector('.modes a[href="#night"]').click());
  await night;
  assert.ok(await page.locator("#questions").isVisible());
  assert.ok(await page.locator(".fallback").isVisible());
  await page.locator(".motion-toggle").waitFor({ timeout: 6000 });
  assert.ok(await page.locator(".fallback").isVisible());
  finish();
  await page.locator("html.dark .starlight").waitFor();
  await page.waitForFunction(
    () => document.querySelector(".stars circle").getAnimations()[0].playState === "running",
    null,
    { timeout: 2000 },
  );
});

test("failed artwork keeps the requested theme and a recovery restores the print", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  await page.route("**/rainier-night*.webp", (route) => route.abort());
  await page.goto(home);
  await page.waitForSelector(".sky-switch");
  await page.locator('.modes a[href="#night"]').click();
  await page.waitForSelector('html.night.dark[data-print-error]:not(.turning)');
  assert.ok(await page.locator("figure .fallback").isVisible());
  assert.ok(await page.locator("#questions").isVisible());
  await page.locator('.modes a[href="#day"]').click();
  await page.waitForSelector('html:not(.night, .dark, .turning, [data-print-error])');
  assert.ok(await page.locator(".daylight").isVisible());
  await page.goto(home + "#night");
  await page.waitForSelector("html.night.dark[data-print-error]");
  assert.ok(await page.locator("figure .fallback").isVisible(), "A direct Night visit also keeps a landscape");
  await page.unroute("**/rainier-night*.webp");
  await page.locator('.modes a[href="#day"]').click();
  await page.waitForSelector("html:not(.dark, .turning, [data-print-error])");
  await page.locator('.modes a[href="#night"]').click();
  await page.waitForSelector("html.night.dark:not(.turning, [data-print-error])");
  assert.ok(await page.locator(".starlight").isVisible());
});

test("lossless sunset frames keep the title legible in both directions", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  await page.goto(home);
  await page.waitForSelector(".sky-switch");
  const session = await page.context().newCDPSession(page);
  const frames = [];
  session.on("Page.screencastFrame", (frame) => {
    frames.push(frame.data);
    session.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  });
  await session.send("Page.startScreencast", {
    format: "png", everyNthFrame: 2, maxWidth: 390, maxHeight: 844,
  });
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html.night.dark:not(.turning)");
  const sunsetFrames = frames.length;
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html:not(.night, .dark, .turning)");
  await session.send("Page.stopScreencast");
  assert.ok(sunsetFrames >= 15 && frames.length - sunsetFrames >= 15, "Both transitions should supply rendered frames");
  const result = await page.evaluate(async (frames) => {
    const ctx = new OffscreenCanvas(390, 844).getContext("2d", { willReadFrequently: true });
    const papers = [[251, 249, 245], [21, 31, 41]];
    const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
    const lum = (rgb) => rgb.reduce((s, v, i) =>
      s + [0.2126, 0.7152, 0.0722][i] * (v <= 10.314 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
    let minimum = Infinity, graySamples = 0;
    for (const frame of frames) {
      const image = new Image();
      image.src = "data:image/png;base64," + frame;
      await image.decode();
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, 390, 844).data;
      const pixel = (x, y) => Array.from(data.slice((y * 390 + x) * 4, (y * 390 + x) * 4 + 3));
      // Sample the two clear margins to locate the moving boundary.
      const front = (x) => {
        for (let y = 0; y < 844; y++) if (distance(pixel(x, y), papers[1]) < 8) return y;
        return 844;
      };
      const left = front(3), right = front(387), zones = [{ max: 1, ink: false }, { max: 1, ink: false }];
      for (const x of [3, 387]) for (const y of [80, 160, 260, 340, 600, 780]) {
        if (Math.min(...papers.map((p) => distance(p, pixel(x, y)))) > 8) graySamples++;
      }
      for (let y = 100; y < 144; y++) for (let x = 22; x < 190; x++) {
        const boundary = left + (right - left) * (x - 3) / 384;
        if (Math.abs(y - boundary) < 6) continue;
        const zone = y >= boundary ? 1 : 0, rgb = pixel(x, y), paper = lum(papers[zone]), ink = lum(rgb);
        zones[zone].max = Math.max(zones[zone].max, (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05));
        if (distance(rgb, papers[zone]) > 30) zones[zone].ink = true;
      }
      if (!zones.some((z) => z.ink)) minimum = 1;
      for (const zone of zones) if (zone.ink) minimum = Math.min(minimum, zone.max);
    }
    return { minimum, graySamples };
  }, frames);
  assert.ok(result.minimum >= 4.5, "Rendered title contrast fell to " + result.minimum.toFixed(2) + ":1");
  assert.ok(result.graySamples <= frames.length * 2, "The transition should keep both palettes clear");
});
