// The sidequest chat page: messages every few seconds while it's open, the quick buttons,
// and turning on notifications.
(function () {
  "use strict";
  var root = document.getElementById("chat"); if (!root) return;
  var $ = function (id) { return document.getElementById(id); };
  var url = root.getAttribute("data-url"), list = $("chatList"), seen = "", busy = false, dead = false;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function say(text) { $("chatError").textContent = text || ""; $("chatError").hidden = !text; }
  function draw(j) {
    var key = JSON.stringify([j.items, j.pin, j.people]);
    if (key === seen) return;
    var firstTime = !seen, atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    seen = key;
    $("chatPeople").textContent = j.people + (j.people === 1 ? " PERSON" : " PEOPLE");
    $("chatPin").hidden = !j.pin; $("chatPinText").textContent = j.pin;
    list.textContent = "";
    if (!j.items.length) list.appendChild(el("p", "chat-empty", "Nobody’s said anything yet. Go first."));
    j.items.forEach(function (m) {
      var li;
      if (m.kind === "status") {
        li = el("div", "chat-status"); li.appendChild(el("b", "", m.mine ? "You" : m.who));
        li.appendChild(document.createTextNode((m.mine ? " are " : " is ") + m.text + " · " + m.at));
      } else {
        li = el("div", "chat-msg" + (m.mine ? " mine" : ""));
        if (!m.mine) { var i = el("span", "chat-initial", m.who.charAt(0).toUpperCase()); i.setAttribute("aria-hidden", "true"); li.appendChild(i); }
        var b = el("div", "chat-bubble");
        if (!m.mine) b.appendChild(el("b", "", m.who));
        b.appendChild(el("p", "", m.text)); b.appendChild(el("small", "", m.at)); li.appendChild(b);
      }
      list.appendChild(li);
    });
    if (firstTime || atEnd || (j.items.length && j.items[j.items.length - 1].mine)) list.scrollTop = list.scrollHeight;
  }
  function ask(body) {
    return fetch(url, body ? { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { credentials: "same-origin" })
      .then(function (r) { return r.json().then(function (j) { j.status = r.status; return j; }); });
  }
  function got(j) {
    if (j.status === 404) { dead = true; seen = ""; list.textContent = ""; list.appendChild(el("p", "chat-empty", j.error)); $("chatSay").hidden = $("chatPin").hidden = $("pushBox").hidden = true; $("chatPeople").textContent = ""; return false; }
    if (j.error) { say(j.error); return false; }
    draw(j); return true;
  }
  function refresh() {
    if (busy || dead || document.hidden) return;
    busy = true;
    ask().then(function (j) { if (got(j)) offline(false); }, function () { offline(true); }).then(function () { busy = false; });
  }
  var lost = false;
  function offline(yes) { if (yes !== lost) { lost = yes; say(yes ? "No connection. Trying again…" : ""); } }
  refresh(); setInterval(refresh, 4000);
  document.addEventListener("visibilitychange", refresh);

  $("chatForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var t = $("chatText").value.trim(); if (!t) return;
    $("chatSend").disabled = true;
    ask({ do: "chat.text", text: t }).then(function (j) { if (got(j)) { $("chatText").value = ""; say(""); } }, function () { say("That didn’t send. Check your connection and try again."); })
      .then(function () { $("chatSend").disabled = false; });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-status]"), function (b) {
    b.addEventListener("click", function () {
      b.disabled = true;
      ask({ do: "chat.status", text: b.getAttribute("data-status") }).then(function (j) { if (got(j)) say(""); }, function () { say("That didn’t send. Check your connection and try again."); })
        .then(function () { b.disabled = false; });
    });
  });

  // ---- notifications ----
  var box = $("pushBox"), text = $("pushText"), on = $("pushOn"), off = $("pushOff");
  var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function show(t, button) { box.hidden = false; text.textContent = t; on.hidden = !button; }
  function bytes(k) {
    var s = atob(k.replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function state(sub) {
    off.hidden = !sub;
    if (sub) box.hidden = true;
    else if (Notification.permission === "denied") show("Notifications are blocked for Clocked Out. You can allow them in your phone’s settings.", false);
    else show("Want to know when someone writes?", true);
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    if (iphone) {
      show("To know when someone writes, put Clocked Out on your Home Screen first.", true);
      on.textContent = "Show me how";
      on.addEventListener("click", function () { location.href = root.getAttribute("data-url").split("?")[0] + "?app=1"; });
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
      return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(root.getAttribute("data-key")) }).then(function (sub) {
        return ask({ do: "push.on", sub: sub.toJSON() }).then(function (j) {
          if (j.error) { return sub.unsubscribe().then(function () { show(j.error, true); }); }
          state(sub);
        });
      });
    }).catch(function () { show("That didn’t work. Try again in a minute.", true); }).then(function () { on.disabled = false; });
  });
  off.addEventListener("click", function () {
    reg.pushManager.getSubscription().then(function (sub) {
      if (!sub) return state(null);
      return ask({ do: "push.off", endpoint: sub.endpoint }).then(function () { return sub.unsubscribe(); }).then(function () { state(null); });
    }).catch(function () { say("That didn’t work. Try again in a minute."); });
  });
})();
