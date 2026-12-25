(() => {
  const scene = document.querySelector(".intro figure");
  const modes = document.querySelector(".modes");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  scene.removeAttribute("aria-hidden");
  scene.setAttribute("aria-label", "Mount Rainier");

  function control(position) {
    const button = document.createElement("button");
    button.type = "button";
    button.style.cssText =
      "position:absolute;appearance:none;background:none;color:inherit;border:0;padding:0;cursor:pointer;outline-offset:3px;" +
      position;
    scene.append(button);
    return button;
  }

  const sky = control(
    "left:68.1%;top:23.8%;width:max(14%,44px);aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%",
  );
  sky.onclick = () => modes.querySelector(isNight ? '[href="#day"]' : '[href="#night"]').click();
  const passage = scene.querySelector(".passage");
  const flock = scene.querySelector(".flock");
  const motion = [];
  let paused = false;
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
    1060,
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
    530,
  );
  [...flock.children].forEach((bird, i) => {
    const wing = bird.firstElementChild;
    // Short wingbeats separated by long glides. Bend the joints, keep the torso fixed.
    const rest = 'path("M-17 -8 L-6 -7 L0 0 L8 -9 L16 -9")';
    const stroke = 'path("M-17 2 L-6 -3 L0 0 L8 -4 L16 1")';
    loop(
      wing,
      [
        { d: rest, transform: "translateY(0)" },
        { d: stroke, offset: 0.026, transform: "translateY(-1px)" },
        { d: rest, offset: 0.055, transform: "translateY(-2px)" },
        { d: rest, offset: 0.46, transform: "translateY(-3px)" },
        { d: rest, transform: "translateY(0)" },
      ],
      15 + i * 2.1,
      [5100, 2500, 7200, 800, 9200][i],
    );
  });

  // The stationary button keeps keyboard focus in view while the sail moves.
  const hold = control("inset:0;pointer-events:none;outline-offset:-6px;z-index:2");
  hold.append(passage);
  hold.onclick = () => {
    paused = !paused;
    sync();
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
  const water = document.createElement("span");
  water.className = "surface";
  water.setAttribute("aria-hidden", "true");
  scene.append(water);

  let shine;
  function sync() {
    shine?.cancel();
    sky.setAttribute("aria-label", isNight ? "Switch to Day" : "Switch to Night");
    hold.setAttribute("aria-label", paused ? "Resume animation" : "Pause animation");
    hold.disabled = reduced.matches;
    passage.style.pointerEvents = reduced.matches ? "none" : "auto";
    const play = inView && !document.hidden && !reduced.matches && !paused;
    const dark = root.classList.contains("night");
    for (const animation of motion) {
      if (reduced.matches) animation.currentTime = 0;
      const layer = animation.effect.target;
      const visible = layer.closest(".stars") ? dark : !layer.closest(".flock") || !dark;
      if (play && visible) animation.play();
      else animation.pause();
    }
  }
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    sync();
  }).observe(scene);
  // One clock runs forward or backward, even if the visitor switches mid-sunset.
  const lamps = document.querySelectorAll(".lamps circle");
  let phase = +isNight;
  let frame = 0,
    last = 0;
  const smooth = (a, b, t) => {
    const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
  const percent = (v) => (100 * v).toFixed(3) + "%";
  function illuminate(t) {
    const style = root.style;
    const dark = t >= 0.5;
    const cross = smooth(0.14, 0.86, t);
    const light = smooth(0.08, 0.37, t) * (1 - smooth(0.37, 0.7, t));
    const blush = smooth(0.32, 0.55, t);
    style.setProperty("--mix", percent(cross));
    style.setProperty("--shade", cross);
    style.setProperty(
      "--dusk",
      "rgb(" + (244 - 78 * blush) + " " + (152 - 65 * blush) + " " + (92 + 47 * blush) + ")",
    );
    style.setProperty("--heat", percent(light * 0.26));
    style.setProperty("--glow", light * 0.86);
    style.setProperty("--sun", percent(0.32 * smooth(0, 0.56, t)));
    style.setProperty("--moon", percent(0.32 * (1 - smooth(0.4, 1, t))));
    style.setProperty("--gold", percent(smooth(0.49, 0.68, t)));
    style.setProperty("--flock", 1 - smooth(0.12, 0.43, t));
    style.setProperty("--glint", smooth(0.09, 0.47, t) * (1 - smooth(0.6, 0.98, t)));
    style.setProperty("--copy-fade", smooth(0, 0.095, Math.abs(t - 0.5)));
    lamps.forEach((lamp, i) => {
      const delay = 0.5 + [2, 5, 0, 4, 1, 3][i] * 0.05;
      lamp.style.opacity = 1 - smooth(delay, delay + 0.145, t);
    });
    if (dark !== root.classList.contains("night")) {
      displayMode(dark);
      sync();
      if (pendingFocus) focusSection(pendingFocus);
      pendingFocus = null;
    }
  }
  function tick(now) {
    const end = +isNight;
    const step = Math.max(0, now - last) / 2400;
    last = now;
    phase = end ? Math.min(1, phase + step) : Math.max(0, phase - step);
    illuminate(phase);
    frame = phase === end ? 0 : requestAnimationFrame(tick);
    if (!frame) root.classList.remove("turning");
  }
  function transition(dark) {
    sync();
    if (frame) cancelAnimationFrame(frame);
    if (reduced.matches || document.hidden || phase === +dark) {
      frame = 0;
      phase = +dark;
      illuminate(phase);
      root.classList.remove("turning");
      return;
    }
    root.classList.add("turning");
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  switchLight = transition;

  function updateMotion() {
    if (frame && (reduced.matches || document.hidden)) transition(isNight);
    else sync();
  }
  document.addEventListener("visibilitychange", updateMotion);
  reduced.addEventListener("change", updateMotion);
  sync();

  function shimmer(event) {
    if (!inView || paused || reduced.matches || frame || event.target !== scene) return;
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
    water.style.filter = isNight ? "brightness(1.8) saturate(1.16)" : "brightness(1.29) saturate(1.3)";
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
