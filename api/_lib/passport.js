// Reading members, their stamps and their passport page from the database.
"use strict";
const { q, one } = require("./db");
const { PER_PAGE, parseRef, randomId, memberNo, stampDate } = require("./util");
const { uploadedId } = require("./icons");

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
  return q(
    "select s.id, s.stamped_at, e.id as event_id, e.name, e.place, e.icon, e.starts_at " +
    "from stamps s join events e on e.id = s.event_id where s.member_id = $1 order by s.stamped_at asc, s.id asc",
    [memberId]
  );
}

// Everything the card and the member page show, worked out from the records.
async function passportView(m) {
  const stamps = await stampsFor(m.id);
  const total = stamps.length;
  const page = Math.max(1, Math.ceil(total / PER_PAGE));
  const onPage = stamps.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const latest = stamps[total - 1] || null;
  const next = await one("select name, starts_at from events where starts_at > now() order by starts_at asc limit 1", []);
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
    next,
    art,
    dateWindow: stampDate(latest ? latest.stamped_at : m.clocked_in)
  };
}

async function createMember(fields) {
  const last = await one("select coalesce(max(number), 0) as n from members", []);
  const number = fields.number ? parseInt(fields.number, 10) : Number(last.n) + 1;
  const row = await one(
    "insert into members (number, code, secret, auth_token, name, full_name, photo, photo_type, favourite, instagram, snapchat, tiktok, " +
    "whatsapp, wants, clocked_in) " +
    "values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,coalesce($15::date, current_date)) returning *",
    [number, randomId(8), randomId(32), randomId(32), fields.name, fields.full_name || null,
      fields.photo || null, fields.photo_type || null, fields.favourite || null,
      fields.instagram || null, fields.snapchat || null, fields.tiktok || null,
      fields.whatsapp || null, fields.wants || null, fields.clocked_in || null]
  );
  return row;
}

async function touchPass(memberId) {
  await q("update members set pass_updated_at = now() where id = $1", [memberId]);
}

module.exports = { memberByRef, memberBySecret, memberByCode, stampsFor, passportView, createMember, touchPass };
