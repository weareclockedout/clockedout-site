// A member's private card page (/pass/SECRET): add the card to Apple Wallet,
// and choose what their public page shares. /pass/SECRET/card.pkpass is the card.
"use strict";
const { q } = require("./_lib/db");
const U = require("./_lib/util");
const { memberBySecret, passportView, touchPass } = require("./_lib/passport");
const { buildPass, appleConfig } = require("./_lib/pass");
const { pushMember } = require("./_lib/apns");
const { page, topbar, send } = require("./_lib/page");
const C = require("./_lib/club");

const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
function when(e) { return WHEN.format(new Date(e.starts_at)) + " · " + TIME.format(new Date(e.starts_at)).replace(" ", "").toLowerCase(); }
const MSGS = { saved: "Saved. Your card and page update in a few seconds.", in: "You're in. See you there.", out: "Got it. Maybe next time.",
  asked: "Visa requested. We'll let you know here once it's approved.", approved: "Visa approved. Send it to your guest below." };

// The message a member sends their guest with the visa link.
function visaMessage(v, ev, sponsor, link) {
  return "Hey " + v.guest_name + ", you're coming to " + ev.name + " (" + when(ev) + ") as my guest. Here's your Clocked Out visa:\n\n" + link +
    "\n\nOpen it, tick the box, and show the QR code at the door. It works once, for this event only.\n\nLog off. Show face.\n" + sponsor;
}
function waLink(phone, text) {
  return "https://wa.me/" + String(phone || "").replace(/[^\d]/g, "") + "?text=" + encodeURIComponent(text);
}

// "Coming up": each upcoming event with I'm in / Can't make it, and visas where they're on.
async function comingUp(m, origin) {
  const events = (await C.upcomingEvents()).filter((e) => e.rsvp_open || e.visas_on);
  if (!events.length) return "";
  const mine = new Map((await q("select event_id, going from rsvps where member_id = $1", [m.id])).map((r) => [r.event_id, r.going]));
  const visas = await q("select v.*, e.ends_at from visas v join events e on e.id = v.event_id where v.sponsor_id = $1 and e.ends_at > now() order by v.created_at", [m.id]);
  const action = "/pass/" + U.esc(m.secret);
  let html = '<div class="section"><h2 style="font-size:24px">COMING UP</h2>';
  for (const e of events) {
    const going = mine.get(e.id);
    const started = new Date(e.starts_at).getTime() < Date.now();
    html += '<div class="ev-card" id="ev' + e.id + '">' +
      '<div class="row-between"><h3>' + U.esc(e.name.toUpperCase()) + '</h3><span class="label">' + e.going + " GOING</span></div>" +
      '<p class="label">' + U.esc(when(e).toUpperCase()) + (e.place ? " · " + U.esc(e.place.toUpperCase()) : "") + "</p>";
    if (e.rsvp_open && !started) {
      html += '<form method="post" action="' + action + '" class="rsvp">' +
        '<input type="hidden" name="do" value="rsvp"><input type="hidden" name="event_id" value="' + e.id + '">' +
        (going === true
          ? '<p class="in-badge">✓ YOU’RE IN</p><button class="btn small" name="going" value="0" type="submit">Can’t make it any more</button>'
          : '<button class="btn primary" name="going" value="1" type="submit">I’m in</button>' +
            (going === false ? '<p class="note">You said you can’t make it.</p>' : '<button class="btn small" name="going" value="0" type="submit">Can’t make it</button>')) +
        "</form>";
    }
    if (e.visas_on && !started) {
      const a = await C.visaAllowance(m, e.starts_at);
      const forEv = visas.filter((v) => v.event_id === e.id);
      html += '<div class="visa-box"><div class="row-between"><p class="label strong">BRING A GUEST</p><span class="label">VISAS LEFT · ' + a.left + " / " + a.total + "</span></div>" +
        '<p class="note left">A visa lets one friend who isn’t a member come to this event. Guests pay the normal price. ' +
        (a.tier === "inner" ? "Inner Circle members get 6 visas a quarter." : "Members get 3 visas a quarter.") + "</p>";
      for (const v of forEv) {
        const st = C.visaState(v);
        const link = origin + "/v/" + v.token;
        html += '<div class="visa-row ' + st + '"><div><b>' + U.esc(v.guest_name) + '</b><span class="label">' + U.esc(v.code) + "</span></div>" +
          (st === "waiting" ? '<span class="pill wait">Waiting for approval</span>'
            : st === "valid" ? '<a class="btn small green" href="' + U.esc(waLink(v.guest_whatsapp, visaMessage(v, e, m.name.split(" ")[0], link))) + '" target="_blank" rel="noopener">Send ' + U.esc(v.guest_name) + " the visa</a>"
            : st === "used" ? '<span class="pill">Came ✓</span>'
            : st === "rejected" ? '<span class="pill">Not this time</span>' : '<span class="pill">' + st + "</span>") + "</div>";
      }
      if (a.canAsk > 0) {
        html += '<form method="post" action="' + action + '" class="visa-form">' +
          '<input type="hidden" name="do" value="visa"><input type="hidden" name="event_id" value="' + e.id + '">' +
          '<div class="field"><label for="gn' + e.id + '">GUEST’S FIRST NAME</label><input class="input" id="gn' + e.id + '" name="guest_name" maxlength="40" required autocomplete="off"></div>' +
          '<div class="field"><label for="gw' + e.id + '">GUEST’S WHATSAPP</label><input class="input" id="gw' + e.id + '" name="guest_whatsapp" inputmode="tel" placeholder="+9665XXXXXXXX" required autocomplete="off"></div>' +
          '<button class="btn" type="submit">Ask for a visa</button></form>';
      } else {
        html += '<p class="note left">' + (a.waiting ? "Your other requests are waiting for approval." : "You’ve used this quarter’s visas. New ones arrive next quarter.") + "</p>";
      }
      html += "</div>";
    }
    html += "</div>";
  }
  return html + "</div>";
}

