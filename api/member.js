// A member's public page: what opens when someone scans their card's QR code
// with a normal camera (/m/CO-0001-xxxxxxxx).
"use strict";
const { q } = require("./_lib/db");
const U = require("./_lib/util");
const { memberByRef, passportView } = require("./_lib/passport");
const { stampImageUrl, HELP_COLOURS, helpStep } = require("./_lib/icons");

// The Helping Hand's 10 colours: the ones they've earned, the rest faded.
function helpRow(times) {
  const have = times >= HELP_COLOURS.length ? HELP_COLOURS.length : times;
  const toGold = HELP_COLOURS.length - (times % HELP_COLOURS.length);
  return '<div class="help-row" role="img" aria-label="' + have + " of " + HELP_COLOURS.length + ' colours collected">' +
    HELP_COLOURS.map((c, i) => '<img src="' + stampImageUrl("HELP" + (i + 1)) + '" alt="" loading="lazy"' + (i < have ? "" : ' class="off"') + ">").join("") + "</div>" +
    "<p>Colour now: <b>" + HELP_COLOURS[helpStep(times) - 1] + "</b>. " + toGold + " more to " + (times >= HELP_COLOURS.length ? "the next gold" : "gold") + ".</p>";
}
const { page, topbar, photoStamp, send } = require("./_lib/page");
const C = require("./_lib/club");

const SOCIAL = {
  instagram: ["Instagram", (h) => "https://instagram.com/" + encodeURIComponent(h)],
  snapchat: ["Snapchat", (h) => "https://www.snapchat.com/add/" + encodeURIComponent(h)],
  tiktok: ["TikTok", (h) => "https://www.tiktok.com/@" + encodeURIComponent(h)],
  whatsapp_public: ["WhatsApp", (n) => "https://wa.me/" + String(n).replace(/\D/g, "")]
};
const shown = (k, v) => (k === "whatsapp_public" ? v : "@" + v);

