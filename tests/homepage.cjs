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

// Tests care about the settled state, not about watching 2.9 seconds of
// sunset. Seek finite animations to their end once both prints exist, so
// seeking can't race the fade preparation. Real time stays where it's the
// point: the lossless screencast, stalled/failed prints, ripples, and one
// genuine late reversal. Don't use playbackRate here; rainier.js reads a
// rate other than 1/-1 as a reversal.
async function settle(page, selector) {
  if (await page.locator("html.turning").count()) {
    await page.waitForFunction(() => document.querySelectorAll(".print canvas").length === 2);
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        const { duration, iterations } = a.effect.getTiming();
        if (Number.isFinite(iterations) && Number.isFinite(duration)) {
          a.currentTime = a.playbackRate < 0 ? 0 : duration;
        }
      }
    });
  }
  await page.waitForSelector(selector);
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
  assert.equal(await page.locator("figure").evaluate(el => el.getAnimations({ subtree: true }).length), 0,
    "Reduced motion keeps the landscape still");
  const visible = (selector) => page.locator(selector).isVisible();
  const introduction = () => page.locator(".bio:visible").evaluate((el) => el.innerText.replace(/\s+/g, " ").trim());
  const invitation = "I’d love to hear what you’re building.";
  assert.equal(await introduction(), "I’m a machine learning engineer. I build AI that understands speech and gestures.");
  assert.equal(await page.locator(".availability").innerText(), invitation);
  const evidence = page.locator("#work article a");
  assert.equal(await evidence.count(), 4);
  const sources = [
    "about.fb.com/news/",
    "patents.google.com/patent/US11527237B1",
    "github.com/pytorch/executorch/pull/13801",
    "scholar.google.com/citations?user=FmUMSXcAAAAJ",
  ];
  for (const [i, source] of sources.entries()) {
    assert.ok(await evidence.nth(i).isVisible(), "Work sources are one click away");
    assert.ok((await evidence.nth(i).getAttribute("href")).startsWith("https://" + source));
  }
  await evidence.first().focus();
  const iconInk = await page.locator("#work .pic").evaluateAll(icons => icons.map(el => getComputedStyle(el).stroke));
  assert.equal(iconInk[0], await evidence.first().evaluate(el => getComputedStyle(el).color));
  assert.notEqual(iconInk[0], iconInk[1], "Only the drawing for the focused link changes ink");
  assert.equal(await visible("#projects"), false);
  assert.ok(await visible('footer a[href^="https://scholar.google.com/citations?user=FmUMSXcAAAAJ"]'));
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
  assert.equal(await introduction(), "Could an AI on my device learn from my day while I sleep?");
  assert.equal(await page.locator(".availability").innerText(), invitation);
  assert.ok(await page.getByRole("region", { name: "Ideas I’m exploring", exact: true }).isVisible());
  assert.ok(await visible("#piano[open] .more"));
  assert.ok(
    await page
      .locator("#questions summary")
      .first()
      .evaluate((el) => el === document.activeElement),
  );
  await page.getByText("Back to work", { exact: true }).click();
  assert.ok(await visible("#work"));
  assert.ok(await visible('.tabs a[href="#work"]:focus'));
  await page.goBack();
  await page.locator("#piano[open] .more").waitFor({ state: "visible" });
  assert.ok(await visible('#ideas .tease:focus'), "Back restores focus to the return link inside the open piano view");
  await page.goForward();
  await page.locator("#work").waitFor({ state: "visible" });
  assert.ok(await visible('.tabs a[href="#work"]:focus'), "Forward restores the Selected work tab");
  await page.locator('a[href="#piano"]').press("Enter");
  await page.goBack();
  await page.locator("#work").waitFor({ state: "visible" });
  assert.ok(await visible('a[href="#piano"]:focus'), "Back to the same work URL restores After hours");
  await page.goto(home + "#projects");
  await page.locator("#projects").waitFor({ state: "visible" });
  await page.locator('a[href="#piano"]').press("Enter");
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  assert.ok(await visible('a[href="#piano"]:focus'), "Back restores the question link");
  await page.getByRole("link", { name: "Explorations", exact: true }).press("Enter");
  await page.getByRole("link", { name: "Work", exact: true }).press("Enter");
  assert.ok(await visible("#work"), "Work always opens Selected work");
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("link", { name: "Explorations", exact: true }).press("Enter");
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
    for (const mode of ["Explorations", "Work"]) {
      const link = page.getByRole("link", { name: mode, exact: true });
      assert.equal((await link.innerText()).trim(), mode, "Visible and accessible names match at " + width);
      await link.click();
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
  // Let Chrome finish focusing the initial fragment before sending the first key.
  await direct.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
  assert.equal(await direct.evaluate(() => window.scrollY), 0);
  await direct.locator("#ideas .tease").press("Enter");
  assert.ok(await direct.locator("#work").isVisible());
  await direct.goBack();
  await direct.locator("#questions").waitFor({ state: "visible" });
  assert.ok(await direct.locator('#ideas .tease:focus').isVisible(), "Back restores the link on a direct Night visit");
  await direct.goForward();
  await direct.locator("#work").waitFor({ state: "visible" });
  assert.ok(await direct.locator('.tabs a[href="#work"]:focus').isVisible(), "Forward restores the work tab from Night");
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
  await plain.locator("#piano summary").click();
  await plain.locator("#piano .more p").last().waitFor({ state: "visible" });
  assert.match(await plain.locator("#piano .more").innerText(), /160 milliseconds/);
  assert.equal(await plain.locator(".takes").isVisible(), false);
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
  // On a tall tablet, changing views or opening an answer must not move
  // the title or the landscape.
  const tablet = await portfolioPage(browser, { viewport: { width: 768, height: 1024 }, reducedMotion: "reduce" });
  await tablet.goto(home);
  const sceneTop = () => tablet.locator("figure").evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const anchored = await sceneTop();
  const ink = () => tablet.locator(".bio:visible").evaluate((el) => getComputedStyle(el).color);
  const dayInk = await ink();
  await tablet.locator('.modes a[href="#night"]').click();
  assert.equal(await sceneTop(), anchored);
  await tablet.locator("#piano summary").click();
  assert.equal(await sceneTop(), anchored);
  await tablet.emulateMedia({ media: "print" });
  assert.equal(await ink(), dayInk, "Print Night in dark ink with background graphics disabled");
  assert.ok(await tablet.locator("details .more").evaluateAll((answers) =>
    answers.every((answer) => answer.checkVisibility() && answer.parentElement.offsetHeight >= answer.offsetHeight)),
    "Print every answer even when its question is collapsed");
  await tablet.emulateMedia({ media: "screen" });
  assert.equal(await tablet.locator("details[open]").count(), 1);
  await tablet.setViewportSize({ width: 320, height: 568 });
  await tablet.locator('.modes a[href="#day"]').press("Enter");
  assert.ok(await tablet.locator('.tabs a[href="#work"]:focus').isVisible(), "Work starts at the tab on a short screen");
  await tablet.keyboard.press("Tab");
  assert.ok(await tablet.locator('.tabs a[href="#projects"]:focus').isVisible());
  for (const [width, height] of [[568, 320], [740, 360], [844, 390]]) {
    await tablet.setViewportSize({ width, height });
    await tablet.goto(home);
    await tablet.locator('.modes a[href="#night"]').click();
    const scene = await tablet.locator("figure").boundingBox();
    const row = await tablet.locator("#piano summary").boundingBox();
    assert.ok(scene.y + scene.height * 0.14 >= 0, "Sky clipped after selecting Explorations at " + width);
    assert.ok(row.y + row.height <= height + 1, "First question is in view at " + width);
  }
  const saver = await portfolioPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
  const saverPrints = [];
  saver.on("request", (r) => {
    if (r.url().includes("rainier-")) saverPrints.push(r.url().split("/").pop());
  });
  await saver.addInitScript(() => Object.defineProperty(navigator.connection, "saveData", { value: true }));
  await saver.goto(home);
  await saver.waitForSelector(".sky-switch");
  assert.equal(await saver.evaluate(() => document.getAnimations().length), 0);
  await saver.getByRole("button", { name: "Show Explorations" }).click();
  await saver.waitForSelector("html.night.dark:not(.turning, [data-print-error])");
  assert.deepEqual(saverPrints, ["rainier-day.webp", "rainier-night.webp"]);
  const legacy = await portfolioPage(browser);
  await legacy.addInitScript(() => {
    delete CSS.registerProperty;
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => !args[0].includes("::details-content") && supports(...args);
  });
  const script = legacy.waitForResponse(/rainier\.js/);
  await legacy.goto(home);
  await (await script).finished();
  await legacy.locator('.modes a[href="#night"]').click();
  assert.ok(await legacy.locator("#ideas").isVisible());
  assert.equal(await legacy.locator("html.turning").count(), 0, "Skip dusk without typed color support");
  await legacy.locator("#piano summary").click();
  await legacy.evaluate(() => {
    window.addEventListener("beforeprint", () => {
      window.printed = document.querySelectorAll("details[open]").length;
    });
  });
  await legacy.pdf();
  assert.equal(await legacy.evaluate(() => window.printed), 3, "Expand answers without ::details-content");
  assert.equal(await legacy.locator("details[open]").count(), 1);
  assert.ok(await legacy.locator("#piano[open]").isVisible());
});