async function readForm(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

module.exports = async (req, res) => {
  try {
    const secret = String(req.query.secret || "");
    const m = await memberBySecret(secret);
    if (!m) return send(res, 404, page("Not found · Clocked Out", topbar() + "<h1>This link has clocked out.</h1><p>Ask us on WhatsApp for a fresh one.</p>"));

    if (req.method === "POST") {
      const f = typeof req.body === "object" && req.body ? req.body : await readForm(req);
      const back = (qs, anchor) => { res.statusCode = 303; res.setHeader("Location", "/pass/" + m.secret + "?" + qs + (anchor ? "#" + anchor : "")); return res.end(); };
      if (f.do === "rsvp") {
        const r = await C.setRsvp(m.id, parseInt(f.event_id, 10), f.going === "1");
        return back(r.error ? "e=" + encodeURIComponent(r.error) : "m=" + (f.going === "1" ? "in" : "out"), "ev" + parseInt(f.event_id, 10));
      }
      if (f.do === "visa") {
        const r = await C.requestVisa(m, parseInt(f.event_id, 10), f.guest_name, f.guest_whatsapp);
        return back(r.error ? "e=" + encodeURIComponent(r.error) : "m=" + (r.visa.status === "approved" ? "approved" : "asked"), "ev" + parseInt(f.event_id, 10));
      }
      await q("update members set favourite=$2, instagram=$3, snapchat=$4, tiktok=$5, show_socials=$6, show_stamps=$7 where id=$1", [
        m.id, String(f.favourite || "").trim().slice(0, 80) || null,
        U.cleanHandle(f.instagram), U.cleanHandle(f.snapchat), U.cleanHandle(f.tiktok),
        f.show_socials === "on", f.show_stamps === "on"
      ]);
      await touchPass(m.id);
      await pushMember(m.id).catch(() => null);
      res.statusCode = 303;
      res.setHeader("Location", "/pass/" + m.secret + "?m=saved");
      return res.end();
    }

    // This browser now belongs to this member: their scans of other cards show
    // the stamps they share.
    U.setCookie(res, "co_member", U.sign(String(m.id), 180), 180);

    const v = await passportView(m);
    if (req.query.file) {
      const buf = await buildPass(v, U.origin(req));
      res.setHeader("Content-Type", "application/vnd.apple.pkpass");
      res.setHeader("Content-Disposition", 'attachment; filename="clocked-out-passport.pkpass"');
      res.setHeader("Cache-Control", "no-store");
      return res.end(buf);
    }

    const ready = appleConfig().ready;
    const qrSvg = await require("qrcode").toString(U.origin(req) + "/m/" + U.memberRef(m), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#16120F", light: "#FFFFFF" } });
    const first = U.esc(m.name.split(" ")[0]);
    const chk = (on) => (on ? " checked" : "");
    const tier = C.tierOf(m);
    const msg = req.query.e ? '<p class="msg error" role="alert">' + U.esc(String(req.query.e).slice(0, 200)) + "</p>"
      : MSGS[req.query.m] || req.query.saved ? '<p class="msg" role="status">' + (MSGS[req.query.m] || MSGS.saved) + "</p>" : "";
    const html = topbar("YOUR PASSPORT") + msg +
      '<p class="tier-pill ' + tier + '">' + (tier === "inner" ? "★ INNER CIRCLE" : "MEMBER") + "</p>" +
      "<h1 style=\"font-size:34px\">HI " + first.toUpperCase() + ".</h1>" +
      "<p>This is your Clocked Out member passport. Show it at the door and our host adds your stamp.</p>" +
      '<div class="card-preview"><div class="head"><span class="brand"><img src="/assets/passport/logo@2x.png" alt="">CLOCKED OUT</span>' +
      '<span class="label">PAGE ' + v.page + " · " + v.onPage.length + ' / 8</span></div><img class="strip" src="/api/photo?c=' + U.esc(m.code) + '&strip=2" alt="Your stamp page: your photo in the Clocked Out ring and this page’s stamps"></div>' +
      (ready
        ? '<a class="btn dark" href="/pass/' + U.esc(m.secret) + '/card.pkpass">Add to Apple Wallet</a>'
        : '<button class="btn dark" type="button" disabled>Apple Wallet card coming soon</button>') +
      '<a class="btn" href="/m/' + U.esc(U.memberRef(m)) + '">See your public page</a>' +
      await comingUp(m, U.origin(req)) +
      '<div class="section fact"><p class="label strong">NEJAIM’S WEIRD FACT ABOUT YOU</p>' +
      (m.weird_fact ? '<p class="marker">' + U.esc(m.weird_fact) + "</p>" : "<p>Nejaim hasn’t written yours yet. Give him time.</p>") +
      '<p class="note">It shows on your card and your page. Want it changed or hidden? Tell us on WhatsApp.</p></div>' +
      '<div class="section qr-box"><p class="label strong">YOUR QR CODE · ' + U.esc(v.number) + '</p>' +
      '<div class="qr" role="img" aria-label="Your member QR code. Show it at the door to get your stamp.">' + qrSvg + '</div>' +
      "<p class=\"note\">Show this at the door if your card isn’t in Apple Wallet yet. It’s the same code as on your card.</p></div>" +
      '<form class="section" method="post" action="/pass/' + U.esc(m.secret) + '">' +
      '<h2 style="font-size:24px">WHAT YOUR PAGE SHARES</h2>' +
      "<p>People who scan your card see your photo, name and number, plus anything you add here.</p>" +
      '<div class="field"><label for="fav">FAVOURITE WAY TO CLOCK OUT</label><input class="input" id="fav" name="favourite" maxlength="80" value="' + U.esc(m.favourite || "") + '"></div>' +
      '<div class="field"><label for="ig">INSTAGRAM</label><input class="input" id="ig" name="instagram" autocapitalize="none" placeholder="@yourhandle" value="' + U.esc(m.instagram || "") + '"></div>' +
      '<div class="field"><label for="sc">SNAPCHAT</label><input class="input" id="sc" name="snapchat" autocapitalize="none" placeholder="@yourhandle" value="' + U.esc(m.snapchat || "") + '"></div>' +
      '<div class="field"><label for="tt">TIKTOK</label><input class="input" id="tt" name="tiktok" autocapitalize="none" placeholder="@yourhandle" value="' + U.esc(m.tiktok || "") + '"></div>' +
      '<label class="check"><input type="checkbox" name="show_socials"' + chk(m.show_socials) + "> Show my socials</label>" +
      '<label class="check"><input type="checkbox" name="show_stamps"' + chk(m.show_stamps) + "> Show my stamp collection</label>" +
      '<button class="btn primary" type="submit">Save</button></form>' +
      '<p class="note">Keep this link to yourself: it’s how you edit your page. A keepsake for Clocked Out members, not a travel document or proof of identity.</p>';
    return send(res, 200, page("Your passport · Clocked Out", html));
  } catch (e) {
    console.error("pass", e);
    if (e.code === "NOT_READY") return send(res, 503, page("Clocked Out", "<h1>Almost ready.</h1><p>Your Apple Wallet card is being set up. Try again soon.</p>"));
    return send(res, 500, page("Clocked Out", "<h1>Something went wrong.</h1><p>Try again in a moment.</p>"));
  }
};
