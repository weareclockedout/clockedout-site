/* Shared helpers: Jeddah time, debug parameters, safe storage, sound. */
(function () {
  "use strict";
  var C = window.CLOCKED_OUT;
  var S = C.settings;
  var TZ = S.TIMEZONE || "Asia/Riyadh";

  /* ---------- Debug parameters (localhost and Vercel previews only) ---------- */
  var host = location.hostname.toLowerCase();
  var isProduction = S.PRODUCTION_HOSTS.indexOf(host) !== -1;
  var debugAllowed = !isProduction && (
    host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "app.weareclockedout.com" ||
    /\.vercel\.app$/.test(host)
  );
  var params = new URLSearchParams(location.search);
  var debug = { allowed: debugAllowed, date: null, timer: null, reset: false };
  if (debugAllowed) {
    var d = params.get("date");
    if (d && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(d)) debug.date = d;
    var t = parseInt(params.get("timer"), 10);
    if (t > 0 && t <= 3600) debug.timer = t;
    debug.reset = params.get("reset") === "1";
  }

  /* ---------- Clock: real time, or a shifted clock when ?date= is set ---------- */
  var offsetMs = 0;
  function jeddahParts(ms) {
    // Asia/Riyadh is UTC+3 all year (no daylight saving), so this is exact.
    var j = new Date(ms + 3 * 3600 * 1000);
    return {
      y: j.getUTCFullYear(), m: j.getUTCMonth() + 1, d: j.getUTCDate(),
      h: j.getUTCHours(), min: j.getUTCMinutes(), s: j.getUTCSeconds()
    };
  }
  if (debug.date) {
    var target;
    if (debug.date.length === 10) {
      // Keep today's Jeddah time of day on the chosen date.
      var p = jeddahParts(Date.now());
      target = Date.parse(debug.date + "T" + pad(p.h) + ":" + pad(p.min) + ":" + pad(p.s) + "+03:00");
    } else {
      target = Date.parse(debug.date + "+03:00");
    }
    if (!isNaN(target)) offsetMs = target - Date.now();
    else debug.date = null;
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function now() { return Date.now() + offsetMs; }
  function midnight(ymd) { return Date.parse(ymd + "T00:00:00+03:00"); }
  function todayYMD(ms) {
    var p = jeddahParts(ms == null ? now() : ms);
    return p.y + "-" + pad(p.m) + "-" + pad(p.d);
  }
  var MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  // "2026-12-06" → "6 Dec"
  function fmtDayMonth(ymd) { var a = ymd.split("-"); return (+a[2]) + " " + MON[+a[1] - 1]; }
  // today → "6 Dec 2026"
  function fmtFull(ms) {
    var p = jeddahParts(ms == null ? now() : ms);
    return p.d + " " + MON[p.m - 1] + " " + p.y;
  }
  function fmtTime(ms, withSeconds) {
    var p = jeddahParts(ms == null ? now() : ms);
    return pad(p.h) + ":" + pad(p.min) + (withSeconds ? ":" + pad(p.s) : "");
  }
  function fmtDayMonthYear(ymd) { return fmtDayMonth(ymd); } // same short form: "6 Jan"
  var MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
  function fmtDater(ms) {
    var p = jeddahParts(ms == null ? now() : ms);
    return pad(p.d) + " " + MONTHS[p.m - 1] + " " + p.y;
  }

  /* ---------- Chapters ---------- */
  // A chapter with no date yet (date: null) shows "TBA", stays upcoming and goes last.
  function byDate(a, b) {
    if (!a.date || !b.date) return a.date ? -1 : (b.date ? 1 : 0);
    return a.date < b.date ? -1 : 1;
  }
  function chapterStates(ms) {
    var t = ms == null ? now() : ms;
    var list = C.chapters.slice().sort(byDate);
    return list.map(function (ch, i) {
      if (!ch.date) return Object.assign({}, ch, { state: "upcoming", label: "TBA", undated: true });
      var start = midnight(ch.date);
      var nx = list[i + 1];
      var next = nx && nx.date ? midnight(nx.date) : Infinity;
      var state = t < start ? "upcoming" : (t < next ? "live" : "past");
      return Object.assign({}, ch, { state: state, label: fmtDayMonth(ch.date) });
    });
  }
  function nextChapter(ms) {
    var t = ms == null ? now() : ms;
    var states = chapterStates(t);
    for (var i = 0; i < states.length; i++) if (states[i].date && midnight(states[i].date) > t) return states[i];
    return null;
  }

  /* ---------- Events (the days we meet) ---------- */
  function nextEvent(ms) {
    var t = ms == null ? now() : ms;
    var list = (C.events || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    for (var i = 0; i < list.length; i++) {
      // Still "next" all through its own day, so "See you on 6 Jan" holds on the 6th.
      if (midnight(list[i].date) + 864e5 > t) return Object.assign({}, list[i], { label: fmtDayMonthYear(list[i].date) });
    }
    return null;
  }

  /* ---------- Inner Circle sign-ups: open until REGISTRATION_CLOSES (00:00 Jeddah) ---------- */
  function registrationOpen(ms) {
    var close = S.REGISTRATION_CLOSES;
    return !close || (ms == null ? now() : ms) < midnight(close);
  }
  function innerCircleOpen(ms) {
    var close = S.INNER_CIRCLE_CLOSES;
    return !close || (ms == null ? now() : ms) < midnight(close);
  }
  // After Inner Circle closes, the form and its button speak to Members.
  if (!innerCircleOpen() && C.copy && C.copy.membersRound) {
    var IC0 = C.copy.innerCircle, MR = C.copy.membersRound;
    Object.keys(MR).forEach(function (k) { IC0[k] = MR[k]; });
    var jb = document.getElementById("joinBtn");
    if (jb) jb.setAttribute("aria-label", MR.joinButton);
    var sk = document.querySelector(".skip-link");
    if (sk) sk.textContent = "Skip to sign-up";
  }

  /* ---------- Storage (every call wrapped; storage can be blocked) ---------- */
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    remove: function (k) { try { window.localStorage.removeItem(k); } catch (e) {} },
    getJSON: function (k) { try { return JSON.parse(this.get(k)); } catch (e) { return null; } },
    setJSON: function (k, v) { try { return this.set(k, JSON.stringify(v)); } catch (e) { return false; } }
  };

  /* ---------- Motion preference ---------- */
  var rmQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function reducedMotion() { return !!(rmQuery && rmQuery.matches); }

  /* ---------- Sound (off by default; generated, no audio files) ---------- */
  var sound = (function () {
    var enabled = store.get("co.sound") === "on";
    var ctx = null, hum = null, humGain = null;
    function ensure() {
      if (ctx) return ctx;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { ctx = null; }
      return ctx;
    }
    function startHum() {
      if (!enabled || !ensure() || hum) return;
      try {
        var osc = ctx.createOscillator();
        var osc2 = ctx.createOscillator();
        var filter = ctx.createBiquadFilter();
        humGain = ctx.createGain();
        osc.type = "sawtooth"; osc.frequency.value = 120;
        osc2.type = "sine"; osc2.frequency.value = 240;
        filter.type = "lowpass"; filter.frequency.value = 420;
        humGain.gain.value = 0;
        osc.connect(filter); osc2.connect(filter); filter.connect(humGain); humGain.connect(ctx.destination);
        osc.start(); osc2.start();
        humGain.gain.linearRampToValueAtTime(0.018, ctx.currentTime + 1.2);
        hum = [osc, osc2];
      } catch (e) {}
    }
    function stopHum() {
      if (!hum) return;
      try {
        humGain.gain.cancelScheduledValues(ctx.currentTime);
        humGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        var h = hum; setTimeout(function () { h.forEach(function (o) { try { o.stop(); } catch (e) {} }); }, 400);
      } catch (e) {}
      hum = null;
    }
    function blip(freq, dur, vol, type) {
      if (!enabled || !ensure()) return;
      try {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type || "sine"; o.frequency.setValueAtTime(freq, ctx.currentTime);
        o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.45), ctx.currentTime + dur);
        g.gain.setValueAtTime(vol, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
        o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + dur + 0.05);
      } catch (e) {}
    }
    var api = {
      get enabled() { return enabled; },
      set: function (on) {
        enabled = !!on;
        store.set("co.sound", enabled ? "on" : "off");
        if (enabled) { ensure(); if (ctx && ctx.resume) ctx.resume(); startHum(); }
        else stopHum();
        document.dispatchEvent(new CustomEvent("co:sound", { detail: enabled }));
      },
      hum: startHum,
      stopHum: stopHum,
      thud: function () { blip(95, 0.28, 0.35, "sine"); blip(180, 0.08, 0.12, "triangle"); },
      tick: function () { blip(1800, 0.03, 0.03, "square"); },
      cut: function () { stopHum(); blip(70, 0.5, 0.25, "sawtooth"); }
    };
    return api;
  })();

  /* ---------- The spinning coin (a rendered 3D loop with a transparent background) ----------
     HEVC for Safari, VP9 WebM everywhere else; null if neither plays (callers keep the flat stamp). */
  function coinVideoSrc(v) {
    var ua = navigator.userAgent;
    var safari = /Safari\//.test(ua) && !/(Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|OPR|Android)\//.test(ua);
    if (safari && v.canPlayType('video/mp4; codecs="hvc1"')) return "assets/coin/coin-spin-hevc.mp4";
    if (v.canPlayType('video/webm; codecs="vp09.00.10.08"') || v.canPlayType('video/webm; codecs="vp9"')) return "assets/coin/coin-spin.webm";
    return null;
  }

  // Start a coin video; onShow runs once it is really playing. Reduce motion: a slow drift.
  function playCoin(v, onShow) {
    v.addEventListener("playing", function () { v.hidden = false; if (onShow) onShow(); }, { once: true });
    if (reducedMotion()) { v.defaultPlaybackRate = 0.15; v.playbackRate = 0.15; }
    var p = v.play();
    if (p && p.catch) p.catch(function () { /* autoplay refused: the fallback stays */ });
  }

  window.CO = {
    coinVideoSrc: coinVideoSrc, playCoin: playCoin,
    content: C, settings: S, debug: debug,
    now: now, midnight: midnight, todayYMD: todayYMD,
    fmtDayMonth: fmtDayMonth, fmtDayMonthYear: fmtDayMonthYear, fmtFull: fmtFull, fmtTime: fmtTime, fmtDater: fmtDater,
    chapterStates: chapterStates, byDate: byDate, nextChapter: nextChapter, nextEvent: nextEvent, registrationOpen: registrationOpen, innerCircleOpen: innerCircleOpen,
    store: store, reducedMotion: reducedMotion, sound: sound, pad: pad
  };
})();
