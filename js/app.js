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
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); ask = e; offer(); });
  window.addEventListener("appinstalled", function () {
    if (!$("installed")) return;
    $("installed").hidden = false; $("byHand").hidden = true; $("install").hidden = true;
  });
  document.addEventListener("DOMContentLoaded", function () {
    offer();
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
