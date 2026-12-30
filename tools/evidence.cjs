// One evidence run for a review round, instead of a fresh pile of scratch
// scripts with last round's animation duration hardcoded into them.
//
//   npm install --no-save --package-lock=false playwright-core
//   node tools/evidence.cjs --out /tmp/round-N [--full] [--gif]
//
// The default run is the cheap one: it skips the test suite when the four
// input files haven't changed since the summary in --out was written,
// captures 20 stills, audits five widths, and takes one mobile load
// measurement. --full adds three reps, a desktop load, and transition
// frame timing; use it when JavaScript, images, or fonts changed. --gif
// records screencast frames, which nothing renders by default.
const { chromium } = require("playwright-core");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
const args = process.argv.slice(2);
const out = path.resolve(args[args.indexOf("--out") + 1] || "evidence");
const full = args.includes("--full");
const gif = args.includes("--gif");
fs.mkdirSync(out, { recursive: true });

const inputs = ["index.html", "assets/css/portfolio.css", "assets/js/rainier.js", "tests/homepage.cjs"];
const hashes = Object.fromEntries(inputs.map((f) => [
  f, createHash("sha256").update(fs.readFileSync(path.join(root, f))).digest("hex").slice(0, 16),
]));
const summaryPath = path.join(out, "summary.json");
const previous = fs.existsSync(summaryPath) ? JSON.parse(fs.readFileSync(summaryPath, "utf8")) : null;

function runSuite() {
  if (previous && JSON.stringify(previous.hashes) === JSON.stringify(hashes) && previous.suite) {
    console.log("suite: skipped, inputs unchanged (cached exit " + previous.suite.exit + ")");
    return { ...previous.suite, skipped: true };
  }
  const started = Date.now();
  const result = spawnSync(process.execPath, ["--test", "tests/homepage.cjs"], {
    cwd: root, encoding: "utf8", env: process.env,
  });
  fs.writeFileSync(path.join(out, "suite.txt"), result.stdout + result.stderr);
  const pass = Number(result.stdout.match(/pass (\d+)/)?.[1] || 0);
  const fail = Number(result.stdout.match(/fail (\d+)/)?.[1] || 0);
  console.log(`suite: ${pass} pass, ${fail} fail in ${Math.round((Date.now() - started) / 1000)}s`);
  return { exit: result.status, pass, fail, seconds: Math.round((Date.now() - started) / 100) / 10, skipped: false };
}

async function localPage(browser, options, onRequest) {
  const page = await browser.newPage(options);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.host !== "portfolio.test") return route.abort();
    const file = url.pathname.slice(1) || "index.html";
    if (onRequest) await onRequest(file);
    return route.fulfill({ path: path.join(root, file) });
  });
  return page;
}

