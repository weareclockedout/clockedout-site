// Reading members, their stamps and their passport page from the database.
"use strict";
const { q, one } = require("./db");
const C = require("./club");
const { PER_PAGE, parseRef, randomId, memberNo, stampDate, rarity } = require("./util");
const { uploadedId, shownIcon } = require("./icons");

async function memberByRef(ref) {
  const p = parseRef(ref);
  if (!p) return null;
  if (p.code) return one("select * from members where number = $1 and code = $2", [p.number, p.code]);
  return one("select * from members where number = $1", [p.number]);
}
async function memberBySecret(secret) {
  if (!secret || String(secret).length < 16) return null;
  return one("select * from members where secret = $1", [String(secret)]);
}
async function memberByCode(code) {
  return one("select * from members where code = $1", [String(code || "")]);
}

async function stampsFor(memberId) {
  const rows = await q(
    "select s.id, s.stamped_at, s.times, s.last_at, e.id as event_id, e.name, e.place, e.icon, e.starts_at, e.ends_at " +
    "from stamps s join events e on e.id = s.event_id where s.member_id = $1 order by s.stamped_at asc, s.id asc",
    [memberId]
  );
  // key: the design. icon: the picture to show (Helping Hand and Sidequest change each time).
  return rows.map((s) => Object.assign(s, { key: s.icon, icon: shownIcon(s.icon, s.times) }));
}

// Everything the card and the member page show, worked out from the records.
async function passportView(m) {
  const stamps = await stampsFor(m.id);
  const total = stamps.length;
  const page = Math.max(1, Math.ceil(total / PER_PAGE));
  const onPage = stamps.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  // The newest one given: a repeat counts as new without moving its spot on the page.
  const given = (s) => new Date(s.last_at || s.stamped_at).getTime();
  const latest = stamps.reduce((a, s) => (!a || given(s) >= given(a) ? s : a), null);
  // Rarity: how many members have each of these stamps, out of all members. A stamp
  // from an event that hasn't ended yet is still being handed out, so it gets no %
  // (the first person scanned would otherwise see "1%").
  const members = (await one("select count(*)::int as n from members", [])).n;
  const holders = new Map((await q(
    "select event_id, count(*)::int as n from stamps where event_id in (select event_id from stamps where member_id = $1) group by event_id",
    [m.id])).map((r) => [r.event_id, r.n]));
  const now = Date.now();
  let rarest = null;
  for (const s of stamps) {
    s.holders = holders.get(s.event_id) || 1;
    s.open = Boolean(s.ends_at) && new Date(s.ends_at).getTime() > now;
    s.rarity = s.open ? null : rarity(s.holders, members);
    if (s.rarity && (!rarest || s.holders < rarest.holders)) rarest = s;
  }
  // The card's NEXT line: the soonest event this member can join. Never one that isn't for them.
  await C.noteLimitsLive().catch(() => null);
  const picks = await C.picksOf(m.id);
  const next = (await q("select id, name, starts_at, audience, cities, picked_only from events where starts_at > now() and parent_id is null and kind <> 'hand' order by starts_at asc", []))
    .find((e) => C.canJoin(m, e, picks.has(e.id))) || null;
  const art = {};
  const ids = [...new Set(onPage.map((s) => uploadedId(s.icon)).filter(Boolean))];
  for (const id of ids) {
    const a = await one("select image, image_type from stamp_art where id = $1", [id]);
    if (a) art["ART:" + id] = "data:" + a.image_type + ";base64," + a.image;
  }
  return {
    member: m,
    number: memberNo(m.number),
    stamps,
    total,
    page,
    onPage,
    latest,
    rarest,
    members,
    next,
    art,
    dateWindow: stampDate(latest ? latest.last_at || latest.stamped_at : m.clocked_in)
  };
}

async function createMember(fields) {
  const last = await one("select coalesce(max(number), 0) as n from members", []);
  const number = fields.number ? parseInt(fields.number, 10) : Number(last.n) + 1;
  const row = await one(
    "insert into members (number, code, secret, auth_token, name, full_name, photo, photo_type, favourite, instagram, snapchat, tiktok, " +
    "whatsapp, wants, clocked_in, weird_fact) " +
    "values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,coalesce($15::date, current_date),$16) returning *",
    [number, randomId(8), randomId(32), randomId(32), fields.name, fields.full_name || null,
      fields.photo || null, fields.photo_type || null, fields.favourite || null,
      fields.instagram || null, fields.snapchat || null, fields.tiktok || null,
      fields.whatsapp || null, fields.wants || null, fields.clocked_in || null, fields.weird_fact || null]
  );
  return row;
}

async function touchPass(memberId) {
  await q("update members set pass_updated_at = now() where id = $1", [memberId]);
}

module.exports = { memberByRef, memberBySecret, memberByCode, stampsFor, passportView, createMember, touchPass };
