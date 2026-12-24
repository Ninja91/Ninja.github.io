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