async function capture(browser) {
  const stills = [];
  const shot = async (page, name, fullPage = true) => {
    await page.screenshot({ path: path.join(out, name + ".png"), fullPage, scale: "css" });
    stills.push(name + ".png");
  };
  for (const [width, height, views] of [
    [390, 844, ["day", "night", "projects", "piano"]],
    [1280, 900, ["day", "night", "projects", "piano"]],
    [320, 568, ["day", "night"]],
    [768, 1024, ["day", "night"]],
  ]) {
    const page = await localPage(browser, { viewport: { width, height }, reducedMotion: "reduce" });
    for (const view of views) {
      await page.goto("https://portfolio.test/#" + view);
      await page.waitForSelector(".sky-switch");
      await page.evaluate(() => document.fonts.ready);
      await shot(page, view + width);
    }
    await page.close();
  }
  // Transition phases seek the page's own timeline, so the duration lives
  // in rainier.js and nowhere else.
  let duration = null;
  for (const [label, start, target] of [["dusk", "#day", "#night"], ["dawn", "#night", "#day"]]) {
    for (const [width, height, phases] of [[390, 844, [0.18, 0.5, 0.8]], [1280, 900, [0.5]]]) {
      const page = await localPage(browser, { viewport: { width, height } });
      await page.goto("https://portfolio.test/" + start);
      await page.waitForSelector(".sky-switch");
      await page.evaluate(() => document.fonts.ready);
      await page.locator(`.modes a[href="${target}"]`).click();
      await page.waitForSelector("html.turning");
      await page.waitForFunction(() => document.querySelectorAll(".print canvas").length === 2);
      duration = await page.evaluate(async () => {
        window.tracks = document.getAnimations().filter((a) =>
          Number.isFinite(a.effect.getTiming().iterations) && Number.isFinite(a.effect.getTiming().duration));
        window.rates = window.tracks.map((a) => a.playbackRate);
        window.tracks.forEach((a) => a.pause());
        await Promise.all(window.tracks.map((a) => a.ready));
        return Math.max(...window.tracks.map((a) => a.effect.getTiming().duration));
      });
      for (const phase of phases) {
        await page.evaluate((t) => window.tracks.forEach((a, i) => {
          const d = a.effect.getTiming().duration;
          a.currentTime = window.rates[i] < 0 ? d * (1 - t) : d * t;
        }), phase);
        await page.waitForTimeout(60);
        await shot(page, `${label}${width}-${phase}`, false);
      }
      await page.close();
    }
  }
  return { stills, duration };
}

async function audit(browser) {
  const rows = {};
  for (const [width, dpr, mode] of [[320, 2, "day"], [390, 3, "night"], [640, 1, "day"], [768, 2, "night"], [1280, 1, "day"]]) {
    const prints = [];
    const page = await localPage(browser,
      { viewport: { width, height: 800 }, deviceScaleFactor: dpr, reducedMotion: "reduce" },
      (file) => { if (file.includes("rainier-")) prints.push(file); });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("https://portfolio.test/#" + mode);
    await page.waitForSelector(".sky-switch");
    await page.evaluate(() => document.fonts.ready);
    const metrics = await page.evaluate(() => {
      let overflow = 0, minTarget = 999;
      for (const hash of ["#work", "#projects", "#night"]) {
        document.querySelector('a[href="' + hash + '"]').click();
        for (const d of document.querySelectorAll("details")) d.open = true;
        overflow = Math.max(overflow, document.documentElement.scrollWidth - innerWidth);
        for (const el of document.querySelectorAll("a,button,summary")) {
          const r = el.getBoundingClientRect();
          if (r.height) minTarget = Math.min(minTarget, r.height);
        }
      }
      return { overflow, minTarget: Math.round(minTarget * 10) / 10 };
    });
    rows[`${width}@${dpr}-${mode}`] = { prints, errors, ...metrics };
    await page.close();
  }
  fs.writeFileSync(path.join(out, "audit.json"), JSON.stringify(rows, null, 2));
  return rows;
}

async function benchOne(browser, width, height, transition) {
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: "no-preference", hasTouch: width < 600,
  });
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const requests = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.host !== "portfolio.test") return route.abort();
    const file = url.pathname.slice(1) || "index.html";
    const src = fs.readFileSync(path.join(root, file));
    const bytes = /\.(html|css|js|svg)$/.test(file) ? zlib.gzipSync(src).length : src.length;
    requests.push([file, bytes]);
    await new Promise((r) => setTimeout(r, 80 + bytes / 200));
    return route.fulfill({ path: path.join(root, file) });
  });
  await page.addInitScript(() => {
    window.metrics = { lcp: 0, cls: 0, long: 0, tbt: 0 };
    for (const type of ["largest-contentful-paint", "layout-shift", "longtask"]) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (type === "largest-contentful-paint") window.metrics.lcp = e.startTime;
          if (type === "layout-shift" && !e.hadRecentInput) window.metrics.cls += e.value;
          if (type === "longtask") { window.metrics.long++; window.metrics.tbt += e.duration - 50; }
        }
      }).observe({ type, buffered: true });
    }
  });
  await page.goto("https://portfolio.test/");
  await page.waitForFunction(() => document.querySelector("figure button") && document.fonts.status === "loaded");
  const result = await page.evaluate(() => ({ ...window.metrics }));
  result.bytes = requests.reduce((n, [, v]) => n + v, 0);
  result.prints = requests.filter(([f]) => f.includes("rainier-")).length;
  if (transition) {
    result.transition = await page.evaluate(async () => {
      const frames = [];
      let last = performance.now();
      document.querySelector('.modes a[href="#night"]').click();
      while (document.documentElement.classList.contains("turning") || frames.length < 10) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        frames.push(now - last);
        last = now;
        if (frames.length > 600) break;
      }
      frames.sort((a, b) => a - b);
      return { frames: frames.length, slow: frames.filter((f) => f > 34).length,
        p95: Math.round(frames[Math.floor(frames.length * 0.95)] * 10) / 10 };
    });
  }
  await page.close();
  return result;
}

