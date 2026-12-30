// Node 24, Chrome and playwright-core. Intercept the actual checked-in page.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { chromium } = require("playwright-core");
const site = "https://site.test";
const url = site + "/projects/expense-explorer/index.html";
const button = (p, name) => p.getByRole("button", { name, exact: typeof name === "string" });
const click = (p, name) => button(p, name).click();
const ask = async (p, question) => {
  await p.getByLabel("Ask a question").fill(question);
  await click(p, "Ask");
};
const body = p => p.locator("body").innerText();
async function open(t, options = {}) {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext(options);
  context.setDefaultTimeout(3500);
  const requests = [], errors = [];
  context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  t.after(() => assert.deepEqual(errors, []));
  await context.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.origin === site) return route.fulfill({ path: join(__dirname, "..", u.pathname) });
    requests.push(u.origin);
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto(url);
  return { page, context, requests };
}

test("shipped Journal reconciles offline, including exclusions and Undo", async t => {
  const { page: p, context, requests } = await open(t);
  assert.match(await body(p), /Juniper/);
  await context.setOffline(true);
  await p.route("**/*", r => { requests.push(r.request().url()); return r.abort(); });
  assert.match(await body(p), /\$96\.00/);
  await click(p, "View transactions");
  for (const value of ["$226.00", "$310.00", "+$84.00", "Mar 14"]) assert.ok((await body(p)).includes(value));
  await click(p, "Exclude that dinner");
  assert.match(await body(p), /\$214\.00/);
  assert.match(await body(p), /−\$12\.00/);
  await click(p, "Undo");
  assert.match(await body(p), /\+\$84\.00/);
  await click(p, "Groceries");
  assert.match(await body(p), /\$78\.25/);
  await click(p, "Travel");
  assert.match(await body(p), /\$42\.50/);
  await click(p, "Subscriptions");
  assert.match(await body(p), /Streamline/);
  await ask(p, "Predict my taxes");
  assert.match(await body(p), /Built-in calculations/);
  assert.deepEqual(requests, []);
});

const ledger = () => import("../projects/expense-explorer/src/lib/ledger.ts");
test("row changes, missing coverage, currency and account boundaries", async () => {
  const { sample, initial, evaluate } = await ledger();
  const data = structuredClone(sample);
  data.rows.find(r => r.merchant === "Juniper").amount += 100;
  assert.equal(evaluate(data, initial, [])[0].delta, 8500);
  const row = data.rows.find(r => r.merchant === "Juniper");
  data.rows.push({ ...row, id: "j", currency: "JPY", account: "Travel", amount: 900 });
  const results = evaluate(data, initial, []);
  assert.deepEqual(results.map(r => r.now.total).sort((a,b)=>a-b), [900,31100]);
  assert.equal(results.find(r => r.currency === "JPY").prior.complete, false);
  assert.equal(results.find(r => r.currency === "JPY").delta, null);
  data.coverage = [];
  assert.equal(evaluate(data, initial, [])[0].now.complete, false);
});