test("wide Retina tablets load one full-resolution print and dusk changes gradually", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const prints = [];
  const page = await portfolioPage(browser, {
    viewport: { width: 850, height: 1024 }, deviceScaleFactor: 2,
  }, (file) => { if (file.includes("rainier-")) prints.push(file); });
  await page.goto(home);
  await page.waitForSelector(".sky-switch");
  assert.deepEqual(prints, ["images/rainier-day@2x.webp"]);
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html.turning");
  assert.ok(await page.locator(".bio.by-day").isVisible(), "Keep the opening line until the light reaches it");
  assert.match(await page.locator("body").evaluate((el) => getComputedStyle(el).backgroundImage), /radial-gradient/);
  await page.waitForFunction(() => document.querySelectorAll(".print canvas").length === 2);
  const { peak, readings } = await page.evaluate(async () => {
    const [paper] = document.body.getAnimations();
    const tracks = document.getAnimations().filter(a => Number.isFinite(a.effect.getTiming().iterations));
    tracks.forEach((a) => a.pause());
    await Promise.all(tracks.map((a) => a.ready));
    const duration = paper.effect.getTiming().duration;
    const style = getComputedStyle(document.body);
    let last, peak = 0;
    for (let ms = 0; ms <= duration; ms += 17) {
      paper.currentTime = ms;
      const red = Number(style.backgroundColor.match(/\d+/)[0]);
      if (last !== undefined) peak = Math.max(peak, Math.abs(red - last));
      last = red;
    }
    const readings = [0, .39, .5, .8, .5, .39, 0].map((fraction) => {
      tracks.forEach((a) => a.currentTime = duration * fraction);
      const get = (selector) => getComputedStyle(document.querySelector(selector));
      const bio = [...document.querySelectorAll(".bio")].filter((el) => getComputedStyle(el).visibility === "visible");
      return {
        tilt: new DOMMatrix(get(".surname").transform).c,
        bio: bio.map((el) => el.className),
        position: {
          byline: document.querySelector(".availability").getBoundingClientRect().top,
          links: document.querySelector(".actions").getBoundingClientRect().top,
        },
        resume: get("#resume").color,
        contact: get(".actions a").color,
        drop: parseFloat(style.getPropertyValue("--drop")),
      };
    });
    return { peak, readings };
  });
  assert.ok(peak > 0 && peak <= 10, "Paper changed by " + peak + " red levels in one frame");
  assert.deepEqual(readings, readings.slice().reverse(), "Dawn retraces dusk");
  for (const frame of readings) {
    assert.deepEqual(frame.position, readings[0].position, "Byline and links stay still as the light changes");
  }
  assert.ok(readings.every(r => r.bio.length === 1));
  assert.match(readings[0].bio[0], /by-day/);
  assert.match(readings[3].bio[0], /by-night/);
  assert.ok(readings[0].tilt > readings[1].tilt && readings[1].tilt > readings[3].tilt);
  assert.ok(readings[2].drop > readings[0].drop && readings[2].drop > readings[3].drop);
  assert.equal(readings[1].resume, readings[1].contact, "Adjacent links use the same dusk ink");
});

