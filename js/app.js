// Clocked Out on the Home Screen: knows when it's open as an app, tells the site the first
// time, and runs Android's Install button. Loaded in the head so nothing flashes.
(function () {
  "use strict";
  var me = document.currentScript, url = me.getAttribute("data-url");
  var app = navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
  var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (app) {
    document.documentElement.classList.add("app");
    if (me.getAttribute("data-on") !== "1") {
      fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "do=app.on" }).catch(function () {});
    }
  }
  var ask = null;
  function $(id) { return document.getElementById(id); }
  function offer() {
    if (!ask || !$("install")) return;
    $("install").hidden = false; $("byHand").hidden = true;
  }
  // A link to one event (#ev12) opens that one and folds the others.
  function openEvent() {
    var id = /^#(ev\d+)$/.exec(location.hash), ev = id && $(id[1]);
    if (!ev || ev.open) return;
    document.querySelectorAll("details.ev-card[open]").forEach(function (d) { d.open = false; });
    ev.open = true;
    ev.scrollIntoView();
  }
  window.addEventListener("hashchange", openEvent);
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); ask = e; offer(); });
  window.addEventListener("appinstalled", function () {
    if (!$("installed")) return;
    $("installed").hidden = false; $("byHand").hidden = true; $("install").hidden = true;
  });
  document.addEventListener("DOMContentLoaded", function () {
    offer();
    openEvent();
    // Opening "Watch how" plays the video; closing it stops it.
    var watch = $("appWatch"), film = watch && watch.querySelector("video");
    if (film) {
      watch.querySelector("summary").addEventListener("click", function () {
        if (watch.open) return film.pause();
        var p = film.play();
        if (p) p.catch(function () {}); // the play button is still there
      });
    }
    if ($("install")) $("install").addEventListener("click", function () {
      if (!ask) return;
      ask.prompt();
      ask.userChoice.then(function (c) { ask = null; if (c.outcome !== "accepted") { $("install").hidden = true; $("byHand").hidden = false; } });
    });
    var copy = $("copyLink"), link = location.origin + url + "?app=1";
    if (copy) {
      copy.hidden = false;
      copy.addEventListener("click", function () {
        var done = function () { copy.textContent = "Copied"; }, hand = function () { window.prompt("Copy your link:", link); };
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, hand); else hand();
      });
    }
    if (!app) return;
    // The logo would leave the app, so here it goes to What's next.
    var brand = document.querySelector(".topbar .brand");
    if (brand) brand.setAttribute("href", url + "?next=1");
    // Files (calendar, Wallet card) open in their own window: the app has no back button.
    if (iphone) document.querySelectorAll('a[href*="/calendar/"], a[href$=".pkpass"]').forEach(function (a) { a.target = "_blank"; });
  });
})();
