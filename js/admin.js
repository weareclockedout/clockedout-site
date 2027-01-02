/* Passport dashboard: events, hosts, members and their stamps. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var data = null, photoData = null, openMember = null;
  var picked = "", artData = null, artImg = null;

  function api(action, payload) {
    return fetch("/api/admin", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ action: action }, payload || {}))
    }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }
  function flash(text, isError) {
    var f = $("flash");
    f.textContent = text; f.className = "msg" + (isError ? " error" : ""); f.hidden = false;
    clearTimeout(flash.t); flash.t = setTimeout(function () { f.hidden = true; }, 6000);
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "on") Object.keys(attrs.on).forEach(function (e) { n.addEventListener(e, attrs.on[e]); });
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  // "120" or "SAR 120" shown with the riyal symbol; "Free" stays as typed.
  function priceKids(price) {
    var m = String(price || "").trim().match(/^(?:SAR|SR|﷼|\u20C1|ريال)?\s*(\d[\d.,]*(?:\s*[-–]\s*\d[\d.,]*)?)\s*(?:SAR|SR|riyals?|﷼|\u20C1|ريال)?(?![\w])\s*(.*)$/i);
    if (!m) return ["Pay on the day: " + price];
    return ["Pay on the day: ", el("span", { class: "price" }, [el("span", { class: "sar", role: "img", "aria-label": "SAR" }), m[1]]), m[2] ? " " + m[2] : null];
  }
  var fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  function load() {
    return api("overview").then(function (j) {
      if (j._status === 401) { $("signin").hidden = false; $("app").hidden = true; return; }
      if (j.error) { flash(j.error, true); }
      data = j;
      $("signin").hidden = true; $("app").hidden = false; $("refreshAll").hidden = false;
      $("hostUrl").textContent = j.origin + "/host";
      $("appleStatus").textContent = j.apple.ready
        ? "Apple Wallet is connected (" + j.apple.passTypeId + "). Members can add their cards."
        : "Apple Wallet isn't connected yet. Everything else works; the Add to Apple Wallet button switches on once the Apple settings are added.";
      renderGoogle();
      renderWho("ev"); renderPicker(); renderLibrary(); renderGive(); renderEvents(); renderHosts(); renderMembers(); renderSync(); renderVisas(); renderInvites(); renderLiveSelect(); renderProgress(); renderPhotos();
      if (tab === "progress") loadTrash();
      if (openMember) showStamps(openMember);
    });
  }

  // Google Wallet (Android): tested on the founder's own card until Google approves it for everyone.
  function renderGoogle() {
    var g = data.google || {}, on = g.mode === "on", b = $("googleSwitch");
    $("googleText").textContent = g.problem ? g.problem
      : !g.ready ? "Google Wallet (Android) isn't connected yet. Android members show the QR code on their card page."
      : on ? "Google Wallet (Android) is on for everyone."
      : "Google Wallet (Android) is connected, in testing: only your own card (CO-0000) shows the button. Other Android members show their QR code.";
    b.hidden = !g.ready;
    b.textContent = on ? "Back to testing" : "Turn on for everyone";
    // Ask Google which cards have been added since last time.
    if (g.ready && data.members.some(function (m) { return m.google_opened && !m.android; })) {
      api("google.check").then(function (r) {
        if (!r.saved || !r.saved.length) return;
        data.members.forEach(function (m) { if (r.saved.indexOf(m.id) !== -1) m.android = true; });
        renderMembers();
      });
    }
  }
  $("googleSwitch").addEventListener("click", function () {
    var on = data.google.mode === "on";
    if (!on && !window.confirm("Has Google emailed you that publishing access is approved? Until then, members who tap the button get an error.")) return;
    api("google.mode", { mode: on ? "test" : "on" }).then(function (r) {
      if (r.error) { flash(r.error, true); return; }
      flash(on ? "Google Wallet is back in testing." : "Google Wallet is on for everyone.");
      load();
    });
  });

  // The Home Screen app has no browser reload button, so the page has its own.
  $("refreshAll").addEventListener("click", function () {
    var b = $("refreshAll"); b.disabled = true;
    load().then(function () { flash("Up to date."); }, function () { flash("Couldn't refresh. Check your connection.", true); })
      .then(function () { b.disabled = false; });
  });

  // Helping Hand, Sidequest and their golds are only ever given by hand, never by an event.
  function eventBuiltIns() { return (data.builtIns || []).filter(function (b) { return !b.byHand; }); }

  // ---- stamp picker ----
  function stampInfo(key) {
    var a = (data.art || []).filter(function (x) { return x.key === key; })[0];
    if (a) return { key: a.key, label: a.name, src: a.src };
    var b = (data.builtIns || []).filter(function (x) { return x.key === key; })[0];
    return b || null;
  }
  function thumb(info, cls, size) {
    var t = el("span", { class: cls, "aria-hidden": "true" });
    if (!info) { t.appendChild(el("img", { src: "/assets/passport/ring-red.png", alt: "" })); return t; } // events from before uploads
    t.appendChild(el("img", { src: info.src, alt: "", loading: "lazy" }));
    return t;
  }
  function pick(key) {
    picked = key; $("evIcon").value = key;
    var info = stampInfo(key);
    $("pickName").textContent = info ? info.label : "none yet, upload one";
    Array.prototype.forEach.call(document.querySelectorAll("#eventForm .tile[role=radio]"), function (t) {
      t.setAttribute("aria-checked", t.dataset.key === key ? "true" : "false");
    });
  }
  function tile(info) {
    return el("button", { class: "tile", type: "button", role: "radio", "aria-checked": "false", "data-key": info.key, title: info.label,
      on: { click: function () { pick(info.key); } } }, [thumb(info, "thumb", 18), el("span", { class: "nm", text: info.label })]);
  }
  // Newest upload first, else Lab Rat.
  function firstStamp() {
    var a = (data.art || [])[0], b = (data.builtIns || [])[0];
    return a ? a.key : b ? b.key : "";
  }
  function renderPicker() {
    var box = $("stampPicker"); box.innerHTML = "";
    box.appendChild(el("button", { class: "tile add", type: "button", on: { click: openUpload } },
      [el("span", { class: "plus", "aria-hidden": "true", text: "+" }), el("span", { class: "nm", text: "Upload a stamp" })]));
    (data.art || []).forEach(function (a) {
      var info = { key: a.key, label: a.name, src: a.src };
      var wrap = el("div", { class: "tile-wrap" }, [tile(info)]);
      if (!a.used && !a.holders) wrap.appendChild(el("button", { class: "tile-x", type: "button", "aria-label": "Delete the " + a.name + " stamp", text: "×", on: { click: function () {
        if (!confirm("Delete the " + a.name + " stamp from your library?")) return;
        api("art.delete", { id: a.id }).then(function (r) { if (r.error) flash(r.error, true); else flash("Stamp deleted."); load(); });
      } } }));
      box.appendChild(wrap);
    });
    eventBuiltIns().forEach(function (b) { box.appendChild(tile(b)); });
    if (!stampInfo(picked)) picked = firstStamp();
    pick(picked);
  }

  // ---- upload a stamp ----
  function openUpload() {
    var d = $("artDialog");
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    $("artFile").focus();
  }
  function closeUpload() {
    var d = $("artDialog");
    if (d.open) { if (d.close) d.close(); else d.removeAttribute("open"); }
    $("artForm").reset(); artData = null; artImg = null;
    $("artPrev").hidden = true; $("artPrevEmpty").hidden = false; $("artCut").parentNode.hidden = false;
  }
  $("artCancel").addEventListener("click", closeUpload);
  function niceName(file) {
    return file.replace(/\.[a-z0-9]+$/i, "").replace(/clocked\s*out/ig, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-]+/g, " ")
      .replace(/\b(final|copy|stamp|transparent|v\d+)\b/ig, "").replace(/\s+/g, " ").trim().replace(/\b\w/g, function (c) { return c.toUpperCase(); }).slice(0, 40);
  }
  function hasTransparency(img) {
    var c = document.createElement("canvas"), w = Math.min(img.naturalWidth, 400), h = Math.round(img.naturalHeight * w / img.naturalWidth);
    c.width = w; c.height = h; var x = c.getContext("2d"); x.drawImage(img, 0, 0, w, h);
    var d = x.getImageData(0, 0, w, h).data;
    for (var i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
    return false;
  }
  // Trims the empty edges, optionally turns a plain background see-through, and
  // fits the stamp into a 400 x 400 square with a clear background.
  function prepareArt(img, cut) {
    var scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    var w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var x = c.getContext("2d"); x.drawImage(img, 0, 0, w, h);
    var id = x.getImageData(0, 0, w, h), d = id.data, i;
    if (cut) {
      var bg = [0, 0, 0], n = 0;
      [[0, 0], [w - 4, 0], [0, h - 4], [w - 4, h - 4]].forEach(function (p) {
        for (var yy = p[1]; yy < p[1] + 4; yy++) for (var xx = p[0]; xx < p[0] + 4; xx++) {
          var k = (yy * w + xx) * 4; bg[0] += d[k]; bg[1] += d[k + 1]; bg[2] += d[k + 2]; n++;
        }
      });
      bg = bg.map(function (v) { return v / n; });
      for (i = 0; i < d.length; i += 4) {
        var dist = Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2]));
        var a = Math.max(0, Math.min(1, (dist - 16) / 60));
        if (a < 1 && a > 0) for (var ch = 0; ch < 3; ch++) d[i + ch] = Math.max(0, Math.min(255, (d[i + ch] - bg[ch] * (1 - a)) / a));
        d[i + 3] = Math.round(d[i + 3] * a);
      }
      x.putImageData(id, 0, 0);
    }
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) for (var xx2 = 0; xx2 < w; xx2++) {
      if (d[(y * w + xx2) * 4 + 3] > 12) { if (xx2 < minX) minX = xx2; if (xx2 > maxX) maxX = xx2; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    if (maxX < 0) return null;
    var bw = maxX - minX + 1, bh = maxY - minY + 1, side = Math.max(bw, bh), S = 400, pad = 4;
    var out = document.createElement("canvas"); out.width = S; out.height = S;
    var o = out.getContext("2d"); o.imageSmoothingQuality = "high";
    var k2 = (S - 2 * pad) / side;
    o.drawImage(c, minX, minY, bw, bh, pad + (side - bw) * k2 / 2, pad + (side - bh) * k2 / 2, bw * k2, bh * k2);
    var url = out.toDataURL("image/png");
    if (url.length > 690 * 1024) url = out.toDataURL("image/webp", 0.92);
    return url;
  }
  function refreshArt() {
    if (!artImg) return;
    artData = prepareArt(artImg, $("artCut").checked && !$("artCut").parentNode.hidden);
    if (!artData) { flash("That picture looks empty. Try another one.", true); return; }
    $("artPrev").src = artData; $("artPrev").hidden = false; $("artPrevEmpty").hidden = true;
  }
  $("artFile").addEventListener("change", function () {
    var f = $("artFile").files[0]; artData = null; artImg = null;
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { flash("That picture is over 10 MB. Try a smaller one.", true); return; }
    if (!$("artName").value) $("artName").value = niceName(f.name);
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        artImg = img;
        var clear = hasTransparency(img);
        $("artCut").parentNode.hidden = clear; // already see-through: nothing to remove
        refreshArt();
      };
      img.onerror = function () { flash("That picture didn't open. Try a PNG or JPEG.", true); };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  });
  $("artCut").addEventListener("change", refreshArt);
  $("artForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!artData) return flash("Pick a picture first.", true);
    $("artSave").disabled = true;
    api("art.create", { name: $("artName").value, image: artData }).then(function (r) {
      $("artSave").disabled = false;
      if (r.error) return flash(r.error, true);
      picked = r.key; closeUpload();
      flash("Stamp saved. It's picked for the event you're adding.");
      load();
    }, function () { $("artSave").disabled = false; flash("Didn't save. Check your connection and try again.", true); });
  });

  // The share of all members who have an event's stamp (shown once the event has ended).
  function share(e) {
    if (!e.stamped || new Date(e.ends_at) > new Date()) return "";
    var pct = e.stamped / Math.max(data.members.length, 1) * 100, whole = pct < 1 ? 0 : Math.round(pct);
    return " · " + (whole ? whole + "%" : "<1%") + " of members" + (whole <= 5 ? " · Ultra rare" : whole <= 15 ? " · Rare" : "");
  }
  // ---- change an event's stamp ----
  function openSwap(e) {
    var d = $("swapDialog"), box = $("swapPicker");
    $("swapFor").textContent = "Pick the stamp for " + e.name + "." + (e.stamped ? " The " + e.stamped + (e.stamped === 1 ? " member" : " members") + " who have it will see the new picture." : "");
    box.innerHTML = "";
    var all = (data.art || []).map(function (a) { return { key: a.key, label: a.name, src: a.src }; }).concat(eventBuiltIns());
    all.forEach(function (info) {
      box.appendChild(el("button", { class: "tile", type: "button", "aria-pressed": info.key === e.icon ? "true" : "false", "aria-checked": info.key === e.icon ? "true" : "false", title: info.label,
        on: { click: function () {
          api("event.stamp", { id: e.id, icon: info.key }).then(function (r) {
            if (r.error) { flash(r.error, true); return; }
            closeSwap(); flash(e.name + " now uses the " + info.label + " stamp."); load();
          });
        } } }, [thumb(info, "thumb", 18), el("span", { class: "nm", text: info.label })]));
    });
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function closeSwap() { var d = $("swapDialog"); if (d.close) d.close(); else d.removeAttribute("open"); }
  $("swapCancel").addEventListener("click", closeSwap);

  var AUD = { mixed: "Mixed", women: "Women only", men: "Men only" };
  // "Women only · Jeddah · + 2 picked", for an event's label.
  function whoText(e) {
    if (e.picked_only) return "Only " + e.can_see + (e.can_see === 1 ? " person" : " people") + " you picked";
    return [AUD[e.audience || "mixed"]].concat((e.city_list || []).length ? e.city_list.join(", ") : [], (e.people || []).length ? "+ " + e.people.length + " picked" : []).join(" · ");
  }
  // ---- who an event is for: gender, city and people picked by hand (k: "ev" the new event form, "es" settings) ----
  var who = { ev: { cities: [], people: [] }, es: { cities: [], people: [] } };
  function setWho(k, e) {
    $(k + "Aud").value = e ? (e.picked_only ? "picked" : e.audience || "mixed") : "mixed";
    who[k] = { cities: e ? (e.city_list || []).slice() : [], people: e ? (e.people || []).slice() : [] };
    $(k + "Find").value = ""; renderWho(k);
  }
  function whoBody(k) { return { audience: $(k + "Aud").value, cities: who[k].cities, people: who[k].people }; }
  function whoSees(k) {
    var aud = $(k + "Aud").value, w = who[k];
    return data.members.filter(function (m) {
      if (w.people.indexOf(m.id) >= 0) return true;
      if (aud === "picked" || (aud === "women" && m.gender === "male") || (aud === "men" && m.gender === "female")) return false;
      return !w.cities.length || m.cities.some(function (c) { return w.cities.indexOf(c) >= 0; });
    });
  }
  function renderWho(k) {
    if (!data) return;
    var only = $(k + "Aud").value === "picked", w = who[k], box = $(k + "Cities"), n = {}, none = 0;
    $(k + "CityBox").hidden = only; box.innerHTML = "";
    $(k + "FindL").textContent = only ? "WHO’S INVITED" : "ALSO ADD PEOPLE BY HAND (OPTIONAL)";
    data.members.forEach(function (m) { if (!m.cities.length) none++; m.cities.forEach(function (c) { n[c] = (n[c] || 0) + 1; }); });
    w.cities.forEach(function (c) { n[c] = n[c] || 0; });
    function chip(label, on, fn) { box.appendChild(el("button", { class: "chip", type: "button", "aria-pressed": on ? "true" : "false", text: label, on: { click: function () { fn(); renderWho(k); } } })); }
    chip("All cities", !w.cities.length, function () { w.cities = []; });
    Object.keys(n).sort(function (a, b) { return n[b] - n[a] || a.localeCompare(b); }).forEach(function (c) {
      var i = w.cities.indexOf(c);
      chip(c + " · " + n[c], i >= 0, function () { if (i >= 0) w.cities.splice(i, 1); else w.cities.push(c); });
    });
    var found = $(k + "Found"), chosen = $(k + "People"), q = $(k + "Find").value.trim().toLowerCase();
    found.innerHTML = ""; chosen.innerHTML = "";
    if (q) {
      var hits = data.members.filter(function (m) {
        return w.people.indexOf(m.id) < 0 && [m.name, m.full_name || "", m.no, String(m.number)].some(function (t) { return t.toLowerCase().indexOf(q) !== -1; });
      }).sort(function (a, b) { return (String(b.number) === q) - (String(a.number) === q); });
      hits.slice(0, 6).forEach(function (m) {
        found.appendChild(el("li", {}, [el("div", {}, [el("b", { text: m.full_name || m.name }), el("small", { text: m.no + (m.city ? " · " + m.city : "") })]),
          el("button", { class: "mini-btn", type: "button", text: "Pick", "aria-label": "Pick " + (m.full_name || m.name), on: { click: function () { w.people.push(m.id); $(k + "Find").value = ""; renderWho(k); $(k + "Find").focus(); } } })]));
      });
      if (!hits.length) found.appendChild(el("li", { text: "No other members match that." }));
      else if (hits.length > 6) found.appendChild(el("li", { text: (hits.length - 6) + " more. Keep typing to narrow it down." }));
    }
    data.members.filter(function (m) { return w.people.indexOf(m.id) >= 0; }).forEach(function (m) {
      chosen.appendChild(el("li", {}, [el("div", {}, [el("b", { text: m.full_name || m.name }), el("small", { text: m.no })]),
        el("button", { class: "mini-btn", type: "button", text: "Remove", "aria-label": "Remove " + (m.full_name || m.name), on: { click: function () { w.people = w.people.filter(function (x) { return x !== m.id; }); renderWho(k); } } })]));
    });
    var s = whoSees(k).length;
    $(k + "Reach").textContent = only && !s ? "Search and pick who’s invited. Nobody else will see this event."
      : s + " of " + data.members.length + " members will see this event." + (only ? " Nobody else will." : w.cities.length && none ? " " + none + (none === 1 ? " has" : " have") + " no city saved, so add them by hand if they should see it." : "");
  }
  ["ev", "es"].forEach(function (k) {
    $(k + "Aud").addEventListener("change", function () { renderWho(k); });
    $(k + "Find").addEventListener("input", function () { renderWho(k); });
    // Enter picks the first match; it never saves the form.
    $(k + "Find").addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter") return;
      ev.preventDefault(); var b = $(k + "Found").querySelector("button"); if (b) b.click();
    });
  });
  // Who a message about this event goes to by default. A limited event never defaults to everyone.
  function newsFor(e) { return e.going ? "coming:" + e.id : e.limited ? "invited:" + e.id : "all"; }
  // "9 women · 7 men · 2 not set" for a head count (members only).
  function genderSplit(total, women, men) {
    var unset = Math.max(total - women - men, 0);
    if (!total) return "";
    return women + (women === 1 ? " woman" : " women") + " · " + men + (men === 1 ? " man" : " men") + (unset ? " · " + unset + " gender not set" : "");
  }
  // Head count: members who tapped I'm in plus approved visa guests, against capacity.
  function headCount(e) {
    var total = e.going + e.guests, cap = e.capacity || 0;
    var max = Math.max(cap, total, 1);
    var bar = el("div", { class: "hc-bar", role: "img", "aria-label": total + " coming" + (cap ? " of " + cap : "") }, [
      el("span", { class: "hc-members", style: "width:" + (e.going / max * 100) + "%" }),
      el("span", { class: "hc-guests", style: "width:" + (e.guests / max * 100) + "%" })
    ]);
    var past = new Date(e.ends_at) < new Date();
    var bits = [e.going + (e.going === 1 ? " member" : " members"), e.guests + (e.guests === 1 ? " guest" : " guests")];
    if (e.guests_waiting) bits.push(e.guests_waiting + " visa" + (e.guests_waiting === 1 ? "" : "s") + " waiting");
    if (e.not_going) bits.push(e.not_going + " can’t make it");
    if (past || e.stamped || e.guests_in) bits.push(e.stamped + " stamped, " + e.guests_in + " guests checked in");
    return el("div", { class: "hc" }, [
      el("div", { class: "hc-top" }, [el("b", { class: "hc-num", text: String(total) }), el("span", { class: "hc-of", text: cap ? "of " + cap + " coming" + (total > cap ? " · over capacity" : "") : "coming" })]),
      bar,
      el("small", { text: bits.join(" · ") }),
      e.going ? el("small", { class: "hc-split", text: "Members: " + genderSplit(e.going, e.going_women || 0, e.going_men || 0) }) : null,
      el("small", { class: "hc-flags", text: (e.rsvp_open ? "RSVPs on" : "RSVPs off") + " · " + (e.visas_on ? "Visas on" : "Visas off") })
    ]);
  }
  // A personal invite: the link opens this event on their own page, ready for I'm in.
  function eventLink(e, r) {
    var m = data.members.filter(function (x) { return x.id === r.id; })[0];
    return m ? (data.publicOrigin || data.origin) + "/pass/" + m.secret + "?next=1&ev=" + e.id + "#ev" + e.id : null;
  }
  function inviteLink(e, r) {
    var link = eventLink(e, r);
    if (!link || !r.whatsapp) return null;
    return waLink(r.whatsapp, "Hey " + r.name.split(" ")[0] + ", it's Faisal from Clocked Out. " + e.name + " is on " + fmt.format(new Date(e.starts_at)) +
      ". Here's what it is, and where to say if you're in:\n\n" + link + "\n\nThis link is just for you, so please don't forward it.");
  }
  // Everyone who hasn't answered, each with their own invite. "Opened" lasts until the page reloads.
  var invited = {};
  function openInvites(e) {
    clearInterval(chatTimer);
    var body = $("guestBody"); body.innerHTML = "Loading…";
    $("guestTitle").textContent = "INVITE · " + e.name.toUpperCase();
    var d = $("guestDialog"); if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    api("event.guests", { id: e.id }).then(function (j) {
      body.innerHTML = "";
      if (j.error) { body.textContent = j.error; return; }
      var rows = j.silent || [];
      body.appendChild(el("p", { class: "hint", text: "Each message has that person's own link, which opens this event with I'm in. Nothing is sent until you press send in WhatsApp. People who've answered aren't listed." }));
      var find = el("input", { class: "input", type: "search", placeholder: "Search a name or number", "aria-label": "Search who to invite", autocomplete: "off" });
      var ul = el("ul", { class: "list" }), head = el("h4", { class: "sub", text: "NO ANSWER YET · " + rows.length });
      body.appendChild(find); body.appendChild(head); body.appendChild(ul);
      function draw() {
        var t = find.value.trim().toLowerCase();
        ul.innerHTML = "";
        var hits = rows.filter(function (r) { return !t || [r.full_name || "", r.name, r.no].some(function (x) { return x.toLowerCase().indexOf(t) !== -1; }); });
        hits.forEach(function (r) {
          var nm = r.full_name || r.name, wa = inviteLink(e, r), key = e.id + ":" + r.id;
          var send = wa ? el("a", { class: "mini-btn send", href: wa, target: "_blank", rel: "noopener", text: invited[key] ? "Opened \u2713" : "Invite on WhatsApp", "aria-label": "Invite " + nm + " on WhatsApp",
            on: { click: function () { invited[key] = true; send.textContent = "Opened \u2713"; } } }) : null;
          ul.appendChild(el("li", {}, [el("div", {}, [el("b", { text: nm }), el("small", { text: r.no + (r.whatsapp ? "" : " · no WhatsApp number") })]),
            el("div", { class: "row-btns", style: "display:flex;flex-wrap:wrap;gap:8px" }, [send, el("button", { class: "mini-btn", type: "button", text: "Copy link", "aria-label": "Copy " + nm + "'s link", on: { click: function () { copy(eventLink(e, r), nm + "'s link"); } } })])]));
        });
        if (!hits.length) ul.appendChild(el("li", { text: rows.length ? "Nobody here matches that. They may have answered already, or can't see this event." : "Everyone who can see this event has answered." }));
      }
      find.addEventListener("input", draw); draw();
    });
  }
  // A sidequest's chat. It refreshes while it's open; what you're typing in the pin stays.
  var chatTimer = null;
  function openChat(e) {
    var body = $("guestBody"); body.innerHTML = "Loading…";
    $("guestTitle").textContent = "CHAT · " + e.name.toUpperCase();
    var d = $("guestDialog"); if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    clearInterval(chatTimer);
    var pin, live, note, shut, busy = false;
    function run(op, extra) {
      busy = true;
      return api("event.chat", Object.assign({ id: e.id, op: op }, extra || {})).then(function (j) { busy = false; if (j.error) { if (!live) body.textContent = j.error; else note.textContent = j.error; } else draw(j); return j; }, function () { busy = false; });
    }
    function draw(j) {
      if (!live) {
        body.innerHTML = "";
        live = el("div", {}); note = el("p", { class: "hint", role: "status" });
        pin = el("textarea", { class: "input", id: "chatPinBox", maxlength: "140", rows: "2", placeholder: "Meet at the ticket gate, 7:45pm" }); pin.value = j.pin;
        var save = function (tell) {
          if (tell && !pin.value.trim()) { note.textContent = "Write the message first."; return; }
          run("pin", { pin: pin.value, notify: tell }).then(function (r) {
            if (r && !r.error) note.textContent = !r.sent ? "Saved." : "Saved. Notified " + r.sent.chat + " in the chat and " + r.sent.cards + " on their card." + (r.sent.missed ? " " + r.sent.missed + " couldn't be notified: message them on WhatsApp." : "");
          });
        };
        shut = el("button", { class: "mini-btn", type: "button", on: { click: function () { run(shut.dataset.op); } } });
        body.appendChild(el("div", { class: "field" }, [el("label", { for: "chatPinBox", text: "PINNED MESSAGE" }), pin]));
        body.appendChild(el("div", { class: "ev-actions" }, [
          el("button", { class: "mini-btn strong", type: "button", text: "Save and notify everyone", on: { click: function () { save(true); } } }),
          el("button", { class: "mini-btn", type: "button", text: "Just save", on: { click: function () { save(false); } } }), shut]));
        body.appendChild(note); body.appendChild(live);
      }
      shut.textContent = j.closed ? "Open the chat again" : "Close the chat"; shut.dataset.op = j.closed ? "open" : "close";
      live.innerHTML = "";
      live.appendChild(el("p", { class: "hint", text: (j.closed ? "Closed: nobody can open it right now. " : "") + "Members are told you can see this. Everything is deleted on " + j.gone + "." }));
      live.appendChild(el("p", {}, [el("b", { text: j.counts.here + " here · " + j.counts.way + " on the way · " + j.counts.late + " running late" })]));
      function list(title, rows, none, fn) {
        live.appendChild(el("h4", { class: "sub", text: title + " · " + rows.length }));
        var ul = el("ul", { class: "list" }); rows.forEach(function (r) { ul.appendChild(fn(r)); });
        if (!rows.length) ul.appendChild(el("li", { text: none })); live.appendChild(ul);
      }
      list("LATEST MESSAGES", j.items, "Nothing yet.", function (m) {
        return el("li", {}, [el("div", {}, [el("span", { style: "overflow-wrap:anywhere" }, [el("b", { text: m.who + " " }), el("span", { text: m.text })]), el("small", { text: m.at })]),
          el("button", { class: "mini-btn", type: "button", text: "Delete", "aria-label": "Delete " + m.who + "'s message", on: { click: function () { run("delete", { message_id: m.id }); } } })]);
      });
      list("PEOPLE GOING", j.people, "Nobody yet. They join by tapping I'm in.", function (p) {
        return el("li", {}, [el("div", {}, [el("b", { text: p.name }), el("small", { text: p.no + (p.removed ? " · taken out of the chat" : (p.status ? " · " + p.status : "") + (p.push ? " · notifications on" : " · notifications off")) })]),
          el("button", { class: "mini-btn", type: "button", text: p.removed ? "Let back in" : "Take out", on: { click: function () { if (p.removed || confirm("Take " + p.name + " out of the chat? They stay on the event.")) run(p.removed ? "restore" : "remove", { member_id: p.id }); } } })]);
      });
    }
    run("get");
    chatTimer = setInterval(function () { if (!d.open) { clearInterval(chatTimer); return; } if (!busy && !document.hidden && live) run("get"); }, 8000);
  }
  function openGuests(e) {
    clearInterval(chatTimer);
    var body = $("guestBody"); body.innerHTML = "Loading…";
    $("guestTitle").textContent = "WHO’S COMING · " + e.name.toUpperCase();
    var d = $("guestDialog"); if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    api("event.guests", { id: e.id }).then(function (j) {
      body.innerHTML = "";
      var going = (j.rsvps || []).filter(function (r) { return r.going; }), out = (j.rsvps || []).filter(function (r) { return !r.going; });
      function list(title, rows, fn) {
        body.appendChild(el("h4", { class: "sub", text: title + " · " + rows.length }));
        var ul = el("ul", { class: "list" });
        rows.forEach(function (r) { ul.appendChild(fn(r)); });
        if (!rows.length) ul.appendChild(el("li", { text: "Nobody yet." }));
        body.appendChild(ul);
      }
      var aud = e.audience || "mixed";
      function genderNote(r) {
        if (r.off_list) return " · \u26A0 not on the list";
        if (r.picked) return " · picked by you";
        if (aud === "women" && r.gender === "male") return " · \u26A0 marked male";
        if (aud === "men" && r.gender === "female") return " · \u26A0 marked female";
        if (!r.gender) return " · gender not set";
        return " · " + (r.gender === "female" ? "F" : "M");
      }
      if (aud !== "mixed") body.appendChild(el("p", { class: "msg", text: AUD[aud] + " event. Members marked as the other gender can’t see it or tap I’m in; anyone with no gender set is flagged below." }));
      list("MEMBERS COMING", going, function (r) {
        return el("li", {}, [el("div", {}, [el("b", { text: (r.full_name || r.name) }), el("small", { text: r.no + " · " + (r.tier === "inner" ? "\u2605 Inner Circle" : "Member") + genderNote(r) + (r.came ? " · came \u2713" : "") })]),
          r.whatsapp ? el("a", { class: "mini-btn", href: waLink(r.whatsapp), target: "_blank", rel: "noopener", text: "WhatsApp" }) : null]);
      });
      if (j.limited) list("NO ANSWER YET", j.silent || [], function (r) {
        return el("li", {}, [el("div", {}, [el("b", { text: r.full_name || r.name }), el("small", { text: r.no + genderNote(r) })]),
          r.whatsapp ? el("a", { class: "mini-btn", href: waLink(r.whatsapp), target: "_blank", rel: "noopener", text: "WhatsApp" }) : null]);
      });
      list("VISA GUESTS", j.visas || [], function (v) {
        return el("li", {}, [el("div", {}, [el("b", { text: v.guest_name }), el("small", { text: v.code + " · guest of " + v.sponsor_name + " (" + v.sponsor_no + ") · " + VISA_STATE[v.state] })])]);
      });
      list("CAN’T MAKE IT", out, function (r) { return el("li", {}, [el("div", {}, [el("b", { text: (r.full_name || r.name) }), el("small", { text: r.no })])]); });
    });
  }
  $("guestClose").addEventListener("click", function () { var d = $("guestDialog"); if (d.close) d.close(); else d.removeAttribute("open"); });
  // ---- event flyer: shrunk here to 1080 px wide before it's sent ----
  var flyers = { ev: null, es: null, nw: null }; // nw: the picture of a news story
  function showFlyer(k, src) { var i = $(k + "FlyerPrev"); if (src) i.src = src; else i.removeAttribute("src"); i.hidden = !src; if ($(k + "FlyerDel")) $(k + "FlyerDel").hidden = !src; }
  ["ev", "es", "nw"].forEach(function (k) {
    $(k + "Flyer").addEventListener("change", function () {
      var f = $(k + "Flyer").files[0]; if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = Math.min(1080, img.naturalWidth), c = document.createElement("canvas");
          c.width = w; c.height = Math.round(img.naturalHeight * w / img.naturalWidth);
          var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
          var q = 0.88, u = c.toDataURL("image/jpeg", q);
          while (u.length > 2600 * 1024 && q > 0.4) { q -= 0.12; u = c.toDataURL("image/jpeg", q); }
          flyers[k] = u; showFlyer(k, u);
        };
        img.onerror = function () { $(k + "Flyer").value = ""; flash("That flyer didn't open. Try a JPEG or PNG.", true); };
        img.src = reader.result;
      };
      reader.readAsDataURL(f);
    });
  });
  ["es", "nw"].forEach(function (k) { $(k + "FlyerDel").addEventListener("click", function () { flyers[k] = "remove"; $(k + "Flyer").value = ""; showFlyer(k, ""); }); });
  var esWhen = "", esWas = {};
  function openEvSettings(e) {
    esWas = e; flyers.es = null; $("esFlyer").value = ""; showFlyer("es", e.flyer_v ? "/api/photo?flyer=" + e.id + "&v=" + e.flyer_v : "");
    $("esAbout").value = e.about || ""; $("esPlace").value = e.place || ""; $("esMap").value = e.map_url || "";
    var J = function (d) { return new Date(new Date(d).getTime() + 3 * 3600e3).toISOString(); }; // Jeddah time
    $("esDate").value = J(e.starts_at).slice(0, 10); $("esStart").value = J(e.starts_at).slice(11, 16); $("esEnd").value = J(e.ends_at).slice(11, 16);
    esWhen = $("esDate").value + $("esStart").value + $("esEnd").value;
    $("esId").value = e.id; $("esCap").value = e.capacity || ""; $("esRsvp").checked = !!e.rsvp_open; $("esVisas").checked = !!e.visas_on; setWho("es", e);
    $("evSetTitle").textContent = "SETTINGS · " + e.name.toUpperCase();
    var d = $("evSetDialog"); if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function closeEvSettings() { var d = $("evSetDialog"); if (d.close) d.close(); else d.removeAttribute("open"); }
  $("esCancel").addEventListener("click", closeEvSettings);
  $("evSetForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var body = { id: $("esId").value, capacity: $("esCap").value, rsvp_open: $("esRsvp").checked, visas_on: $("esVisas").checked,
      about: $("esAbout").value, place: $("esPlace").value, map_url: $("esMap").value };
    Object.assign(body, whoBody("es"));
    if (flyers.es) body.flyer = flyers.es;
    if ($("esDate").value + $("esStart").value + $("esEnd").value !== esWhen) {
      body.starts_at = $("esDate").value + "T" + $("esStart").value + ":00+03:00";
      body.ends_at = ($("esEnd").value <= $("esStart").value ? nextDay($("esDate").value) : $("esDate").value) + "T" + $("esEnd").value + ":00+03:00";
    }
    api("event.settings", body).then(function (r) {
      if (r.error) return flash(r.error, true);
      var bits = [], was = esWas;
      if (body.starts_at) bits.push("it's now " + fmt.format(new Date(body.starts_at)));
      if (body.place !== (was.place || "") || body.map_url !== (was.map_url || "")) bits.push("the location is updated");
      if (body.flyer && body.flyer !== "remove") bits.push("there's a new flyer");
      closeEvSettings(); flash("Event settings saved. Members haven't been notified."); load();
      if (bits.length && confirm("Saved. Members haven't been notified.\n\nWrite them a notification about this change? You can edit it before it's sent.")) {
        draftNews(was.going ? "coming:" + was.id : body.audience === "picked" || body.cities.length ? "invited:" + was.id : "all", was.name + ": " + bits.join(", ") + ".", was.id);
      }
    });
  });

  function renderEvents() {
    var ul = $("eventList"); ul.innerHTML = "";
    var sel = $("stampEvent"); sel.innerHTML = "";
    var gDesigns = el("optgroup", { label: "A stamp from your library (no event)" }), gEvents = el("optgroup", { label: "From an event" });
    allDesigns().forEach(function (d) { gDesigns.appendChild(el("option", { value: "design:" + d.key, text: d.label })); });
    var mains = data.events.filter(function (e) { return !e.parent_id; });
    data.events.filter(function (e) { return e.parent_id; }).forEach(function (st) {
      var p = data.events.filter(function (e) { return e.id === st.parent_id; })[0];
      gEvents.appendChild(el("option", { value: st.id, text: (p ? p.name + " · " : "") + st.name + " (station)" }));
    });
    mains.forEach(function (e) {
      ul.appendChild(el("li", { class: "ev-li" }, [
        el("div", { class: "ev" }, [thumb(stampInfo(e.icon), "ev-thumb", 13),
          el("div", {}, [el("b", { text: e.name }), el("small", { text: fmt.format(new Date(e.starts_at)) + (e.place ? " · " + e.place : "") + " · " + e.stamped + " stamped" + share(e) }),
            el("span", { class: "aud-tag aud-" + (e.audience || "mixed"), text: whoText(e) }),
            e.limited && !e.picked_only ? el("small", { text: e.can_see + " members can see it" }) : null,
            stampInfo(e.icon) ? null : el("small", { class: "warn", text: "No stamp picture: members see a plain red ring. Tap Change stamp." })])]),
        headCount(e), e.stations ? stationLine(e) : null,
        el("div", { class: "ev-actions" }, [
          el("button", { class: "mini-btn strong", type: "button", text: e.stations ? "Stations & slots (" + e.stations + ")" : "Add stations & slots", on: { click: function () { openStations(e); } } }),
          e.stations ? el("button", { class: "mini-btn", type: "button", text: "Live", on: { click: function () { showTab("live", e.id); } } }) : null,
          e.rsvp_open && new Date(e.starts_at) > new Date() ? el("button", { class: "mini-btn send", type: "button", text: "Invite people", on: { click: function () { openInvites(e); } } }) : null,
          e.picked_only && new Date(e.ends_at).getTime() > Date.now() - 2 * 864e5 ? el("button", { class: "mini-btn", type: "button", text: "Chat", on: { click: function () { openChat(e); } } }) : null,
          el("button", { class: "mini-btn", type: "button", text: "Who’s coming", on: { click: function () { openGuests(e); } } }),
          el("button", { class: "mini-btn", type: "button", text: "Settings", on: { click: function () { openEvSettings(e); } } }),
          new Date(e.ends_at) > new Date() ? el("button", { class: "mini-btn", type: "button", text: "Notify", on: { click: function () { draftNews(newsFor(e), e.name + ": " + (e.rsvp_open && !e.going ? "are you in?" : ""), e.id); } } }) : null,
          el("button", { class: "mini-btn", type: "button", text: "Change stamp", on: { click: function () { openSwap(e); } } }),
          e.stamped ? null : el("button", { class: "mini-btn", type: "button", text: "Delete", on: { click: function () {
            if (!confirm("Delete " + e.name + "?")) return;
            api("event.delete", { id: e.id }).then(function (r) { if (r.error) flash(r.error, true); load(); });
          } } })
        ])
      ]));
      gEvents.appendChild(el("option", { value: e.id, text: e.name + " · " + fmt.format(new Date(e.starts_at)) }));
    });
    if (gDesigns.children.length) sel.appendChild(gDesigns);
    if (gEvents.children.length) sel.appendChild(gEvents);
    if (!mains.length) ul.appendChild(el("li", { text: "No events yet." }));
  }
  function renderHosts() {
    var ul = $("hostList"); ul.innerHTML = "";
    data.hosts.forEach(function (h) {
      ul.appendChild(el("li", {}, [
        el("div", {}, [el("b", { text: h.name }), el("small", { text: h.active ? "Can sign in" : "Switched off" })]),
        el("button", { class: "mini-btn", type: "button", text: h.active ? "Switch off" : "Switch on", on: { click: function () { api("host.toggle", { id: h.id }).then(load); } } })
      ]));
    });
    if (!data.hosts.length) ul.appendChild(el("li", { text: "No hosts yet. Add yourself first so you can test the scanner." }));
  }
  function copy(text, what) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
      function () { flash(what + " copied: " + text); },
      function () { prompt("Copy this " + what.toLowerCase() + ":", text); });
  }
  // ---- members tracker ----
  // A page holds 8 stamps. 6 or 7 on the current page = close to a reward;
  // a full page = reward ready (until their next stamp starts a new page).
  var view = { filter: "all", query: "" };
  function progress(total) {
    var onPage = total === 0 ? 0 : ((total - 1) % 8) + 1;
    var s = { onPage: onPage, page: total === 0 ? 1 : Math.floor((total - 1) / 8) + 1, key: "none", label: "No stamps yet" };
    if (total > 0 && onPage === 8) { s.key = "ready"; s.label = "Reward ready"; }
    else if (onPage >= 6) { s.key = "close"; s.label = "Close to reward"; }
    else if (total > 0) { s.key = "collecting"; s.label = "Collecting"; }
    return s;
  }
  var joinedFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  function dateOnly(d) { return d ? String(d).slice(0, 10) : ""; }
  function joinedText(d) { var s = dateOnly(d); return s ? joinedFmt.format(new Date(s + "T00:00:00Z")) : ""; }
  // WhatsApp needs the full international number: 05x xxx xxxx -> 9665x..., 00... -> ...
  function waNumber(phone) {
    var d = String(phone || "").replace(/[^\d]/g, "");
    if (/^05\d{8}$/.test(d)) d = "966" + d.slice(1);
    else if (/^5\d{8}$/.test(d)) d = "966" + d;
    else if (/^00/.test(d)) d = d.slice(2);
    return d;
  }
  function waLink(phone, text) { return "https://wa.me/" + waNumber(phone) + (text ? "?text=" + encodeURIComponent(text) : ""); }
  // The message that goes with a member's card link. It says who's writing and why before
  // the link, because members thought the earlier version was a scam.
  function cardMessage(m, link) {
    var first = String(m.full_name || m.name || "").trim().split(/\s+/)[0] || "there";
    var why = m.tier === "inner" ? "You signed up for our Inner Circle, so I've made your member card." : "You're a Clocked Out member, so I've made your member card.";
    var apple = data.apple && data.apple.ready, google = data.google && data.google.ready && data.google.mode === "on";
    var home = "save the page to your Home Screen and show the QR code at the door.";
    // One message for both phones: the page shows each phone its own button.
    var how = "iPhone: " + (apple ? "tap \u201cAdd to Apple Wallet\u201d." : home) + "\n" +
      "Android: " + (google ? "tap \u201cAdd to Google Wallet\u201d." : home);
    return "Hey " + first + ", it's Faisal Nejaim, founder of Clocked Out. " + why + " You're number CO-" + ("000" + m.number).slice(-4) + ".\n\n" +
      "It's a digital ID that lives on your phone. We scan it at events to give you your stamps.\n\n" +
      "Open your link on your phone:\n" + link + "\n\n" + how + "\n\n" +
      (m.has_photo ? "" : "Add your photo while you're there.\n\n") +
      "The link is personal to you, so please don't forward it.\n\n" +
      "If you'd rather check first, type weareclockedout.com into your browser and you'll see it's the same site. You can also reply here and I'll send you a voice note.\n\n" +
      "Log off. Show face.\nFaisal";
  }
  function sentText(m) { return m.card_sent_at ? "Card sent " + new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", day: "numeric", month: "short" }).format(new Date(m.card_sent_at)) : ""; }
  function sendCard(m, link) {
    // Open WhatsApp first: phones only allow a new window straight from the tap.
    window.open(waLink(m.whatsapp, cardMessage(m, link)), "_blank", "noopener");
    api("member.sent", { id: m.id }).then(function (r) {
      if (r.error) { flash(r.error, true); return; }
      m.card_sent_at = r.card_sent_at; renderMembers();
    });
  }

  var FILTERS = [["all", "Everyone"], ["inner", "\u2605 Inner Circle"], ["member", "Members"], ["close", "Close to reward"], ["ready", "Reward ready"], ["none", "No stamps yet"], ["nophoto", "No photo yet"], ["nofact", "No weird fact yet"], ["notsent", "Card not sent"], ["women", "Women"], ["men", "Men"], ["nogender", "Gender not set"]];
  function renderChips(counts) {
    var box = $("chips"); box.innerHTML = "";
    FILTERS.forEach(function (f) {
      box.appendChild(el("button", { class: "chip", type: "button", "aria-pressed": view.filter === f[0] ? "true" : "false",
        text: f[1] + " · " + counts[f[0]], on: { click: function () { view.filter = f[0]; renderMembers(); } } }));
    });
  }
  // The member's card as they chose it: red (the default) or white, with their tier at the top.
  function cardPicture(m) {
    var red = m.card_colour !== "white";
    var pic = el("img", { class: "strip", loading: "lazy", alt: "Card picture for " + m.name + (red ? ", red card" : ", white card"),
      src: "/api/photo?c=" + m.code + "&strip=2&v=" + encodeURIComponent(String(m.pass_updated_at || m.stamps)) });
    return el("div", { class: "mini-card" + (red ? " red" : " white") }, [
      el("div", { class: "mini-head" }, [el("span", { class: "mini-brand", text: "CLOCKED OUT" }), el("span", { class: "mini-tier", text: m.tier === "inner" ? "\u2605 INNER CIRCLE" : "MEMBER" })]),
      pic
    ]);
  }
  function renderMembers() {
    var tb = $("memberRows"); tb.innerHTML = "";
    var counts = { all: 0, inner: 0, member: 0, close: 0, ready: 0, none: 0, nophoto: 0, nofact: 0, notsent: 0, women: 0, men: 0, nogender: 0 }, stamps = 0;
    var rows = data.members.map(function (m) {
      var p = progress(m.stamps);
      counts.all++; stamps += m.stamps; counts[m.tier === "inner" ? "inner" : "member"]++;
      if (p.key === "close") counts.close++;
      if (p.key === "ready") counts.ready++;
      if (m.stamps === 0) counts.none++;
      if (!m.has_photo) counts.nophoto++;
      if (!m.weird_fact) counts.nofact++;
      if (!m.card_sent_at) counts.notsent++;
      counts[m.gender === "female" ? "women" : m.gender === "male" ? "men" : "nogender"]++;
      return { m: m, p: p };
    });
    $("stMembers").textContent = counts.all; $("stStamps").textContent = stamps;
    $("stClose").textContent = counts.close; $("stReady").textContent = counts.ready;
    renderChips(counts);
    var q = view.query.trim().toLowerCase();
    var shown = rows.filter(function (r) {
      var f = view.filter, m = r.m;
      if (f === "inner" && m.tier !== "inner") return false;
      if (f === "member" && m.tier === "inner") return false;
      if (f === "close" && r.p.key !== "close") return false;
      if (f === "ready" && r.p.key !== "ready") return false;
      if (f === "none" && m.stamps !== 0) return false;
      if (f === "nophoto" && m.has_photo) return false;
      if (f === "nofact" && m.weird_fact) return false;
      if (f === "notsent" && m.card_sent_at) return false;
      if (f === "women" && m.gender !== "female") return false;
      if (f === "men" && m.gender !== "male") return false;
      if (f === "nogender" && m.gender) return false;
      if (!q) return true;
      return [m.name, m.full_name || "", m.no, String(m.number)].some(function (t) { return t.toLowerCase().indexOf(q) !== -1; });
    });
    shown.forEach(function (r) {
      var m = r.m, p = r.p;
      var site = data.publicOrigin || data.origin;
      var cardLink = site + "/pass/" + m.secret, pageLink = site + "/m/" + m.ref;
      var bar = el("span", { class: "bar", "aria-hidden": "true" }, [el("span", { class: "fill " + p.key, style: "width:" + Math.round(p.onPage / 8 * 100) + "%" })]);
      tb.appendChild(el("tr", { class: p.key === "close" || p.key === "ready" ? "hot" : "" }, [
        el("td", { class: "mono" }, [m.no, el("span", { class: "tier " + (m.tier === "inner" ? "inner" : "member"), text: m.tier === "inner" ? "\u2605 IC" : "MEMBER" })]),
        el("td", {}, [
          el("b", { text: m.full_name || m.name }),
          el("small", { text: "Card: " + m.name + (m.phones ? " · on " + m.phones + (m.phones === 1 ? " iPhone" : " iPhones") : "") + (m.android ? " · on Android" : "") + (m.city ? " · " + m.city : "") + " · " + (m.gender === "female" ? "Female" : m.gender === "male" ? "Male" : "Gender not set") }),
          m.whatsapp ? el("a", { class: "wa", href: waLink(m.whatsapp), target: "_blank", rel: "noopener", text: "WhatsApp " + m.whatsapp }) : null,
          m.weird_fact ? el("small", { class: "fact", text: "Weird fact: " + m.weird_fact }) : null
        ]),
        el("td", { text: joinedText(m.clocked_in) }),
        el("td", { class: "wants", text: m.wants || "Not shared yet" }),
        el("td", {}, [el("div", { class: "prog" }, [el("span", { class: "mono", text: p.onPage + "/8" + (p.page > 1 ? " · page " + p.page : "") }), bar])]),
        el("td", {}, [el("span", { class: "status " + p.key, text: p.label })]),
        el("td", {}, [cardPicture(m)]),
        el("td", {}, [el("div", { class: "row-actions" }, [
          el("div", { class: "links" }, [
            el("button", { class: "mini-btn", type: "button", text: "Edit", on: { click: function () { editMember(m); } } }),
            el("button", { class: "mini-btn", type: "button", text: "Stamps", on: { click: function () { openMember = m; showStamps(m); } } }),
            el("button", { class: "mini-btn del", type: "button", text: "Delete", "aria-label": "Delete " + (m.full_name || m.name), on: { click: function () { deleteMember(m); } } })
          ]),
          m.whatsapp
            ? el("button", { class: "mini-btn send" + (m.card_sent_at ? " sent" : ""), type: "button",
                text: m.card_sent_at ? "Send again on WhatsApp" : "Send card on WhatsApp",
                "aria-label": "Send " + (m.full_name || m.name) + " their card on WhatsApp", on: { click: function () { sendCard(m, cardLink); } } })
            : el("small", { class: "muted", text: "No WhatsApp number: copy the card link" }),
          m.card_sent_at ? el("small", { class: "sent-note", text: sentText(m) }) : null,
          el("div", { class: "text-links" }, [
            el("button", { class: "linkish", type: "button", text: "Notify", "aria-label": "Notify " + (m.full_name || m.name), on: { click: function () { notifyMember(m); } } }),
            el("button", { class: "linkish", type: "button", text: "Copy card link", on: { click: function () { copy(cardLink, "Card link"); } } }),
            el("a", { class: "linkish", href: pageLink, target: "_blank", rel: "noopener", text: "Public page" }),
            onTestSite() ? el("a", { class: "linkish", href: data.origin + "/pass/" + m.secret, target: "_blank", rel: "noopener", text: "Card page (test site)" }) : null
          ])
        ])])
      ]));
    });
    if (!data.members.length) tb.appendChild(el("tr", {}, [el("td", { colspan: "8", text: "No members yet. Import your Inner Circle sign-ups further down this page." })]));
    else if (!shown.length) tb.appendChild(el("tr", {}, [el("td", { colspan: "8", text: view.filter === "close" ? "Nobody is close to a reward yet." : view.filter === "ready" ? "No rewards are ready yet." : "No members match that." })]));
  }
  $("mSearch").addEventListener("input", function () { view.query = $("mSearch").value; renderMembers(); });

  // On app.weareclockedout.com, before the new pages are on the live site,
  // these extra links open them here instead.
  function onTestSite() { return data.origin && data.publicOrigin && data.origin !== data.publicOrigin; }

  // ---- visas ----
  var VISA_STATE = { waiting: "Waiting for you", valid: "Approved", used: "Came \u2713", expired: "Approved, didn\u2019t come", rejected: "Declined", lapsed: "Lapsed (not approved in time)" };
  var dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short" });
  function renderVisas() {
    var box = $("visaModeChips"); box.innerHTML = "";
    [["approve", "I approve each one"], ["auto", "Just tell me (approved straight away)"]].forEach(function (o) {
      box.appendChild(el("button", { class: "chip", type: "button", "aria-pressed": data.visaMode === o[0] ? "true" : "false", text: o[1], on: { click: function () {
        if (data.visaMode === o[0]) return;
        api("visa.mode", { mode: o[0] }).then(function (r) { if (r.error) return flash(r.error, true); flash(o[0] === "auto" ? "Visas are now approved straight away. They still show here." : "You'll approve every visa from now on."); load(); });
      } } }));
    });
    var all = data.visas || [], waiting = all.filter(function (v) { return v.state === "waiting"; });
    $("visaCount").textContent = waiting.length ? waiting.length + " waiting" : "";
    var ul = $("visaWaiting"); ul.innerHTML = "";
    waiting.forEach(function (v) {
      var a = v.allowance || {};
      var flags = [];
      if (v.guest_visits >= v.guest_limit) flags.push(el("small", { class: "warn", text: "This guest has already come on a visa " + v.guest_visits + " times. Your call whether to invite them to join instead (only you see this)." }));
      else if (v.guest_visits) flags.push(el("small", { text: "This guest has come on a visa " + v.guest_visits + " time before." }));
      ul.appendChild(el("li", { class: "visa-li" }, [
        el("div", {}, [
          el("b", { text: v.guest_name + " \u2192 " + v.event_name }),
          el("small", { text: "Guest of " + (v.sponsor_full || v.sponsor_name) + " (" + v.sponsor_no + ", " + (v.tier === "inner" ? "\u2605 Inner Circle" : "Member") + ") · " + dayFmt.format(new Date(v.starts_at)) + " · " + v.code }),
          el("small", { text: "Guest WhatsApp " + (v.guest_whatsapp || "?") + " · sponsor has " + a.left + " of " + a.total + " visas left this quarter" })
        ].concat(flags)),
        el("div", { class: "ev-actions" }, [
          el("button", { class: "mini-btn approve", type: "button", text: "Approve", on: { click: function () { decide(v, true); } } }),
          el("button", { class: "mini-btn", type: "button", text: "Decline", on: { click: function () { decide(v, false); } } })
        ])
      ]));
    });
    if (!waiting.length) ul.appendChild(el("li", { text: data.visaMode === "auto" ? "Nothing to approve: visas are approved straight away." : "No visa requests waiting." }));
    var ul2 = $("visaAll"); ul2.innerHTML = "";
    $("visaAllSum").textContent = "All visas · " + all.length;
    all.forEach(function (v) {
      ul2.appendChild(el("li", {}, [
        el("div", {}, [el("b", { text: v.guest_name + " · " + v.code }), el("small", { text: v.event_name + " · " + dayFmt.format(new Date(v.starts_at)) + " · guest of " + v.sponsor_name + " (" + v.sponsor_no + ")" })]),
        el("div", { class: "ev-actions" }, [el("span", { class: "vstate " + v.state, text: VISA_STATE[v.state] || v.state }),
          v.state === "valid" ? el("button", { class: "linkish", type: "button", text: "Copy visa link", on: { click: function () { copy(v.link, "Visa link"); } } }) : null,
          v.state !== "waiting" && v.state !== "rejected" && onTestSite() ? el("a", { class: "linkish", href: data.origin + "/v/" + v.token, target: "_blank", rel: "noopener", text: "Open (test site)" }) : null])
      ]));
    });
    if (!all.length) ul2.appendChild(el("li", { text: "No visas yet." }));
  }
  function decide(v, yes) {
    if (!yes && !confirm("Decline " + v.guest_name + "'s visa? " + v.sponsor_name + " sees \u201cNot this time\u201d on their card page, with no reason. It doesn't count toward their visas.")) return;
    api("visa.decide", { id: v.id, approve: yes }).then(function (r) {
      if (r.error) return flash(r.error, true);
      flash(yes ? "Approved. " + v.sponsor_name + " can now send " + v.guest_name + " the visa from their card page." : "Declined.");
      load();
    });
  }

  // ---- invite links ----
  var INVITE_STATE = { open: "Not used yet", used: "Joined", expired: "Expired", revoked: "Switched off" };
  function inviteMessage(i) {
    return "Hey " + i.first_name + ", I'd love you to join Clocked Out: easy plans with new people in Jeddah, light on time, money and effort.\n\n" +
      "Here's your personal invite. It's just for you and works once:\n" + i.link + "\n\nLog off. Show face.";
  }
  function renderInvites() {
    var ul = $("inviteList"); ul.innerHTML = "";
    (data.invites || []).forEach(function (i) {
      var exp = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", day: "numeric", month: "short" }).format(new Date(i.expires_at));
      var detail = i.state === "used" ? "Joined as " + (i.joined_name || "?") + (i.member_number ? " · CO-" + ("000" + i.member_number).slice(-4) : " · test or waiting for the sheet")
        : i.state === "open" ? "Works until " + exp : INVITE_STATE[i.state];
      ul.appendChild(el("li", {}, [
        el("div", {}, [el("b", { text: i.first_name }), el("small", { text: detail })]),
        el("div", { class: "ev-actions" }, i.state === "open" ? [
          el("a", { class: "mini-btn send", href: "https://wa.me/?text=" + encodeURIComponent(inviteMessage(i)), target: "_blank", rel: "noopener", text: "Send on WhatsApp" }),
          el("button", { class: "mini-btn", type: "button", text: "Copy link", on: { click: function () { copy(i.link, "Invite link"); } } }),
          onTestSite() ? el("a", { class: "mini-btn", href: data.origin + "/join/" + i.token, target: "_blank", rel: "noopener", text: "Try it (test site)" }) : null,
          el("button", { class: "mini-btn", type: "button", text: "Switch off", on: { click: function () {
            if (!confirm("Switch off " + i.first_name + "'s invite link? It stops working straight away.")) return;
            api("invite.revoke", { id: i.id }).then(function (r) { if (r.error) flash(r.error, true); load(); });
          } } })
        ] : [el("span", { class: "vstate " + i.state, text: INVITE_STATE[i.state] })])
      ]));
    });
    if (!(data.invites || []).length) ul.appendChild(el("li", { text: "No invite links yet." }));
  }
  $("inviteForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    api("invite.create", { first_name: $("invName").value, days: $("invDays").value }).then(function (r) {
      if (r.error) return flash(r.error, true);
      $("invName").value = "";
      flash("Invite link made for " + r.invite.first_name + ". Send it on WhatsApp from the list.");
      load();
    });
  });

  // ---- automatic sync from the sign-up sheet ----
  function renderSync() {
    var s = data.sheetSync, st = $("syncStatus");
    if (!s) return;
    $("syncUrl").value = s.url; $("syncKey").value = s.key;
    if (!s.lastContact) {
      st.className = "msg"; st.textContent = "Not connected yet: the sheet hasn't sent anything. Follow the set-up steps for the sheet's sync script.";
    } else {
      var t = "Connected. The sheet last sent changes " + fmt.format(new Date(s.lastContact)) + ".";
      if (s.lastAdded) t += " Last new member" + (s.lastAdded.names.length > 1 ? "s" : "") + ": " + s.lastAdded.names.join(", ") + " (" + fmt.format(new Date(s.lastAdded.at)) + ").";
      st.className = "msg"; st.textContent = t;
    }
    var ul = $("syncSkipped"); ul.innerHTML = ""; ul.hidden = !s.skipped.length;
    s.skipped.forEach(function (k) { ul.appendChild(el("li", {}, [el("div", {}, [el("b", { text: "Not added: #" + k.number + " " + k.name }), el("small", { text: k.why + "." })])])); });
  }
  $("syncShow").addEventListener("click", function () {
    var k = $("syncKey"), show = k.type === "password";
    k.type = show ? "text" : "password"; $("syncShow").textContent = show ? "Hide key" : "Show key";
  });
  $("syncCopy").addEventListener("click", function () {
    var k = $("syncKey").value;
    (navigator.clipboard ? navigator.clipboard.writeText(k) : Promise.reject()).then(function () { flash("Sync key copied."); },
      function () { $("syncKey").type = "text"; $("syncKey").select(); flash("Press Ctrl+C (or Cmd+C) to copy the key."); });
  });

  // ---- import the sign-up sheet (CSV from Google Sheets) ----
  var importRows = [];
  function parseCSV(text) {
    var rows = [], row = [], cell = "", i = 0, inQ = false;
    text = String(text).replace(/^\uFEFF/, "");
    for (; i < text.length; i++) {
      var c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
        else cell += c;
      } else if (c === '"') inQ = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = ""; if (row.some(function (x) { return x.trim() !== ""; })) rows.push(row); row = [];
      } else cell += c;
    }
    row.push(cell); if (row.some(function (x) { return x.trim() !== ""; })) rows.push(row);
    return rows;
  }
  // The day they signed up, in Jeddah time, from the sheet's UTC column.
  function jeddahDay(utc) {
    var t = new Date(String(utc || "").trim());
    if (isNaN(t)) return "";
    return new Date(t.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  }
  // "najia hamzah" -> "Najia Hamzah"; names already capitalised stay as typed.
  function niceFull(s) {
    return String(s || "").trim().replace(/\s+/g, " ").split(" ").map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" ");
  }
  function signupRows(text) {
    var all = parseCSV(text);
    if (all.length < 2) return { error: "That file is empty." };
    var head = all[0].map(function (h) { return h.trim().toLowerCase(); });
    function col(names) { for (var n = 0; n < names.length; n++) { var k = head.indexOf(names[n]); if (k !== -1) return k; } return -1; }
    var cNum = col(["member #", "member", "member no.", "number"]), cName = col(["full name", "first name", "name"]);
    var cUtc = col(["signed up (utc)"]), cWa = col(["whatsapp"]), cWants = col(["wants to try"]), cGender = col(["gender"]), cCity = col(["city"]);
    if (cNum === -1 || cName === -1) return { error: "This doesn't look like the sign-up sheet: it needs the \"Member #\" and name columns." };
    var rows = all.slice(1).map(function (r) {
      return { number: (r[cNum] || "").trim(), full_name: niceFull(r[cName]),
        clocked_in: cUtc === -1 ? "" : jeddahDay(r[cUtc]), whatsapp: cWa === -1 ? "" : (r[cWa] || "").trim(), wants: cWants === -1 ? "" : (r[cWants] || "").trim(), gender: cGender === -1 ? "" : (r[cGender] || "").trim(), city: cCity === -1 ? "" : (r[cCity] || "").trim() };
    }).filter(function (r) { return r.number || r.full_name; });
    return { rows: rows };
  }
  $("importFile").addEventListener("change", function () {
    var f = $("importFile").files[0]; importRows = []; $("importBtn").disabled = true; $("importSkipped").hidden = true;
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var r = signupRows(reader.result), info = $("importInfo");
      info.hidden = false;
      if (r.error) { info.className = "msg error"; info.textContent = r.error; return; }
      importRows = r.rows;
      var first = importRows[0], last = importRows[importRows.length - 1];
      info.className = "msg";
      info.textContent = importRows.length + " sign-ups found, from #" + first.number + " " + first.full_name + " to #" + last.number + " " + last.full_name + ". Press Import to add them.";
      $("importBtn").disabled = !importRows.length;
    };
    reader.readAsText(f);
  });
  $("importForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!importRows.length) return;
    var btn = $("importBtn"), info = $("importInfo"), total = { created: 0, updated: 0, skipped: [] }, i = 0;
    btn.disabled = true;
    function next() {
      if (i >= importRows.length) return done();
      info.className = "msg"; info.textContent = "Importing… " + i + " of " + importRows.length;
      api("member.import", { rows: importRows.slice(i, i + 25) }).then(function (r) {
        if (r.error || r._status !== 200) { info.className = "msg error"; info.textContent = (r.error || "The import stopped.") + " " + total.created + " added so far; import again to carry on."; btn.disabled = false; load(); return; }
        total.created += r.created; total.updated += r.updated; total.skipped = total.skipped.concat(r.skipped || []);
        i += 25; next();
      }, function () { info.className = "msg error"; info.textContent = "Lost the connection. Import again to carry on; nobody gets added twice."; btn.disabled = false; });
    }
    function done() {
      info.className = "msg"; 
      info.textContent = "Done: " + total.created + " added, " + total.updated + " updated" + (total.skipped.length ? ", " + total.skipped.length + " skipped (below)." : ".");
      var ul = $("importSkipped"); ul.innerHTML = ""; ul.hidden = !total.skipped.length;
      total.skipped.forEach(function (s) { ul.appendChild(el("li", {}, [el("div", {}, [el("b", { text: "#" + s.number + " " + s.name }), el("small", { text: s.why })])])); });
      importRows = []; $("importForm").reset(); load();
    }
    next();
  });

  function showStamps(m) {
    $("stampPanel").hidden = false;
    $("stampTitle").textContent = "STAMPS · " + m.name.toUpperCase() + " · " + m.no;
    api("member.stamps", { id: m.id }).then(function (j) {
      var ul = $("stampList"); ul.innerHTML = "";
      (j.stamps || []).forEach(function (s) {
        ul.appendChild(el("li", {}, [
          el("div", {}, [el("b", { text: s.name + (s.times > 1 ? " ×" + s.times : "") }), el("small", { text: fmt.format(new Date(s.stamped_at)) + (s.kind === "hand" ? " · given by hand" : "") })]),
          s.times > 1 ? el("button", { class: "mini-btn", type: "button", text: "Take one back", on: { click: function () {
            if (!confirm("Take one " + s.name + " back from " + m.name + "? They'll have " + (s.times - 1) + " left.")) return;
            api("stamp.takeback", { member_id: m.id, event_id: s.event_id }).then(function (r) {
              flash(r.error || "Took one back." + (r.level ? " Their " + r.level.name + " went with it." : ""), !!r.error); load();
            });
          } } }) : null,
          el("button", { class: "mini-btn", type: "button", text: s.times > 1 ? "Remove all" : "Remove", on: { click: function () {
            if (!confirm("Remove " + (s.times > 1 ? "all " + s.times + " " + s.name + " stamps" : "the " + s.name + " stamp") + " from " + m.name + "?")) return;
            api("stamp.remove", { member_id: m.id, event_id: s.event_id }).then(load);
          } } })
        ]));
      });
      if (!(j.stamps || []).length) ul.appendChild(el("li", { text: "No stamps yet." }));
      var hs = $("stampHistory"); hs.innerHTML = "";
      (j.history || []).forEach(function (h) {
        var minus = h.kind === "removed" || h.kind === "taken back";
        hs.appendChild(el("li", { class: minus ? "minus" : "" }, [
          el("b", { text: h.stamp + (h.times > 1 ? " ×" + h.times : "") + (h.kind === "given" ? "" : " · " + h.kind) }),
          el("small", { text: fmt.format(new Date(h.at)) + (h.by_name ? " · " + h.by_name : "") }),
          h.note ? el("small", { class: "fact", text: h.note }) : null
        ]));
      });
      if (!(j.history || []).length) hs.appendChild(el("li", { text: "Nothing yet. Every stamp they get is listed here with its date." }));
    });
    $("stampPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("stampAddForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!openMember) return;
    var v = $("stampEvent").value;
    if (v.indexOf("design:") === 0) {
      api("stamp.give", { icon: v.slice(7), member_ids: [openMember.id] }).then(function (r) {
        flash(r.error || (r.added ? "Stamp added." + levelText(r.levels) : "They already have that stamp."), !!r.error);
        load();
      });
      return;
    }
    api("stamp.add", { member_id: openMember.id, event_id: v }).then(function (r) {
      flash(r.added ? "Stamp added." : r.reason === "already" ? "They already have that stamp." : (r.error || "Didn't save."), !r.added && r.reason !== "already");
      load();
    });
  });

  // ---- stamps tab: the library, uploading many at once, and giving stamps by hand ----
  function openDlg(d) { if (d.showModal) d.showModal(); else d.setAttribute("open", ""); }
  function closeDlg(d) { if (d.open) { if (d.close) d.close(); else d.removeAttribute("open"); } }
  // Every design: uploads (newest first), then the built-in ones.
  function allDesigns() {
    return (data.art || []).map(function (a) { return { key: a.key, label: a.name, src: a.src, holders: a.holders || 0, used: a.used || 0, art: a }; })
      .concat((data.builtIns || []).map(function (b) { return { key: b.key, label: b.label, src: b.src, holders: b.holders || 0, used: 0, builtIn: true, byHand: b.byHand }; }));
  }
  function renderLibrary() {
    var grid = $("libGrid"); grid.innerHTML = "";
    var designs = allDesigns();
    $("libCount").textContent = designs.length + (designs.length === 1 ? " stamp" : " stamps");
    designs.forEach(function (d) {
      var bits = [d.holders ? d.holders + (d.holders === 1 ? " member has it" : " members have it") : "Nobody has it yet"];
      if (d.used) bits.push("on " + d.used + (d.used === 1 ? " event" : " events"));
      var ser = data.series || {}, goldOf = Object.keys(ser).filter(function (k) { return ser[k].gold === d.key; })[0];
      if (ser[d.key]) bits.push("10 " + ser[d.key].noun + ", the 10th brings " + ser[d.key].goldName);
      else if (goldOf) bits.push("earned with 10 × " + ser[goldOf].name);
      else if (d.builtIn) bits.push("built in");
      if (d.art && d.art.repeats) {
        var up = (data.art || []).filter(function (a) { return a.id === d.art.level_to; })[0];
        bits.push(up ? "repeats, every " + d.art.level_at + " earns " + up.name : "repeats");
      }
      var actions = [el("button", { class: "mini-btn", type: "button", text: "Give by hand", on: { click: function () {
        givePick = d.key; renderGive(); $("giveBox").scrollIntoView({ behavior: "smooth", block: "start" });
      } } })];
      if (d.art) actions.push(el("button", { class: "mini-btn", type: "button", text: "Rename", on: { click: function () {
        var name = prompt("New name for this stamp (members see it under the stamp):", d.label);
        if (name == null || !name.trim() || name.trim() === d.label) return;
        api("art.rename", { id: d.art.id, name: name.trim() }).then(function (r) { if (r.error) flash(r.error, true); else flash("Renamed to " + name.trim() + "."); load(); });
      } } }));
      if (d.art) actions.push(el("button", { class: "mini-btn", type: "button", text: "Repeats", on: { click: function () { openRepeats(d.art); } } }));
      if (d.art && !d.used && !d.holders) actions.push(el("button", { class: "mini-btn del", type: "button", text: "Delete", on: { click: function () {
        if (!confirm("Delete the " + d.label + " stamp from your library?")) return;
        api("art.delete", { id: d.art.id }).then(function (r) { if (r.error) flash(r.error, true); else flash("Stamp deleted."); load(); });
      } } }));
      grid.appendChild(el("div", { class: "lib-card" }, [
        el("div", { class: "lib-pic" }, [el("img", { src: d.src, alt: "", loading: "lazy" })]),
        el("b", { text: d.label }), el("small", { text: bits.join(" · ") }),
        el("div", { class: "lib-actions" }, actions)
      ]));
    });
    if (!designs.length) grid.appendChild(el("p", { class: "hint", text: "No stamps yet. Upload your designs to start the library." }));
  }

  // Stamps members can collect more than once, and the rare one they lead to.
  var repArt = null;
  function openRepeats(a) {
    repArt = a;
    $("repTitle").textContent = "REPEATS · " + a.name.toUpperCase();
    $("repOn").checked = !!a.repeats; $("repAt").value = a.level_at || 10; $("repMsg").hidden = true;
    var sel = $("repTo"); sel.innerHTML = "";
    sel.appendChild(el("option", { value: "", text: "None, just count them" }));
    (data.art || []).forEach(function (x) { if (x.id !== a.id && !x.level_to) sel.appendChild(el("option", { value: String(x.id), text: x.name })); });
    sel.value = a.level_to ? String(a.level_to) : "";
    drawRepeats(); openDlg($("repDialog"));
  }
  function drawRepeats() {
    var to = $("repTo"), n = parseInt($("repAt").value, 10) || 10;
    $("repMore").hidden = !$("repOn").checked; $("repAtBox").hidden = !to.value;
    $("repSay").textContent = to.value ? "At " + n + " they get " + to.options[to.selectedIndex].text + " by itself. At " + n * 2 + " it becomes ×2." : "";
  }
  ["repOn", "repTo", "repAt"].forEach(function (id) { $(id).addEventListener("input", drawRepeats); });
  $("repCancel").addEventListener("click", function () { closeDlg($("repDialog")); });
  $("repForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    api("art.repeat", { id: repArt.id, repeats: $("repOn").checked, level_to: $("repTo").value, level_at: $("repAt").value }).then(function (r) {
      if (r.error) { $("repMsg").textContent = r.error; $("repMsg").hidden = false; return; }
      closeDlg($("repDialog")); flash("Saved for " + repArt.name + "."); load();
    });
  });

  // Upload many stamps at once: each is trimmed, its plain background made
  // see-through (unless it already is), and named from its file name.
  var bulk = [];
  $("libUpload").addEventListener("click", function () { $("libFiles").value = ""; $("libFiles").click(); });
  $("libFiles").addEventListener("change", function () {
    var files = Array.prototype.slice.call($("libFiles").files || []);
    if (!files.length) return;
    if (files.length > 40) { flash("Up to 40 stamps per upload: the first 40 are ready to save. Upload the rest after.", true); files = files.slice(0, 40); }
    bulk = []; $("bulkList").innerHTML = ""; $("bulkMsg").hidden = true;
    $("bulkSave").disabled = true; $("bulkSave").textContent = "Save all";
    openDlg($("bulkDialog"));
    var left = files.length;
    function settled() { left--; if (left <= 0) bulkReady(); }
    files.forEach(function (f) {
      var item = { file: f, name: niceName(f.name) || "Stamp", img: null, data: null, cut: true, clear: false, failed: "", li: el("li", { class: "bulk-li" }) };
      bulk.push(item); $("bulkList").appendChild(item.li); drawBulk(item);
      if (f.size > 10 * 1024 * 1024) { item.failed = "Over 10 MB"; drawBulk(item); settled(); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          item.img = img; item.clear = hasTransparency(img); item.cut = !item.clear;
          item.data = prepareArt(img, item.cut);
          if (!item.data) item.failed = "Looks empty";
          drawBulk(item); settled();
        };
        img.onerror = function () { item.failed = "Didn't open"; drawBulk(item); settled(); };
        img.src = reader.result;
      };
      reader.onerror = function () { item.failed = "Didn't open"; drawBulk(item); settled(); };
      reader.readAsDataURL(f);
    });
  });
  function bulkToSave() { return bulk.filter(function (i) { return !i.skip && !i.saved && i.data; }); }
  function bulkReady() {
    var n = bulkToSave().length;
    $("bulkSave").disabled = !n;
    $("bulkSave").textContent = n ? "Save " + n + (n === 1 ? " stamp" : " stamps") : "Nothing to save";
  }
  function drawBulk(item) {
    var li = item.li; li.innerHTML = ""; li.className = "bulk-li" + (item.failed ? " bad" : "");
    li.appendChild(el("div", { class: "bulk-prev" }, [item.data ? el("img", { src: item.data, alt: "Preview of " + item.name }) : el("span", { text: item.failed || "Loading…" })]));
    var name = el("input", { class: "input", maxlength: "40", "aria-label": "Name for " + item.file.name, value: item.name });
    var twin = el("small", { class: "warn", text: "" });
    function checkTwin() {
      var n = item.name.trim().toLowerCase();
      var hit = n && (data.art || []).some(function (a) { return a.name.toLowerCase() === n; });
      twin.textContent = hit && !item.saved ? "A stamp with this name is already in your library." : "";
    }
    name.addEventListener("input", function () { item.name = name.value; checkTwin(); });
    checkTwin();
    var row = [];
    if (item.img && !item.clear) {
      var cb = el("input", { type: "checkbox" }); cb.checked = item.cut;
      cb.addEventListener("change", function () { item.cut = cb.checked; item.data = prepareArt(item.img, item.cut); drawBulk(item); bulkReady(); });
      row.push(el("label", { class: "check" }, [cb, " Remove the plain background"]));
    } else if (item.img) row.push(el("small", { class: "hint", text: "Already see-through" }));
    if (item.saved) row.push(el("b", { text: "Saved \u2713" }));
    else row.push(el("button", { class: "mini-btn", type: "button", text: "Leave out", on: { click: function () { item.skip = true; li.remove(); bulkReady(); } } }));
    li.appendChild(el("div", { class: "bulk-fields" }, [el("span", { class: "file", text: item.file.name + (item.failed ? " · " + item.failed : "") }), name, twin, el("div", { class: "bulk-row" }, row)]));
  }
  $("bulkCancel").addEventListener("click", function () {
    var anySaved = bulk.some(function (i) { return i.saved; });
    closeDlg($("bulkDialog")); bulk = [];
    if (anySaved) load();
  });
  $("bulkForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var todo = bulkToSave();
    var empty = todo.filter(function (i) { return !i.name.trim(); })[0];
    if (empty) { $("bulkMsg").className = "msg error"; $("bulkMsg").textContent = "Give every stamp a name (" + empty.file.name + " has none)."; $("bulkMsg").hidden = false; return; }
    var done = 0, failed = 0, k = 0;
    $("bulkSave").disabled = true; $("bulkCancel").disabled = true;
    function next() {
      if (k >= todo.length) return finish();
      var item = todo[k++];
      $("bulkMsg").className = "msg"; $("bulkMsg").hidden = false; $("bulkMsg").textContent = "Saving " + k + " of " + todo.length + "…";
      api("art.create", { name: item.name.trim(), image: item.data }).then(function (r) {
        if (r.error) { failed++; item.failed = r.error; } else { done++; item.saved = true; item.failed = ""; }
        drawBulk(item); next();
      }, function () { failed++; item.failed = "Lost the connection"; drawBulk(item); next(); });
    }
    function finish() {
      $("bulkCancel").disabled = false;
      if (!failed) {
        closeDlg($("bulkDialog")); bulk = [];
        flash(done + (done === 1 ? " stamp" : " stamps") + " added to your library. " + (done === 1 ? "It's" : "They're") + " ready for events and for giving by hand.");
      } else {
        $("bulkMsg").className = "msg error";
        $("bulkMsg").textContent = done + " saved, " + failed + " didn't (marked in red). Fix them or leave them out, then save again.";
        bulkReady();
      }
      load();
    }
    next();
  });

  // "Leen just earned Helping Hand Gold."
  function levelText(levels) {
    return (levels || []).map(function (l) {
      var m = data.members.filter(function (x) { return x.id === l.member_id; })[0];
      return " " + (m ? m.full_name || m.name : "Someone") + " just earned " + l.name + (l.times > 1 ? " ×" + l.times : "") + "!";
    }).join("");
  }

  // Give a stamp by hand: pick a design, tick members.
  var givePick = "", giveSel = {}, giveQuery = "";
  function renderGive() {
    var box = $("givePicker"); box.innerHTML = "";
    var designs = allDesigns();
    if (!designs.some(function (d) { return d.key === givePick; })) givePick = designs[0] ? designs[0].key : "";
    designs.forEach(function (d) {
      box.appendChild(el("button", { class: "tile", type: "button", role: "radio", "aria-checked": d.key === givePick ? "true" : "false", title: d.label,
        on: { click: function () { givePick = d.key; renderGive(); } } }, [thumb(d, "thumb", 18), el("span", { class: "nm", text: d.label })]));
    });
    var cur = designs.filter(function (d) { return d.key === givePick; })[0];
    $("giveName").textContent = cur ? cur.label : "upload one first";
    renderGiveMembers();
  }
  function giveRepeats() { return Object.keys(data.series || {}).some(function (k) { return givePick === k || givePick === data.series[k].gold; }) || (data.art || []).some(function (a) { return a.key === givePick && a.repeats; }); }
  function giveHave() {
    var have = {};
    if (giveRepeats()) return have; // can be given again
    ((data.handHolders || {})[givePick] || []).forEach(function (id) { have[id] = true; });
    return have;
  }
  function giveShown() {
    var q = giveQuery.trim().toLowerCase();
    return data.members.filter(function (m) {
      return !q || [m.name, m.full_name || "", m.no, String(m.number)].some(function (t) { return t.toLowerCase().indexOf(q) !== -1; });
    });
  }
  function renderGiveMembers() {
    var ul = $("giveList"); ul.innerHTML = "";
    var have = giveHave(), times = giveRepeats() ? (data.handTimes || {})[givePick] || {} : {};
    Object.keys(giveSel).forEach(function (k) { if (have[k]) delete giveSel[k]; });
    var shown = giveShown();
    shown.forEach(function (m) {
      var id = "give-" + m.id, got = !!have[m.id];
      var cb = el("input", { type: "checkbox", id: id });
      cb.checked = !got && !!giveSel[m.id]; cb.disabled = got;
      cb.addEventListener("change", function () { if (cb.checked) giveSel[m.id] = true; else delete giveSel[m.id]; giveCount(); });
      ul.appendChild(el("li", { class: got ? "got" : "" }, [el("label", { class: "give-row", for: id }, [cb,
        el("span", {}, [el("b", { text: m.full_name || m.name }), el("small", { text: m.no + " · " + (m.tier === "inner" ? "\u2605 Inner Circle" : "Member") + (got ? " · already has it" : times[m.id] ? " · has ×" + times[m.id] : "") })])])]));
    });
    if (!data.members.length) ul.appendChild(el("li", { text: "No members yet." }));
    else if (!shown.length) ul.appendChild(el("li", { text: "No members match that." }));
    giveCount();
  }
  function giveCount() {
    var n = Object.keys(giveSel).length, d = allDesigns().filter(function (x) { return x.key === givePick; })[0];
    $("giveBtn").disabled = !n || !d;
    $("giveBtn").textContent = !d ? "Upload a stamp first" : n ? "Give " + d.label + " to " + n + (n === 1 ? " member" : " members") : "Tick members to give it to";
  }
  $("giveSearch").addEventListener("input", function () { giveQuery = $("giveSearch").value; renderGiveMembers(); });
  $("giveAll").addEventListener("click", function () {
    var have = giveHave();
    giveShown().forEach(function (m) { if (!have[m.id]) giveSel[m.id] = true; });
    renderGiveMembers();
  });
  $("giveNone").addEventListener("click", function () { giveSel = {}; renderGiveMembers(); });
  $("giveBtn").addEventListener("click", function () {
    var ids = Object.keys(giveSel).map(Number), d = allDesigns().filter(function (x) { return x.key === givePick; })[0];
    if (!ids.length || !d) return;
    if (!confirm("Give the " + d.label + " stamp to " + ids.length + (ids.length === 1 ? " member" : " members") + "? It lands on their cards straight away.")) return;
    var btn = $("giveBtn"), added = 0, already = 0, i = 0, levels = [], again = giveRepeats();
    btn.disabled = true;
    function next() {
      if (i >= ids.length) return finish();
      btn.textContent = "Giving… " + i + " of " + ids.length;
      api("stamp.give", { icon: d.key, member_ids: ids.slice(i, i + 20), note: $("giveNote").value }).then(function (r) {
        if (r.error) { flash(r.error + (added ? " " + added + " got it before that." : ""), true); giveSel = {}; load(); return; }
        added += r.added; already += r.already; levels = levels.concat(r.levels || []); i += 20; next();
      }, function () { flash("Lost the connection after " + added + ". " + (again ? "Check the counts in the list before giving it again, so nobody gets an extra one." : "Give it again to carry on; nobody gets it twice."), true); giveSel = {}; load(); });
    }
    function finish() {
      giveSel = {}; $("giveNote").value = "";
      flash(d.label + " given to " + added + (added === 1 ? " member" : " members") + "." + (already ? " " + already + " already had it." : "") + levelText(levels));
      load();
    }
    next();
  });

  // ---- forms ----
  $("loginForm").addEventListener("submit", function (ev) {
    ev.preventDefault(); $("loginError").hidden = true;
    api("login", { password: $("pw").value }).then(function (j) {
      if (!j.ok) { $("loginError").textContent = j.error || "That didn't work."; $("loginError").hidden = false; return; }
      $("pw").value = ""; load();
    });
  });
  $("logout").addEventListener("click", function () { api("logout").then(load); });

  $("eventForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var d = $("evDate").value, nm = $("evName").value.trim(), sent = whoBody("ev");
    var start = d + "T" + $("evStart").value + ":00+03:00";
    var endDay = $("evEnd").value <= $("evStart").value ? nextDay(d) : d; // ends after midnight
    api("event.create", { name: $("evName").value, about: $("evAbout").value, place: $("evPlace").value, map_url: $("evMap").value, flyer: flyers.ev, icon: $("evIcon").value,
      capacity: $("evCap").value, audience: whoBody("ev").audience, cities: who.ev.cities, people: who.ev.people, rsvp_open: $("evRsvp").checked, visas_on: $("evVisas").checked,
      starts_at: start, ends_at: endDay + "T" + $("evEnd").value + ":00+03:00" }).then(function (r) {
      if (r.error) return flash(r.error, true);
      $("eventForm").reset(); flyers.ev = null; showFlyer("ev", ""); $("evStart").value = "19:00"; $("evEnd").value = "22:00"; $("evRsvp").checked = true; pick(firstStamp());
      var limited = sent.audience === "picked" || sent.cities.length;
      setWho("ev"); flash("Event added. Nobody has been notified."); load();
      if (limited && confirm("Event added. Only the people it's for can see it, and nobody has been notified.\n\nWrite them a notification now? You can edit it before it's sent.")) draftNews("invited:" + r.id, nm + ": you're invited. Are you in?", r.id);
    });
  });
  function nextDay(d) { var t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); }

  $("hostForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    api("host.create", { name: $("hName").value, pin: $("hPin").value }).then(function (r) {
      if (r.error) return flash(r.error, true);
      $("hostForm").reset(); flash("Host added. Share their PIN with them privately."); load();
    });
  });

  $("mPhoto").addEventListener("change", function () {
    var f = $("mPhoto").files[0]; photoData = null;
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        // A photo with its background already removed stays see-through (PNG);
        // any other photo becomes a JPEG. Both are a centred square.
        var s = Math.min(img.naturalWidth, img.naturalHeight);
        function square(size) {
          var c = document.createElement("canvas"); c.width = size; c.height = size;
          c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
          return c;
        }
        photoData = null;
        if (hasTransparency(img)) {
          [480, 400, 340, 280].some(function (size) { var u = square(size).toDataURL("image/png"); if (u.length < 390 * 1024) { photoData = u; return true; } return false; });
        }
        if (!photoData) photoData = square(600).toDataURL("image/jpeg", 0.85);
        $("mPreview").src = photoData; $("mPreview").hidden = false;
      };
      img.onerror = function () { flash("That photo didn't open. Try a JPEG or PNG.", true); };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  });

  function editMember(m) {
    $("mId").value = m.id; $("mName").value = m.name; $("mFull").value = m.full_name || "";
    $("mNumber").value = m.number;
    $("mJoined").value = dateOnly(m.clocked_in); $("mWa").value = m.whatsapp || ""; $("mWants").value = m.wants || ""; $("mGender").value = m.gender || ""; $("mCity").value = m.city || "";
    $("mFav").value = m.favourite || ""; $("mIg").value = m.instagram || ""; $("mSc").value = m.snapchat || ""; $("mTt").value = m.tiktok || "";
    $("mFact").value = m.weird_fact || "";
    $("memberFormTitle").textContent = "EDIT " + m.name.toUpperCase() + " · " + m.no;
    $("memberSave").textContent = "Save changes"; $("memberCancel").hidden = false; $("memberDelete").hidden = false;
    editing = m;
    $("mPreview").src = m.has_photo ? "/api/photo?c=" + m.code + "&v=" + new Date(m.pass_updated_at).getTime() : ""; $("mPreview").hidden = !m.has_photo;
    photoData = null;
    $("memberForm").scrollIntoView({ behavior: "smooth" });
  }
  function resetMemberForm() {
    $("memberForm").reset(); $("mId").value = ""; photoData = null;
    $("mPreview").hidden = true; $("memberCancel").hidden = true; $("memberDelete").hidden = true; editing = null;
    $("memberFormTitle").textContent = "ADD A MEMBER"; $("memberSave").textContent = "Add member";
  }
  $("memberCancel").addEventListener("click", resetMemberForm);
  var editing = null;
  function deleteMember(m) {
    var who = (m.full_name || m.name) + " (" + m.no + ")";
    var lost = m.stamps ? "\n\nTheir " + m.stamps + (m.stamps === 1 ? " stamp" : " stamps") + ", photo and card will be deleted too." : "\n\nTheir photo and card will be deleted too.";
    if (!confirm("Delete " + who + "?" + lost + "\n\nYou can restore them for 30 days from Progress, under Recently removed. After that they're gone for good.")) return;
    api("member.delete", { id: m.id }).then(function (r) {
      if (r.error) return flash(r.error, true);
      flash(who + " was deleted. To undo it: Progress, Recently removed.");
      if (editing && editing.id === m.id) resetMemberForm();
      load();
    });
  }
  $("memberDelete").addEventListener("click", function () { if (editing) deleteMember(editing); });
  $("memberForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var id = $("mId").value;
    var payload = { id: id, name: $("mName").value, full_name: $("mFull").value, number: $("mNumber").value,
      favourite: $("mFav").value, instagram: $("mIg").value, snapchat: $("mSc").value, tiktok: $("mTt").value, photo: photoData,
      clocked_in: $("mJoined").value, whatsapp: $("mWa").value, wants: $("mWants").value, weird_fact: $("mFact").value, gender: $("mGender").value, city: $("mCity").value };
    api(id ? "member.update" : "member.create", payload).then(function (r) {
      if (r.error) return flash(r.error, true);
      flash(id ? "Saved. Their card updates in a few seconds." : "Member added. Copy their card link and send it to them.");
      resetMemberForm(); load();
    });
  });

  // ---- photos members sent, waiting for a yes ----
  var PH_SHOWN = 8, phCards = {}, phQueue = Promise.resolve(); // cards by token, so Refresh keeps what's already cut out
  var PH_ASKS = ["Just you in the photo, please.", "We can't see your face clearly.", "Without the filter, please.", "Without sunglasses, please.", "Something brighter or sharper, please."];
  function scaled(c, size) {
    var n = document.createElement("canvas"); n.width = n.height = size;
    var x = n.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, size, size); return n;
  }
  function askMessage(m, note) {
    var first = String(m.full_name || m.name || "").trim().split(/\s+/)[0] || "there";
    return "Hey " + first + ", it's Faisal Nejaim from Clocked Out. Thanks for sending your photo. Could you send another one for your member card? " + note + "\n\nSame link as before:\n" + data.publicOrigin + "/pass/" + m.secret;
  }
  function photoCard(m, p) {
    var cut = null, orig = null, use = "cut", busy = false;
    var pic = el("img", { class: "photo", alt: "Photo from " + m.name });
    var state = el("small", { text: "Loading…", role: "status" });
    var bCut = el("button", { class: "chip", type: "button", text: "Background removed", on: { click: function () { show("cut"); } } });
    var bOrig = el("button", { class: "chip", type: "button", text: "Original", on: { click: function () { show("orig"); } } });
    var yes = el("button", { class: "btn primary small", type: "button", text: "Approve", on: { click: approve } });
    var no = el("button", { class: "btn small", type: "button", text: "Ask for another", "aria-expanded": "false", on: { click: function () { askBox.hidden = !askBox.hidden; no.setAttribute("aria-expanded", askBox.hidden ? "false" : "true"); } } });
    var down = el("a", { class: "mini-btn", text: "Download", download: m.no + " " + (m.full_name || m.name) + ".jpg" });
    var why = el("select", { class: "input", "aria-label": "What to ask for" }, PH_ASKS.map(function (t) { return el("option", { text: t }); }).concat([el("option", { value: "", text: "Write your own…" })]));
    var own = el("input", { class: "input", maxlength: "160", "aria-label": "Your own words", placeholder: "Say it kindly, they'll read it" }); own.hidden = true;
    why.addEventListener("change", function () { own.hidden = why.value !== ""; if (!own.hidden) own.focus(); });
    var askBox = el("div", { class: "ph-ask" }, [why, own, el("button", { class: "btn small", type: "button", text: m.whatsapp ? "Ask on WhatsApp" : "Ask on their card page", on: { click: ask } })]);
    askBox.hidden = true;
    function show(which) {
      use = which; pic.src = which === "cut" ? cut : orig;
      bCut.setAttribute("aria-pressed", which === "cut" ? "true" : "false"); bOrig.setAttribute("aria-pressed", which === "orig" ? "true" : "false");
    }
    function lock(on) { busy = on; yes.disabled = no.disabled = on; }
    function done(text) { flash(text); delete phCards[p.token]; load(); }
    function approve() {
      if (busy || !orig) return; lock(true);
      api("photo.approve", { id: m.id, token: p.token, photo: use === "cut" ? cut : orig }).then(function (r) {
        if (r.error) { lock(false); return flash(r.error, true); }
        done("Approved. " + m.name + "'s card updates in a few seconds.");
      }, function () { lock(false); flash("Couldn't save. Check your connection.", true); });
    }
    function ask() {
      if (busy) return;
      var note = (why.value || own.value).trim();
      if (!note) { own.focus(); return flash("Write what you'd like them to change.", true); }
      lock(true);
      // Open WhatsApp first: phones only allow a new window straight from the tap.
      if (m.whatsapp) window.open(waLink(m.whatsapp, askMessage(m, note)), "_blank", "noopener");
      api("photo.ask", { id: m.id, token: p.token, note: note }).then(function (r) {
        if (r.error) { lock(false); return flash(r.error, true); }
        done("Their card page now asks for another photo.");
      }, function () { lock(false); flash("Couldn't save. Check your connection.", true); });
    }
    lock(true); bCut.disabled = bOrig.disabled = true;
    phQueue = phQueue.then(function () { return api("photo.get", { id: m.id, token: p.token }); }).then(function (r) {
      if (r.error) throw new Error(r.error);
      return new Promise(function (ok, fail) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { fail(new Error("This photo doesn't open. Ask for another.")); }; i.src = r.photo; });
    }).then(function (i) {
      var c = document.createElement("canvas"); c.width = c.height = 800; c.getContext("2d").drawImage(i, 0, 0, 800, 800);
      down.href = i.src; orig = scaled(c, 600).toDataURL("image/jpeg", 0.85);
      show("orig"); bOrig.disabled = false; state.textContent = "Removing the background…";
      return window.removeBackground(c).then(function (out) {
        [480, 400, 340, 280].some(function (size) { var u = scaled(out, size).toDataURL("image/png"); if (u.length < 390 * 1024) { cut = u; return true; } return false; });
        if (!cut) throw new Error("too big");
        bCut.disabled = false; show("cut"); state.textContent = "";
      }).catch(function (e) { console.error(e); state.textContent = "The background didn't come off this one."; }).then(function () { lock(false); });
    }).catch(function (e) { state.textContent = e.message; no.disabled = false; busy = false; });
    return el("li", { class: "ph-card" }, [
      el("div", { class: "photo-stamp" }, [el("div", { class: "ps" }, [pic, el("img", { class: "ring", src: "/assets/passport/ring-night.png", alt: "" })])]),
      el("div", { class: "ph-side" }, [
        el("div", {}, [el("b", { text: m.full_name || m.name }), el("small", { text: m.no + " · sent " + fmt.format(new Date(p.sent_at)) + (m.has_photo ? " · replaces their photo" : "") })]),
        el("div", { class: "chips", role: "group", "aria-label": "Which version" }, [bCut, bOrig]), state,
        el("div", { class: "row-actions" }, [yes, no, down]), askBox
      ])
    ]);
  }
  function renderPhotos() {
    var list = data.photos || [], ul = $("phList"), keep = {};
    $("photoTabCount").textContent = list.length; $("photoTabCount").hidden = !list.length; $("phEmpty").hidden = list.length > 0;
    ul.innerHTML = "";
    if (tab !== "photos") return; // the cut-out tool only loads when you open the tab
    list.slice(0, PH_SHOWN).forEach(function (p) {
      var m = data.members.filter(function (x) { return x.id === p.member_id; })[0]; if (!m) return;
      keep[p.token] = phCards[p.token] || photoCard(m, p); ul.appendChild(keep[p.token]);
    });
    phCards = keep;
    if (list.length > PH_SHOWN) ul.appendChild(el("li", { text: (list.length - PH_SHOWN) + " more. They show up here as you go." }));
  }

  // ---- progress: where every member is, what was removed, and the backup ----
  function renderProgress() {
    var help = (data.handTimes || {}).HELP || {}, gold = (data.handTimes || {}).HELPGOLD || {}, colours = data.series.HELP.steps;
    var quest = (data.handTimes || {}).QUEST || {}, warrior = (data.handTimes || {}).QUESTGOLD || {}, levels = data.series.QUEST.steps;
    var rows = data.members.map(function (m) {
      var h = help[m.id] || 0, k = quest[m.id] || 0;
      return { m: m, h: h, g: gold[m.id] || 0, on: h ? (h - 1) % 10 + 1 : 0, k: k, w: warrior[m.id] || 0, kOn: k ? (k - 1) % 10 + 1 : 0, p: progress(m.stamps) };
    });
    var count = function (f) { return rows.filter(f).length; };
    $("pgHave").textContent = count(function (r) { return r.m.stamps; });
    $("pgHelp").textContent = count(function (r) { return r.h; });
    $("pgClose").textContent = count(function (r) { return r.on === 8 || r.on === 9; });
    $("pgGold").textContent = rows.reduce(function (n, r) { return n + r.g; }, 0);
    $("pgQuest").textContent = count(function (r) { return r.k; });
    $("pgWarrior").textContent = rows.reduce(function (n, r) { return n + r.w; }, 0);
    var qy = $("pgSearch").value.trim().toLowerCase(), sort = $("pgSort").value;
    var shown = rows.filter(function (r) {
      if (!qy) return $("pgAll").checked || r.m.stamps;
      return [r.m.name, r.m.full_name || "", r.m.no, String(r.m.number)].some(function (t) { return t.toLowerCase().indexOf(qy) !== -1; });
    });
    var at = function (r) { return r.m.last_stamp ? new Date(r.m.last_stamp).getTime() : 0; };
    shown.sort(function (a, b) {
      var d = sort === "help" ? b.h - a.h || b.m.stamps - a.m.stamps : sort === "quest" ? b.k - a.k || b.m.stamps - a.m.stamps : sort === "stamps" ? b.m.stamps - a.m.stamps || b.h - a.h : sort === "recent" ? at(b) - at(a) : 0;
      return d || a.m.number - b.m.number;
    });
    var ul = $("pgList"); ul.innerHTML = "";
    function bar(label, n, of) {
      return el("div", {}, [el("small", { text: label }), el("span", { class: "bar", "aria-hidden": "true" }, [el("span", { class: "fill" + (n >= of ? " ready" : n >= of - 2 ? " close" : ""), style: "width:" + Math.round(n / of * 100) + "%" })])]);
    }
    shown.forEach(function (r) {
      var m = r.m;
      ul.appendChild(el("li", {}, [
        el("img", { class: "pg-pic" + (r.h ? "" : " off"), alt: r.h ? "Helping Hand, " + colours[r.on - 1] : "", loading: "lazy", src: "/assets/passport/stamps/help/" + ("0" + (r.on || 1)).slice(-2) + ".png" }),
        r.k ? el("img", { class: "pg-pic", alt: "Sidequest, " + levels[r.kOn - 1], title: levels[r.kOn - 1], loading: "lazy", src: "/assets/passport/stamps/quest/" + ("0" + r.kOn).slice(-2) + ".png" }) : null,
        el("div", { class: "pg-main" }, [
          el("div", {}, [el("b", { text: m.full_name || m.name }), r.g ? el("span", { class: "gold-tag", text: "GOLD" + (r.g > 1 ? " ×" + r.g : "") }) : null,
            r.w ? el("span", { class: "gold-tag", text: "WARRIOR" + (r.w > 1 ? " ×" + r.w : "") }) : null,
            el("small", { text: m.no + (m.last_stamp ? " · last stamp " + dayFmt.format(new Date(m.last_stamp)) : " · no stamps yet") })]),
          el("div", { class: "pg-bars" }, [bar("Page " + r.p.page + ": " + r.p.onPage + "/8", r.p.onPage, 8), bar("Help: " + r.on + "/10", r.on, 10), bar("Quest: " + r.kOn + "/10" , r.kOn, 10)])
        ]),
        el("button", { class: "mini-btn", type: "button", text: "Open", "aria-label": "Open " + (m.full_name || m.name) + "'s stamps", on: { click: function () { openMember = m; showTab("members"); showStamps(m); } } })
      ]));
    });
    if (!shown.length) ul.appendChild(el("li", { text: qy ? "No members match that." : "Nobody has a stamp yet." }));
    var b = data.backupAt ? new Date(data.backupAt) : null, late = b && Date.now() - b.getTime() > 36 * 3600e3;
    $("backupLine").textContent = !b ? "Not switched on yet." : "Last copied to Google Sheets " + fmt.format(b) + "." + (late ? " That's more than a day ago, so something is stuck. Ask Claude to check it." : " It updates every night.");
    $("backupLine").className = late ? "msg error" : "hint";
  }
  ["pgSearch", "pgSort", "pgAll"].forEach(function (id) { $(id).addEventListener("input", renderProgress); });
  function loadTrash() {
    return api("trash.list").then(function (j) {
      var ul = $("trashList"); ul.innerHTML = "";
      (j.items || []).forEach(function (t) {
        ul.appendChild(el("li", {}, [
          el("div", {}, [el("b", { text: t.label }), el("small", { text: (t.kind === "member" ? "Member" : "Stamp") + " removed " + dayFmt.format(new Date(t.removed_at)) + " · kept until " + dayFmt.format(new Date(t.gone_at)) })]),
          el("div", { class: "ev-actions" }, [
            el("button", { class: "mini-btn strong", type: "button", text: "Restore", on: { click: function () {
              api("trash.restore", { id: t.id }).then(function (r) { flash(r.error || "Restored: " + t.label + ".", !!r.error); load(); });
            } } }),
            el("button", { class: "mini-btn del", type: "button", text: "Delete for good", on: { click: function () {
              if (!confirm("Delete " + t.label + " for good? This can't be undone.")) return;
              api("trash.forget", { id: t.id }).then(function (r) { flash(r.error || "Deleted for good.", !!r.error); load(); });
            } } })
          ])
        ]));
      });
      if (!(j.items || []).length) ul.appendChild(el("li", { text: "Nothing removed in the last 30 days." }));
    });
  }

  // ---- tabs ----
  var TABS = ["members", "photos", "progress", "events", "stamps", "live", "notify", "visas", "invites", "setup"];
  var tab = "members";
  function showTab(name, liveEventId) {
    if (TABS.indexOf(name) < 0) name = "members";
    tab = name;
    Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (n) {
      if (n.classList.contains("tab")) { n.setAttribute("aria-selected", n.getAttribute("data-tab") === name ? "true" : "false"); return; }
      if (n.id === "stampPanel") { n.hidden = name !== "members" || !openMember; return; }
      n.hidden = n.getAttribute("data-tab") !== name;
    });
    if (history.replaceState) history.replaceState(null, "", "#" + name);
    if (name === "notify") loadNews();
    if (name === "progress") loadTrash();
    if (name === "photos" && data) renderPhotos();
    if (name === "live") { if (liveEventId) $("liveSel").value = String(liveEventId); loadLive(); }
    window.scrollTo(0, 0);
  }
  Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (b) {
    b.addEventListener("click", function () { showTab(b.getAttribute("data-tab")); });
  });

  // ---- notify: messages to members' lock screens ----
  var newsEdit = 0, newsBtn = ""; // newsEdit = the story being changed; newsBtn = the event its button opens
  var news = null, newsTo = "me", newsCities = [], newsPick = []; // no cities = every city; newsPick = member ids
  function loadNews() {
    return api("news.info").then(function (j) {
      if (j.error) return flash(j.error, true);
      news = j;
      var s = $("nTo"); s.innerHTML = "";
      j.groups.forEach(function (g) { s.appendChild(el("option", { value: g.key, text: g.label + " (" + g.members + ")" })); });
      s.insertBefore(el("option", { value: "members", text: "One member, or a few" }), s.children[1] || null);
      s.value = newsTo; if (!s.value) { newsTo = "me"; s.value = "me"; }
      fillButtons();
      $("nStamps").checked = j.auto.stamps; $("nFacts").checked = j.auto.facts;
      var ul = $("nLog"); ul.innerHTML = "";
      j.log.forEach(function (n) {
        ul.appendChild(el("li", {}, [el("div", {}, [el("b", { text: n.text }), el("small", { text: fmt.format(new Date(n.sent_at)) + " · " + n.audience + " · " + n.members + (n.members === 1 ? " member" : " members") + ", " + n.in_wallet + " with the card in Wallet" + (n.direct ? ", " + n.direct + " straight to the story" : "") }),
          el("small", { text: "Opened by " + n.opened + " of " + n.members + (n.title || n.body ? "" : " · No story written yet") })]),
          el("div", { class: "row-btns" }, [
            el("button", { class: "mini-btn", type: "button", text: n.title || n.body ? "Edit story" : "Add the story", "aria-label": "Edit the story for: " + n.text, on: { click: function () { editStory(n); } } }),
            el("button", { class: "mini-btn del", type: "button", text: "Take down", "aria-label": "Take down: " + n.text, on: { click: function () {
              if (!confirm("Take this out of everyone's News, and off their cards? The notification they already got can't be taken back.\n\n" + n.text)) return;
              api("news.hide", { id: n.id }).then(function (r) { flash(r.error || "Taken down.", !!r.error); if (newsEdit === n.id) endEdit(); loadNews(); });
            } } })
          ])]));
      });
      if (!j.log.length) ul.appendChild(el("li", { text: "Nothing sent yet." }));
      newsHints();
    });
  }
  function onPhone(m) { return m.phones > 0 || !!m.android || !!m.push; }
  // The button at the end of the story: nothing, an event, or a link.
  function fillButtons() {
    var s = $("nBtn"); s.innerHTML = "";
    s.appendChild(el("option", { value: "", text: "No button" }));
    news.events.forEach(function (e) { s.appendChild(el("option", { value: String(e.id), text: "Open " + e.name })); });
    s.appendChild(el("option", { value: "link", text: "Open a link" }));
    s.value = newsBtn; if (s.selectedIndex < 0) s.value = newsBtn = "";
    $("nLinkBox").hidden = s.value !== "link";
  }
  function storyForm(n) {
    $("nTitle").value = n.title || ""; $("nBody").value = n.body || ""; $("nUrl").value = n.link_url || ""; $("nLabel").value = n.link_label || "";
    newsBtn = n.event_id ? String(n.event_id) : n.link_url ? "link" : "";
    flyers.nw = null; $("nwFlyer").value = ""; showFlyer("nw", n.picture ? "/api/photo?news=" + n.id + "&v=" + n.picture : "");
    if (news) fillButtons();
  }
  function storyNow() {
    var b = $("nBtn").value;
    return { title: $("nTitle").value, body: $("nBody").value, event_id: b && b !== "link" ? b : null,
      link_url: b === "link" ? $("nUrl").value : "", link_label: b === "link" ? $("nLabel").value : "", picture: flyers.nw };
  }
  function editMode(on) {
    $("newsForm").classList.toggle("editing", on); $("nEditing").hidden = $("nCancel").hidden = !on;
    $("nText").required = !on; $("nSend").textContent = on ? "Save story" : "Send notification";
  }
  function editStory(n) { newsEdit = n.id; storyForm(n); editMode(true); $("newsForm").scrollIntoView(); $("nTitle").focus(); }
  function endEdit() { newsEdit = 0; storyForm({}); editMode(false); }
  $("nCancel").addEventListener("click", endEdit);
  $("nBtn").addEventListener("change", function () { newsBtn = $("nBtn").value; $("nLinkBox").hidden = newsBtn !== "link"; });
  function pickedMembers() { return ((data && data.members) || []).filter(function (m) { return newsPick.indexOf(m.id) >= 0; }); }
  function renderPick() {
    var on = $("nTo").value === "members", found = $("nFound"), chosen = $("nPicked");
    $("nPickBox").hidden = !on; found.innerHTML = ""; chosen.innerHTML = "";
    if (!on || !data) return;
    var q = $("nFind").value.trim().toLowerCase();
    if (q) {
      var hits = data.members.filter(function (m) {
        return newsPick.indexOf(m.id) < 0 && [m.name, m.full_name || "", m.no, String(m.number)].some(function (t) { return t.toLowerCase().indexOf(q) !== -1; });
      });
      // An exact number comes first: "7" is CO-0007 before CO-0017.
      hits.sort(function (a, b) { return (String(b.number) === q) - (String(a.number) === q); });
      hits.slice(0, 6).forEach(function (m) {
        found.appendChild(el("li", {}, [
          el("div", {}, [el("b", { text: m.full_name || m.name }), el("small", { text: m.no + " · " + (onPhone(m) ? "Card in Wallet" : "Card not in Wallet") })]),
          el("button", { class: "mini-btn", type: "button", text: "Pick", "aria-label": "Pick " + (m.full_name || m.name), on: { click: function () { newsPick.push(m.id); $("nFind").value = ""; newsHints(); $("nText").focus(); } } })
        ]));
      });
      if (!hits.length) found.appendChild(el("li", { text: "No other members match that." }));
      else if (hits.length > 6) found.appendChild(el("li", { text: (hits.length - 6) + " more. Keep typing to narrow it down." }));
    }
    var t = $("nText").value.trim();
    pickedMembers().forEach(function (m) {
      chosen.appendChild(el("li", {}, [
        el("div", {}, [el("b", { text: m.full_name || m.name }), el("small", onPhone(m) ? { text: m.no + " · Card in Wallet" } : { class: "warn", text: m.no + " · Card not in Wallet: no notification" })]),
        el("div", { class: "row-btns" }, [
          !onPhone(m) && m.whatsapp ? el("a", { class: "mini-btn send", href: waLink(m.whatsapp, t), target: "_blank", rel: "noopener", text: "WhatsApp instead" }) : null,
          el("button", { class: "mini-btn", type: "button", text: "Remove", "aria-label": "Remove " + (m.full_name || m.name), on: { click: function () { newsPick = newsPick.filter(function (x) { return x !== m.id; }); newsHints(); } } })
        ])
      ]));
    });
  }
  function newsGroup() { return news && news.groups.filter(function (g) { return g.key === $("nTo").value; })[0]; }
  // The chosen group, narrowed to the chosen cities.
  function newsReach() {
    if (news && $("nTo").value === "members") {
      var ms = pickedMembers();
      return { key: "members", label: ms.map(function (m) { return m.no + " " + (m.full_name || m.name); }).join(", "), members: ms.length, inWallet: ms.filter(onPhone).length };
    }
    var g = newsGroup(); if (!g) return null;
    var p = g.key === "me" || !newsCities.length ? g.people : g.people.filter(function (x) { return x.c.some(function (c) { return newsCities.indexOf(c) >= 0; }); });
    return { key: g.key, label: g.label + (g.key !== "me" && newsCities.length ? " in " + newsCities.join(" or ") : ""), members: p.length, inWallet: p.filter(function (x) { return x.w; }).length };
  }
  function renderCities() {
    var g = newsGroup(), box = $("nCities"); box.innerHTML = "";
    $("nCityBox").hidden = !g || g.key === "me"; if (!g) return;
    var n = {}, none = 0;
    g.people.forEach(function (x) { if (!x.c.length) none++; x.c.forEach(function (c) { n[c] = (n[c] || 0) + 1; }); });
    newsCities.forEach(function (c) { if (!n[c]) n[c] = 0; });
    function chip(label, on, fn) { box.appendChild(el("button", { class: "chip", type: "button", "aria-pressed": on ? "true" : "false", text: label, on: { click: function () { fn(); newsHints(); } } })); }
    chip("All cities · " + g.people.length, !newsCities.length, function () { newsCities = []; });
    Object.keys(n).sort(function (a, b) { return n[b] - n[a] || a.localeCompare(b); }).forEach(function (c) {
      var i = newsCities.indexOf(c);
      chip(c + " · " + n[c], i >= 0, function () { if (i >= 0) newsCities.splice(i, 1); else newsCities.push(c); });
    });
    if (none) box.appendChild(el("small", { class: "hint", text: none + " with no city: only \u201cAll cities\u201d reaches them." }));
  }
  function newsHints() {
    renderCities(); renderPick();
    var g = newsReach(), t = $("nText").value;
    $("nReach").textContent = g && g.key === "members" && !g.members ? "Search below and pick who gets it." : g ? g.inWallet + " of " + g.members + " will get it on their lock screen. " + (g.members - g.inWallet ? "The rest don't have the card in Wallet yet: they see it in their News." : "") : "";
    $("nLeft").textContent = (160 - t.length) + " characters left";
    $("nPrev").textContent = t || "Your message shows here.";
  }
  $("nTo").addEventListener("change", function () {
    newsTo = $("nTo").value;
    // A message about an event ends with that event's button, unless another was picked.
    var ev = /:(\d+)$/.exec(newsTo); if (ev && !newsBtn) { newsBtn = ev[1]; fillButtons(); }
    newsHints();
  });
  $("nText").addEventListener("input", newsHints);
  $("nFind").addEventListener("input", renderPick);
  // Enter in the search picks the first match; it never sends.
  $("nFind").addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter") return;
    ev.preventDefault(); var b = $("nFound").querySelector("button"); if (b) b.click();
  });
  $("newsForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var story = storyNow();
    if (story.link_url === "" && $("nBtn").value === "link") { flash("Paste the link for the button, or pick No button.", true); $("nUrl").focus(); return; }
    if (newsEdit) {
      $("nSend").disabled = true;
      api("news.save", { id: newsEdit, story: story }).then(function (r) {
        $("nSend").disabled = false;
        if (r.error) return flash(r.error, true);
        endEdit(); flash("Story saved. Nobody was notified."); loadNews();
      }, function () { $("nSend").disabled = false; flash("Didn't save. Check your connection and try again.", true); });
      return;
    }
    var g = newsReach(); if (!g) return;
    if (g.key === "members" && !g.members) { flash("Pick at least one member.", true); $("nFind").focus(); return; }
    if (g.key !== "me" && !confirm("Send this to: " + g.label + " (" + g.members + (g.members === 1 ? " member" : " members") + ")? It can't be taken back." + (story.title.trim() || story.body.trim() ? "" : "\n\nYou haven't written a story, so the page they open only has this message.") + "\n\n" + $("nText").value)) return;
    $("nSend").disabled = true;
    api("news.send", { audience: g.key, text: $("nText").value, cities: g.key === "me" || g.key === "members" ? [] : newsCities, members: g.key === "members" ? newsPick : [], story: story }).then(function (r) {
      $("nSend").disabled = false;
      if (r.error) return flash(r.error, true);
      flash("Sent to " + r.members + (r.members === 1 ? " member" : " members") + ", " + r.phones + (r.phones === 1 ? " phone." : " phones."));
      if (g.key === "members") newsPick = []; // so the next message never goes to them by mistake
      if (g.key !== "me") { $("nText").value = ""; storyForm({}); } // a test stays, ready to send to everyone
      loadNews();
    }, function () { $("nSend").disabled = false; flash("Didn't send. Check your connection, then look under Already sent before trying again.", true); });
  });
  [["nStamps", "stamps"], ["nFacts", "facts"]].forEach(function (x) {
    $(x[0]).addEventListener("change", function () {
      api("news.auto", { key: x[1], on: $(x[0]).checked }).then(function (r) { flash(r.error || "Saved.", !!r.error); });
    });
  });
  // Opens Notify with a message ready to edit. Nothing is sent until Send.
  function notifyMember(m) { newsPick = [m.id]; $("nFind").value = ""; draftNews("members", ""); }
  function draftNews(to, text, eventId) {
    endEdit(); newsBtn = eventId ? String(eventId) : "";
    newsTo = to; newsCities = []; $("nText").value = text.slice(0, 160); showTab("notify");
  }

  // ---- stations & slots ----
  var hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
  function t12(d) { return hhmm.format(new Date(d)).replace(/\s/g, "").toLowerCase(); }
  // "2027-01-16" for an event, in Jeddah time.
  function jDay(d) { return new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 10); }
  function jLocal(d) { return new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 16); }
  function stationLine(e) {
    var max = Math.max(e.seats, 1);
    return el("div", { class: "hc" }, [
      el("div", { class: "hc-top" }, [el("b", { class: "hc-num", text: String(e.booked_members) }), el("span", { class: "hc-of", text: "members booked · " + e.seats_booked + " of " + e.seats + " seats" })]),
      el("div", { class: "hc-bar", role: "img", "aria-label": e.seats_booked + " of " + e.seats + " seats booked" }, [el("span", { class: "hc-members", style: "width:" + (e.seats_booked / max * 100) + "%" })]),
      e.booked_members ? el("small", { class: "hc-split", text: genderSplit(e.booked_members, e.booked_women || 0, e.booked_men || 0) }) : null,
      el("small", { text: e.stations + (e.stations === 1 ? " station" : " stations") + (e.book_from ? " · Inner Circle books from " + fmt.format(new Date(e.book_from)) : " · booking open now") })
    ]);
  }
  var stEvent = null;
  function stampOptions(sel, current, parentIcon) {
    sel.innerHTML = "";
    sel.appendChild(el("option", { value: "", text: "Same as the event" }));
    (data.art || []).forEach(function (a) { sel.appendChild(el("option", { value: a.key, text: a.name })); });
    eventBuiltIns().forEach(function (b) { sel.appendChild(el("option", { value: b.key, text: b.label })); });
    sel.value = current && current !== parentIcon ? current : "";
  }
  function openStations(e) {
    stEvent = e;
    $("stTitle").textContent = "STATIONS & SLOTS · " + e.name.toUpperCase();
    $("openAt").value = e.book_from ? jLocal(e.book_from) : "";
    $("openHint").textContent = "Members can book 24 hours after Inner Circle. Leave it empty to open booking now.";
    resetStForm();
    var d = $("stDialog"); if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    loadStations();
  }
  function closeStations() { var d = $("stDialog"); if (d.close) d.close(); else d.removeAttribute("open"); load(); }
  $("stDone").addEventListener("click", closeStations);
  function resetStForm() {
    $("stId").value = ""; $("stName").value = ""; $("stHost").value = ""; $("stPrice").value = "";
    stampOptions($("stIcon"), "", stEvent && stEvent.icon);
    stationAudience("mixed");
    $("stFormTitle").textContent = "ADD A STATION"; $("stSave").textContent = "Add station"; $("stCancelEdit").hidden = true;
  }
  $("stCancelEdit").addEventListener("click", resetStForm);
  // At a women-only or men-only event every station follows the event.
  function stationAudience(own) {
    var ev = (stEvent && stEvent.audience) || "mixed", sel = $("stAud");
    sel.value = ev !== "mixed" ? ev : (own || "mixed");
    sel.disabled = ev !== "mixed";
    $("stAudHint").textContent = ev !== "mixed" ? "Follows the event: " + AUD[ev].toLowerCase() + "." : "";
  }
  $("openForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = $("openAt").value;
    api("event.booking", { id: stEvent.id, book_from: v ? v + ":00+03:00" : "" }).then(function (r) {
      if (r.error) return flash(r.error, true);
      stEvent.book_from = v ? new Date(v + ":00+03:00").toISOString() : null;
      flash(v ? "Saved. Inner Circle can book from " + fmt.format(new Date(v + ":00+03:00")) + ", Members 24 hours later." : "Saved. Booking is open now.");
    });
  });
  $("stForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    api("station.save", { id: $("stId").value || null, event_id: stEvent.id, name: $("stName").value, host_name: $("stHost").value, price: $("stPrice").value, icon: $("stIcon").value, audience: $("stAud").value })
      .then(function (r) {
        if (r.error) return flash(r.error, true);
        flash($("stId").value ? "Station saved." : "Station added. Now add its times below it.");
        resetStForm(); loadStations();
      });
  });
  function loadStations() {
    var box = $("stList"); box.innerHTML = "Loading…";
    api("event.stations", { id: stEvent.id }).then(function (j) {
      box.innerHTML = "";
      if (!(j.stations || []).length) box.appendChild(el("p", { class: "hint", text: "No stations yet. Add the first one below: each station has its own stamp, given only when you scan someone there." }));
      (j.stations || []).forEach(function (st) { box.appendChild(stationCard(st)); });
    });
  }
  function stationCard(st) {
    var slots = el("div", { class: "slot-chips" });
    st.slots.forEach(function (s) {
      var cap = el("input", { class: "input cap-in", type: "number", min: "1", max: "500", value: String(s.capacity), "aria-label": "Seats at " + t12(s.starts_at) });
      slots.appendChild(el("div", { class: "slot-chip" + (s.booked >= s.capacity ? " full" : "") }, [
        el("b", { text: t12(s.starts_at) + "–" + t12(s.ends_at) }),
        el("span", { text: s.booked + " booked" + (s.waiting ? " · " + s.waiting + " waiting" : "") }),
        el("div", { class: "cap-row" }, [cap, el("button", { class: "mini-btn", type: "button", text: "Seats", on: { click: function () {
          api("slot.update", { id: s.id, capacity: cap.value }).then(function (r) {
            if (r.error) return flash(r.error, true);
            flash(r.moved ? "Saved. " + r.moved + " moved up from the waitlist." : "Seats saved."); loadStations();
          });
        } } }),
        el("button", { class: "mini-btn del", type: "button", text: "×", "aria-label": "Remove the " + t12(s.starts_at) + " slot", on: { click: function () {
          if (!confirm("Remove the " + t12(s.starts_at) + " slot?")) return;
          api("slot.delete", { id: s.id }).then(function (r) { if (r.error) flash(r.error, true); loadStations(); });
        } } })])
      ]));
    });
    var tIn = el("input", { class: "input", type: "time", required: "required", "aria-label": "Start time" });
    var mIn = el("input", { class: "input", type: "number", min: "5", max: "600", value: "45", "aria-label": "Minutes" });
    var cIn = el("input", { class: "input", type: "number", min: "1", max: "500", value: "8", "aria-label": "Seats" });
    var addSlot = el("form", { class: "slot-add", on: { submit: function (ev) {
      ev.preventDefault();
      if (!tIn.value) return flash("Pick a start time.", true);
      api("slot.add", { station_id: st.id, starts_at: jDay(stEvent.starts_at) + "T" + tIn.value + ":00+03:00", minutes: mIn.value, capacity: cIn.value }).then(function (r) {
        if (r.error) return flash(r.error, true);
        flash("Time added."); loadStations();
      });
    } } }, [el("span", { class: "pick-label", text: "ADD A TIME" }), el("label", { class: "mini-l" }, ["Starts ", tIn]), el("label", { class: "mini-l" }, ["Minutes ", mIn]),
      el("label", { class: "mini-l" }, ["Seats ", cIn]), el("button", { class: "btn small", type: "submit", text: "Add time" })]);
    var info = stampInfo(st.icon);
    return el("div", { class: "st-card" }, [
      el("div", { class: "row-between" }, [
        el("div", { class: "ev" }, [thumb(info, "ev-thumb", 13), el("div", {}, [el("b", { text: st.name }), el("span", { class: "aud-tag aud-" + st.audience, text: AUD[st.audience] }),
          el("small", {}, st.price ? (st.host_name ? [st.host_name + " · "] : []).concat(priceKids(st.price)) : [st.host_name || "No host or price yet"])])]),
        el("div", { class: "ev-actions" }, [
          el("button", { class: "mini-btn", type: "button", text: "Edit", on: { click: function () {
            $("stId").value = st.id; $("stName").value = st.name; $("stHost").value = st.host_name || ""; $("stPrice").value = st.price || "";
            stampOptions($("stIcon"), st.icon, stEvent.icon);
            stationAudience(st.own_audience);
            $("stFormTitle").textContent = "EDIT " + st.name.toUpperCase(); $("stSave").textContent = "Save station"; $("stCancelEdit").hidden = false;
            $("stName").focus();
          } } }),
          el("button", { class: "mini-btn del", type: "button", text: "Remove", on: { click: function () {
            if (!confirm("Remove the " + st.name + " station?")) return;
            api("station.delete", { id: st.id }).then(function (r) { if (r.error) flash(r.error, true); loadStations(); });
          } } })
        ])
      ]),
      st.slots.length ? slots : el("p", { class: "hint", text: "No times yet." }),
      addSlot
    ]);
  }

  // ---- Live ----
  var KIND = { booked: "Booked", waitlist: "Waitlist", cancelled: "Cancelled", changed: "Changed", moved_up: "Moved up", paid: "Paid" };
  function renderLiveSelect() {
    var sel = $("liveSel"), keep = sel.value;
    var list = data.events.filter(function (e) { return !e.parent_id && e.stations; })
      .sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); });
    sel.innerHTML = "";
    list.forEach(function (e) { sel.appendChild(el("option", { value: e.id, text: e.name + " · " + fmt.format(new Date(e.starts_at)) })); });
    var now = Date.now();
    var next = list.filter(function (e) { return new Date(e.ends_at).getTime() > now; })[0] || list[list.length - 1];
    if (keep && list.some(function (e) { return String(e.id) === keep; })) sel.value = keep; else if (next) sel.value = next.id;
    $("liveEmpty").hidden = list.length > 0; $("liveBody").hidden = !list.length; $("liveSel").parentNode.hidden = !list.length;
    var live = list.some(function (e) { return new Date(e.starts_at).getTime() - 3 * 3600e3 <= now && new Date(e.ends_at).getTime() >= now; });
    $("liveDot").hidden = !live;
    if (tab === "live") loadLive();
  }
  $("liveSel").addEventListener("change", loadLive);
  $("liveRefresh").addEventListener("click", loadLive);
  function stat(label, value, cls) { return el("div", { class: "stat" + (cls ? " " + cls : "") }, [el("span", { class: "stat-l", text: label }), el("b", { text: String(value) })]); }
  function loadLive() {
    var id = $("liveSel").value;
    if (!id) return;
    api("event.live", { id: id }).then(function (v) {
      if (v.error) return flash(v.error, true);
      var t = v.totals;
      var stats = $("liveStats"); stats.innerHTML = "";
      [stat("MEMBERS BOOKED", t.members), stat("SEATS", t.booked + " / " + t.seats), stat("WAITING", t.waiting, t.waiting ? "close" : ""),
        stat("CHECKED IN", t.checkedIn), stat("PAID · CASH / CARD", t.cash + " / " + t.card), stat("NOT PAID YET", t.notPaid, t.notPaid ? "close" : "")]
        .forEach(function (n) { stats.appendChild(n); });
      var grid = $("liveGrid"); grid.innerHTML = "";
      v.stations.forEach(function (st) {
        var card = el("div", { class: "live-st" }, [el("div", { class: "row-between" }, [el("b", { text: st.name }), el("small", {}, st.price ? priceKids(st.price) : [])])]);
        st.slots.forEach(function (s) {
          var people = v.people.filter(function (p) { return p.slot_id === s.id; });
          var booked = people.filter(function (p) { return p.status === "booked"; }), waiting = people.filter(function (p) { return p.status === "waitlist"; });
          var pct = Math.min(100, s.booked / Math.max(s.capacity, 1) * 100);
          var det = el("details", { class: "live-slot" }, [
            el("summary", {}, [el("b", { class: "mono", text: t12(s.starts_at) }),
              el("span", { class: "hc-bar small", role: "img", "aria-label": s.booked + " of " + s.capacity + " booked" }, [el("span", { class: "hc-members" + (s.booked >= s.capacity ? " full" : ""), style: "width:" + pct + "%" })]),
              el("span", { class: "mono slot-n", text: s.booked + "/" + s.capacity + (s.booked >= s.capacity ? " FULL" : "") + (s.waiting ? " · " + s.waiting + " waiting" : "") })])
          ]);
          var ul = el("ul", { class: "list" });
          booked.forEach(function (p) {
            ul.appendChild(el("li", {}, [el("div", {}, [el("b", { text: p.full_name || p.name }),
              el("small", { text: p.no + " · " + (p.tier === "inner" ? "\u2605 Inner Circle" : "Member") + (p.moved_up_at ? " · moved up" : "") + (p.stamped ? " · checked in \u2713" : "") + (p.paid ? " · paid " + p.paid : "") })]),
              p.paid ? el("button", { class: "mini-btn", type: "button", text: "Undo paid", on: { click: function () { api("booking.paid", { id: p.id, method: "none" }).then(loadLive); } } })
                : el("span", { class: "actions" }, [
                  el("button", { class: "mini-btn", type: "button", text: "Cash", on: { click: function () { api("booking.paid", { id: p.id, method: "cash" }).then(loadLive); } } }),
                  el("button", { class: "mini-btn", type: "button", text: "Card", on: { click: function () { api("booking.paid", { id: p.id, method: "card" }).then(loadLive); } } })])]));
          });
          waiting.forEach(function (p, i) {
            ul.appendChild(el("li", { class: "waiting" }, [el("div", {}, [el("b", { text: (p.full_name || p.name) }), el("small", { text: "Waitlist #" + (i + 1) + " · " + p.no })])]));
          });
          if (!people.length) ul.appendChild(el("li", { text: "Nobody yet." }));
          det.appendChild(ul);
          card.appendChild(det);
        });
        grid.appendChild(card);
      });
      var act = $("liveActivity"); act.innerHTML = "";
      v.activity.forEach(function (a) {
        var tell = a.kind === "moved_up" && a.whatsapp
          ? el("a", { class: "mini-btn", href: waLink(a.whatsapp, a.text.replace(/^(\S+).*?moved up from the waitlist to (.*)\.$/, "Good news: a seat opened up and you moved up from the waitlist to $2 at " + v.event.name + ". See you there! Can't make it any more? Cancel on your card page so the next person gets it.")), target: "_blank", rel: "noopener", text: "Tell them" }) : null;
        act.appendChild(el("li", { class: a.emailed_at ? "" : "new" }, [el("div", {}, [el("small", { text: fmt.format(new Date(a.created_at)) + " · " + (KIND[a.kind] || a.kind).toUpperCase() }), el("span", { text: a.text })]), tell]));
      });
      if (!v.activity.length) act.appendChild(el("li", { text: "Nothing yet. Bookings, cancels, changes and waitlist moves show here." }));
    });
  }
  $("sumPreview").addEventListener("click", function () {
    api("summary.preview").then(function (j) {
      $("sumHint").textContent = j.emailReady ? "Sent to " + j.to + " every evening at 9pm (Jeddah time) when something happened." :
        "Email isn't connected yet. Once it is, this goes to " + j.to + " every evening at 9pm (Jeddah time).";
      var pre = $("sumPre"); pre.hidden = false;
      pre.textContent = j.count ? j.subject + "\n\n" + j.text : "Nothing new since the last summary.";
    });
  });
  $("sumSend").addEventListener("click", function () {
    api("summary.send").then(function (r) {
      if (r.error) return flash(r.error, true);
      flash(r.sent ? "Summary sent to " + r.to + "." : r.reason || "Nothing to send."); loadLive();
    });
  });

  showTab((location.hash || "").replace("#", "") || "members");
  load();
})();