test("piano takes play only on request and stop on close or navigation", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const silent = await portfolioPage(browser, { reducedMotion: "reduce" });
  await silent.addInitScript(() => { window.AudioContext = undefined; });
  await silent.goto(home + "#piano");
  assert.match(await silent.locator("#piano .more").innerText(), /160 milliseconds/);
  assert.equal(await silent.locator(".takes").isVisible(), false);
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
  const spacing = await page.addStyleTag({ content:
    "* { line-height: 1.5 !important; word-spacing: .16em !important; letter-spacing: .12em !important }",
  });
  await page.setViewportSize({ width: 320, height: 800 });
  const bounds = await page.locator(".takes button").evaluateAll((buttons) => buttons.map((button) => {
    const staff = button.querySelector("svg").getBoundingClientRect();
    return [staff.left, staff.right, button.getBoundingClientRect().right];
  }));
  for (const [, right, edge] of bounds) assert.ok(right <= edge, "Piano staff exceeds its button by " + (right - edge));
  assert.deepEqual(bounds[0], bounds[1], "Text spacing keeps the two scores aligned");
  await spacing.evaluate((el) => el.remove());
  for (const width of [320, 390, 640, 641, 700, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const [a, b] = await page.locator(".takes svg").evaluateAll((staves) =>
      staves.map((el) => el.getBoundingClientRect().toJSON()));
    assert.equal(a.width, b.width, "Piano scores have the same scale at " + width);
    if (a.y !== b.y) assert.equal(a.x, b.x, "Stacked piano scores line up at " + width);
  }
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
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator("#piano summary").click();
  await page.getByRole("button", { name: "Play even timing" }).click();
  await page.waitForFunction(() => window.starts.length >= 15);
  const note = await pressed.locator("g path").first().evaluate(el => {
    const [mark] = el.getAnimations();
    mark.currentTime = mark.effect.getTiming().delay + 25;
    const struck = getComputedStyle(el).stroke;
    mark.finish();
    return { struck, settled: getComputedStyle(el).stroke };
  });
  assert.notEqual(note.struck, note.settled, "A played note briefly picks up the warm accent");
  await page.getByRole("link", { name: "Work", exact: true }).click();
  assert.equal(await pressed.count(), 0);
});

