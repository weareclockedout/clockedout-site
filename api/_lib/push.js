// Our own notifications, apart from the Wallet card: a tap opens the page we choose.
// Each member turns them on once per phone (on iPhone, from the Home Screen).
"use strict";
const { q, one } = require("./db");
let webpush = require("web-push");

// The key pair that signs our notifications. Made once and kept in the database, so the
// test and live sites use the same one and there's nothing to set up in Vercel.
let keys = null;
async function pushKeys() {
  if (keys) return keys;
  let r = await one("select value from settings where key = 'push_keys'", []);
  if (!r) {
    await q("insert into settings (key, value) values ('push_keys', $1) on conflict (key) do nothing", [JSON.stringify(webpush.generateVAPIDKeys())]);
    r = await one("select value from settings where key = 'push_keys'", []);
  }
  return (keys = JSON.parse(r.value));
}

// Only the phone makers' own notification services: the address comes from the browser.
const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
function goodSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === "https:" && !u.port && s.endpoint.length < 1000 && SERVICES.some((x) => x.test(u.hostname)) &&
      /^[A-Za-z0-9_=-]{80,100}$/.test(s.keys.p256dh) && /^[A-Za-z0-9_=-]{16,40}$/.test(s.keys.auth);
  } catch (e) { return false; }
}
async function subscribe(memberId, sub) {
  if (!goodSub(sub)) return { error: "That phone's notifications didn't work here. Try another browser." };
  await q("insert into push_subs (member_id, endpoint, p256dh, auth) values ($1,$2,$3,$4) on conflict (endpoint) do update set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now()",
    [memberId, sub.endpoint, sub.keys.p256dh, sub.keys.auth]);
  await q("delete from push_subs where member_id = $1 and id not in (select id from push_subs where member_id = $1 order by created_at desc limit 5)", [memberId]);
  return { ok: true };
}
async function unsubscribe(memberId, endpoint) {
  await q("delete from push_subs where member_id = $1 and endpoint = $2", [memberId, String(endpoint || "")]);
  return { ok: true };
}

// note(member) -> { title, body, url, tag }. Returns the ids of members it reached.
async function pushTo(memberIds, note) {
  if (!memberIds.length) return [];
  const subs = await q("select p.*, m.secret from push_subs p join members m on m.id = p.member_id where p.member_id = any($1::int[])", [memberIds]);
  if (!subs.length) return [];
  const k = await pushKeys(), reached = new Set();
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(note(s)),
        { vapidDetails: { subject: "https://www.weareclockedout.com", publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 4 * 3600, urgency: "high", timeout: 5000 });
      reached.add(s.member_id);
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await q("delete from push_subs where id = $1", [s.id]); // turned off on the phone
      else console.error("push", e.statusCode || e.message);
    }
  }));
  return [...reached];
}
module.exports = { pushKeys, subscribe, unsubscribe, pushTo, setSender: (w) => { webpush = w; } };
