// Photos members send from their card page. Each waits here until it's approved in
// the dashboard's Photos tab; until then their card keeps the photo it has.
"use strict";
const { q, one } = require("./db");
const U = require("./util");

const MAX = 700 * 1024; // base64 chars; the card page sends an 800 px square

function photoFrom(dataUrl, max) {
  const m = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  return m && m[2].length <= max ? { photo: m[2], photo_type: m[1] } : null;
}

async function submit(memberId, dataUrl) {
  const p = photoFrom(dataUrl, MAX);
  if (!p) return { error: "That photo didn't work. Try a different one." };
  // One at a time: a new photo replaces the one still waiting.
  await q("insert into member_photos (member_id, token, image, image_type, status) values ($1,$2,$3,$4,'waiting') on conflict (member_id) do update set " +
    "token = excluded.token, image = excluded.image, image_type = excluded.image_type, status = 'waiting', note = null, sent_at = now()",
    [memberId, U.randomId(12), p.photo, p.photo_type]);
  return { ok: true };
}
const withdraw = (memberId) => q("delete from member_photos where member_id = $1", [memberId]);
const forMember = (memberId) => one("select * from member_photos where member_id = $1", [memberId]);
const waiting = () => q("select member_id, token, sent_at from member_photos where status = 'waiting' order by sent_at, member_id", []);

// token: the exact photo that was on screen, so a newer one is never decided unseen.
const current = (memberId, token) => one("select * from member_photos where member_id = $1 and token = $2 and status = 'waiting'", [memberId, String(token || "")]);

// Asking for another one deletes the photo and keeps only the reason.
async function ask(memberId, token, note) {
  const r = await q("update member_photos set status = 'asked', image = null, image_type = null, note = $3 where member_id = $1 and token = $2 and status = 'waiting' returning member_id",
    [memberId, String(token || ""), String(note || "").trim().replace(/\s+/g, " ").slice(0, 160) || null]);
  return r.length > 0;
}

module.exports = { photoFrom, submit, withdraw, forMember, waiting, current, ask };
