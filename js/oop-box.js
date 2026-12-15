/* OUT OF POCKET · the card box on the desk (scene 2).
   On the photo desk it is a Blender render played as video (see the
   clockedout-oop-box folder); otherwise a CSS 3D box. It stays closed until someone clicks it:
   the lid slides up and is set down, the decks rise, one card comes up,
   and then the collab sticky note is posted. Pressing the pin on the note
   puts it back on the wall and returns to the page. Words: copy.collab. */
(function () {
  "use strict";
  var stage = document.querySelector("#deskStage");
  var C = window.CLOCKED_OUT || {};
  var T = (C.copy && C.copy.collab) || {};
  var CO_REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  if (!stage) return;
  // phones: left out (see css/oop-box.css)
  if (window.matchMedia && window.matchMedia("(max-width: 760px)").matches) return;

  function cub(cls, faces, inner) {
    var html = '<div class="cb ' + cls + '">';
    ["front", "back", "left", "right", "top", "bottom"].forEach(function (f) {
      if (faces[f] === false) return;
      html += '<div class="f f-' + f + '">' + (faces[f] || "") + "</div>";
    });
    return html + (inner || "") + "</div>";
  }

  var brand =
    '<span class="oop-brand">RIDICULOUS.</span><span class="oop-x">&times;</span>' +
    '<img class="oop-stamp" src="assets/souvenirs/stamp-white.svg" alt="" width="360" height="360" decoding="async">';
  var inside =
    '<div class="oop-in oop-in-floor"></div><div class="oop-in oop-in-back"></div><div class="oop-in oop-in-front"></div>' +
    '<div class="oop-in oop-in-left"></div><div class="oop-in oop-in-right"></div><div class="oop-rim"></div>';

  var el = document.createElement("div");
  el.className = "oop";
  el.innerHTML =
    '<div class="oop-scene">' +
      '<div class="oop-shadow base-shadow"></div>' +
      '<div class="oop-shadow lid-shadow"></div>' +
      cub("oop-base", { front: brand, top: false }, inside) +
      cub("deck deck-3", { bottom: false }) +
      cub("deck deck-2", { bottom: false }) +
      cub("deck deck-1", { bottom: false }) +
      '<div class="oop-pullmove">' +
        cub("pull", { bottom: false, front: '<span class="pull-title">OUT OF POCKET</span><span class="pull-sub">RIDICULOUS. &times; CLOCKED OUT</span>' }) +
      "</div>" +
      '<div class="oop-lidmove">' +
        cub("oop-lid", { bottom: false, front: '<span class="lid-title">OUT OF POCKET</span>', top: '<span class="lid-top-title">OUT OF POCKET</span>' }) +
      "</div>" +
    "</div>" +
    '<button type="button" class="oop-hit" aria-pressed="false" aria-label="Out of Pocket, the card game by Ridiculous and Clocked Out. Open the box"></button>';
  stage.appendChild(el);

  var hint = document.createElement("span");
  hint.className = "oop-hint";
  hint.setAttribute("aria-hidden", "true");
  hint.textContent = T.hint;
  el.appendChild(hint);

  /* ---------- the sticky note (a dialog) + its small copy pinned on the wall ---------- */
  var dlg = document.createElement("dialog");
  dlg.className = "collab-dialog";
  dlg.setAttribute("aria-labelledby", "collabTitle");
  dlg.innerHTML =
    '<div class="collab-note">' +
      '<button type="button" class="collab-pin" aria-label="' + esc(T.pin) + '"><span class="pin-head"></span><span class="pin-needle"></span></button>' +
      '<p class="collab-kicker">' + esc(T.kicker) + "</p>" +
      '<h2 class="collab-title" id="collabTitle"><span>RIDICULOUS.</span> <span class="collab-x">&times;</span> <span>CLOCKED OUT</span></h2>' +
      '<p class="collab-body">' + esc(T.body) + "</p>" +
      '<p class="collab-cta">' + esc(T.cta) + "</p>" +
      '<p class="collab-tip" aria-hidden="true">' + esc(T.pinTip) + "</p>" +
    "</div>";
  document.body.appendChild(dlg);

  var mini = document.createElement("button");
  mini.type = "button";
  mini.className = "collab-mini";
  mini.hidden = true;
  mini.setAttribute("aria-label", T.reopen);
  mini.innerHTML = '<span class="pin-head"></span><span class="collab-mini-txt">RIDICULOUS.<br>&times;<br>CLOCKED OUT</span><span class="collab-mini-sub">' + esc(T.miniLine) + "</span>";
  stage.appendChild(mini);

  function postNote() {
    if (dlg.open) return;
    dlg.classList.remove("is-pinning");
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }
  function pinNote() {
    if (dlg.classList.contains("is-pinning")) return;
    dlg.classList.add("is-pinning");
    setTimeout(function () {
      if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
      dlg.classList.remove("is-pinning");
      mini.hidden = false;
      mini.classList.add("is-new");
      hit.focus({ preventScroll: true });
    }, CO_REDUCED ? 0 : 520);
  }
  dlg.querySelector(".collab-pin").addEventListener("click", pinNote);
  dlg.addEventListener("cancel", function (e) { e.preventDefault(); pinNote(); }); // Esc = pin it too
  dlg.addEventListener("click", function (e) { if (e.target === dlg) pinNote(); });
  mini.addEventListener("click", postNote);

  /* ---------- the rendered box (Blender, clockedout-oop-box/) ----------
     On the photo desk the box is a video rendered from the photo's own camera:
     HEVC with alpha for Safari, VP9 WebM elsewhere. If neither plays, or on the
     drawn desk, the CSS box above does the same job. */
  var video = null;
  if (document.documentElement.classList.contains("hyper")) {
    var v = document.createElement("video");
    var ua = navigator.userAgent;
    var safari = /Safari\//.test(ua) && !/(Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|OPR|Android)\//.test(ua);
    var src = safari && v.canPlayType('video/mp4; codecs="hvc1"') ? "assets/oop/oop-box-hevc.mp4"
      : (v.canPlayType('video/webm; codecs="vp09.00.10.08"') || v.canPlayType('video/webm; codecs="vp9"')) ? "assets/oop/oop-box.webm" : null;
    if (src) {
      v.className = "oop-video";
      v.muted = true; v.playsInline = true; v.preload = "auto";
      v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("disablepictureinpicture", "");
      v.setAttribute("aria-hidden", "true");
      v.poster = "assets/oop/oop-box-poster.png";
      v.src = src;
      stage.insertBefore(v, el);
      el.classList.add("has-video");
      video = v;
      v.addEventListener("error", function () { el.classList.remove("has-video"); v.remove(); video = null; });
      v.addEventListener("ended", function () { if (el.classList.contains("is-open")) setTimeout(postNote, 350); });
    }
  }

  /* ---------- open / close the box (only on click) ---------- */
  var hit = el.querySelector(".oop-hit");
  function set(open) {
    el.classList.toggle("is-open", open);
    if (open) el.classList.add("was-opened");
    if (video) video.classList.toggle("was-opened", el.classList.contains("was-opened"));
    hit.setAttribute("aria-pressed", open ? "true" : "false");
    hit.setAttribute("aria-label", "Out of Pocket, the card game by Ridiculous and Clocked Out. " + (open ? "Close the box" : "Open the box"));
  }
  hit.addEventListener("click", function () {
    if (el.classList.contains("is-open")) {
      set(false);
      if (video) { video.pause(); video.currentTime = 0; }
      return;
    }
    void el.offsetWidth; // restart the animation
    set(true);
    if (video) {
      if (CO_REDUCED) { video.currentTime = Math.max(0, (video.duration || 7.5) - 0.05); setTimeout(postNote, 300); return; }
      video.currentTime = 0;
      var p = video.play();
      if (p && p.catch) p.catch(function () { el.classList.remove("has-video"); video.remove(); video = null; });
    }
  });
  // CSS box: the last move (the card coming up) has finished: post the note
  el.querySelector(".oop-pullmove").addEventListener("animationend", function () {
    if (!video && el.classList.contains("is-open")) setTimeout(postNote, CO_REDUCED ? 0 : 450);
  });
})();
