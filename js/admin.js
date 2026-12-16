/* Passport dashboard: events, hosts, members and their stamps. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var data = null, photoData = null, openMember = null;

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
      renderIcons(); renderEvents(); renderHosts(); renderMembers();
      if (openMember) showStamps(openMember);
    });
  }

  function renderIcons() {
    var sel = $("evIcon"); if (sel.options.length) return;
    Object.keys(data.icons).forEach(function (k) { sel.appendChild(el("option", { value: k, text: data.icons[k] })); });
  }
  function renderEvents() {
    var ul = $("eventList"); ul.innerHTML = "";
    var sel = $("stampEvent"); sel.innerHTML = "";
    data.events.forEach(function (e) {
      ul.appendChild(el("li", {}, [
        el("div", {}, [el("b", { text: e.name }), el("small", { text: fmt.format(new Date(e.starts_at)) + (e.place ? " · " + e.place : "") + " · " + e.stamped + " stamped" })]),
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
      $("eventForm").reset(); $("evStart").value = "19:00"; $("evEnd").value = "22:00";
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
    $("mNumber").value = m.number; $("mNumber").disabled = true;
    $("mFav").value = m.favourite || ""; $("mIg").value = m.instagram || ""; $("mSc").value = m.snapchat || ""; $("mTt").value = m.tiktok || "";
    $("memberFormTitle").textContent = "EDIT " + m.name.toUpperCase() + " · " + m.no;
    $("memberSave").textContent = "Save changes"; $("memberCancel").hidden = false;
    $("mPreview").src = m.has_photo ? "/api/photo?c=" + m.code : ""; $("mPreview").hidden = !m.has_photo;
    photoData = null;
    $("memberForm").scrollIntoView({ behavior: "smooth" });
  }
  function resetMemberForm() {
    $("memberForm").reset(); $("mId").value = ""; $("mNumber").disabled = false; photoData = null;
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
