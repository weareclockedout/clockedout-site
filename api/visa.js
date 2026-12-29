// A guest's visa (/v/TOKEN): one guest, one event. The guest agrees to us
// keeping their name and number for the event, then shows the QR code at the
// door. Also answers /join/TOKEN, the one-time invite links (see join()).
"use strict";
const { q, one } = require("./_lib/db");
const U = require("./_lib/util");
const C = require("./_lib/club");
const E = require("./_lib/eventinfo");
const { page, topbar, send } = require("./_lib/page");

const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
const t12 = (d) => TIME.format(new Date(d)).replace(" ", "").toLowerCase();

async function readForm(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

const PRODUCTION = /^(www\.)?weareclockedout\.com$/i;
// Where the website's sign-up form sends new members: the sheet's web app.
const ENDPOINT = process.env.REGISTRATION_ENDPOINT ||
  "https://script.google.com/macros/s/AKfycbz2QDq7_JSNAd7JW1UklbUXU7wzY8RSncKTWFyHa96YUVl7I4p3iIYqArjZO8VgYqA/exec";

// Proves to the sheet's script that a sign-up came through an invite link, so it
// still gets in after public sign-ups close. Same value as in the script's
// properties (see showInviteKey in apps-script/inner-circle.gs).
const INVITE_KEY = (process.env.INVITE_SIGNUP_KEY || "").trim();

async function visa(req, res) {
  const token = String(req.query.token || "");
  const v = /^[a-z0-9]{12,40}$/.test(token) ? await one(
    "select v.*, e.name as event_name, e.place, e.map_url, (select extract(epoch from f.updated_at)::int from event_flyers f where f.event_id = e.id) as flyer_v, e.starts_at, e.ends_at, e.audience, m.name as sponsor_name, m.number as sponsor_number " +
    "from visas v join events e on e.id = v.event_id join members m on m.id = v.sponsor_id where v.token = $1", [token]) : null;
  if (!v) return notFound(res);

  if (req.method === "POST") {
    const f = await readForm(req);
    if (f.consent === "on" && !v.consent_at) await q("update visas set consent_at = now() where id = $1", [v.id]);
    res.statusCode = 303; res.setHeader("Location", "/v/" + token); return res.end();
  }

  const state = C.visaState(v);
  const ev = { id: v.event_id, name: v.event_name, place: v.place, map_url: v.map_url, flyer_v: v.flyer_v, starts_at: v.starts_at, ends_at: v.ends_at };
  // The guest gets the location and calendar with their QR code: visa approved and the box ticked.
  const coming = state === "valid" && Boolean(v.consent_at);
  if (req.query.cal) return coming ? E.sendCalendar(res, ev, ["You're coming as " + v.sponsor_name.split(" ")[0] + "'s guest. Show your visa QR code at the door."]) : notFound(res);
  const sponsor = U.esc(v.sponsor_name) + " · " + U.memberNo(v.sponsor_number);
  let body = "";
  if (state === "waiting" || state === "lapsed" || state === "rejected") {
    const text = state === "waiting" ? "This visa is waiting for approval. Your friend will send it again once it’s ready."
      : state === "rejected" ? "This visa wasn’t issued. Ask your friend about another event." : "This request ended with the event.";
    body = '<div class="visa-card off"><p class="visa-kicker">VISA · SINGLE ENTRY</p><h1>NOT READY</h1><p>' + text + "</p></div>";
    return send(res, 200, page("Visa · Clocked Out", topbar("GUEST VISA") + body));
  }
  const qr = await require("qrcode").toString(U.origin(req) + "/v/" + token, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#16120F", light: "#FFFFFF" } });
  const status = state === "used" ? '<p class="visa-status">USED · CHECKED IN ' + U.esc(t12(v.used_at).toUpperCase()) + "</p>"
    : state === "expired" ? '<p class="visa-status">EXPIRED · THE EVENT HAS ENDED</p>' : "";
  body = '<div class="visa-card ' + state + '">' +
    '<div class="visa-top"><span class="visa-kicker">VISA · SINGLE ENTRY</span><span class="visa-no">' + U.esc(v.code) + "</span></div>" +
    '<div class="visa-main"><div class="visa-stamp" aria-hidden="true"><img src="/assets/passport/ring-night.png" alt=""><span>VISA<small>SINGLE ENTRY</small></span></div>' +
    '<div><p class="visa-l">GUEST</p><h1>' + U.esc(v.guest_name.toUpperCase()) + '</h1><p class="visa-l">GUEST OF ' + sponsor.toUpperCase() + "</p></div></div>" +
    '<div class="visa-grid"><div><p class="visa-l">EVENT</p><b>' + U.esc(v.event_name) + '</b>' + (C.cleanAudience(v.audience) !== "mixed" ? '<p class="visa-l">' + C.AUDIENCE[C.cleanAudience(v.audience)].toUpperCase() + "</p>" : "") + '</div><div><p class="visa-l">DATE</p><b>' + U.esc(WHEN.format(new Date(v.starts_at))) + "</b></div>" +
    '<div><p class="visa-l">TIME</p><b>' + U.esc(t12(v.starts_at)) + "–" + U.esc(t12(v.ends_at)) + '</b></div><div><p class="visa-l">PLACE</p><b>' + U.esc(coming ? E.placeOf(ev) || (ev.map_url ? "See below" : "Coming soon") : state === "valid" ? "Tick the box below to see it" : E.placeOf(ev) || "") + "</b></div></div>" +
    status +
    (state === "valid" && !v.consent_at
      ? '<form method="post" action="/v/' + U.esc(token) + '" class="visa-consent"><label class="check"><input type="checkbox" name="consent" required> ' +
        "I agree that Clocked Out can keep my first name and WhatsApp number for this event and contact me about it.</label>" +
        '<button class="btn dark" type="submit">Show my visa QR code</button><p class="visa-small">Read our <a href="/privacy.html">privacy notice</a>.</p></form>'
      : state === "valid" ? '<div class="visa-qr" role="img" aria-label="Your visa QR code. Show it at the door.">' + qr + "</div><p class=\"visa-small\">Show this at the door. It works once.</p>" : "") +
    '<p class="visa-small">Expires when the event ends · not a travel visa</p></div>' +
    (coming ? E.whereBox(ev, "/v/" + token + "/calendar", []) : "") + E.flyerImg(ev) +
    '<p class="note">Guests pay the normal price at the event. Questions? Ask ' + U.esc(v.sponsor_name.split(" ")[0]) + ".</p>";
  return send(res, 200, page("Your visa · Clocked Out", topbar("GUEST VISA") + body));
}

function notFound(res) {
  return send(res, 404, page("Not found · Clocked Out", topbar() + "<h1>This link has clocked out.</h1><p>Ask the person who sent it for a fresh one.</p>"));
}

// ---- one-time invite links: /join/TOKEN ----
const FORMATS = ["Mixed", "Women-only", "Men-only", "No preference"];
async function join(req, res) {
  const token = String(req.query.token || "");
  const inv = /^[a-z0-9]{12,40}$/.test(token) ? await one("select * from invites where token = $1", [token]) : null;
  if (!inv) return notFound(res);
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(":")[0];
  const testMode = !PRODUCTION.test(host);
  const state = C.inviteState(inv);
  const closed = (title, text) => send(res, 200, page("Join · Clocked Out", topbar("INVITE") + "<h1>" + title + "</h1><p>" + text + "</p>"));
  if (state === "used") return closed("YOU’RE ALREADY IN.", "This invite has been used" + (inv.member_number ? " (member " + U.memberNo(inv.member_number) + ")" : "") + ". Your passport link arrives on WhatsApp.");
  if (state === "expired") return closed("THIS INVITE EXPIRED.", "Ask the person who sent it for a fresh link.");
  if (state === "revoked") return closed("THIS INVITE WAS SWITCHED OFF.", "Ask the person who sent it for a fresh link.");

  let err = "", f = {};
  if (req.method === "POST") {
    f = await readForm(req);
    const full = String(f.fullName || "").trim().replace(/\s+/g, " ").slice(0, 100);
    const wa = C.phoneFromForm(f.whatsapp_cc, f.whatsapp);
    const email = String(f.email || "").trim().slice(0, 120);
    if (f.website) err = "Something went wrong. Try again.";
    else if (!full) err = "Add your full name.";
    else if (!wa) err = "That WhatsApp number doesn't look right. Pick the country, then type the number (a 0 at the start is fine).";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) err = "Add an email address we can reach you on.";
    else if (f.consent !== "on") err = "Tick the box so we can keep your details and message you about events.";
    if (!err) {
      // Claim the link first so it can only ever be used once.
      const claimed = await one("update invites set used_at = now(), joined_name = $2 where id = $1 and used_at is null and not revoked and expires_at > now() returning id", [inv.id, full]);
      if (!claimed) return closed("THIS INVITE WAS JUST USED.", "Ask the person who sent it for a fresh link.");
      let number = null;
      if (testMode) {
        number = null; // the test site never writes to the real sign-up sheet
      } else {
        try {
          const now = new Date();
          const r = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({
            fullName: full, firstName: full, whatsapp: wa, email, city: String(f.city || "").trim().slice(0, 100),
            dayEnds: "", wantToTry: String(f.wantToTry || "").trim().slice(0, 140), comingAlone: String(f.comingAlone || ""),
            format: FORMATS.includes(f.format) ? f.format : "", heardFrom: "Invite link (" + inv.first_name + ")",
            inviteKey: INVITE_KEY,
            consent: true, consentText: "Agreed on the invite page", submittedAt: now.toISOString(),
            submittedAtJeddah: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now),
            page: "https://www.weareclockedout.com/join (invite link)"
          }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || j.ok === false) throw new Error(j.error || "HTTP " + r.status);
          number = parseInt(j.member, 10) || null;
        } catch (e) {
          console.error("join", e);
          await q("update invites set used_at = null, joined_name = null where id = $1", [inv.id]);
          // "closed" = the script didn't accept our invite key: INVITE_SIGNUP_KEY is
          // missing or different in Vercel. The guest can't fix that by retrying.
          err = e.message === "closed"
            ? "Something’s wrong on our side, not yours. Tell the person who sent your link. It still works once we fix it."
            : "That didn’t go through. Check your connection and try again.";
        }
      }
      if (!err) {
        if (number) await q("update invites set member_number = $2 where id = $1", [inv.id, number]);
        return send(res, 200, page("You're in · Clocked Out", topbar("INVITE") +
          (testMode ? '<p class="msg">TEST SITE · nothing was sent to the sign-up sheet, and the link is now marked as used.</p>' : "") +
          '<p class="tier-pill member">MEMBER</p><h1>YOU’RE IN.</h1>' +
          (number ? '<p class="label strong">MEMBER ' + U.memberNo(number) + "</p>" : "") +
          "<p>Welcome to Clocked Out. Your member passport arrives on WhatsApp soon. Show it at the door and our host adds your stamp.</p>" +
          '<p class="marker">Log off. Show face.</p>'));
      }
    }
  }
  const v = (k) => U.esc(f[k] || "");
  const radio = (name, opts) => opts.map((o) => '<label class="check"><input type="radio" name="' + name + '" value="' + U.esc(o) + '"' + (f[name] === o ? " checked" : "") + "> " + U.esc(o) + "</label>").join("");
  const html = topbar("INVITE") +
    (testMode ? '<p class="msg">TEST SITE · sign-ups here don’t reach the real sheet.</p>' : "") +
    "<h1 style=\"font-size:34px\">HI " + U.esc(inv.first_name.toUpperCase()) + ".</h1>" +
    "<p>You’ve been invited to join Clocked Out: easy plans with new people in Jeddah, light on time, money and effort. This link is just for you and works once.</p>" +
    (err ? '<p class="msg error" role="alert">' + U.esc(err) + "</p>" : "") +
    '<form class="section" method="post" action="/join/' + U.esc(token) + '">' +
    '<div class="field"><label for="fn">FULL NAME (REQUIRED)</label><input class="input" id="fn" name="fullName" autocomplete="name" maxlength="100" required value="' + v("fullName") + '"></div>' +
    '<div class="field"><label for="wa">WHATSAPP NUMBER (REQUIRED)</label>' + C.phoneInput({ name: "whatsapp", id: "wa", value: f.whatsapp, cc: f.whatsapp_cc, required: true }) + "</div>" +
    '<div class="field"><label for="em">EMAIL (REQUIRED)</label><input class="input" id="em" name="email" type="email" autocomplete="email" maxlength="120" required value="' + v("email") + '"></div>' +
    '<div class="field"><label for="ci">WHICH CITY ARE YOU BASED IN?</label><input class="input" id="ci" name="city" maxlength="100" placeholder="e.g. Jeddah" value="' + v("city") + '"></div>' +
    '<div class="field"><label for="wt">ONE THING YOU’VE ALWAYS WANTED TO TRY?</label><input class="input" id="wt" name="wantToTry" maxlength="140" value="' + v("wantToTry") + '"></div>' +
    '<fieldset class="field plain"><legend class="label">COMING ALONE?</legend>' + radio("comingAlone", ["Yes", "With a friend"]) + "</fieldset>" +
    '<fieldset class="field plain"><legend class="label">PREFERRED FORMAT</legend>' + radio("format", FORMATS) + "</fieldset>" +
    '<div class="hp" aria-hidden="true"><label for="hp">Leave this empty</label><input id="hp" name="website" tabindex="-1" autocomplete="off"></div>' +
    '<label class="check"><input type="checkbox" name="consent" required' + (f.consent === "on" ? " checked" : "") + '> I agree that Clocked Out can store my details and contact me about events. <a href="/privacy.html" target="_blank" rel="noopener">Privacy notice</a></label>' +
    '<button class="btn primary" type="submit">Count me in</button></form>' +
    '<p class="note">Nobody here asks what you do.</p>';
  return send(res, 200, page("You're invited · Clocked Out", html));
}

module.exports = async (req, res) => {
  try {
    if (req.query.join) return await join(req, res);
    return await visa(req, res);
  } catch (e) {
    console.error("visa", e);
    return send(res, 500, page("Clocked Out", "<h1>Something went wrong.</h1><p>Try again in a moment.</p>"));
  }
};
