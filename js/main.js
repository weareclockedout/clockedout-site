/* Scenes, scroll timeline, sticky notes, to-do list, souvenirs, ending. */
(function () {
  "use strict";
  var CO = window.CO;
  var C = CO.content;
  var copy = C.copy;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function get(path) {
    return path.split(".").reduce(function (o, k) { return o == null ? o : o[k]; }, copy);
  }

  /* ---------- 1. Copy from content.js into every [data-copy] element ---------- */
  $$("[data-copy]").forEach(function (el) {
    var v = get(el.getAttribute("data-copy"));
    if (typeof v === "string") el.textContent = v;
  });
  var ig = $("#instagramLink");
  if (ig) {
    ig.href = C.settings.INSTAGRAM_URL || "#";
    if (/^https?:/.test(ig.href) && C.settings.INSTAGRAM_URL !== "#") ig.target = "_blank";
  }

  /* ---------- Join button: straight to the form, no scrolling through the scenes ---------- */
  var joinBtn = $("#joinBtn");
  if (joinBtn) {
    if (!CO.registrationOpen()) joinBtn.hidden = true;
    joinBtn.addEventListener("click", function (e) {
      var target = document.getElementById("inner-circle");
      if (!target) return;
      e.preventDefault();
      var y = target.getBoundingClientRect().top + window.pageYOffset;
      try { window.scrollTo({ top: y, behavior: "instant" }); } catch (er) { window.scrollTo(0, y); }
      target.focus({ preventScroll: true });
    });
  }

  /* ---------- Debug badge (preview links only) ---------- */
  if (CO.debug.allowed && (CO.debug.date || CO.debug.timer)) {
    var badge = $("#debugBadge");
    var bits = ["PREVIEW"];
    if (CO.debug.date) bits.push("date " + CO.debug.date);
    if (CO.debug.timer) bits.push("timer " + CO.debug.timer + "s");
    badge.textContent = bits.join(" · ");
    badge.hidden = false;
  }

  /* ---------- 2. Live Jeddah clock + wall clock ---------- */
  var jedClock = $("#jedClock");
  var hourHand = document.getElementById("clockHour");
  var minHand = document.getElementById("clockMin");
  function tickClock() {
    var t = CO.now();
    if (jedClock) {
      jedClock.textContent = CO.fmtTime(t, true);
      jedClock.setAttribute("datetime", new Date(t).toISOString());
    }
    var hm = CO.fmtTime(t).split(":");
    var h = +hm[0] % 12, m = +hm[1];
    if (hourHand) hourHand.setAttribute("transform", "rotate(" + (h * 30 + m * 0.5) + ")");
    if (minHand) minHand.setAttribute("transform", "rotate(" + (m * 6) + ")");
  }
  tickClock();
  setInterval(tickClock, 1000);

  /* ---------- 3. Sticky notes (date-driven) ---------- */
  var states = CO.chapterStates();
  var TICK_SVG = '<svg class="tick" viewBox="0 0 60 50" aria-hidden="true"><path d="M6 26 L22 42 L54 6"/></svg>';
  // What a chapter opens: the digital ID guide, its text from the server, or nothing.
  function opener(ch) {
    if (ch.opens === "digitalId") return { attr: 'data-open-guide aria-haspopup="dialog"', label: copy.digitalId.noteButton };
    if (ch.hasContent) return { attr: 'data-open-chapter="' + ch.number + '"', label: copy.todo.memoButton };
    return null;
  }
  var ROT = ["-3deg", "2deg", "-1.5deg", "3deg"];
  var notes = $("#notes");
  notes.innerHTML = states.map(function (ch, i) {
    var cls = "note note--" + ch.state + (ch.opens ? " note--guide" : "");
    var op = opener(ch);
    var inner;
    if (ch.state === "upcoming") {
      inner =
        '<span class="note-date" aria-hidden="true">' + esc(ch.label) + '</span>' +
        '<span class="note-ch">Chapter ' + ch.number + '</span>' +
        '<span class="note-teaser">' + esc(ch.teaser) + '</span>' +
        '<span class="sr-only">' + (ch.undated ? "Date to be announced" : "Announced on " + esc(ch.label)) + '</span>';
    } else {
      var namedYet = ch.title && ch.title !== "Chapter " + ch.number;
      var body =
        (namedYet ? '<span class="note-ch">Chapter ' + ch.number + '</span>' : "") +
        '<span class="note-title">' + esc(ch.title) + '</span>' +
        (ch.opens ? "" : '<span class="note-date">' + esc(ch.label) + '</span>');
      if (op) {
        inner = '<button class="note-link" type="button" ' + op.attr + '>' + body +
          '<span class="go">' + esc(op.label) + '</span></button>';
      } else {
        inner = '<div class="note-link">' + body + '</div>';
      }
      if (ch.state === "past") inner += TICK_SVG + '<span class="sr-only">Done</span>';
    }
    return '<li class="' + cls + '" style="--r:' + ROT[i % 4] + '">' + inner + '</li>';
  }).join("");

  /* ---------- 4. To-do list (same data, ticks on the same dates) ---------- */
  var todoList = $("#todoList");
  var eventItems = (C.events || []).filter(function (ev) { return ev.onTodo !== false; }).map(function (ev) {
    return { todo: ev.todo || ev.name, date: ev.date, label: CO.fmtDayMonthYear(ev.date), tba: ev.tba,
      state: CO.midnight(ev.date) <= CO.now() ? "past" : "upcoming" };
  });
  var todoItems = states.concat(eventItems).sort(CO.byDate);
  todoList.innerHTML = todoItems.map(function (ch) {
    var done = ch.state !== "upcoming" && !ch.tba;
    var text = esc(ch.todo), sub = "", op = opener(ch);
    if (done && op) {
      text = '<button class="todo-open" type="button" ' + op.attr + '>' + text + '</button>';
      sub = '<span class="todo-sub" aria-hidden="true">' + esc(op.label) + ' →</span>';
    }
    return '<li class="todo-item' + (done ? " is-done" : "") + '">' +
      '<span class="box" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M6 22 L16 32 L36 4"/></svg></span>' +
      '<span><span class="todo-text">' + text + '</span> <span class="todo-date">· ' + esc(ch.label) + (ch.tba && !ch.undated ? " · TBA" : "") + '</span>' +
      (done ? '<span class="sr-only"> (done)</span>' : "") + sub + '</span></li>';
  }).join("");

  /* ---------- 5. House Rules memo, pinned from its date ---------- */
  var memoSpot = $("#memoSpot");
  var memoCh = states.filter(function (c) { return opener(c) && c.state !== "upcoming"; });
  if (memoCh.length) {
    var mc = memoCh[memoCh.length - 1], mo = opener(mc);
    memoSpot.innerHTML = '<button class="memo' + (mc.opens ? " memo--guide" : "") + '" type="button" ' + mo.attr + '>' +
      '<span class="memo-pin" aria-hidden="true"></span>' +
      '<span class="memo-kicker">MEMO · CHAPTER ' + mc.number + '</span>' +
      '<span class="memo-head">' + esc(mc.title) + '</span>' +
      '<span class="memo-cta">' + esc(mo.label) + '</span></button>';
  }

  var memoDialog = $("#memoDialog");
  var chapterCache = {};
  function openChapter(n, opener) {
    var title = $("#memoTitle"), list = $("#memoList");
    function show() {
      if (typeof memoDialog.showModal === "function") {
        if (!memoDialog.open) memoDialog.showModal();
      } else {
        memoDialog.setAttribute("open", "");
      }
    }
    function render(ch) {
      title.textContent = ch.heading || ch.title;
      list.innerHTML = (ch.items || []).map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("");
    }
    if (chapterCache[n]) { render(chapterCache[n]); show(); return; }
    title.textContent = copy.todo.memoLoading;
    list.innerHTML = "";
    show();
    var url = "/api/chapter?n=" + encodeURIComponent(n) + (CO.debug.date ? "&date=" + encodeURIComponent(CO.debug.date) : "");
    fetch(url, { headers: { Accept: "application/json" } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { chapterCache[n] = d.chapter; render(d.chapter); })
      .catch(function () { title.textContent = copy.todo.memoError; list.innerHTML = ""; });
    memoDialog.addEventListener("close", function onClose() {
      memoDialog.removeEventListener("close", onClose);
      if (opener && opener.focus) opener.focus();
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-open-chapter]");
    if (b) { e.preventDefault(); openChapter(b.getAttribute("data-open-chapter"), b); }
  });
  memoDialog.addEventListener("click", function (e) { if (e.target === memoDialog) memoDialog.close(); });

  /* ---------- 5b. How to use your digital ID: the guide Chapter 1 opens ---------- */
  var guide = copy.digitalId, guideDialog = $("#guideDialog");
  $("#guideSteps").innerHTML = guide.steps.map(function (s) {
    return "<li><strong>" + esc(s.title) + "</strong> " + esc(s.text) + "</li>";
  }).join("");
  $("#guideQuestions").innerHTML = guide.questions.map(function (x) {
    return "<dt>" + esc(x.q) + "</dt><dd>" + esc(x.a) + "</dd>";
  }).join("");
  function openGuide() {
    if (guideDialog.open || document.documentElement.classList.contains("is-locked")) return;
    if (typeof guideDialog.showModal === "function") guideDialog.showModal();
    else guideDialog.setAttribute("open", "");
    guideDialog.scrollTop = 0;
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest('[data-open-guide]')) openGuide();
  });
  guideDialog.addEventListener("click", function (e) { if (e.target === guideDialog) guideDialog.close(); });
  // A link the team can send: weareclockedout.com/#digital-id
  function guideFromLink() { if (location.hash === "#digital-id") openGuide(); }
  window.addEventListener("hashchange", guideFromLink);
  guideFromLink();

  /* ---------- 6. Souvenirs (data-driven, 12 named slots) ---------- */
  var slotsEl = $("#souvenirSlots");
  var slotNames = C.souvenirSlots.slice();
  slotsEl.innerHTML = slotNames.map(function (s) { return '<div class="slot" data-slot="' + s + '"></div>'; }).join("");
  var taken = {};
  var visible = (C.souvenirs || [])
    .filter(function (s) { return s && s.image && (!s.date || CO.midnight(s.date) <= CO.now()); })
    .sort(function (a, b) { return (a.date || "") < (b.date || "") ? -1 : 1; });
  visible.forEach(function (s) {
    var slot = s.slot && slotNames.indexOf(s.slot) !== -1 && !taken[s.slot] ? s.slot : null;
    if (!slot) slot = slotNames.filter(function (n) { return !taken[n]; })[0];
    if (!slot) { if (window.console) console.warn("No free desk slot for souvenir", s.id); return; }
    taken[slot] = s.id || true;
    var dateLabel = s.date ? CO.fmtFull(CO.midnight(s.date)) : "";
    var fig = document.createElement("figure");
    fig.className = "souvenir";
    fig.tabIndex = 0;
    fig.innerHTML = '<img src="' + esc(s.image) + '" alt="' + esc(s.name + (s.caption ? ". " + s.caption : "")) + '" loading="lazy" decoding="async">' +
      '<figcaption class="souvenir-tag">From: ' + esc(s.event) + (dateLabel ? " · " + dateLabel : "") + '</figcaption>';
    fig.addEventListener("click", function () { fig.classList.toggle("show-tag"); });
    $('.slot[data-slot="' + slot + '"]', slotsEl).appendChild(fig);
  });

  /* ---------- 7. Welcome pack pages ---------- */
  var CLIP = '<svg class="clip" viewBox="0 0 30 70" aria-hidden="true"><path d="M10 60 V12 a7 7 0 0 1 14 0 V52 a4 4 0 0 1 -8 0 V18" fill="none" stroke="#16120F" stroke-width="3" stroke-linecap="round"/></svg>';
  var PAGE_ROT = ["-1.2deg", "1.6deg", "-0.8deg", "1.1deg"];
  var pages = copy.welcomePack.pages;
  $("#pages").innerHTML = pages.map(function (p, i) {
    var body = "";
    (p.body || []).forEach(function (t) { body += "<p>" + esc(t) + "</p>"; });
    if (p.goals) {
      body += '<ul class="goals">' + p.goals.map(function (g) {
        return "<li><strong>" + esc(g.title) + "</strong>" + esc(g.text) + "</li>";
      }).join("") + "</ul>";
    }
    if (p.footnote) body += '<p class="footnote">' + esc(p.footnote) + "</p>";
    if (p.stamp) body += '<div class="page-stamp" aria-hidden="true"><img src="assets/logo/stamp-red-600.jpg" width="600" height="600" alt="" decoding="async"></div>';
    if (p.formats) {
      body += '<ul class="formats">' + p.formats.map(function (f) {
        return '<li><span class="fmt-name">' + esc(f.name) + "</span><span>" + esc(f.text) + "</span></li>";
      }).join("") + "</ul>";
    }
    return '<article class="page" style="--r:' + PAGE_ROT[i % 4] + '" aria-labelledby="page-h-' + i + '">' + CLIP +
      '<p class="page-no">' + CO.pad(i + 1) + " / " + CO.pad(pages.length) + "</p>" +
      '<h3 id="page-h-' + i + '">' + esc(p.heading) + "</h3>" + body + "</article>";
  }).join("");

  /* ---------- 8. Ending: today's dater + next date ---------- */
  // The dater always prints the real date the visitor is on the site (Jeddah
  // time), even on previews with ?date=. It's refreshed again at the moment
  // the stamp lands, so a visit that crosses midnight still prints today.
  function inkDater() { $("#dater").textContent = CO.fmtDater(Date.now()); }
  inkDater();
  var next = CO.nextEvent() || CO.nextChapter();
  var endLine = $("#ending-line");
  if (next) {
    var parts = copy.ending.line.split("{date}");
    endLine.innerHTML = esc(parts[0]) + '<span id="nextDate">' + esc(next.label) + "</span>" + esc(parts[1] || "");
  } else {
    endLine.textContent = copy.ending.lineNoNext;
  }

  /* ---------- 9. Sound toggle ---------- */
  var soundBtn = $("#soundToggle"), soundLabel = $("#soundLabel");
  function syncSound() {
    soundBtn.setAttribute("aria-pressed", CO.sound.enabled ? "true" : "false");
    soundLabel.textContent = CO.sound.enabled ? copy.sound.on : copy.sound.off;
  }
  soundBtn.addEventListener("click", function () { CO.sound.set(!CO.sound.enabled); syncSound(); });
  syncSound();
  // Browsers only allow audio after a gesture: start the hum on the first one.
  if (CO.sound.enabled) {
    var startHum = function () { CO.sound.set(true); window.removeEventListener("pointerdown", startHum); window.removeEventListener("keydown", startHum); };
    window.addEventListener("pointerdown", startHum);
    window.addEventListener("keydown", startHum);
  }

  /* ---------- 10. Lights on (scene 1) ---------- */
  var office = $("#office");
  var dark = office && office.querySelector(".office-dark");
  function lightsOn() {
    if (!office) return;
    if (CO.reducedMotion()) {
      office.classList.add("lit");
      if (dark) { dark.style.transition = "opacity 1.2s ease"; dark.style.opacity = "0"; }
      return;
    }
    var seq = [[0, 1], [90, 0], [200, 1], [260, 0], [620, 1], [700, 0], [760, 1]];
    seq.forEach(function (s) {
      setTimeout(function () {
        office.classList.toggle("lit", !!s[1]);
        if (dark) dark.style.opacity = s[1] ? "0" : ".72";
        if (s[1]) CO.sound.tick();
      }, 350 + s[0]);
    });
  }
  lightsOn();

  /* ---------- 11. Scroll timeline (GSAP + ScrollTrigger) ---------- */
  function noAnimation() {
    document.documentElement.classList.add("no-anim");
    $("#pack").classList.add("is-static");
    $("#impression").classList.add("is-inked");
    $("#hand").style.display = "none";
    $$(".page-stamp").forEach(function (s) { s.classList.add("is-stamped"); });
    var ws = $("#wakeScreen");
    if (ws) ws.classList.add("is-on");
    revealTicks();
    revealSouvenirs();
  }
  function revealTicks() { $$(".todo-item.is-done").forEach(function (li) { li.classList.add("animate-tick"); }); }
  function revealSouvenirs() { $$(".souvenir").forEach(function (f, i) { f.style.animationDelay = (i * 0.12) + "s"; f.classList.add("is-new"); }); }

  function onceInView(el, fn) {
    if (!("IntersectionObserver" in window)) { fn(); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { io.disconnect(); fn(); } });
    }, { threshold: 0.3 });
    io.observe(el);
  }

  function initScroll() {
    var gsap = window.gsap, ST = window.ScrollTrigger;
    if (!gsap || !ST || CO.reducedMotion()) { noAnimation(); return; }
    try {
      gsap.registerPlugin(ST);
      // Phones: the keyboard opening (Chrome on Android) or the address bar
      // sliding changes the window height. If ScrollTrigger recalculated on
      // that, every pinned scene above the form would change length and the
      // form would jump while people type. So only recalculate when the
      // width really changes (rotation, desktop window resize), and never
      // while someone is typing in a field.
      ST.config({ ignoreMobileResize: true, autoRefreshEvents: "visibilitychange,DOMContentLoaded,load" });
      var lastW = window.innerWidth, lastH = window.innerHeight, resizeT;
      var touch = ST.isTouch === 1 || ("ontouchstart" in window && navigator.maxTouchPoints > 0);
      window.addEventListener("resize", function () {
        clearTimeout(resizeT);
        resizeT = setTimeout(function () {
          var a = document.activeElement;
          var typing = a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName);
          var widthChanged = window.innerWidth !== lastW;
          var heightChanged = !touch && window.innerHeight !== lastH;
          if (typing || !(widthChanged || heightChanged)) return;
          lastW = window.innerWidth; lastH = window.innerHeight;
          ST.refresh();
        }, 200);
      });
      var mobile = window.matchMedia("(max-width: 760px)").matches;

      /* Scene 1: the camera walks down the aisle to the empty cubicle */
      gsap.timeline({
        scrollTrigger: { trigger: "#arrival", start: "top top", end: "+=140%", scrub: 0.6, pin: ".arrival-pin" }
      })
        .to(".arrival-copy", { autoAlpha: 0, y: -40, duration: 0.25, ease: "none" }, 0)
        .to(".scroll-hint", { autoAlpha: 0, duration: 0.1 }, 0)
        .to("#officeCam", { scale: mobile ? 11 : 18, svgOrigin: "840 418", duration: 1, ease: "power2.in" }, 0);

      /* Scene 2: the desk settles in */
      onceInView($("#cubicle"), function () {
        gsap.from("#notes .note", { y: -24, rotation: "-=8", autoAlpha: 0, duration: 0.6, stagger: 0.12, ease: "back.out(2)" });
        gsap.from(".obj-stamp, .obj-phone, .obj-tray", { y: -18, autoAlpha: 0, duration: 0.5, stagger: 0.08, delay: 0.3, ease: "power2.out" });
        revealSouvenirs();
      });

      var HY = window.CO_HYPER;
      if (HY) HY.welcome(gsap);
      else {
      /* Scene 3: the welcome pack opens, pages flip in */
      var pageEls = $$("#pages .page");
      // The logo stamp lands (with a thud) once the last page is in, and
      // lifts off again if people scroll back up.
      var pageStamp = $(".page-stamp"), stampAt = Infinity;
      var packTl = gsap.timeline({
        scrollTrigger: { trigger: "#welcome", start: "top top", end: "+=" + (pageEls.length * 85) + "%", scrub: 0.6, pin: ".welcome-pin" },
        // Runs every frame the (scrubbed) timeline moves, not just on scroll.
        onUpdate: function () {
          if (!pageStamp) return;
          var on = packTl.time() >= stampAt;
          if (on !== pageStamp.classList.contains("is-stamped")) {
            pageStamp.classList.toggle("is-stamped", on);
            if (on) CO.sound.thud();
          }
        }
      });
      packTl.to(".folder-front", { rotationY: -168, transformPerspective: 1800, duration: 1, ease: "power2.inOut" })
        .to(".folder-front", { autoAlpha: 0, duration: 0.2 }, 0.8)
        .to(".folder-back", { autoAlpha: 0, duration: 0.3 }, 0.9);
      pageEls.forEach(function (p, i) {
        if (i === 0) return;
        gsap.set(p, { zIndex: i + 1 });
        packTl.from(p, { yPercent: 115, rotation: i % 2 ? 9 : -9, duration: 1, ease: "power2.out" }, ">+0.15");
      });
      packTl.addLabel("stamp", ">+0.1").to({}, { duration: 0.6 });
      stampAt = packTl.labels.stamp;
      }

      /* Scene 4: tick off what's done, pin the memo */
      onceInView($("#todo"), function () {
        revealTicks();
        var m = $(".memo");
        if (m) m.classList.add("is-new");
      });

      if (HY) { HY.wake(gsap); HY.ending(gsap); }
      else {
      /* Scene 5: monitor flickers on, then the camera dives into the screen */
      var wakeMon = $("#wakeMonitor"), wakeScreen = $("#wakeScreen");
      function diveScale() {
        var w = wakeMon.offsetWidth;
        return Math.max(window.innerWidth / (0.84 * w), window.innerHeight / (0.534 * w)) * 1.08;
      }
      var flickered = false;
      gsap.timeline({
        scrollTrigger: {
          trigger: "#wake", start: "top top", end: "+=170%", scrub: 0.5, pin: ".wake-pin", invalidateOnRefresh: true,
          onUpdate: function (self) {
            var on = self.progress > 0.22;
            if (on !== wakeScreen.classList.contains("is-on")) {
              wakeScreen.classList.toggle("is-on", on);
              if (on && !flickered) {
                flickered = true;
                CO.sound.tick();
                gsap.fromTo(wakeScreen, { opacity: 0.15 }, { opacity: 1, duration: 0.5, ease: "steps(5)" });
              }
            }
          }
        }
      })
        .to({}, { duration: 0.35 })
        .to(wakeMon, { scale: diveScale, y: function () { return wakeMon.offsetHeight * 0.122; }, duration: 1, ease: "power2.in" })
        .to("#wakeFlood", { opacity: 1, duration: 0.15 }, ">-0.12");

      /* Scene 6: the hand picks up the stamp and stamps the time sheet */
      buildEnding(gsap, mobile);
      }

      // Fonts change sizes: refresh once they're in.
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { ST.refresh(); });
    } catch (err) {
      if (window.console) console.warn("Animations off:", err);
      noAnimation();
    }
  }

  function buildEnding(gsap) {
    var stage = $("#endingStage"), hand = $("#hand"), stamp = $("#stampBig"), ts = $(".ts-big"), imp = $("#impression");
    var mount = stamp.querySelector(".stamp-mount");
    function geo() {
      var sx = stamp.offsetLeft, sy = stamp.offsetTop, sw = stamp.offsetWidth, sh = sw * 170 / 90;
      var hx = hand.offsetLeft, hy = hand.offsetTop, hw = hand.offsetWidth, hh = hw * 260 / 200;
      var kx = sx + sw * 0.5, ky = sy + sh * (26 / 170);           // stamp knob
      var bx = sx + sw * 0.5, by = sy + sh * (156 / 170);          // stamp face
      var gx = hx + hw * 0.5, gy = hy + hh * (178 / 260);          // palm of the hand
      var ix = ts.offsetLeft + imp.offsetLeft + imp.offsetWidth / 2;
      var iy = ts.offsetTop + imp.offsetTop + imp.offsetHeight / 2;
      return { gdx: kx - gx, gdy: ky - gy, mx: ix - bx, my: iy - by, lift: stage.offsetHeight * 0.22, out: stage.offsetHeight * 1.4 };
    }
    var G = geo();
    function g(k) { return function () { return G[k]; }; }
    var pressAt = 0;
    var thudPlayed = false;
    var tl = gsap.timeline({
      scrollTrigger: {
        trigger: "#ending", start: "top top", end: "+=190%", scrub: 0.5, pin: ".ending-pin", invalidateOnRefresh: true,
        onRefresh: function () { G = geo(); },
        onUpdate: function (self) {
          var t = self.animation.time();
          if (t >= pressAt && !thudPlayed) {
            thudPlayed = true;
            inkDater();
            CO.sound.thud();
            gsap.fromTo(stage, { y: 0 }, { y: 4, duration: 0.06, yoyo: true, repeat: 3, ease: "none", clearProps: "y" });
          } else if (t < pressAt - 0.05) {
            thudPlayed = false;
          }
        }
      }
    });
    // 1. hand comes down and grips the knob
    tl.to(hand, { x: g("gdx"), y: g("gdy"), duration: 1, ease: "power2.out" })
      // 2. lift the stamp
      .to(hand, { y: function () { return G.gdy - G.lift; }, duration: 0.6, ease: "power1.inOut" }, ">")
      .to(stamp, { y: function () { return -G.lift; }, duration: 0.6, ease: "power1.inOut" }, "<")
      // 3. carry it over the time sheet
      .to(hand, { x: function () { return G.gdx + G.mx; }, y: function () { return G.gdy + G.my - G.lift; }, duration: 0.9, ease: "power1.inOut" }, ">")
      .to(stamp, { x: g("mx"), y: function () { return G.my - G.lift; }, rotation: -4, duration: 0.9, ease: "power1.inOut" }, "<")
      // 4. press: squash and thud
      .to(hand, { y: function () { return G.gdy + G.my; }, duration: 0.35, ease: "power3.in" }, ">")
      .to(stamp, { y: g("my"), rotation: 0, duration: 0.35, ease: "power3.in" }, "<")
      .addLabel("press")
      .to(mount, { scaleY: 0.88, transformOrigin: "50% 100%", duration: 0.12, ease: "power1.out" }, "press")
      .set(imp, { opacity: 1 }, "press")
      .to(mount, { scaleY: 1, duration: 0.2, ease: "power1.in" }, ">")
      // 5. lift away and out of shot
      .to(hand, { y: function () { return G.gdy + G.my - G.out; }, x: function () { return G.gdx + G.mx + 60; }, duration: 1.1, ease: "power2.in" }, ">+0.25")
      .to(stamp, { y: function () { return G.my - G.out; }, x: function () { return G.mx + 60; }, duration: 1.1, ease: "power2.in" }, "<")
      .from("#ending-line", { autoAlpha: 0, y: 24, duration: 0.6 }, ">-0.4")
      .to({}, { duration: 0.3 });
    pressAt = tl.labels.press;
    tl.eventCallback("onUpdate", null);
  }

  if (document.readyState === "complete") initScroll();
  else window.addEventListener("load", initScroll);
})();
