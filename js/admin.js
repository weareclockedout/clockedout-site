/* Passport dashboard: events, hosts, members and their stamps. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var data = null, photoData = null, openMember = null;
  var picked = "STAR", artData = null, artImg = null;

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
  var fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  function load() {
    return api("overview").then(function (j) {
      if (j._status === 401) { $("signin").hidden = false; $("app").hidden = true; return; }
      if (j.error) { flash(j.error, true); }
      data = j;
      $("signin").hidden = true; $("app").hidden = false;
      $("hostUrl").textContent = j.origin + "/host";
      $("appleStatus").textContent = j.apple.ready
        ? "Apple Wallet is connected (" + j.apple.passTypeId + "). Members can add their cards."
        : "Apple Wallet isn't connected yet. Everything else works; the Add to Apple Wallet button switches on once the Apple settings are added.";
      renderPicker(); renderEvents(); renderHosts(); renderMembers();
      if (openMember) showStamps(openMember);
    });
  }

  // ---- stamp picker ----
  var SVGNS = "http://www.w3.org/2000/svg";
  function drawingSvg(path, size) {
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("width", size); svg.setAttribute("height", size); svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "#B4281E"); svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round"); svg.setAttribute("aria-hidden", "true");
    var p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", path); svg.appendChild(p);
    return svg;
  }
  function stampInfo(key) {
    var a = (data.art || []).filter(function (x) { return x.key === key; })[0];
    if (a) return { key: a.key, label: a.name, src: a.src };
    var b = (data.builtIns || []).filter(function (x) { return x.key === key; })[0];
    return b || (data.builtIns || [])[0];
  }
  function thumb(info, cls, size) {
    var t = el("span", { class: cls, "aria-hidden": "true" });
    if (!info) return t;
    if (info.src) t.appendChild(el("img", { src: info.src, alt: "", loading: "lazy" }));
    else { t.appendChild(el("img", { src: "/assets/passport/ring-red.png", alt: "" })); t.appendChild(drawingSvg(info.path, size)); }
    return t;
  }
  function pick(key) {
    picked = key; $("evIcon").value = key;
    var info = stampInfo(key);
    $("pickName").textContent = info ? info.label : key;
    Array.prototype.forEach.call(document.querySelectorAll("#eventForm .tile[role=radio]"), function (t) {
      t.setAttribute("aria-checked", t.dataset.key === key ? "true" : "false");
    });
  }
  function tile(info) {
    return el("button", { class: "tile", type: "button", role: "radio", "aria-checked": "false", "data-key": info.key, title: info.label,
      on: { click: function () { pick(info.key); } } }, [thumb(info, "thumb", 18), el("span", { class: "nm", text: info.label })]);
  }
  function renderPicker() {
    var box = $("stampPicker"); box.innerHTML = "";
    box.appendChild(el("button", { class: "tile add", type: "button", on: { click: openUpload } },
      [el("span", { class: "plus", "aria-hidden": "true", text: "+" }), el("span", { class: "nm", text: "Upload a stamp" })]));
    (data.art || []).forEach(function (a) {
      var info = { key: a.key, label: a.name, src: a.src };
      var wrap = el("div", { class: "tile-wrap" }, [tile(info)]);
      if (!a.used) wrap.appendChild(el("button", { class: "tile-x", type: "button", "aria-label": "Delete the " + a.name + " stamp", text: "×", on: { click: function () {
        if (!confirm("Delete the " + a.name + " stamp from your library?")) return;
        api("art.delete", { id: a.id }).then(function (r) { if (r.error) flash(r.error, true); else flash("Stamp deleted."); load(); });
      } } }));
      box.appendChild(wrap);
    });
    var draw = $("drawingPicker"); draw.innerHTML = "";
    (data.builtIns || []).forEach(function (b) { (b.src ? box : draw).appendChild(tile(b)); });
    if (!stampInfo(picked) || stampInfo(picked).key !== picked) picked = "STAR";
    var isDrawing = !(stampInfo(picked) || {}).src;
    if (isDrawing && picked !== "STAR") $("drawingsBox").open = true;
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
      .replace(/\b(final|copy|stamp|v\d+)\b/ig, "").replace(/\s+/g, " ").trim().replace(/\b\w/g, function (c) { return c.toUpperCase(); }).slice(0, 40);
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

  function renderEvents() {
    var ul = $("eventList"); ul.innerHTML = "";
    var sel = $("stampEvent"); sel.innerHTML = "";
    data.events.forEach(function (e) {
      ul.appendChild(el("li", {}, [
        el("div", { class: "ev" }, [thumb(stampInfo(e.icon), "ev-thumb", 13),
          el("div", {}, [el("b", { text: e.name }), el("small", { text: fmt.format(new Date(e.starts_at)) + (e.place ? " · " + e.place : "") + " · " + e.stamped + " stamped" })])]),
        e.stamped ? null : el("button", { class: "mini-btn", type: "button", text: "Delete", on: { click: function () {
          if (!confirm("Delete " + e.name + "?")) return;
          api("event.delete", { id: e.id }).then(function (r) { if (r.error) flash(r.error, true); load(); });
        } } })
      ]));
      sel.appendChild(el("option", { value: e.id, text: e.name + " · " + fmt.format(new Date(e.starts_at)) }));
    });
    if (!data.events.length) ul.appendChild(el("li", { text: "No events yet." }));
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
  function renderMembers() {
    var tb = $("memberRows"); tb.innerHTML = "";
    data.members.forEach(function (m) {
      var cardLink = data.origin + "/pass/" + m.secret, pageLink = data.origin + "/m/" + m.ref;
      tb.appendChild(el("tr", {}, [
        el("td", { text: m.no }),
        el("td", {}, [el("b", { text: m.name }), m.full_name ? el("small", { text: " " + m.full_name }) : null]),
        el("td", { text: String(m.stamps) }),
        el("td", { text: String(m.phones) }),
        el("td", {}, [el("img", { class: "strip", loading: "lazy", alt: "Card picture for " + m.name, src: "/api/photo?c=" + m.code + "&strip=1&v=" + m.stamps })]),
        el("td", {}, [el("div", { class: "links" }, [
          el("button", { class: "mini-btn", type: "button", text: "Copy card link", on: { click: function () { copy(cardLink, "Card link"); } } }),
          el("a", { class: "mini-btn", href: pageLink, target: "_blank", rel: "noopener", text: "Public page" })
        ])]),
        el("td", {}, [el("div", { class: "links" }, [
          el("button", { class: "mini-btn", type: "button", text: "Edit", on: { click: function () { editMember(m); } } }),
          el("button", { class: "mini-btn", type: "button", text: "Stamps", on: { click: function () { openMember = m; showStamps(m); } } })
        ])])
      ]));
    });
    if (!data.members.length) tb.appendChild(el("tr", {}, [el("td", { colspan: "7", text: "No members yet. Add yourself first." })]));
  }

  function showStamps(m) {
    $("stampPanel").hidden = false;
    $("stampTitle").textContent = "STAMPS · " + m.name.toUpperCase() + " · " + m.no;
    api("member.stamps", { id: m.id }).then(function (j) {
      var ul = $("stampList"); ul.innerHTML = "";
      (j.stamps || []).forEach(function (s) {
        ul.appendChild(el("li", {}, [
          el("div", {}, [el("b", { text: s.name }), el("small", { text: fmt.format(new Date(s.stamped_at)) })]),
          el("button", { class: "mini-btn", type: "button", text: "Remove", on: { click: function () {
            if (!confirm("Remove the " + s.name + " stamp from " + m.name + "?")) return;
            api("stamp.remove", { member_id: m.id, event_id: s.event_id }).then(load);
          } } })
        ]));
      });
      if (!(j.stamps || []).length) ul.appendChild(el("li", { text: "No stamps yet." }));
    });
    $("stampPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("stampAddForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!openMember) return;
    api("stamp.add", { member_id: openMember.id, event_id: $("stampEvent").value }).then(function (r) {
      flash(r.added ? "Stamp added." : r.reason === "already" ? "They already have that stamp." : (r.error || "Didn't save."), !r.added && r.reason !== "already");
      load();
    });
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
    var d = $("evDate").value;
    var start = d + "T" + $("evStart").value + ":00+03:00";
    var endDay = $("evEnd").value <= $("evStart").value ? nextDay(d) : d; // ends after midnight
    api("event.create", { name: $("evName").value, place: $("evPlace").value, icon: $("evIcon").value,
      starts_at: start, ends_at: endDay + "T" + $("evEnd").value + ":00+03:00" }).then(function (r) {
      if (r.error) return flash(r.error, true);
      $("eventForm").reset(); $("evStart").value = "19:00"; $("evEnd").value = "22:00"; pick("STAR");
      flash("Event added."); load();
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
        var s = Math.min(img.naturalWidth, img.naturalHeight), size = 600;
        var c = document.createElement("canvas"); c.width = size; c.height = size;
        c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
        photoData = c.toDataURL("image/jpeg", 0.85);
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
    $("mFav").value = m.favourite || ""; $("mIg").value = m.instagram || ""; $("mSc").value = m.snapchat || ""; $("mTt").value = m.tiktok || "";
    $("memberFormTitle").textContent = "EDIT " + m.name.toUpperCase() + " · " + m.no;
    $("memberSave").textContent = "Save changes"; $("memberCancel").hidden = false;
    $("mPreview").src = m.has_photo ? "/api/photo?c=" + m.code : ""; $("mPreview").hidden = !m.has_photo;
    photoData = null;
    $("memberForm").scrollIntoView({ behavior: "smooth" });
  }
  function resetMemberForm() {
    $("memberForm").reset(); $("mId").value = ""; photoData = null;
    $("mPreview").hidden = true; $("memberCancel").hidden = true;
    $("memberFormTitle").textContent = "ADD A MEMBER"; $("memberSave").textContent = "Add member";
  }
  $("memberCancel").addEventListener("click", resetMemberForm);
  $("memberForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var id = $("mId").value;
    var payload = { id: id, name: $("mName").value, full_name: $("mFull").value, number: $("mNumber").value,
      favourite: $("mFav").value, instagram: $("mIg").value, snapchat: $("mSc").value, tiktok: $("mTt").value, photo: photoData };
    api(id ? "member.update" : "member.create", payload).then(function (r) {
      if (r.error) return flash(r.error, true);
      flash(id ? "Saved. Their card updates in a few seconds." : "Member added. Copy their card link and send it to them.");
      resetMemberForm(); load();
    });
  });

  load();
})();
