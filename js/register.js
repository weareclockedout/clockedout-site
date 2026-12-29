/* Inner Circle registration: builds the form from content.js, validates in
   the brand voice, saves a draft as people type, sends JSON to
   REGISTRATION_ENDPOINT. Honeypot + minimum time instead of a CAPTCHA. */
(function () {
  "use strict";
  var CO = window.CO;
  var IC = CO.content.copy.innerCircle;
  var F = IC.fields, E = IC.errors;
  var ENDPOINT = (CO.settings.REGISTRATION_ENDPOINT || "").trim();
  var DRAFT_KEY = "co.innerCircleDraft";
  var MIN_MS_BEFORE_SUBMIT = 4000;
  var mountEl = document.getElementById("icMount");
  if (!mountEl) return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function options(list, placeholder) {
    return '<option value="">' + esc(placeholder || "Choose one") + "</option>" +
      list.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + "</option>"; }).join("");
  }
  function radios(name, list) {
    return '<div class="choice-row">' + list.map(function (o, i) {
      return '<label class="choice"><input type="radio" name="' + name + '" value="' + esc(o) + '" id="ic-' + name + "-" + i + '"><span>' + esc(o) + "</span></label>";
    }).join("") + "</div>";
  }
  var REQ = ' <span class="req">(required)</span>';

  var formHTML =
    '<form class="ic-form" id="icForm" novalidate>' +
      '<div class="form-summary" id="icSummary" tabindex="-1" hidden></div>' +

      '<div class="field" data-field="fullName"><label for="ic-fullName">' + esc(F.fullName.label) + REQ + '</label>' +
      '<input class="input" id="ic-fullName" name="fullName" type="text" autocomplete="name" autocapitalize="words" required aria-describedby="err-fullName" maxlength="100">' +
      '<p class="field-error" id="err-fullName" aria-live="polite"></p></div>' +

      '<div class="field" data-field="whatsapp"><label for="ic-whatsapp">' + esc(F.whatsapp.label) + REQ + '</label>' +
      '<input class="input" id="ic-whatsapp" name="whatsapp" type="tel" inputmode="tel" autocomplete="tel" required placeholder="' + esc(F.whatsapp.placeholder) + '" aria-describedby="hint-whatsapp err-whatsapp" maxlength="20">' +
      '<span class="hint" id="hint-whatsapp">' + esc(F.whatsapp.placeholder) + '</span>' +
      '<p class="field-error" id="err-whatsapp" aria-live="polite"></p></div>' +

      '<div class="field" data-field="email"><label for="ic-email">' + esc(F.email.label) + REQ + '</label>' +
      '<input class="input" id="ic-email" name="email" type="email" inputmode="email" autocomplete="email" required aria-describedby="err-email" maxlength="120">' +
      '<p class="field-error" id="err-email" aria-live="polite"></p></div>' +

      '<div class="field" data-field="city"><label for="ic-city">' + esc(F.city.label) + '</label>' +
      '<input class="input" id="ic-city" name="city" type="text" autocomplete="address-level2" placeholder="' + esc(F.city.placeholder) + '" maxlength="100"></div>' +

      '<div class="field" data-field="dayEnds"><label for="ic-dayEnds">' + esc(F.dayEnds.label) + '</label>' +
      '<select class="select" id="ic-dayEnds" name="dayEnds">' + options(F.dayEnds.options) + '</select></div>' +

      '<div class="field" data-field="wantToTry"><label for="ic-wantToTry">' + esc(F.wantToTry.label) + '</label>' +
      '<input class="input" id="ic-wantToTry" name="wantToTry" type="text" maxlength="140"></div>' +

      '<fieldset class="field" data-field="comingAlone"><legend>' + esc(F.comingAlone.label) + '</legend>' +
      radios("comingAlone", F.comingAlone.options) +
      '<p class="reply" id="aloneReply" aria-live="polite"></p></fieldset>' +

      '<fieldset class="field" data-field="format"><legend>' + esc(F.format.label) + '</legend>' +
      radios("format", F.format.options) + '</fieldset>' +

      '<div class="field" data-field="heardFrom"><label for="ic-heardFrom">' + esc(F.heardFrom.label) + ' <span class="req">' + esc(F.heardFrom.optional) + '</span></label>' +
      '<input class="input" id="ic-heardFrom" name="heardFrom" type="text" maxlength="120"></div>' +

      // Honeypot: hidden from people and screen readers; bots fill it in.
      '<div class="hp" aria-hidden="true"><label for="ic-website">Leave this empty</label>' +
      '<input id="ic-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>' +

      '<div class="field" data-field="consent"><label class="consent" for="ic-consent">' +
      '<input id="ic-consent" name="consent" type="checkbox" required aria-describedby="err-consent">' +
      '<span>' + esc(F.consent.label) + ' <a href="privacy.html" target="_blank" rel="noopener">' + esc(F.consent.linkText) + '</a>' + REQ + '</span></label>' +
      '<p class="field-error" id="err-consent" aria-live="polite"></p></div>' +

      '<div class="submit-row"><button class="btn" type="submit" id="icSubmit">' + esc(IC.submit) + '</button>' +
      '<p class="form-status" id="icStatus" role="status" aria-live="polite"></p></div>' +
    "</form>";

  // Sign-ups have closed for this round.
  function showClosedAfter() {
    mountEl.innerHTML = '<div class="ic-closed" role="status"><strong>' + esc(IC.closedAfterNotice) + '</strong>' + esc(IC.closedAfterSub) + "</div>";
    CO.store.remove(DRAFT_KEY);
  }
  if (!CO.registrationOpen()) { showClosedAfter(); return; }

  var closedHTML ='<div class="ic-closed" role="status"><strong>' + esc(IC.closedNotice) + '</strong>' + esc(IC.closedSub) + "</div>";

  if (!ENDPOINT) {
    // No backend yet: say so. On preview links the form is still shown below
    // (marked) so it can be reviewed.
    mountEl.innerHTML = closedHTML + (CO.debug.allowed
      ? '<p class="hint" style="margin:24px 0 12px">PREVIEW ONLY · the form below is hidden on the live site until REGISTRATION_ENDPOINT is set.</p>' + formHTML
      : "");
    if (!CO.debug.allowed) return;
  } else {
    mountEl.innerHTML = formHTML;
  }

  var form = document.getElementById("icForm");
  var submitBtn = document.getElementById("icSubmit");
  var statusEl = document.getElementById("icStatus");
  var summary = document.getElementById("icSummary");
  var aloneReply = document.getElementById("aloneReply");

  /* ---------- small behaviours ---------- */
  function syncAlone() {
    var v = (form.querySelector('input[name="comingAlone"]:checked') || {}).value;
    aloneReply.textContent = v === F.comingAlone.options[0] ? F.comingAlone.yesReply : "";
  }
  form.addEventListener("change", function (e) { if (e.target.name === "comingAlone") syncAlone(); });

  /* ---------- draft: saved as they type, survives the clock-out ---------- */
  var DRAFT_FIELDS = ["fullName", "whatsapp", "email", "city", "dayEnds", "wantToTry", "comingAlone", "format", "heardFrom", "consent"];
  function readValues() {
    var v = {};
    DRAFT_FIELDS.forEach(function (n) {
      var el = form.elements[n];
      if (!el) return;
      if (n === "consent") v[n] = el.checked;
      else if (el instanceof RadioNodeList || (el.length && el[0] && el[0].type === "radio")) {
        var c = form.querySelector('input[name="' + n + '"]:checked'); v[n] = c ? c.value : "";
      } else v[n] = el.value;
    });
    return v;
  }
  function restoreDraft() {
    var d = CO.store.getJSON(DRAFT_KEY);
    if (!d || typeof d !== "object") return;
    if (!("fullName" in d) && d.firstName) d.fullName = d.firstName; // drafts saved before the switch
    DRAFT_FIELDS.forEach(function (n) {
      if (!(n in d)) return;
      var el = form.elements[n];
      if (!el) return;
      if (n === "consent") el.checked = !!d[n];
      else if (el.length && el[0] && el[0].type === "radio") {
        var r = form.querySelector('input[name="' + n + '"][value="' + (window.CSS && CSS.escape ? CSS.escape(String(d[n])) : String(d[n])) + '"]');
        if (r) r.checked = true;
      } else el.value = String(d[n] || "");
    });
    syncAlone();
  }
  var saveT;
  function saveDraft() {
    clearTimeout(saveT);
    saveT = setTimeout(function () { CO.store.setJSON(DRAFT_KEY, readValues()); }, 250);
  }
  form.addEventListener("input", saveDraft);
  form.addEventListener("change", saveDraft);
  restoreDraft();

  /* ---------- validation ---------- */
  function normalisePhone(raw) {
    var s = String(raw || "").replace(/[\s\-().]/g, "");
    var intl = /^\+/.test(s) || /^00/.test(s);
    if (/^\+/.test(s)) s = s.slice(1);
    else if (/^00/.test(s)) s = s.slice(2);
    // Saudi mobiles: 05X / 5X / 9665X -> +9665XXXXXXXX
    var sa = s.replace(/^966/, "").replace(/^0/, "");
    if (/^5\d{8}$/.test(sa) && (!intl || /^966/.test(s))) return "+966" + sa;
    // Any other country: needs its code (+ or 00), 8-15 digits, no leading 0
    if (intl && /^[1-9]\d{7,14}$/.test(s)) return "+" + s;
    return null;
  }
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || "").trim()); }

  var checks = {
    fullName: function (v) { return v.fullName.trim().length > 0 ? "" : E.fullName; },
    whatsapp: function (v) { return normalisePhone(v.whatsapp) ? "" : E.whatsapp; },
    email: function (v) { return validEmail(v.email) ? "" : E.email; },
    consent: function (v) { return v.consent ? "" : E.consent; }
  };
  function setError(name, msg) {
    var field = form.querySelector('[data-field="' + name + '"]');
    var err = document.getElementById("err-" + name);
    var input = form.elements[name];
    if (field) field.classList.toggle("has-error", !!msg);
    if (err) err.textContent = msg || "";
    if (input && input.setAttribute) input.setAttribute("aria-invalid", msg ? "true" : "false");
  }
  function validate(only) {
    var v = readValues(), errs = [];
    Object.keys(checks).forEach(function (n) {
      if (only && only !== n) return;
      var msg = checks[n](v);
      setError(n, msg);
      if (msg) errs.push({ name: n, msg: msg });
    });
    return errs;
  }
  // Check a field when people leave it (and keep re-checking once it's flagged).
  form.addEventListener("focusout", function (e) {
    var n = e.target && e.target.name;
    if (n && checks[n] && e.target.value !== "") validate(n);
  });
  form.addEventListener("input", function (e) {
    var n = e.target && e.target.name;
    var f = n && form.querySelector('[data-field="' + n + '"]');
    if (f && f.classList.contains("has-error")) validate(n);
  });

  /* ---------- submit ---------- */
  var sending = false;
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (sending) return;
    statusEl.textContent = "";

    var errs = validate();
    if (errs.length) {
      summary.innerHTML = esc(E.summary) + "<ul>" + errs.map(function (er) {
        var id = er.name === "consent" ? "ic-consent" : "ic-" + er.name;
        return '<li><a href="#' + id + '">' + esc(er.msg) + "</a></li>";
      }).join("") + "</ul>";
      summary.hidden = false;
      summary.focus();
      return;
    }
    summary.hidden = true;

    // Bots: filled the honeypot, or submitted the moment the page appeared.
    if (form.elements.website.value) { showSuccess(null); return; }
    if (performance.now() < MIN_MS_BEFORE_SUBMIT) { statusEl.textContent = E.tooFast; return; }

    if (!ENDPOINT) { statusEl.textContent = IC.closedNotice; return; }

    var v = readValues();
    var payload = {
      fullName: v.fullName.trim(),
      firstName: v.fullName.trim(), // same value: the live sheet script still checks this name
      whatsapp: normalisePhone(v.whatsapp),
      email: v.email.trim(),
      city: v.city.trim(),
      dayEnds: v.dayEnds,
      wantToTry: v.wantToTry.trim(),
      comingAlone: v.comingAlone,
      format: v.format,
      heardFrom: v.heardFrom.trim(),
      consent: true,
      consentText: F.consent.label,
      submittedAt: new Date().toISOString(),
      submittedAtJeddah: CO.fmtFull() + " " + CO.fmtTime(null, true),
      page: location.origin + location.pathname
    };

    sending = true;
    submitBtn.disabled = true;
    statusEl.textContent = IC.sending;
    // text/plain keeps this a "simple" request (no CORS preflight), which is
    // what a Google Apps Script web app accepts.
    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text().then(function (t) { try { return JSON.parse(t); } catch (er) { return {}; } });
      })
      .then(function (data) {
        if (data && data.ok === false) throw new Error(data.error || "rejected");
        CO.store.remove(DRAFT_KEY);
        showSuccess(data && (data.member || data.memberNumber));
      })
      .catch(function (err) {
        // The page was open since before the deadline: the sheet says we're closed.
        if (err && err.message === "closed") { clearTimeout(saveT); showClosedAfter(); return; }
        statusEl.textContent = E.network;
      })
      .then(function () { sending = false; submitBtn.disabled = false; });
  });

  function successLine() {
    var ev = CO.nextEvent();
    if (ev && IC.success.indexOf("{date}") !== -1) return IC.success.replace("{date}", ev.label);
    return IC.successNoEvent || IC.success.replace(" on {date}", "");
  }

  function showSuccess(member) {
    var memberLine = "";
    if (member != null && member !== "") {
      var num = /^\d+$/.test(String(member)) ? ("00" + member).slice(-Math.max(3, String(member).length)) : String(member);
      memberLine = '<p class="member">' + esc(IC.memberPrefix + num) + "</p>";
    }
    var box = document.createElement("div");
    box.className = "ic-success";
    box.setAttribute("tabindex", "-1");
    box.setAttribute("role", "status");
    box.innerHTML =
      '<div class="stamp-hit stamp-land"><img src="assets/logo/stamp-red-600.jpg" width="600" height="600" alt="The Clocked Out stamp">' +
      '<video class="stamp-coin" muted loop playsinline disablepictureinpicture preload="auto" aria-hidden="true" hidden></video></div>' +
      '<span class="stamp-label stamp-land">' + esc(IC.successStampLabel) + " · " + esc(CO.fmtFull()) + "</span>" +
      "<p>" + esc(successLine()) + "</p>" + memberLine;
    form.replaceWith(box);
    // The stamp becomes the spinning 3D coin once its video is playing.
    var coin = box.querySelector(".stamp-coin"), src = CO.coinVideoSrc(coin);
    if (src) {
      coin.src = src;
      CO.playCoin(coin, function () { box.querySelector(".stamp-hit").classList.add("has-coin"); });
    }
    box.focus({ preventScroll: false });
    CO.sound.thud();
  }
})();
