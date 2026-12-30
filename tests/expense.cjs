// Exercise the checked-in deploy with local files, dummy credentials and a mocked API.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { chromium } = require("playwright-core");

test("one analysis per valid settings save, with a readable year on mobile", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 760 } });
  const monthly = Array.from({ length: 12 }, (_, i) => ({ month: "Month " + (i + 1), amount: i + 1 }));
  let jobs = 0, polls = 0;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.host === "site.test") return route.fulfill({ path: join(__dirname, "..", url.pathname) });
    if (url.pathname.endsWith("/applications/insights_app")) return route.fulfill({ json: { request_id: ++jobs } });
    if (url.pathname.includes("/insights_app/requests/")) {
      polls++;
      return route.fulfill({ json: { status: "completed", output: { trends: { monthly } } } });
    }
    return route.abort();
  });
  await page.goto("https://site.test/projects/expense-explorer/index.html");
  async function save(key) {
    await page.getByRole("button", { name: "Setup" }).click();
    await page.getByPlaceholder("tl_apiKey_...").fill(key);
    await page.getByRole("button", { name: "Connect Pipeline" }).click();
    await page.getByText("Spending Momentum").waitFor();
    await page.waitForLoadState("networkidle");
  }
  await save("first");
  assert.deepEqual([jobs, polls], [1, 1]);
  const bars = page.getByRole("list", { name: "Monthly spending" }).getByRole("listitem");
  assert.equal(await bars.count(), 12);
  assert.ok(await bars.evaluateAll(items => items.every(item => item.offsetWidth > 0)));
  await bars.last().focus();
  await page.getByText("Month 12: $12", { exact: true }).waitFor();
  await save("second");
  assert.deepEqual([jobs, polls], [2, 2]);
  await page.reload();
  await page.getByText("Spending Momentum").waitFor();
  assert.deepEqual([jobs, polls], [3, 3]);
  await save("");
  assert.deepEqual([jobs, polls], [3, 3]);
  await page.reload();
  await page.getByRole("button", { name: "Try Demo" }).click();
  assert.equal(await bars.count(), 4);
  assert.deepEqual([jobs, polls], [3, 3]);
});