function vcard(m, url) {
  const lines = ["BEGIN:VCARD", "VERSION:3.0", "FN:" + m.name, "NOTE:Met through Clocked Out · " + U.memberNo(m.number), "URL:" + url];
  if (m.show_socials) {
    for (const k of Object.keys(SOCIAL)) if (m[k] && k !== "whatsapp_public") lines.push("URL;type=" + SOCIAL[k][0] + ":" + SOCIAL[k][1](m[k]));
    if (m.whatsapp_public) lines.push("TEL;type=CELL:" + m.whatsapp_public);
  }
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

module.exports = async (req, res) => {
  try {
    const m = await memberByRef(req.query.ref);
    const p = U.parseRef(req.query.ref);
    if (!m || !p || !p.code) {
      return send(res, 404, page("Not found · Clocked Out", topbar() + "<h1>This passport clocked out.</h1><p>We couldn’t find that member. Ask them to show you their card again.</p>"));
    }
    const url = U.origin(req) + "/m/" + U.memberRef(m);
    if (req.query.vcard) {
      res.setHeader("Content-Type", "text/vcard; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="' + U.memberNo(m.number) + '.vcf"');
      return res.end(vcard(m, url));
    }

    const v = await passportView(m);
    const viewerId = parseInt(U.session(req, "co_member") || "0", 10);
    const isMe = viewerId === m.id;
    let shared = new Set();
    if (viewerId && !isMe) {
      const rows = await q("select event_id from stamps where member_id = $1 and event_id in (select event_id from stamps where member_id = $2)", [viewerId, m.id]);
      shared = new Set(rows.map((r) => r.event_id));
    }

    let html = topbar("MEMBER") + photoStamp(m, v.dateWindow) +
      '<div class="who"><h1>' + U.esc(m.name.toUpperCase()) + '</h1><p class="label">' + v.number + " · " + (C.tierOf(m) === "inner" ? "★ INNER CIRCLE" : "MEMBER") + " · CLOCKED IN " + U.stampDate(m.clocked_in) + "</p></div>" +
      '<div class="stats"><div class="stat"><span class="label">STAMPS</span><b>' + v.total + '</b></div><div class="stat"><span class="label">PASSPORT</span><b>PAGE ' + v.page + "</b></div></div>";

    if (isMe) html += '<p class="msg">This is your page. <a href="/pass/' + U.esc(m.secret) + '">Edit what you share</a></p>';
    if (m.weird_fact) html += '<div class="section fact"><p class="label strong">NEJAIM’S WEIRD FACT</p><p class="marker">' + U.esc(m.weird_fact) + "</p></div>";
    if (m.favourite) html += '<div class="section"><p class="label">FAVOURITE WAY TO CLOCK OUT</p><p class="marker">' + U.esc(m.favourite) + "</p></div>";

    if (m.show_stamps && v.total) {
      html += '<div class="section"><div class="row-between"><p class="label strong">' + (isMe ? "YOUR" : "THEIR") + " STAMPS · " + v.total + "</p></div>";
      if (shared.size) {
        const names = v.stamps.filter((s) => shared.has(s.event_id)).map((s) => s.name);
        html += '<div class="shared"><i aria-hidden="true"></i><p><b>You both have ' + names.length + ":</b> " + U.esc(names.join(", ")) + ".</p></div>";
      }
      html += '<div class="stamps">' + v.stamps.slice().reverse().map((s) => {
        const on = shared.has(s.event_id);
        const n = s.holders || 1;
        const r = s.rarity;
        const tierCls = r && r.tier ? (r.tier === "Ultra rare" ? " ultra" : " rare") : "";
        const haveIt = n + (n === 1 ? " member has" : " members have");
        const rareLine = r
          ? '<p class="rarity' + tierCls + '"><b>' + r.text + " of members</b> have this stamp" + (r.tier ? " · " + r.tier : "") + ".</p>"
          : "<p>" + haveIt + " it so far. Its rarity shows once the event ends.</p>";
        return "<details><summary aria-label=\"" + U.esc(s.name) + " stamp, " + (s.times > 1 ? "collected " + s.times + " times, " : "") + U.stampDate(s.stamped_at) + (r ? ", " + r.text + " of members have it" : "") + (on ? ", you both have it" : "") + '">' +
          '<span class="mini' + (on ? " is-shared" : "") + '">' + (stampImageUrl(s.icon)
            ? '<img src="' + U.esc(stampImageUrl(s.icon)) + '" alt="">'
            : '<img src="/assets/passport/ring-red.png" alt="">') + (s.times > 1 ? '<b class="times">×' + s.times + "</b>" : "") + "</span>" +
          '<span class="stamp-name' + (on ? " is-shared" : "") + '">' + U.esc(s.name.toUpperCase()) + '</span><span class="stamp-date">' + U.stampDate(s.stamped_at).slice(0, 6) + "</span>" +
          (r ? '<span class="stamp-pct' + tierCls + '">' + r.text + "</span>" : "") + "</summary>" +
          '<div class="stamp-detail"><h3>' + U.esc(s.name.toUpperCase()) + '</h3><p class="label">' + U.stampDate(s.stamped_at) + (s.place ? " · " + U.esc(s.place.toUpperCase()) : "") + "</p>" +
          (s.times > 1 ? "<p><b>Collected " + s.times + " times.</b> Last one " + U.stampDate(s.last_at || s.stamped_at) + ".</p>" : "") + (s.key === "HELP" ? helpRow(s.times) : "") +
          (on ? '<p class="both"><b>You were both there.</b></p>' : "") + rareLine + "</div></details>";
      }).join("") + "</div></div>";
    }

    const socials = m.show_socials ? Object.keys(SOCIAL).filter((k) => m[k]) : [];
    html += '<div class="section"><p class="label strong">STAY IN TOUCH</p>' +
      socials.map((k) => '<a class="social" href="' + U.esc(SOCIAL[k][1](m[k])) + '" rel="noopener" target="_blank">' + SOCIAL[k][0] + "<span>" + U.esc(shown(k, m[k])) + "</span></a>").join("") +
      '<a class="btn primary" href="/m/' + U.esc(U.memberRef(m)) + '?vcard=1">Save contact</a></div>' +
      '<p class="note">' + U.esc(m.name.split(" ")[0]) + " picked what shows here. Members can change or hide it any time.</p>";

    return send(res, 200, page(m.name + " · Clocked Out member", html));
  } catch (e) {
    console.error("member", e);
    return send(res, 500, page("Clocked Out", "<h1>Something went wrong.</h1><p>Try again in a moment.</p>"));
  }
};