async function bench(browser) {
  const reps = full ? 3 : 1;
  const mobile = [];
  for (let i = 0; i < reps; i++) mobile.push(await benchOne(browser, 390, 844, full && i === 0));
  const rows = { mobile, desktop: full ? await benchOne(browser, 1280, 900, false) : null,
    note: "Local Chrome, 4x CPU throttle, synthetic per-request delay. Not network or field data." };
  fs.writeFileSync(path.join(out, "bench.json"), JSON.stringify(rows, null, 2));
  return rows;
}

async function recordGif(browser) {
  const page = await localPage(browser, { viewport: { width: 390, height: 844 } });
  await page.goto("https://portfolio.test/");
  await page.waitForSelector(".sky-switch");
  const session = await page.context().newCDPSession(page);
  const frames = [];
  session.on("Page.screencastFrame", (e) => {
    frames.push([e.data, e.metadata.timestamp]);
    session.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
  });
  await session.send("Page.startScreencast", { format: "png", everyNthFrame: 3, maxWidth: 390, maxHeight: 844 });
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html.night.dark:not(.turning)");
  await page.locator(".sky-switch").click();
  await page.waitForSelector("html:not(.night, .dark, .turning)");
  await session.send("Page.stopScreencast");
  const dir = path.join(out, "frames");
  fs.mkdirSync(dir, { recursive: true });
  frames.forEach(([data], i) =>
    fs.writeFileSync(path.join(dir, String(i).padStart(4, "0") + ".png"), Buffer.from(data, "base64")));
  fs.writeFileSync(path.join(dir, "times.json"), JSON.stringify(frames.map(([, t]) => t)));
  const made = spawnSync("python3", ["-c", `
import json, sys
from pathlib import Path
from PIL import Image
d = Path(sys.argv[1]); times = json.loads((d/"times.json").read_text())
imgs = [Image.open(p).convert("RGB") for p in sorted(d.glob("*.png"))]
durations = [max(20, int((b-a)*1000)) for a,b in zip(times, times[1:])] + [300]
imgs[0].save(d.parent/"sunset-sunrise390.gif", save_all=True, append_images=imgs[1:], duration=durations, loop=0)
`, dir], { encoding: "utf8" });
  return { frames: frames.length, gif: made.status === 0 ? "sunset-sunrise390.gif" : null,
    error: made.status === 0 ? null : "Pillow unavailable; frames and times.json kept" };
}

(async () => {
  const suite = runSuite();
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const { stills, duration } = await capture(browser);
    const summary = {
      hashes, suite, duration, stills,
      audit: await audit(browser),
      bench: await bench(browser),
      gif: gif ? await recordGif(browser) : null,
      firefox: "unavailable here; not downloaded",
      webkit: "controlled-time checks only, run separately when the transition changes",
      full,
    };
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
    console.log(`evidence: ${stills.length} stills, duration ${duration}ms, summary in ${out}`);
    process.exitCode = suite.exit ? 1 : 0;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