test("tapping the sun and moon changes light and tapping the lake reveals a glint", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await portfolioPage(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    colorScheme: "dark",
  });
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setAutoDarkModeOverride", { enabled: true });
  // Auto Dark can recolor the rendered page without changing its computed CSS.
  const paperPixel = async () => {
    const frame = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } });
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
      ctx.drawImage(image, 0, 0);
      return Array.from(ctx.getImageData(3, 2, 1, 1).data.slice(0, 3));
    }, frame.toString("base64"));
  };
  await page.goto(home);
  await page.waitForSelector(".sky-switch");
  const dayPaper = [251, 249, 245];
  assert.deepEqual(await paperPixel(), dayPaper, "Day opens light even with Auto Dark enabled");
  const scene = await page.locator("figure").boundingBox();
  const tap = (x, y) => page.touchscreen.tap(scene.x + x * scene.width, scene.y + y * scene.height);
  await tap(0.68, 0.24);
  await settle(page, "html.night.dark:not(.turning)");
  assert.deepEqual(await paperPixel(), [21, 31, 41], "Night keeps its own palette");
  assert.ok(await page.locator(".starlight").isVisible());
  await tap(0.55, 0.74);
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".surface")).opacity) > 0.5);
  await tap(0.65, 0.25);
  await page.waitForSelector("html.turning");
  // Hold dawn where only the top of the sun shows above the ridge.
  await page.evaluate(async () => {
    const tracks = document.getAnimations().filter(a => Number.isFinite(a.effect.getTiming().iterations));
    for (const a of tracks) a.pause();
    await Promise.all(tracks.map((a) => a.ready));
    for (const a of tracks) a.currentTime = a.effect.getTiming().duration * 0.35;
  });
  await tap(0.68, 0.40);
  assert.ok(await page.locator("#ideas").isVisible(), "Tapping the rising sun reverses dawn");
  await settle(page, "html.night.dark:not(.turning)");
  await tap(0.65, 0.25);
  await settle(page, "html:not(.night, .dark, .turning)");
  assert.deepEqual(await paperPixel(), dayPaper, "Day stays light after dawn finishes");
  // The rendered heading, active hit targets and accessible view change together.
  await page.locator('.modes a[href="#night"]').click();
  await page.waitForSelector("html.turning");
  assert.equal(await page.locator(".heading:visible").count(), 1, "One visible destination during dusk");
  assert.ok(await page.locator("#ideas .heading").isVisible());
  await page.waitForTimeout(300);
  await page.locator('.modes a[href="#day"]').click();
  assert.equal(await page.locator(".heading:visible").count(), 1);
  assert.ok(await page.locator("#work").isVisible());
  await settle(page, "html:not(.night, .dark, .turning)");
  // A late reversal, after the title and biography have changed, also retreats.
  await page.locator('.modes a[href="#night"]').click();
  await page.waitForFunction(() => document.querySelector(".solar").getAnimations()[0]?.currentTime > 2200);
  await page.locator('.modes a[href="#day"]').click();
  assert.equal(await page.locator(".bio:visible").count(), 1);
  assert.ok(await page.locator(".bio.by-night").isVisible(), "The text follows the retreating light");
  const margin = await paperPixel();
  assert.ok(margin[0] < 75 && margin[2] > margin[0], "A late reversal should still show blue night paper");
  await settle(page, "html:not(.night, .dark, .turning)");
  assert.ok(await page.locator("#work").isVisible());
  assert.ok(await page.locator(".bio.by-day").isVisible());
  // Reading an answer should not interrupt the changing light.
  await page.locator('.modes a[href="#night"]').click();
  await page.locator("#piano summary").click();
  await page.locator("html.turning #piano[open] .more").waitFor({ state: "visible", timeout: 1500 });
  await settle(page, "html.night.dark:not(.turning)");
  assert.ok(await page.locator("#piano[open] .more").isVisible());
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
  await scene.locator(".sky-switch").waitFor();
  assert.equal(await scene.locator("button").count(), 1, "Only the sun or moon is a control");
  const beats = await scene.locator(".flock g").evaluateAll(birds => birds.map(bird => {
    const wings = bird.getAnimations({ subtree: true });
    if (wings.length !== 2) return null;
    const { delay, duration } = wings[0].effect.getTiming();
    const at = fraction => wings.map(a => {
      a.currentTime = delay + duration * fraction;
      return a.effect.target.getCTM().b;
    });
    const [left, right] = at(.0275);
    const glide = at(.1);
    wings.forEach(a => a.currentTime = 0);
    return { delay, duration, flap: left < 0 && right > 0, glide };
  }));
  assert.equal(beats.length, 5);
  assert.ok(beats.every(b => b?.flap && b.glide.every(angle => angle === 0)), "Both wings flap and return to a glide");
  assert.equal(new Set(beats.map(b => b.delay)).size, 5, "Birds start at different times");
  assert.equal(new Set(beats.map(b => b.duration)).size, 5, "Birds stay out of sync");
  assert.equal(await scene.locator(".stars").isVisible(), false);
  const loops = await scene.evaluate(el => [".flock", ".passage"].map(selector => {
    const layer = el.querySelector(selector);
    const animation = layer.getAnimations()[0];
    const { duration, delay, iterations } = animation.effect.getTiming();
    const at = ms => {
      animation.currentTime = ms;
      return layer.getBoundingClientRect();
    };
    const time = animation.currentTime;
    const frame = el.getBoundingClientRect();
    const wrap = duration + delay;
    const offscreen = at(wrap - 1).left >= frame.right && at(wrap + 1).right <= frame.left;
    const repeats = Math.abs(at(0).x - at(duration).x) < 0.1;
    animation.currentTime = time;
    return { selector, continuous: iterations === Infinity, offscreen, repeats };
  }));
  for (const loop of loops) {
    assert.ok(loop.continuous, loop.selector + " keeps moving after arrival");
    assert.ok(loop.offscreen && loop.repeats, loop.selector + " wraps only outside the print");
  }
  assert.deepEqual(prints, ["rainier-day.webp"]);
  const sky = scene.locator(".sky-switch");
  await page.keyboard.press("Tab");
  await sky.focus();
  assert.ok(await sky.evaluate((button) => {
    const label = getComputedStyle(button, "::after");
    return button.matches(":focus-visible") && getComputedStyle(button).outlineStyle !== "none" &&
      label.content.includes("Show Explorations") && parseFloat(label.top) >= button.offsetHeight;
  }));
  await sky.blur();
  for (const mode of ["day", "night"]) {
    if (mode === "night") {
      await page.getByRole("button", { name: "Show Explorations" }).click();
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
      await settle(page, "html.night:not(.turning)");
      const stars = await scene.locator(".stars circle").evaluateAll(nodes => nodes.map(node => {
        const [a] = node.getAnimations();
        const { duration, delay } = a.effect.getTiming();
        const at = fraction => {
          a.currentTime = duration * fraction + delay;
          return Number(getComputedStyle(node).opacity);
        };
        return { duration, dim: at(2.36), bright: at(2.61) };
      }));
      assert.equal(new Set(stars.map(s => s.duration)).size, 8, "Eight stars twinkle independently");
      assert.ok(stars.every(s => s.dim > s.bright && s.dim <= .31));
      assert.ok(await scene.locator(".flock").evaluate(el =>
        el.getAnimations({ subtree: true }).every(a => a.playState === "paused")));
      assert.equal(await scene.locator(".afterglow").evaluate((el) => getComputedStyle(el).opacity), "0");
      assert.deepEqual(prints, ["rainier-day.webp", "rainier-night.webp"]);
    }
    await page.mouse.move(0, 0);
    const positions = () => scene.evaluate(el =>
      [".passage", ".flock"].map(selector => el.querySelector(selector).getBoundingClientRect().x));
    const [boat, birds] = await positions();
    const surface = scene.locator(".surface");
    assert.equal(await surface.evaluate(el => el.getAnimations().length), 0);
    const { x, y, width, height } = await scene.boundingBox();
    const clip = { x: x + width * 0.48, y: y + height * 0.66, width: width * 0.4, height: height * 0.2 };
    const water = () => page.screenshot({ clip });
    const rest = await water();
    await page.mouse.move(x + width * 0.55, y + height * 0.75);
    const origin = () => scene.locator(".surface").evaluate((el) => el.style.getPropertyValue("--x"));
    const start = await origin();
    await page.mouse.move(x + width * 0.68, y + height * 0.75, { steps: 6 });
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".surface")).opacity) > 0.5);
    assert.equal(await origin(), start, "One ripple stays where the pointer entered");
    const moving = await water();
    await page.waitForFunction(() => !document.querySelector(".surface").getAnimations().length);
    await page.mouse.move(x + width * 0.6, y + height * 0.73);
    assert.equal(await surface.evaluate(el => el.getAnimations().length), 0);
    const [nextBoat, nextBirds] = await positions();
    assert.ok(nextBoat > boat + 0.5, "Boat keeps sailing during " + mode);
    if (mode === "day") assert.ok(nextBirds > birds + 1, "Birds keep flying during the day");
    const settled = await water();
    const { changed, residual } = await page.evaluate(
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
        let changed = 0, residual = 0;
        for (let i = 0; i < pixels[0].length; i += 4) {
          if (Math.abs(pixels[0][i + 1] - pixels[1][i + 1]) >= 8) changed++;
          for (let c = i; c < i + 3; c++) {
            residual = Math.max(residual, Math.abs(pixels[0][c] - pixels[2][c]));
          }
        }
        return { changed, residual };
      },
      [rest, moving, settled].map((png) => png.toString("base64")),
    );
    assert(changed > 50, mode + " sweep did not visibly change the lake");
    // Chrome can round a repainted pixel one level differently after compositing the ripple.
    assert(residual <= 1, mode + " water did not settle, max channel difference " + residual);
  }
  await page.getByRole("button", { name: "Show Work" }).click();
  await page.waitForFunction(() => {
    const animation = document.querySelector(".solar").getAnimations()[0];
    return animation && animation.currentTime > 1400 && animation.currentTime < 2250;
  });
  await page.getByRole("button", { name: "Show Explorations" }).click();
  await settle(page, "html.night.dark:not(.turning)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await scene.evaluate(el => el.getAnimations({ subtree: true }).length), 0, "Night sky stays still");
  await page.getByRole("button", { name: "Show Work" }).click();
  assert.equal(await page.locator("html.turning, html.night").count(), 0);
  assert.ok(
    await scene.evaluate((el) => el.getAnimations({ subtree: true }).length === 0),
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
  await page.waitForSelector(".sky-switch");
  assert.deepEqual(await page.evaluate(() => document.getAnimations()
    .filter(a => a.effect.target.matches(".flock, .passage") && a.effect.getTiming().iterations === Infinity)
    .map(a => a.effect.target.getAttribute("class")).sort()), ["flock", "passage"]);
  assert.deepEqual(prints, ["images/rainier-day-mobile.webp"]);
  assert.ok(bytes < 75 * 1024, "First-party mobile transfer including idle JS, gzip estimate " + bytes);
  const request = page.waitForRequest(/rainier-night/);
  const questions = page.locator('.modes a[href="#night"]');
  await questions.hover();
  await request;
  assert.ok(await page.locator("#work").isVisible());
  await questions.click();
  assert.equal(await page.locator('[role="status"]').textContent(), "Ideas I’m exploring");
  const fadeOnHold = () =>
    document.body
      .getAnimations({ subtree: true })
      .some((a) => a.effect.target === document.querySelector(".solar") && a.playState === "paused");
  await page.waitForFunction(fadeOnHold);
  assert.equal(await page.locator(".heading:visible").count(), 1, "Stalled sunset must not paint stale work links");
  const row = page.locator("#piano summary");
  assert.ok(await row.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width - 14, r.y + r.height / 2));
  }));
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
  await page.waitForFunction(() => document.querySelector(".solar").getAnimations()[0]?.playState === "running");
  assert.ok(await page.locator("html.turning").count(), "Scrolling should preserve dusk");
  await settle(page, "html.dark:not(.turning)");
});

