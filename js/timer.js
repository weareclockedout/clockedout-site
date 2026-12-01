/* The hourglass: a hard stop. When the sand runs out the whole site goes
   dark, scrolling stops and the Clocked Out coin turns in the middle.
   No pause, no extension, no way back in (until a reload, or midnight in
   "per-day" mode). */
(function () {
  "use strict";
  var CO = window.CO;
  var S = CO.settings;
  var DURATION = (CO.debug.timer || S.TIMER_SECONDS || 600) * 1000;
  var PER_DAY = S.LOCKOUT_MODE === "per-day";
  var LOCK_KEY = "co.clockedOutOn";

  var $ = function (id) { return document.getElementById(id); };
  var hg = $("hourglass"), digits = $("hgDigits"), veil = $("lightsVeil");
  var sandTop = $("sandTop"), sandBottom = $("sandBottom"), stream = $("sandStream");
  var lockoutEl = $("lockout");

  if (CO.debug.reset) CO.store.remove(LOCK_KEY);

  // performance.now() counts from the moment the page started loading.
  function elapsed() { return window.performance && performance.now ? performance.now() : Date.now() - startFallback; }
  var startFallback = Date.now();

  var locked = false, interval = null, coinPrep = null, flickering = false;

  function fmt(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return CO.pad(Math.floor(s / 60)) + ":" + CO.pad(s % 60);
  }

  function draw(remaining) {
    var f = 1 - Math.max(0, Math.min(1, remaining / DURATION)); // 0 → 1 as sand falls
    if (sandTop) { sandTop.setAttribute("y", String(12 + 20 * f)); sandTop.setAttribute("height", String(20 * (1 - f))); }
    if (sandBottom) { sandBottom.setAttribute("y", String(56 - 22 * f)); sandBottom.setAttribute("height", String(22 * f)); }
    if (stream) stream.style.opacity = remaining > 0 ? "1" : "0";
    if (digits) digits.textContent = fmt(remaining);
  }

  function prepareCoin() {
    if (!coinPrep) {
      coinPrep = import("./coin.js").then(function (m) { return m.prepare().then(function () { return m; }); })
        .catch(function (e) { if (window.console) console.warn("3D coin unavailable:", e); return null; });
    }
    return coinPrep;
  }

  function loop() {
    var remaining = DURATION - elapsed();
    draw(remaining);
    // Load Three.js quietly in the last minute (or right away on a short test timer).
    if (remaining <= 60000) prepareCoin();
    if (remaining <= 10000 && remaining > 0 && !flickering) {
      flickering = true;
      veil.classList.add("flicker");
      hg.classList.add("is-ending");
    }
    if (remaining <= 0) lock();
  }

  /* ---------- the hard stop ---------- */
  var SCROLL_KEYS = { " ": 1, Spacebar: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, PageUp: 1, PageDown: 1, Home: 1, End: 1, Tab: 1 };
  function blockEvent(e) {
    // Reload and other browser shortcuts still work; scrolling and tabbing don't.
    if (e.type === "keydown" && !SCROLL_KEYS[e.key]) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function lock() {
    if (locked) return;
    locked = true;
    if (interval) clearInterval(interval);
    draw(0);

    if (PER_DAY) CO.store.set(LOCK_KEY, CO.todayYMD());

    // Close anything open, freeze everything else.
    var dlg = document.getElementById("memoDialog");
    if (dlg && dlg.open && dlg.close) try { dlg.close(); } catch (e) {}
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    ["main", "hud"].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.setAttribute("inert", "");
      el.setAttribute("aria-hidden", "true");
    });
    var skip = document.querySelector(".skip-link");
    if (skip) skip.setAttribute("hidden", "");
    document.documentElement.classList.add("is-locked");
    ["wheel", "touchmove", "keydown"].forEach(function (t) {
      window.addEventListener(t, blockEvent, { passive: false, capture: true });
    });
    try { if (window.ScrollTrigger) window.ScrollTrigger.getAll().forEach(function (st) { st.disable(false); }); } catch (e) {}

    veil.classList.remove("flicker");
    veil.style.opacity = "0";
    CO.sound.cut();

    $("lockoutTime").textContent = CO.fmtFull() + " · " + CO.fmtTime() + " JED";
    lockoutEl.hidden = false;
    lockoutEl.classList.add("is-fading");
    setTimeout(function () { lockoutEl.classList.add("show-coin"); }, 700);
    setTimeout(function () { var t = $("lockoutTitle"); if (t) t.focus({ preventScroll: true }); }, 900);

    mountCoin();
  }

  function mountCoin() {
    var wrap = $("coinWrap"), cssCoin = $("cssCoin");
    var reduced = CO.reducedMotion();
    if (!hasWebGL()) return; // the CSS coin is already showing
    prepareCoin().then(function (m) {
      if (!m) return;
      var ok = false;
      try { ok = m.mount(wrap, { reduced: reduced }); } catch (e) { ok = false; }
      if (ok) cssCoin.hidden = true;
    });
  }

  function hasWebGL() {
    try {
      var c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch (e) { return false; }
  }

  /* ---------- start ---------- */
  if (PER_DAY && CO.store.get(LOCK_KEY) === CO.todayYMD()) {
    lock();
  } else {
    if (PER_DAY) CO.store.remove(LOCK_KEY);
    loop();
    interval = setInterval(loop, 250);
    // If the browser is idle well before the end, warm up the coin then.
    if ("requestIdleCallback" in window) {
      setTimeout(function () { requestIdleCallback(function () { prepareCoin(); }, { timeout: 10000 }); }, Math.max(0, DURATION - 90000));
    }
  }

  window.CO.clockOut = { lock: lock, isLocked: function () { return locked; } };
})();
