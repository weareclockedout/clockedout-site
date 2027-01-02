// Turning our own notifications on and off (the chat, News and What's next). A tap on one
// of these opens the right page; a tap on a Wallet notification can only open the card.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var box = $("pushBox"); if (!box) return;
  var text = $("pushText"), on = $("pushOn"), off = $("pushOff"), url = box.getAttribute("data-url");
  var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function ask(body) {
    return fetch(url + "?push=1", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function show(t, button) { box.hidden = false; text.textContent = t; on.hidden = !button; }
  function bytes(k) {
    var s = atob(k.replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function state(sub) {
    if (off) off.hidden = !sub;
    if (sub) box.hidden = true;
    // Said no before: the chat says how to change it, the other pages don't nag.
    else if (Notification.permission === "denied" && !box.classList.contains("chat-push")) box.hidden = true;
    else if (Notification.permission === "denied") show("Notifications are blocked for Clocked Out. You can allow them in your phone’s settings.", false);
    else show(box.getAttribute("data-ask"), true);
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    if (iphone && box.getAttribute("data-install")) {
      show(box.getAttribute("data-install"), true);
      on.textContent = "Show me how";
      on.addEventListener("click", function () { location.href = url + "?app=1"; });
    }
    return;
  }
  var reg = null;
  navigator.serviceWorker.register("/sw.js", { scope: "/pass/" }).then(function () { return navigator.serviceWorker.ready; }).then(function (r) {
    reg = r; return r.pushManager.getSubscription();
  }).then(state).catch(function () { box.hidden = true; });
  on.addEventListener("click", function () {
    if (!reg) return;
    on.disabled = true;
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") { state(null); return; }
      return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(box.getAttribute("data-key")) }).then(function (sub) {
        return ask({ do: "push.on", sub: sub.toJSON() }).then(function (j) {
          if (j.error) { return sub.unsubscribe().then(function () { show(j.error, true); }); }
          state(sub);
        });
      });
    }).catch(function () { show("That didn’t work. Try again in a minute.", true); }).then(function () { on.disabled = false; });
  });
  if (off) off.addEventListener("click", function () {
    reg.pushManager.getSubscription().then(function (sub) {
      if (!sub) return state(null);
      return ask({ do: "push.off", endpoint: sub.endpoint }).then(function () { return sub.unsubscribe(); }).then(function () { state(null); });
    }).catch(function () { show("That didn’t work. Try again in a minute.", false); });
  });
})();
