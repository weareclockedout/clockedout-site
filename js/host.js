/* Host scanner: sign in with a PIN, pick tonight's event, scan a member's
   card (or type their number), check their face, add the stamp. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var state = { events: [], member: null, scanning: false, lastRef: "", lastAt: 0, stream: null };

  function api(action, data) {
    return fetch("/api/host", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ action: action }, data || {}))
    }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }

  function show(id, on) { $(id).hidden = !on; }

  function loadState() {
    return api("state").then(function (j) {
      if (j._status === 401) { show("signin", true); show("scanner", false); return; }
      show("signin", false); show("scanner", true);
      $("hostName").textContent = "HOST · " + String(j.host || "").toUpperCase();
      state.events = j.events || [];
      var sel = $("eventSel");
      sel.innerHTML = "";
      state.events.forEach(function (e) {
        var o = document.createElement("option");
        o.value = e.id;
        o.textContent = e.name + (e.place ? " · " + e.place : "");
        sel.appendChild(o);
      });
      var none = state.events.length === 0;
      state.noEvent = none;
      show("noEvent", none);
      sel.disabled = none;
      // The camera always works: with no open event a host can still scan
      // and check who someone is; only "Add stamp" waits for an event.
      $("startCam").disabled = false;
    });
  }

  $("pinForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    show("pinError", false);
    api("login", { pin: $("pin").value.trim() }).then(function (j) {
      if (!j.ok) { $("pinError").textContent = j.error || "That PIN didn't work."; show("pinError", true); return; }
      $("pin").value = "";
      loadState();
    });
  });

  $("signOut").addEventListener("click", function () {
    stopCam();
    api("logout").then(loadState);
  });

  // ---- camera + QR ----
  var video = $("video"), canvas = $("frame"), ctx = canvas.getContext("2d", { willReadFrequently: true });

  function startCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      // In-app browsers (Instagram, WhatsApp, Gmail…) often hide the camera.
      alertMsg("This browser can't open the camera. Open app.weareclockedout.com/host in Safari, or type the member's number below.", "error");
      return;
    }
    $("startCam").disabled = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }).then(function (stream) {
      state.stream = stream;
      video.setAttribute("playsinline", "");
      video.muted = true;
      video.srcObject = stream;
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
      $("startCam").hidden = true;
      $("startCam").disabled = false;
      state.scanning = true;
      requestAnimationFrame(tick);
    }).catch(function (err) {
      $("startCam").disabled = false;
      var name = err && err.name;
      var text;
      if (name === "NotAllowedError" || name === "SecurityError") {
        text = "Camera access is blocked for this page. On iPhone: tap \"aA\" in Safari's address bar, then Website Settings, Camera, Allow (or Settings, Apps, Safari, Camera). Then tap Start scanning again.";
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        text = "No camera was found on this device. Type the member's number below.";
      } else if (name === "NotReadableError") {
        text = "Another app is using the camera. Close it and tap Start scanning again.";
      } else {
        text = "The camera didn't open (" + (name || "unknown error") + "). Type the member's number below.";
      }
      alertMsg(text, "error");
    });
  }
  function stopCam() {
    state.scanning = false;
    if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); });
    state.stream = null;
    $("startCam").hidden = false;
  }
  function tick() {
    if (!state.scanning) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA && !state.member) {
      var w = 480, h = Math.round(480 * video.videoHeight / video.videoWidth) || 480;
      canvas.width = w; canvas.height = h;
      ctx.drawImage(video, 0, 0, w, h);
      var code = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      if (code && code.data) {
        var now = Date.now();
        if (code.data !== state.lastRef || now - state.lastAt > 4000) {
          state.lastRef = code.data; state.lastAt = now;
          lookup(code.data);
        }
      }
    }
    requestAnimationFrame(tick);
  }
  $("startCam").addEventListener("click", startCam);

  // ---- lookup + stamp ----
  function alertMsg(text, kind) {
    show("result", true);
    if (!state.member) show("addBtn", false);
    $("rStatus").textContent = text;
    $("rStatus").className = "msg" + (kind ? " " + kind : "");
    show("rStatus", true);
  }

  // How the result looks: members get black with a gold tick and their tier,
  // a valid visa gets green with a tick, a used or expired visa grey with a cross.
  function look(kind, mark, label) {
    $("result").className = "result" + (kind ? " " + kind : "");
    $("rMark").textContent = mark || "";
    $("rKind").textContent = label || "";
    show("inBtn", false);
  }
  function showVisa(v) {
    state.member = null; state.visa = v;
    show("addBtn", false);
    $("rPhoto").innerHTML = ""; $("rPhoto").textContent = v.guest.charAt(0).toUpperCase();
    $("rName").textContent = v.guest.toUpperCase();
    $("rMeta").textContent = "GUEST OF " + v.sponsor.toUpperCase() + " · " + v.sponsor_no + " · " + v.code;
    show("result", true);
    var good = v.state === "valid" && !v.wrong_event;
    if (good) {
      look("visa-ok", "\u2713", "VISA · SINGLE ENTRY · VALID TONIGHT");
      show("inBtn", true); $("inBtn").disabled = false;
      alertMsg(v.consent ? "Let them in, then tap the button so the visa can't be used again. Guests pay the normal price." : "They haven't ticked the consent box on their visa yet. Ask them to open it and tick it.", "");
    } else {
      look("visa-bad", "\u2715", "VISA · " + (v.state === "used" ? "ALREADY USED" : v.wrong_event ? "FOR ANOTHER EVENT" : v.state === "expired" ? "EXPIRED" : "NOT VALID"));
      alertMsg(v.state === "used" ? "This visa was already used." : v.wrong_event ? "This visa is for " + v.event + ", not tonight's event." : v.state === "waiting" ? "This visa hasn't been approved yet." : "This visa can't be used.", "error");
    }
    if (navigator.vibrate) navigator.vibrate(good ? 60 : [80, 60, 80]);
  }
  $("inBtn").addEventListener("click", function () {
    if (!state.visa) return;
    $("inBtn").disabled = true;
    api("visa.checkin", { id: state.visa.id }).then(function (j) {
      if (j.ok) { show("inBtn", false); alertMsg("Checked in. Welcome " + state.visa.guest + ".", "ok"); }
      else { $("inBtn").disabled = false; alertMsg(j.error || "That didn't save. Try again.", "error"); if (j.state === "used") show("inBtn", false); }
    });
  });

  function lookup(ref) {
    var eventId = $("eventSel").value;
    api("lookup", { ref: ref, event_id: eventId }).then(function (j) {
      show("rBooking", false);
      if (j.visa) { showVisa(j.visa); return; }
      state.visa = null;
      if (!j.member) { look("visa-bad", "\u2715", ""); state.member = null; $("rName").textContent = ""; $("rMeta").textContent = ""; $("rPhoto").innerHTML = ""; show("addBtn", false); alertMsg(j.error || "No member found.", "error"); return; }
      state.member = j.member;
      var m = j.member;
      look("member", "\u2713", m.tier === "inner" ? "\u2605 INNER CIRCLE" : "MEMBER");
      $("rName").textContent = m.name.toUpperCase();
      $("rMeta").textContent = m.no + " · " + m.total + (m.total === 1 ? " STAMP" : " STAMPS");
      $("rPhoto").innerHTML = "";
      if (m.photo) { var im = new Image(); im.src = m.photo; im.alt = "Photo of " + m.name; $("rPhoto").appendChild(im); }
      else $("rPhoto").textContent = m.name.charAt(0).toUpperCase();
      show("result", true);
      showBooking(j.bookings);
      if (state.noEvent || !eventId) { show("addBtn", false); alertMsg("No event is open, so you can't add a stamp yet. Events open 3 hours before they start.", ""); }
      else if (j.already) { show("addBtn", false); alertMsg("Already stamped for this event.", ""); }
      else { show("addBtn", true); $("addBtn").disabled = false; show("rStatus", false); }
      if (j.audience_note && eventId && !j.already) alertMsg(j.audience_note, "error");
      if (navigator.vibrate) navigator.vibrate(60);
    });
  }

  // At a station: their booking here and payment in person.
  function showBooking(list) {
    state.booking = null;
    if (!list) { show("rBooking", false); return; }
    show("rBooking", true);
    var booked = list.filter(function (b) { return b.status === "booked"; });
    var b = booked.filter(function (x) { return x.now; })[0] || booked[0];
    var waiting = list.filter(function (x) { return x.status === "waitlist"; });
    if (b) {
      state.booking = b;
      $("rBookText").textContent = "BOOKED · " + b.time.toUpperCase() + (b.now ? " · THIS SLOT" : " · NOT THIS SLOT") +
        (booked.length > 1 ? " (ALSO " + booked.filter(function (x) { return x !== b; }).map(function (x) { return x.time.toUpperCase(); }).join(", ") + ")" : "") +
        (b.paid ? " · PAID " + b.paid.toUpperCase() + " ✓" : " · NOT PAID YET");
      show("payRow", !b.paid);
    } else {
      $("rBookText").textContent = waiting.length ? "ON THE WAITLIST · " + waiting.map(function (x) { return x.time.toUpperCase(); }).join(", ") + " · NO SEAT YET" : "NOT BOOKED HERE · WALK-IN";
      show("payRow", false);
    }
  }
  function pay(method) {
    if (!state.booking) return;
    $("payCash").disabled = $("payCard").disabled = true;
    api("booking.paid", { id: state.booking.id, method: method }).then(function (j) {
      $("payCash").disabled = $("payCard").disabled = false;
      if (j.ok) { state.booking.paid = method; show("payRow", false); $("rBookText").textContent = $("rBookText").textContent.replace(" · NOT PAID YET", " · PAID " + method.toUpperCase() + " ✓"); }
      else alertMsg(j.error || "That didn't save. Try again.", "error");
    });
  }
  $("payCash").addEventListener("click", function () { pay("cash"); });
  $("payCard").addEventListener("click", function () { pay("card"); });

  $("addBtn").addEventListener("click", function () {
    if (!state.member) return;
    $("addBtn").disabled = true;
    api("stamp", { member_id: state.member.id, event_id: $("eventSel").value }).then(function (j) {
      if (j.added) {
        show("addBtn", false);
        alertMsg("Stamp added. That's stamp " + j.total + " for " + state.member.name.split(" ")[0] + ".", "ok");
      } else if (j.reason === "already") {
        show("addBtn", false);
        alertMsg("Already stamped for this event.");
      } else {
        $("addBtn").disabled = false;
        alertMsg(j.error || "That didn't save. Try again.", "error");
      }
    });
  });

  $("nextBtn").addEventListener("click", function () {
    state.member = null; state.visa = null; state.booking = null; look("", "", ""); show("rBooking", false);
    show("result", false);
    $("manual").value = "";
  });

  $("manualForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = $("manual").value.trim();
    if (v) lookup(v);
  });

  loadState();
})();