test("a blocked font and a late print do not prevent night motion", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  let finishItalic;
  const italic = new Promise((resolve) => { finishItalic = resolve; });
  const page = await portfolioPage(browser, {
    viewport: { width: 768, height: 1024 }, reducedMotion: "no-preference",
  }, (file) => {
    if (file.endsWith("sound-italic.woff2")) return italic;
    if (file.endsWith(".woff2") || file.includes("rainier-night")) return pending;
  });
  await page.goto(home, { waitUntil: "domcontentloaded" });
  const night = page.waitForRequest(/rainier-night/);
  await page.evaluate(() => document.querySelector('.modes a[href="#night"]').click());
  await night;
  assert.ok(await page.locator("#questions").isVisible());
  assert.ok(await page.locator(".fallback").isVisible());
  await page.locator(".sky-switch").waitFor({ timeout: 6000 });
  assert.ok(await page.locator(".fallback").isVisible());
  const sceneTop = () => page.locator("figure").evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const before = await sceneTop();
  finish();
  await page.evaluate(() => document.fonts.load("64px Sound"));
  const partial = await sceneTop();
  finishItalic();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(partial, before, "A delayed italic name must not move the landscape");
  assert.equal(await sceneTop(), before, "Late fonts should not move Rainier on a tablet");
  await page.locator("html.dark .starlight").waitFor();
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html.turning");
  await settle(page, "html:not(.dark, .turning)");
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
  await page.goto(home);
  await page.waitForSelector(".sky-switch");
  await page.route("**/rainier-night*.webp", (r) => r.abort(), { times: 1 });
  const failed = page.waitForEvent("requestfailed", (r) => r.url().includes("rainier-night"));
  const night = page.locator('.modes a[href="#night"]');
  await night.hover();
  await failed;
  await page.waitForFunction(() => prints.size === 1);
  await night.click();
  await page.waitForSelector("html.night.dark:not(.turning)");
  assert.ok(await page.locator(".starlight").isVisible(), "Retry a failed hover preload on activation");
});

