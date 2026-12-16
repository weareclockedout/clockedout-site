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
      show("noEvent", none);
      sel.disabled = none;
      $("startCam").disabled = none;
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
      alertMsg("This phone's browser can't open the camera. Type the member's number below instead.");
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then(function (stream) {
      state.stream = stream;
      video.srcObject = stream;
      video.play();
      $("startCam").hidden = true;
      state.scanning = true;
      requestAnimationFrame(tick);
    }).catch(function () {
      alertMsg("The camera didn't open. Allow camera access for this site in Settings, or type the member's number below.");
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
    $("rStatus").textContent = text;
    $("rStatus").className = "msg" + (kind ? " " + kind : "");
    show("rStatus", true);
  }

  function lookup(ref) {
    var eventId = $("eventSel").value;
    api("lookup", { ref: ref, event_id: eventId }).then(function (j) {
      if (!j.member) { state.member = null; $("rName").textContent = ""; $("rMeta").textContent = ""; $("rPhoto").innerHTML = ""; show("addBtn", false); alertMsg(j.error || "No member found.", "error"); return; }
      state.member = j.member;
      var m = j.member;
      $("rName").textContent = m.name.toUpperCase();
      $("rMeta").textContent = m.no + " · " + m.total + (m.total === 1 ? " STAMP" : " STAMPS");
      $("rPhoto").innerHTML = "";
      if (m.photo) { var im = new Image(); im.src = m.photo; im.alt = "Photo of " + m.name; $("rPhoto").appendChild(im); }
      else $("rPhoto").textContent = m.name.charAt(0).toUpperCase();
      show("result", true);
      if (j.already) { show("addBtn", false); alertMsg("Already stamped for this event.", ""); }
      else { show("addBtn", true); $("addBtn").disabled = false; show("rStatus", false); }
      if (navigator.vibrate) navigator.vibrate(60);
    });
  }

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
    state.member = null;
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
