(() => {
  if (!window.KeyframeEffect || !window.CSS?.registerProperty) return;
  const scene = document.querySelector(".intro figure");
  const modes = document.querySelector(".modes");
  const reduced = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  const water = scene.querySelector(".surface");
  const tracks = [];
  const duration = 2920;
  let waitingForPrint = false;
  let ripple;
  let overWater = false;

  scene.removeAttribute("aria-hidden");
  scene.setAttribute("aria-label", "A sailboat on the lake below Mount Rainier");
  const sky = document.createElement("button");
  sky.type = "button";
  sky.className = "sky-switch";
  sky.onclick = () => modes.querySelector(isNight ? '[href="#day"]' : '[href="#night"]').click();
  scene.append(sky);

  function sync() {
    ripple?.cancel();
    sky.setAttribute("aria-label", isNight ? "Show Work" : "Show Explorations");
    sky.setAttribute("aria-description", isNight ? "My work and projects in daylight." : "Ideas about personal AI at night.");
  }

  // Remove the paper once per print. The same sky then shows through the mountain and the page.
  async function preparePlate(night) {
    const image = loadPrint(night);
    await image.decode();
    const plate = scene.querySelector(night ? ".starlight" : ".daylight");
    const canvas = plate.nextElementSibling || document.createElement("canvas");
    if (canvas.dataset.source === image.currentSrc) return;
    const paper = night ? [21, 31, 41] : [251, 249, 245];
    canvas.width = Math.min(1152, Math.ceil(image.naturalWidth * devicePixelRatio));
    canvas.height = Math.round(canvas.width * 734 / 1152);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = frame.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const delta = Math.max(
        Math.abs(pixels[i] - paper[0]),
        Math.abs(pixels[i + 1] - paper[1]),
        Math.abs(pixels[i + 2] - paper[2]),
      );
      if (delta < 5) {
        pixels[i + 3] = 0;
        continue;
      }
      const alpha = Math.min(1, delta / (night ? 102 : 126));
      for (let k = 0; k < 3; k++) pixels[i + k] = paper[k] + (pixels[i + k] - paper[k]) / alpha;
      pixels[i + 3] = 255 * alpha;
    }
    ctx.putImageData(frame, 0, 0);
    canvas.dataset.source = image.currentSrc;
    plate.after(canvas);
  }

  function prepare(event) {
    if (event.currentTarget.getAttribute("aria-current") !== "true" && !saveData && !tracks.length) {
      loadPrint(!isNight);
    }
  }
  for (const target of [sky, ...document.querySelectorAll(".modes a, .tease")]) {
    target.addEventListener("pointerenter", prepare);
    target.addEventListener("focus", prepare);
  }

  function track(node, frames) {
    const first = frames[0], last = frames[frames.length - 1];
    const keyframes = [{ ...first, offset: 0 }, ...frames, { ...last, offset: 1 }];
    tracks.push(node.animate(keyframes, { duration, fill: "both" }));
  }

  const clamp = (n) => Math.max(0, Math.min(1, n));
  const smooth = (n) => clamp(n) ** 2 * (3 - 2 * clamp(n));
  const palette = [
    [0, 251, 249, 245], [.15, 251, 237, 212], [.27, 251, 207, 157], [.36, 239, 167, 121],
    [.43, 202, 132, 111], [.50, 156, 104, 101], [.58, 109, 80, 104], [.69, 65, 61, 90],
    [.83, 34, 45, 64], [1, 21, 31, 41],
  ];

  function shade(t) {
    const i = Math.max(1, palette.findIndex(([time]) => time >= clamp(t)));
    const a = palette[i - 1], b = palette[i];
    const f = (clamp(t) - a[0]) / (b[0] - a[0]);
    return "rgb(" + [1, 2, 3].map(k => Math.round(a[k] + f * (b[k] - a[k]))).join(",") + ")";
  }

  // Distance from the sun advances dusk on the far side of the paper first.
  const falloff = (r) => 1 - (1 - clamp(r)) ** 2.6;
  const spread = (t) => .415 * Math.sin(Math.PI * t) ** 2;
  const phase = (t, r) => t + spread(t) * (falloff(r) - .61);
  const drop = (t) => .188 * (smooth((t - .05) / .42) - smooth((t - .51) / .39));

  function buildScene() {
    const paper = document.body;
    const rect = scene.getBoundingClientRect();
    const x = rect.left + rect.width * .6814;
    const y = rect.top + scrollY + rect.height * .238;
    const bottom = rect.bottom + scrollY;
    const radius = Math.hypot(x, Math.max(y, bottom - y));
    const samples = Array.from({ length: 41 }, (_, i) => i / 40);

    paper.style.setProperty("--sun-x", x + "px");
    paper.style.setProperty("--sun-y", y + "px");
    paper.style.setProperty("--radius", radius + "px");
    paper.style.setProperty("--shore", (bottom - rect.height * .32) + "px");
    paper.style.setProperty("--foot", document.querySelector(".intro").getBoundingClientRect().bottom + scrollY + 16 + "px");
    paper.style.setProperty("--sheet", paper.clientWidth + "px " + Math.ceil(bottom) + "px");
    for (const word of document.querySelectorAll("h1 > span:first-child, .surname span")) {
      const box = word.getBoundingClientRect();
      word.style.setProperty("--offset", -box.left + "px " + (-box.top - scrollY) + "px");
    }

    track(paper, samples.map(t => {
      const color = (r) => shade(phase(t, r));
      const edge = color(1);
      const dawn = clamp((.5 - t) / (spread(t) || .001) + .61);
      return {
        offset: t, backgroundColor: edge, "--edge": edge,
        "--gold": color(0), "--peach": color(.12), "--rose": color(.25),
        "--dusk": color(.41), "--blue": color(.64),
        "--drop": rect.height * drop(t) + "px",
        "--shadow": 100 * (1 - (1 - dawn) ** (1 / 2.6)) + "%",
        "--night-opacity": smooth((t - .064 * Math.sin(Math.PI * t) ** 2 - .18) / .64),
      };
    }));

    function localTime(el) {
      const box = el.getBoundingClientRect();
      const dx = box.left + box.width / 2 - x;
      const dy = box.top + scrollY + box.height / 2 - y;
      return t => phase(t, Math.hypot(dx, dy - rect.height * drop(t)) / radius);
    }

    // Switch ink at the contrast crossover in each part of the page.
    function inks(el, time = localTime(el)) {
      const frame = (offset, ink, copy, quiet, signal, light) => ({
        offset, "--ink": ink, "--copy": copy, "--quiet": quiet, "--signal": signal, "--light": light,
      });
      let lo = 0, hi = 1;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (time(mid) < .5) lo = mid;
        else hi = mid;
      }
      const mono = (t, c) => frame(t, c, c, c, c, c);
      track(el, [
        frame(0, "#212626", "#3f4746", "#616764", "#b33e1a", "#e45126"),
        mono(hi * .83, "#17100e"), mono(hi, "#000"), mono(hi, "#fff"),
        mono(hi + (1 - hi) * .18, "#fff9ef"),
        frame(1, "#fff8eb", "#d7dfe5", "#acb9c4", "#ffdc9d", "#ffdc9d"),
      ]);
    }

    inks(paper, t => phase(t, 1));
    for (const block of document.querySelectorAll(".mast, .modes, .availability, .actions")) inks(block);
    // Both sides of the moving shadow match the resting title at their endpoints.
    track(document.querySelector("h1"), [
      { offset: 0, "--ink": "#212626", "--copy": "#fff" },
      { offset: .34, "--ink": "#000", "--copy": "#fff" },
      { offset: .74, "--ink": "#000", "--copy": "#fff" },
      { offset: 1, "--ink": "#000", "--copy": "#fff8eb" },
    ]);
    const surname = document.querySelector(".surname");
    const nameTime = localTime(surname);
    // Paint the angle with the ink. Chrome can flash the unskewed text when reversing a transform.
    track(surname, samples.map(t => ({
      offset: t, "--slant": -9 * smooth((nameTime(t) - .19) / .62) + "deg",
    })));

    const bio = document.querySelector(".biography");
    const bioTime = localTime(bio);
    inks(bio, bioTime);
    const switchAt = samples.find(t => bioTime(t) >= .526);
    const change = (a, b) => [{ offset: 0, visibility: a, easing: "step-end" }, { offset: switchAt, visibility: b }];
    track(bio.querySelector(".by-day"), change("visible", "hidden"));
    track(bio.querySelector(".by-night"), change("hidden", "visible"));
    track(bio, [
      { offset: switchAt - .07, opacity: 1, transform: "none", easing: "ease-in-out" },
      { offset: switchAt, opacity: 0, transform: "translateY(-3px)" },
      { offset: switchAt, opacity: 0, transform: "translateY(3px)", easing: "ease-in-out" },
      { offset: switchAt + .07, opacity: 1, transform: "none" },
    ]);

    track(scene.querySelector(".passage"), [
      { color: "#293639", offset: 0.48 },
      { color: "#849aaa", offset: 0.59 },
    ]);
    track(scene.querySelector(".afterglow"), [
      { opacity: 0, offset: 0.08 },
      { opacity: 1, offset: 0.44 },
      { opacity: 0, offset: 0.7 },
    ]);
    track(scene.querySelector(".solar"), [
      { transform: "translateY(0)", offset: 0, easing: "ease-in-out" },
      { transform: "translateY(32%)", offset: 0.61 },
    ]);
    track(scene.querySelector(".lunar"), [
      { transform: "translateY(32%)", offset: 0.26, easing: "ease-in-out" },
      { transform: "translateY(0)", offset: 0.84 },
    ]);
    track(scene.querySelector(".flock"), [
      { opacity: 1, offset: 0.12, easing: "ease-in-out" },
      { opacity: 0, offset: 0.43 },
    ]);
  }

  function clearScene() {
    waitingForPrint = false;
    for (const animation of tracks) animation.cancel();
    tracks.length = 0;
    root.classList.remove("turning");
    sync();
  }

  function stopMotion() {
    showStill(isNight);
    clearScene();
  }

  async function prepareFade(dark) {
    // Start the sun immediately. A slow image can hold the fade, never the text.
    const first = tracks[0];
    const holdFade = setTimeout(() => {
      if (tracks[0] !== first) return;
      waitingForPrint = true;
      if (isNight === dark) tracks.forEach((a) => a.pause());
    }, 400);
    const fallback = setTimeout(() => {
      if (tracks[0] === first) stopMotion();
    }, 3000);
    try {
      await Promise.all([preparePlate(false), preparePlate(true)]);
      if (tracks[0] !== first) return;
      if (isNight === dark) delete root.dataset.printError;
      waitingForPrint = false;
      if (first.playState === "paused") tracks.forEach((a) => a.play());
    } catch {
      if (tracks[0] === first) {
        stopMotion();
      }
    } finally {
      clearTimeout(holdFade);
      clearTimeout(fallback);
    }
  }

  // reverse(), not a negative playbackRate: Chrome renders the latter
  // at time zero when a running animation changes direction.
  function transition(dark) {
    if (reduced.matches || saveData || document.hidden || root.hasAttribute("data-print-error")) return stopMotion();
    if (!tracks.length) {
      if (dark === root.classList.contains("dark")) return sync();
      root.classList.add("turning");
      buildScene();
      for (const animation of tracks) animation.currentTime = dark ? 0 : duration;
      tracks[0].onfinish = stopMotion;
      prepareFade(dark);
    } else if (waitingForPrint) {
      return stopMotion();
    }
    sync();
    if (tracks[0].currentTime === (dark ? duration : 0)) return stopMotion();
    for (const animation of tracks) {
      if (animation.playbackRate !== (dark ? 1 : -1)) animation.reverse();
      animation.play();
    }
  }
  switchLight = transition;
  syncMotion = sync;

  // Recalculate the light source if the view changes size during sunset.
  new ResizeObserver(() => {
    if (!tracks.length) return;
    const { currentTime, playbackRate, playState } = tracks[0];
    if (waitingForPrint) return;
    for (const a of tracks) a.cancel();
    tracks.length = 0;
    buildScene();
    for (const a of tracks) {
      a.currentTime = currentTime;
      if (playbackRate < 0) a.reverse();
      if (playState === "paused") a.pause();
    }
    tracks[0].onfinish = stopMotion;
    prepareFade(isNight);
  }).observe(scene);

  function updateMotion() {
    if (tracks.length && (reduced.matches || document.hidden)) stopMotion();
    else sync();
  }
  document.addEventListener("visibilitychange", updateMotion);
  reduced.addEventListener("change", updateMotion);
  sync();

  // One ripple at the point of entry, never a trail following the cursor.
  function disturb(event) {
    if (saveData || reduced.matches || tracks.length || document.hidden) return;
    const rect = scene.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (event.target !== scene || x < .055 || x > .945 || y < .656 || y > .906) {
      overWater = false;
      return;
    }
    if (overWater && event.type === "pointermove") return;
    overWater = true;
    if (ripple?.playState === "running") return;
    water.style.setProperty("--x", x * 100 + "%");
    water.style.setProperty("--y", Math.max(67, Math.min(86, y * 100)) + "%");
    water.style.filter = isNight ? "brightness(1.72)" : "brightness(1.37)";
    ripple = water.animate([
      { opacity: 0, transform: "translateY(0)" },
      { opacity: .67, transform: "translateY(-.42%)", offset: .23 },
      { opacity: .37, transform: "translateY(.16%)", offset: .62 },
      { opacity: 0, transform: "translateY(0)" },
    ], { duration: 1420, easing: "ease-out" });
  }
  scene.addEventListener("pointerleave", () => { overWater = false; });
  scene.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") disturb(e);
  });
  scene.addEventListener("click", disturb);
})();