test("lossless frames show continuous light, legible headings and one brief biography fade each way", async (t) => {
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
  await page.waitForSelector("html.turning");
  await page.waitForSelector("html.night.dark:not(.turning)");
  const sunsetFrames = frames.length;
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html:not(.night, .dark, .turning)");
  await session.send("Page.stopScreencast");
  assert.ok(sunsetFrames >= 15 && frames.length - sunsetFrames >= 15, "Both transitions should supply rendered frames");
  const result = await page.evaluate(async (frames) => {
    const ctx = new OffscreenCanvas(390, 844).getContext("2d", { willReadFrequently: true });
    const lum = (rgb) => rgb.reduce((s, v, i) =>
      s + [0.2126, 0.7152, 0.0722][i] * (v <= 10.314 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
    let minimum = Infinity, seam = 0, spread = 0;
    const faded = [], stem = [];
    const scene = document.querySelector("figure").getBoundingClientRect();
    const regions = ["h1 > span:first-child", ".surname", ".heading", ".biography"].map((selector) => {
      const { left, top, right, bottom } = document.querySelector(selector).getBoundingClientRect();
      return [Math.ceil(left), Math.ceil(top), Math.floor(right), Math.floor(bottom)];
    });
    for (const frame of frames) {
      const image = new Image();
      image.src = "data:image/png;base64," + frame;
      await image.decode();
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, 390, 844).data;
      const pixel = (x, y) => Array.from(data.slice((y * 390 + x) * 4, (y * 390 + x) * 4 + 3));
      const margin = pixel(3, 2);
      // Chrome can report a smooth transform while painting an upright J between tilted frames.
      const [left, top, right, bottom] = regions[1];
      const row = top + Math.floor((bottom - top) * .27);
      const paper = pixel(left, row)[1];
      let weight = 0, moment = 0;
      for (let x = left; x < left + (right - left) * .36; x++) {
        const contrast = Math.abs(pixel(x, row)[1] - paper);
        if (contrast > 48) {
          weight += contrast;
          moment += x * contrast;
        }
      }
      stem.push(moment / weight);
      const center = Math.round(scene.x + scene.width / 2);
      const sky = pixel(center, Math.round(scene.y + scene.height * 0.07));
      spread = Math.max(spread, ...sky.map((channel, i) => Math.abs(channel - margin[i])));
      // Light reaches the edge of the print without a rectangular seam.
      for (let y = Math.floor(scene.top); y < scene.top + scene.height * 0.07; y++) {
        const before = pixel(center, y - 1);
        seam = Math.max(seam, ...pixel(center, y).map((channel, i) => Math.abs(channel - before[i])));
      }
      // Compare glyphs with nearby paper. The page corner can already be in shadow.
      for (const [left, top, right, bottom] of regions) {
        let best = 1;
        for (let y = top; y < bottom; y += 2) for (let x = left; x < right; x += 2) {
          const ink = lum(pixel(x, y)) + 0.05;
          const paper = lum(pixel(x + 5, y)) + 0.05;
          best = Math.max(best, ink / paper, paper / ink);
        }
        if (top === regions[3][1]) faded.push(best < 4.5);
        else minimum = Math.min(minimum, best);
      }
    }
    return { minimum, seam, spread, faded, stem };
  }, frames);
  for (const positions of [result.stem.slice(0, sunsetFrames), result.stem.slice(sunsetFrames).reverse()]) {
    assert.ok(positions.at(-1) - positions[0] > 3, "Jain tilts at night");
    let furthest = positions[0];
    for (const x of positions) {
      assert.ok(x >= furthest - 1, "J jumped back from " + furthest + " to " + x);
      furthest = Math.max(furthest, x);
    }
  }
  assert.ok(result.minimum >= 4.5, "Rendered contrast fell to " + result.minimum.toFixed(2) + ":1");
  assert.ok(result.seam <= 5, "Sky seam of " + result.seam + " color levels");
  assert.ok(result.spread > 60, "The sky stays light while the margins darken");
  for (const sequence of [result.faded.slice(0, sunsetFrames), result.faded.slice(sunsetFrames)]) {
    const first = sequence.indexOf(true), last = sequence.lastIndexOf(true);
    assert.ok(first > 0 && last < sequence.length - 1, "A visible introduction at both ends");
    assert.ok(last - first + 1 <= Math.ceil(sequence.length * 0.12), "Only a brief fade between introductions");
  }
});
