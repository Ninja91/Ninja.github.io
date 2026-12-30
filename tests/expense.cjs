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

const csv = (text) => ({ name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
const upload = async (p, file, action = "Use my data") => {
  await click(p, action);
  await p.getByLabel("Bank CSV").setInputFiles(file);
  await p.getByText(/accepted|already imported|No valid|header/i).first().waitFor();
};
const purchases = 'Date,Description,Amount,ID,Status,Category\n2026-03-13,"Élan, Inc",-18,a,posted,Travel\n2026-03-13,"Élan, Inc",-18,b,posted,Travel\n2026-03-14,Harbor,-70,c,pending,Travel\n2026-02-30,Invalid,-60,d,posted,Travel';
test("CSV preview holds uncertain matches, preserves cancel and prevents replay", async t => {
  const { page: p, requests } = await open(t);
  await upload(p, csv(purchases));
  assert.match(await body(p), /3 accepted.*1 rejected/);
  await click(p, "Cancel");
  assert.match(await body(p), /Juniper/);
  await upload(p, csv(purchases));
  await click(p, "Confirm import");
  assert.match(await body(p), /\$36\.00/);
  assert.match(await body(p), /Partial data/);
  await upload(p, csv(purchases), "Import CSV");
  assert.match(await body(p), /already imported/i);
  await click(p, "Cancel");
  const posted = csv("Date,Description,Amount,Status\n2026-03-16,Harbor,-89,posted");
  await upload(p, posted, "Import CSV");
  assert.ok(await button(p, "Confirm import").isDisabled());
  await p.getByLabel(/Resolve row/).selectOption({ label: "Replace pending" });
  await click(p, "Confirm import");
  assert.match(await body(p), /\$125\.00/);
  assert.doesNotMatch(await body(p), /Pending/);
  await click(p, "View transactions");
  assert.match(await body(p), /Élan, Inc/);
  assert.deepEqual(requests, []);
});
test("downloaded sample round trips on the production path", async t => {
  const { page: p, requests } = await open(t);
  await click(p, "Use my data");
  const download = p.waitForEvent("download");
  await p.getByText("Download sample CSV").click();
  await p.getByLabel("Bank CSV").setInputFiles(await (await download).path());
  await click(p, "Confirm import");
  await click(p, "View transactions");
  assert.match(await body(p), /Juniper/);
  assert.match(await body(p), /\$763\.73/);
  assert.deepEqual(requests, []);
});
test("calendar boundaries, refunds, subunits, missing classifications, changed IDs and statement gaps", async () => {
  const { previewImport, defaults, accept } = await import("../projects/expense-explorer/src/lib/import.ts");
  const { empty, evaluate, initial, mergeCoverage } = await ledger();
  const text = "Date;Description;Debit;Credit;Type;ID\n28/02/2026;A;1,005;;Purchase;a\n01/03/2026;B;1,005;;Purchase;b\n31/03/2026;C;;0,125;Refund;c\n31/03/2026;D;;1,000;;d\n31/03/2026;E;5;;Transfer;e\n31/03/2026;F;5;;Card payment;f";
  const settings = { ...defaults, separator: ";", decimal: ",", order: "DMY", currency: "KWD", from: "2026-02-01", to: "2026-03-31" };
  const data = accept(empty, previewImport(text, settings, empty, "file"), {});
  const result = evaluate(data, { ...initial, category: undefined }, [])[0];
  assert.equal(result.delta, -125);
  assert.equal(result.now.total, 880);
  assert.equal(result.now.groups.length, 3);
  assert.ok(result.now.complete);
  const again = previewImport(text.replace("B;1,005", "B;2,005"), settings, data, "next");
  assert.equal(again.conflicts.length, 1);
  assert.equal(again.duplicates, 5);
  const coverage = data.coverage[0];
  assert.equal(mergeCoverage([{...coverage,to:"2026-02-25"}, {...coverage,from:"2026-02-27"}]).length, 2);
  assert.throws(() => previewImport('Date,Amount,Description\n2026-03-01,-1,"broken', defaults, empty, "bad"));
});

const secret = "sample-only vault phrase";
async function unlock(p, pass = secret) {
  await click(p, "Unlock");
  await p.getByLabel("Passphrase", {exact:true}).fill(pass);
  await click(p, "Open ledger");
}
async function saved(p) {
  const file = csv("Date,Description,Amount\n2026-04-05,QuartzFiction,-123.45");
  await upload(p, file);
  await click(p, "Confirm import");
  await click(p, "Save on device");
  await p.getByLabel("Passphrase", {exact:true}).fill(secret);
  await click(p, "Encrypt and save");
  await button(p, "Lock").waitFor();
}
const stored = p => p.evaluate(() => new Promise((resolve,reject) => {
  const req = indexedDB.open("expense-journal");
  req.onerror = reject;
  req.onsuccess = () => {
    const db = req.result;
    const read = db.transaction("vault").objectStore("vault").getAll();
    read.onsuccess = () => { db.close(); resolve(JSON.stringify([read.result,localStorage,sessionStorage])); };
  };
}));
test("locked reload, wrong passphrase, failed writes and stale deletes preserve privacy", async t => {
  const { page:p, context } = await open(t);
  await p.evaluate(() => localStorage.setItem("unrelated","retain"));
  await saved(p);
  const snapshot = await stored(p);
  assert.doesNotMatch(snapshot, /QuartzFiction|sample-only/);
  await click(p,"Lock");
  await p.reload();
  assert.doesNotMatch(await body(p), /123\.45/);
  await unlock(p, "wrong secret");
  await p.getByRole("alert").waitFor();
  assert.equal(await stored(p),snapshot);
  await click(p,"Cancel");
  await unlock(p);
  await button(p,"Lock").waitFor();
  assert.match(await body(p), /123\.45/);
  await p.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException("full","QuotaExceededError"); };
  });
  await upload(p,csv("Date,Description,Amount\n2026-04-06,Branch,-2"),"Import CSV");
  await click(p,"Confirm import");
  await p.getByRole("alert").waitFor();
  assert.equal(await stored(p),snapshot);
  await click(p,"Cancel");
  assert.match(await body(p), /123\.45/);
  const other = await context.newPage();
  await other.addInitScript(() => { window.BroadcastChannel = undefined; });
  await other.goto(url);
  await unlock(other);
  await button(other,"Lock").waitFor();
  await upload(other,csv("Date,Description,Amount\n2026-04-06,Stale,-3"),"Import CSV");
  await click(p,"Erase");
  await click(p,"Erase permanently");
  await button(p,"Use my data").waitFor();
  await click(other,"Confirm import");
  await other.getByRole("alert").waitFor();
  await other.reload();
  await button(other,"Use my data").waitFor();
  assert.equal(await p.evaluate(() => localStorage.getItem("unrelated")), "retain");
  assert.doesNotMatch(await body(other),/123\.45|Unlock/);
});
