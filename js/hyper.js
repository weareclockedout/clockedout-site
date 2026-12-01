/* HYPER-REAL DRAFT · puts the scenes on photographs and gives the
   welcome pack, monitor and ending their photo versions of the animation.
   main.js hands scenes 3, 5 and 6 to window.CO_HYPER when it exists. */
(function () {
  "use strict";
  var CO = window.CO;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var PORTRAIT = "(max-aspect-ratio: 3/4)";
  document.documentElement.classList.add("hyper");

  function picture(wide, tall) {
    return '<picture><source media="' + PORTRAIT + '" srcset="assets/photo/' + tall + '"><img src="assets/photo/' + wide + '" alt="" decoding="async"></picture>';
  }

  /* ---------- 1 · Opening: follow the tube flicker ---------- */
  var plate = $("#photoPlate"), office = $("#office");
  if (plate && office) {
    var sync = function () { plate.classList.toggle("lit", office.classList.contains("lit")); };
    new MutationObserver(sync).observe(office, { attributes: true, attributeFilter: ["class"] });
    sync();
  }
  if (CO.reducedMotion() && plate) plate.classList.add("lit");

  /* ---------- 2 · Cubicle: the boot line goes onto the photo's screen ---------- */
  var stage = $(".stage"), boot = $(".screen .boot");
  if (stage && boot) {
    var ps = document.createElement("div");
    ps.className = "photo-screen";
    ps.appendChild(boot);
    stage.appendChild(ps);
  }

  /* ---------- 3 · Welcome backdrop ---------- */
  var wpin = $(".welcome-pin");
  if (wpin) {
    wpin.insertAdjacentHTML("afterbegin", '<div class="welcome-bg bg-closed grain"></div>');
  }

  /* ---------- 5 · Wake: a photo frame with the live screen inside ---------- */
  var wakePin = $(".wake-pin"), wakeScreen = $("#wakeScreen");
  var wakeCam = null;
  if (wakePin && wakeScreen) {
    var f = document.createElement("div");
    f.className = "pframe f-monitor";
    f.innerHTML = '<div class="cam" id="wakeCam">' + picture("monitor-wide.jpg", "monitor-tall.jpg") + "</div>";
    wakePin.insertBefore(f, wakePin.firstChild);
    wakeCam = $("#wakeCam");
    wakeCam.appendChild(wakeScreen);
  }

  /* ---------- 6 · Ending: no hand, the stamp just lands ---------- */
  var tsRect = $(".ts-big svg rect");
  if (tsRect) { tsRect.setAttribute("fill", "none"); tsRect.setAttribute("stroke", "none"); }

  if (CO.reducedMotion()) {
    if (wakeScreen) wakeScreen.classList.add("is-on");
    return;
  }

  /* ---------- Opening push-in (its own trigger, same range as the pin) ---------- */
  function opening() {
    var gsap = window.gsap, ST = window.ScrollTrigger;
    if (!gsap || !ST) return;
    gsap.timeline({ scrollTrigger: { trigger: "#arrival", start: "top top", end: "+=140%", scrub: 0.8 } })
      .to("#photoCam", { scale: 3.4, duration: 1, ease: "power2.in" }, 0)
      .to("#photoCam img", { filter: "blur(3px)", duration: 0.3, ease: "none" }, 0.7)
      .to("#photoFade", { opacity: 1, duration: 0.18, ease: "none" }, 0.82);
  }
  if (document.readyState === "complete") opening();
  else window.addEventListener("load", opening);

  window.CO_HYPER = {
    /* The file of papers on the desk → the pages pop up one by one → stamp */
    welcome: function (gsap) {
      var pages = $$("#pages .page"), pageStamp = $(".page-stamp"), stampAt = Infinity;
      var tl = gsap.timeline({
        scrollTrigger: { trigger: "#welcome", start: "top top", end: "+=" + ((pages.length + 1) * 85) + "%", scrub: 0.6, pin: ".welcome-pin" },
        onUpdate: function () {
          if (!pageStamp) return;
          var on = tl.time() >= stampAt;
          if (on !== pageStamp.classList.contains("is-stamped")) {
            pageStamp.classList.toggle("is-stamped", on);
            if (on) CO.sound.thud();
          }
        }
      });
      tl.to({}, { duration: 0.4 });
      pages.forEach(function (p, i) {
        gsap.set(p, { zIndex: i + 1 });
        tl.from(p, { yPercent: 125, rotation: i % 2 ? 7 : -7, duration: 1, ease: "power2.out" }, i === 0 ? ">-0.2" : ">+0.15");
      });
      tl.addLabel("stamp", ">+0.1").to({}, { duration: 0.6 });
      stampAt = tl.labels.stamp;
    },

    /* Screen switches on, then the camera dives into it */
    wake: function (gsap) {
      if (!wakeCam) return;
      var flickered = false;
      function dive() {
        var w = wakeScreen.offsetWidth, h = wakeScreen.offsetHeight;
        return Math.max(window.innerWidth / w, window.innerHeight / h) * 1.12;
      }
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
        .to(wakeCam, { scale: dive, duration: 1, ease: "power2.in" })
        .to("#wakeFlood", { opacity: 1, duration: 0.15 }, ">-0.12");
    },

    /* The time sheet sits on the desk; the Clocked Out stamp lands on it
       (thud, date inked), then the closing line comes up. */
    ending: function (gsap) {
      var stageEl = $("#endingStage"), imp = $("#impression"), inkImg = imp && imp.querySelector("img");
      if (!stageEl || !imp || !inkImg) return;
      imp.style.opacity = "1";
      var thudPlayed = false, pressAt = 0;
      var tl = gsap.timeline({
        scrollTrigger: { trigger: "#ending", start: "top top", end: "+=150%", scrub: 0.5, pin: ".ending-pin" },
        onUpdate: function () {
          var t = tl.time();
          if (t >= pressAt && !thudPlayed) {
            thudPlayed = true;
            var d = $("#dater"); if (d) d.textContent = CO.fmtDater(Date.now());
            CO.sound.thud();
            gsap.fromTo(stageEl, { y: 0 }, { y: 4, duration: 0.06, yoyo: true, repeat: 3, ease: "none", clearProps: "y" });
          } else if (t < pressAt - 0.05) {
            thudPlayed = false;
          }
        }
      });
      tl.to({}, { duration: 0.6 })
        .addLabel("press")
        // Animate the ink itself, not its box: the stamp image only blends
        // into the paper (no white square) while its box stays untouched.
        .fromTo(inkImg, { opacity: 0, scale: 1.7, rotation: -21 }, { opacity: 1, scale: 1, rotation: -9, duration: 0.3, ease: "back.out(2.2)" }, "press")
        .fromTo("#dater", { opacity: 0 }, { opacity: 1, duration: 0.15 }, "press+=0.15")
        .from("#ending-line", { autoAlpha: 0, y: 24, duration: 0.6 }, ">+0.3")
        .to({}, { duration: 0.4 });
      pressAt = tl.labels.press;
    }
  };
})();
