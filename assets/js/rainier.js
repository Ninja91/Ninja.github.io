(() => {
  // Keep instant navigation and the static print if native motion is unavailable.
  if (
    !window.IntersectionObserver ||
    !window.KeyframeEffect
  )
    return;
  const scene = document.querySelector(".intro figure");
  const modes = document.querySelector(".modes");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  scene.removeAttribute("aria-hidden");
  scene.setAttribute("aria-label", "Mount Rainier");

  function control(name) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = name;
    scene.append(button);
    return button;
  }

  const sky = control("sky-switch");
  sky.onclick = () => modes.querySelector(isNight ? '[href="#day"]' : '[href="#night"]').click();
  const passage = scene.querySelector(".passage");
  const flock = scene.querySelector(".flock");
  const motion = [];
  let paused = !!navigator.connection?.saveData;
  let inView = false;
  function loop(element, frames, seconds, delay = 0) {
    const animation = element.animate(frames, { duration: seconds * 1000, iterations: Infinity, delay });
    animation.pause();
    motion.push(animation);
  }

  // Move in the print's coordinate system. Wrap only beyond the paper edges.
  const movement = (x, y, width, height) =>
    "translate(" + (x / width) * 100 + "%, " + (y / height) * 100 + "%)";
  const sail = (x) => movement(x, 0, 90, 82);
  loop(
    passage,
    [
      { transform: sail(0) },
      { transform: sail(770), offset: 0.6091, easing: "step-end" },
      { transform: sail(-494), offset: 0.60911 },
      { transform: sail(0) },
    ],
    530,
  );
  loop(
    passage.querySelector(".hull"),
    [
      { transform: "translateY(0)", easing: "ease-in-out" },
      { transform: "translateY(.5px)", easing: "ease-in-out" },
      { transform: "translateY(0)" },
    ],
    11,
  );
  const fly = (x, y) => movement(x, y, 190, 96);
  loop(
    flock,
    [
      { transform: fly(0, 0) },
      { transform: fly(310, -72), offset: 0.226 },
      { transform: fly(1010, -88), offset: 0.734, easing: "step-end" },
      { transform: fly(-366, 12), offset: 0.73401 },
      { transform: fly(0, 0) },
    ],
    265,
  );
  [...flock.children].forEach((bird, i) => {
    const wing = bird.firstElementChild;
    // Short wingbeats separated by long glides. Bend the joints, keep the torso fixed.
    const rest = 'path("M-17 -8 L-6 -7 L0 0 L8 -9 L16 -9")';
    const stroke = 'path("M-17 2 L-6 -3 L0 0 L8 -4 L16 1")';
    // No path interpolation during the long glide between wingbeats.
    const beat = wing.animate(
      [
        { d: rest, transform: "translateY(0)" },
        { d: stroke, transform: "translateY(-1px)" },
        { d: rest, transform: "translateY(0)" },
      ],
      { duration: 830 + i * 110, delay: [5100, 2500, 7200, 800, 9200][i], easing: "ease-in-out" },
    );
    beat.pause();
    beat.onfinish = () => {
      if (beat.playState !== "finished") return;
      beat.effect.updateTiming({ delay: 14200 + i * 2000 });
      beat.play();
    };
    motion.push(beat);
  });

  const hold = control("motion-toggle");
  hold.onclick = () => {
    paused = !paused;
    updateMotion();
  };

  // The original stars are already inked. Individually veil just eight of them.
  scene.querySelectorAll(".stars circle").forEach((star, i) => {
    loop(
      star,
      [
        { opacity: 0.12, easing: "ease-in-out" },
        { opacity: 0.3, offset: 0.36, easing: "ease-in-out" },
        { opacity: 0, offset: 0.61, easing: "ease-in-out" },
        { opacity: 0.12 },
      ],
      [7.5, 10.9, 5.7, 8.4, 9.6, 6.5, 11.2, 8.9][i],
      -i * 1771,
    );
  });
  // The glint borrows the original brushstrokes from the lake.
  const water = scene.querySelector(".surface");

  let shine;
  function sync() {
    shine?.cancel();
    sky.setAttribute("aria-label", isNight ? "Switch to Day" : "Switch to Night");
    sky.setAttribute("aria-description", isNight ? "Show my work and projects." : "Read my questions about personal AI.");
    hold.setAttribute("aria-label", paused ? "Resume animation" : "Pause animation");
    hold.classList.toggle("paused", paused);
    sky.title = sky.getAttribute("aria-label");
    hold.title = hold.getAttribute("aria-label");
    hold.disabled = reduced.matches;
    const play = inView && !document.hidden && !reduced.matches && !paused;
    const dark = root.classList.contains("dark");
    for (const animation of motion) {
      if (reduced.matches) animation.currentTime = 0;
      const layer = animation.effect.target;
      const visible = tracks.length || (layer.closest(".stars") ? dark : !layer.closest(".flock") || !dark);
      if (play && visible) animation.play();
      else animation.pause();
    }
  }
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio > 0.1;
    updateMotion();
  }, { threshold: 0.1 }).observe(scene);

  // All layers share a timeline so a second click can reverse it in place.
  const duration = 2400;
  const tracks = [];
  let nextPrint;
  let waitingForPrint = false;

  // Start the other print on interaction, never on initial load or data saver.
  function prepare(event) {
    if (event.currentTarget.getAttribute("aria-current") === "true" || navigator.connection?.saveData) return;
    // During a stalled switch, the opposite view is already on the paper.
    if (isNight !== root.classList.contains("dark")) return;
    if (!tracks.length && !nextPrint) nextPrint = loadPrint(!isNight);
  }
  for (const target of [sky, ...document.querySelectorAll(".modes a, .tease")]) {
    target.addEventListener("pointerenter", prepare);
    target.addEventListener("focus", prepare);
  }

  function track(node, frames) {
    // Hold endpoints outside each layer’s active interval, including in reverse.
    const first = frames[0],
      last = frames[frames.length - 1];
    const keyframes = [{ ...first, offset: 0 }, ...frames, { ...last, offset: 1 }];
    const animation = node.animate(keyframes, { duration, fill: "both" });
    tracks.push(animation);
  }

  function buildScene() {
    const light = [
      { opacity: 0, offset: 0.19, easing: "cubic-bezier(.84,0,.16,1)" },
      { opacity: 1, offset: 0.81 },
    ];
    const reflection = [
      { opacity: 0, offset: 0.09, easing: "ease-in-out" },
      { opacity: 1, offset: 0.47 },
      { opacity: 1, offset: 0.6, easing: "ease-in-out" },
      { opacity: 0, offset: 0.98 },
    ];
    // Animate paper color directly so reverse playback paints the entire page.
    const ease = (t, x) => {
      t = Math.max(0, Math.min(1, t));
      let lo = 0, hi = 1;
      for (let i = 0; i < 20; i++) {
        const u = (lo + hi) / 2;
        const at = 3 * u * (1 - u) * (x * (1 - u) + (1 - x) * u) + u ** 3;
        if (at < t) lo = u;
        else hi = u;
      }
      return 3 * lo ** 2 - 2 * lo ** 3;
    };
    const paper = Array.from({ length: 201 }, (_, i) => {
      const t = i / 200;
      const light = ease((t - 0.19) / 0.62, 0.84);
      const rgb = [251, 249, 245].map((v, j) => Math.round(v * (1 - light) + [21, 31, 41][j] * light));
      return { offset: t, backgroundColor: "rgb(" + rgb.join(",") + ")" };
    });
    track(document.body, paper);
    track(scene, paper);
    // Darken secondary text and red ink as dusk falls. Only the contrast
    // crossover needs pure black or white, for less than a tenth of a second.
    const ink = [
      // Time, text, secondary text, accents.
      [0, "#212626", "#616764", "#b33e1a"],
      [0.22, "#212626", "#474e4c", "#902f13"],
      [0.34, "#181d1e", "#313535", "#702407"],
      [0.445, "#0c1010", "#202121", "#481603"],
      [0.475, "#000", "#101010", "#260902"],
      [0.495, "#000", "#000", "#000"],
      [0.5105, "#fff", "#fff", "#fff"],
      [0.52, "#fff", "#f3f2ef", "#fff1e4"],
      [0.535, "#fff8eb", "#d7dfe5", "#ffdc9d"],
      [0.59, "#fff8eb", "#acb9c4", "#ffdc9d"],
    ];
    // Blend only through twilight. Stepping across black to white keeps text legible.
    const colors = (column) => ink.map((row) => ({
      offset: row[0],
      color: row[column],
      easing: row[0] < 0.4 || row[0] === 0.495 ? "step-end" : "linear",
    }));
    track(document.body, colors(1));
    const secondary = colors(2);
    const accents = colors(3);
    document
      .querySelectorAll("time, .org, .navlink, footer, .plus")
      .forEach((node) => track(node, secondary));
    document
      .querySelectorAll(".actions a:first-child, article a, .number, .label")
      .forEach((node) => track(node, accents));
    track(document.querySelector(".mark circle"), [
      { fill: "#e45126", offset: 0.46 },
      { fill: "#ffdc9d", offset: 0.68 },
    ]);
    track(passage, [
      { color: "#293639", offset: 0.51 },
      { color: "#849aaa", offset: 0.64 },
    ]);
    scene.querySelectorAll(".starlight,.stars,.lamps").forEach((el) => track(el, light));
    track(scene.querySelector(".lake-shift"), reflection);
    scene.querySelectorAll(".reflection").forEach((el) => track(el, reflection));
    track(scene.querySelector(".afterglow"), [
      { opacity: 0, offset: 0.08 },
      { opacity: 0.92, offset: 0.44 },
      { opacity: 0, offset: 0.7 },
    ]);
    track(scene.querySelector(".solar"), [
      { transform: "translateY(0)", offset: 0, easing: "ease-in-out" },
      { transform: "translateY(32%)", offset: 0.56 },
    ]);
    track(scene.querySelector(".lunar"), [
      { transform: "translateY(32%)", offset: 0.24, easing: "ease-in-out" },
      { transform: "translateY(0)", offset: 0.86 },
    ]);
    track(flock, [
      { opacity: 1, offset: 0.12, easing: "ease-in-out" },
      { opacity: 0, offset: 0.43 },
    ]);
    scene.querySelectorAll(".lamps circle").forEach((lamp, i) => {
      const offset = 0.5 + [2, 5, 0, 4, 1, 3][i] * 0.05;
      track(lamp, [
        { opacity: 1, offset },
        { opacity: 0, offset: offset + 0.145 },
      ]);
    });
  }

  function clearScene() {
    waitingForPrint = false;
    nextPrint = null;
    for (const animation of tracks) animation.cancel();
    tracks.length = 0;
    root.classList.remove("turning");
    sync();
  }

  function settle() {
    displayLight(isNight);
    clearScene();
  }

  function stopMotion() {
    showStill(isNight, nextPrint);
    clearScene();
  }

  async function prepareFade(image, dark) {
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
      await image.decode();
      if (tracks[0] !== first) return;
      if (isNight === dark) delete root.dataset.printError;
      waitingForPrint = false;
      if (first.playState === "paused") tracks.forEach((a) => a.play());
    } catch {
      if (tracks[0] === first) {
        displayLight(isNight);
        clearScene();
      }
    } finally {
      clearTimeout(holdFade);
      clearTimeout(fallback);
    }
  }

  function transition(dark) {
    if (reduced.matches || paused || document.hidden) return stopMotion();
    if (!tracks.length) {
      if (dark === root.classList.contains("dark")) return sync();
      nextPrint ||= loadPrint(dark);
      root.classList.add("turning");
      buildScene();
      for (const animation of tracks) animation.currentTime = dark ? 0 : duration;
      tracks[0].onfinish = settle;
      prepareFade(nextPrint, dark);
    }
    sync();
    if (tracks[0].currentTime === (dark ? duration : 0)) return settle();
    for (const animation of tracks) {
      animation.playbackRate = dark ? 1 : -1;
      if (waitingForPrint && dark !== root.classList.contains("dark")) animation.pause();
      else animation.play();
    }
  }
  switchLight = transition;
  syncMotion = sync;

  function updateMotion() {
    if (tracks.length && (reduced.matches || paused || document.hidden)) stopMotion();
    else sync();
  }
  document.addEventListener("visibilitychange", updateMotion);
  reduced.addEventListener("change", updateMotion);
  sync();

  function shimmer(event) {
    if (!inView || paused || reduced.matches || tracks.length || event.target !== scene) return;
    const bounds = scene.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    if (x < 0.045 || x > 0.955 || y < 0.65 || y > 0.91) return;
    water.style.setProperty("--spot", `${x * 100}% ${Math.max(67, Math.min(y * 100, 85))}%`);
    // A long sweep starts the next glint from the current water, without a flash.
    if (shine?.playState === "running" && shine.currentTime < 600) return;
    const current = getComputedStyle(water);
    const start = { opacity: current.opacity, transform: current.transform, easing: "ease-in-out" };
    shine?.cancel();
    water.style.filter = root.classList.contains("dark")
      ? "brightness(1.8) saturate(1.16)"
      : "brightness(1.29) saturate(1.3)";
    shine = water.animate(
      [
        start,
        { opacity: 0.86, transform: "translate(.61%,.16%)", offset: 0.16, easing: "ease-in-out" },
        { opacity: 0.74, transform: "translate(-.42%,-.125%)", offset: 0.48, easing: "ease-in-out" },
        { opacity: 0.38, transform: "translate(.18%,.07%)", offset: 0.76, easing: "ease-out" },
        { opacity: 0, transform: "translate(0,0)" },
      ],
      { duration: 1400 },
    );
  }
  scene.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") shimmer(e);
  });
  scene.addEventListener("click", shimmer);
})();
