// Run with Chrome installed: npm install --no-save --package-lock=false playwright-core && node --test tests/homepage.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { fileURLToPath, pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const home = new URL("../index.html", pathToFileURL(__filename)).href;

test("day, projects, night, and keyboard return", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(home);
  const visible = (selector) => page.locator(selector).isVisible();
  assert.ok(await page.locator("#work summary").first().isVisible(), "Work is visible by default");
  assert.equal(await visible("#projects"), false);
  assert.equal(await page.locator('a[href="mailto:hi@nitinjain.me"]').count(), 2);
  assert.equal(
    await page.evaluate(() =>
      performance.getEntriesByType("resource").some(({ name }) => name.includes("rainier-night")),
    ),
    false,
  );

  await page.getByRole("link", { name: "Projects", exact: true }).click();
  assert.ok(await visible("#projects"));
  assert.equal(await visible("#work"), false);
  await page.locator("#projects summary").first().press("Enter");
  assert.ok(await visible("#projects details[open] a"));
  for (const url of await page.locator("a").evaluateAll((links) => links.map((a) => a.href))) {
    if (url.startsWith("file:")) assert.ok(existsSync(fileURLToPath(url)), url);
  }
  await page.getByText("After hours", { exact: true }).click();
  assert.ok(await visible("#questions details[open] p"));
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
  await page.getByText("Night", { exact: true }).press("Enter");
  await page.getByText("Day", { exact: true }).press("Enter");
  assert.ok(await visible("#projects"), "Day remembers which archive was selected");
  await page.getByText("Night", { exact: true }).press("Enter");
  assert.ok(await visible("#questions"));
  await page.goBack();
  await page.locator("#projects").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.locator("#projects summary").nth(1).press("Space");
  const [demo, source] = await page
    .locator("#projects details")
    .nth(1)
    .locator("a")
    .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().toJSON()));
  assert.ok(demo.bottom <= source.top, "Project links have separate tap targets");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('a[href="#piano"]').press("Enter");
  await page.locator('.modes a[href="#day"]').press("Enter");
  await page.goBack();
  await page.locator("#questions").waitFor({ state: "visible" });
  assert.ok(await visible(".modes a:focus"), "Back keeps focus in the header when switching modes there");
  await page.goForward();
  await page.locator("#projects").waitFor({ state: "visible" });
  assert.ok(await visible(".modes a:focus"), "Forward keeps focus in the header");
  for (const width of [320, 369, 370, 390, 640, 641, 850, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    for (const mode of ["Night", "Day"]) {
      await page.getByText(mode, { exact: true }).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), mode + width);
    }
  }
  const direct = await browser.newPage({ viewport: { width: 390, height: 700 } });
  direct.on("pageerror", (error) => errors.push(error.message));
  const images = [];
  direct.on("request", (request) => {
    if (request.url().includes("rainier-")) images.push(request.url());
  });
  await direct.goto(home + "#night");
  assert.equal(images.length, 1, "Only the requested illustration should load");
  assert.match(images[0], /rainier-night/);
  assert.equal(await direct.evaluate(() => window.scrollY), 0);
  for (const hash of ["#work", "#about", "#projects", "#resume", "#contact"]) {
    await direct.goto(home + hash);
    await direct.locator(hash).waitFor({ state: "visible" });
  }
  await direct.waitForFunction(() => history.state?.portfolioView === "#projects");
  await direct.reload();
  assert.ok(await direct.locator("#projects summary").first().isVisible(), "Reload remembers Projects at contact");
  await direct.locator('a[href="#piano"]').press("Enter");
  await direct.goBack();
  await direct.locator("#projects").waitFor({ state: "visible" });
  assert.equal(new URL(direct.url()).hash, "#contact");
  assert.ok(await direct.locator('a[href="#piano"]:focus').isVisible(), "Back restores the question link at contact");
  await direct.goto(home + "#ideas");
  await direct.locator("#ideas").waitFor({ state: "visible", timeout: 2500 });
  await direct.setViewportSize({ width: 1280, height: 320 });
  await direct.goto(home + "#resume");
  const resume = await direct.locator("#resume").boundingBox();
  assert.ok(resume.y >= 0 && resume.y + resume.height <= 320, "Résumé bookmark stays in view");
  assert.deepEqual(errors, []);
  const plain = await browser.newPage({ javaScriptEnabled: false });
  await plain.goto(home);
  assert.equal(await plain.locator(".navlink:visible").count(), 1);
  for (const id of ["work", "projects", "questions"]) {
    assert.ok(
      await plain
        .locator("#" + id + " summary")
        .first()
        .isVisible(),
      id,
    );
  }
});

test("Rainier changes light and a moving pointer disturbs only the lake", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 728, height: 1000 },
    reducedMotion: "no-preference",
    offline: true,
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
      await page.locator("html.turning").waitFor({ state: "attached" });
      await page.locator("html.night:not(.turning)").waitFor({ state: "attached" });
      assert.deepEqual(prints, ["rainier-day.webp", "rainier-night.webp"]);
      assert.equal(await page.locator(".stars circle").count(), 8);
    }
    // Hold the boat, birds and stars so only the water can change.
    await scene.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.pause()));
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
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Switch to Day" }).click();
  assert.equal(await page.locator("html.turning, html.night").count(), 0);
  assert.ok(
    await scene.evaluate((el) => el.getAnimations({ subtree: true }).every((a) => a.playState === "paused")),
  );
});
