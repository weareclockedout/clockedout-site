// A member's private card page (/pass/SECRET): add the card to Apple Wallet,
// and choose what their public page shares. /pass/SECRET/card.pkpass is the card.
"use strict";
const { q } = require("./_lib/db");
const U = require("./_lib/util");
const { memberBySecret, passportView, touchPass } = require("./_lib/passport");
const { buildPass, appleConfig } = require("./_lib/pass");
const { pushMember } = require("./_lib/apns");
const { page, topbar, send } = require("./_lib/page");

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
      await q("update members set favourite=$2, instagram=$3, snapchat=$4, tiktok=$5, show_socials=$6, show_stamps=$7 where id=$1", [
        m.id, String(f.favourite || "").trim().slice(0, 80) || null,
        U.cleanHandle(f.instagram), U.cleanHandle(f.snapchat), U.cleanHandle(f.tiktok),
        f.show_socials === "on", f.show_stamps === "on"
      ]);
      await touchPass(m.id);
      await pushMember(m.id).catch(() => null);
      res.statusCode = 303;
      res.setHeader("Location", "/pass/" + m.secret + "?saved=1");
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
    const html = topbar("YOUR PASSPORT") +
      (req.query.saved ? '<p class="msg">Saved. Your card and page update in a few seconds.</p>' : "") +
      "<h1 style=\"font-size:34px\">HI " + first.toUpperCase() + ".</h1>" +
      "<p>This is your Clocked Out member passport. Show it at the door and our host adds your stamp.</p>" +
      '<div class="card-preview"><div class="head"><span class="brand"><img src="/assets/passport/logo@2x.png" alt="">CLOCKED OUT</span>' +
      '<span class="label">PAGE ' + v.page + " · " + v.onPage.length + ' / 8</span></div><img class="strip" src="/api/photo?c=' + U.esc(m.code) + '&strip=2" alt="Your stamp page: your photo in the Clocked Out ring and this page’s stamps"></div>' +
      (ready
        ? '<a class="btn dark" href="/pass/' + U.esc(m.secret) + '/card.pkpass">Add to Apple Wallet</a>'
        : '<button class="btn dark" type="button" disabled>Apple Wallet card coming soon</button>') +
      '<a class="btn" href="/m/' + U.esc(U.memberRef(m)) + '">See your public page</a>' +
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
