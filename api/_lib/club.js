// Membership rules: Inner Circle or Member, RSVPs and head counts, visas
// (plus-one passes) and one-time invite links.
"use strict";
const { q, one } = require("./db");
const { randomId, memberNo } = require("./util");

// Inner Circle: everyone who signed up on or before this day (Jeddah time).
// Sign-ups close at 11:59pm on 6 January 2027; the sheet uses the same cut-off.
const INNER_CIRCLE_LAST_DAY = process.env.INNER_CIRCLE_LAST_DAY || "2027-01-06";
// Visas a member can have approved per quarter.
const VISAS_PER_QUARTER = { inner: 6, member: 3 };
// A guest can come on a visa this many times. Past that the founder decides
// privately whether to invite them to join: members and guests never see this.
const GUEST_VISA_LIMIT = 2;
// Invite links work for this many days unless the founder picks another length.
const INVITE_DAYS = 7;

const JEDDAH_MS = 3 * 3600 * 1000;

// "2026-12-09" for a date column, whether the driver gives a string or a Date.
function dayOf(d) {
  if (!d) return "";
  if (d instanceof Date) return isNaN(d) ? "" : d.toISOString().slice(0, 10);
  return String(d).slice(0, 10);
}
function tierOf(m) {
  const day = dayOf(m.clocked_in);
  return !day || day <= INNER_CIRCLE_LAST_DAY ? "inner" : "member";
}
function tierLabel(t) { return t === "inner" ? "★ Inner Circle" : "Member"; }

// "2027-Q1" in Jeddah time.
function quarterOf(d) {
  const t = new Date(new Date(d).getTime() + JEDDAH_MS);
  return t.getUTCFullYear() + "-Q" + (Math.floor(t.getUTCMonth() / 3) + 1);
}
function quarterRange(key) {
  const [y, qn] = key.split("-Q").map(Number);
  const start = Date.UTC(y, (qn - 1) * 3, 1) - JEDDAH_MS;
  const end = Date.UTC(qn === 4 ? y + 1 : y, qn === 4 ? 0 : qn * 3, 1) - JEDDAH_MS;
  return [new Date(start).toISOString(), new Date(end).toISOString()];
}

async function setting(key, fallback) {
  const r = await one("select value from settings where key = $1", [key]);
  return r ? r.value : fallback;
}
async function setSetting(key, value) {
  await q("insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [key, String(value)]);
}
// "approve": the founder approves every visa. "auto": approved straight away.
async function visaMode() { return (await setting("visa_mode", "approve")) === "auto" ? "auto" : "approve"; }

// ---- visas ----
// A visa's state as the guest, the member and the host see it.
function visaState(v, now) {
  const t = now || Date.now();
  const ended = v.ends_at && new Date(v.ends_at).getTime() < t;
  if (v.status === "rejected") return "rejected";
  if (v.used_at) return "used";
  if (v.status === "waiting") return ended ? "lapsed" : "waiting";
  return ended ? "expired" : "valid";
}

// Visas for this member in the quarter of the given date: approved ones count;
// waiting ones hold a spot so a member can't ask for more than they have left.
async function visaAllowance(m, when) {
  const tier = tierOf(m);
  const key = quarterOf(when || Date.now());
  const [from, to] = quarterRange(key);
  const rows = await q("select v.status, v.used_at, e.ends_at from visas v join events e on e.id = v.event_id " +
    "where v.sponsor_id = $1 and e.starts_at >= $2 and e.starts_at < $3", [m.id, from, to]);
  const now = Date.now();
  let approved = 0, waiting = 0;
  for (const v of rows) {
    const s = visaState(v, now);
    if (v.status === "approved") approved++;
    else if (s === "waiting") waiting++;
  }
  const total = VISAS_PER_QUARTER[tier];
  return { tier, quarter: key, total, approved, waiting, left: Math.max(0, total - approved), canAsk: Math.max(0, total - approved - waiting) };
}

async function guestVisitCount(whatsapp, exceptId) {
  if (!whatsapp) return 0;
  const r = await one("select count(*)::int as n from visas where guest_whatsapp = $1 and used_at is not null and id <> $2", [whatsapp, exceptId || 0]);
  return r.n;
}

async function requestVisa(m, eventId, guestName, guestWhatsapp) {
  const ev = await one("select * from events where id = $1", [eventId]);
  if (!ev || !ev.visas_on) return { error: "Visas aren't open for this event." };
  if (new Date(ev.starts_at).getTime() < Date.now()) return { error: "This event has already started." };
  if (!canJoin(m, ev)) return { error: notForYou(ev) };
  const name = String(guestName || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return { error: "Add your guest's first name." };
  const wa = cleanPhone(guestWhatsapp);
  if (!wa) return { error: "Add your guest's WhatsApp number, e.g. +9665XXXXXXXX." };
  if (await one("select 1 from members where whatsapp = $1", [wa])) return { error: "That number belongs to a member already, so they don't need a visa." };
  if (await one("select 1 from visas where event_id = $1 and guest_whatsapp = $2 and status <> 'rejected'", [eventId, wa])) {
    return { error: "That guest already has a visa for this event." };
  }
  const a = await visaAllowance(m, ev.starts_at);
  if (a.canAsk < 1) return { error: a.waiting ? "You've used your visas for this quarter, counting the ones waiting for approval." : "You've used your " + a.total + " visas for this quarter." };
  const n = (await one("select count(*)::int as n from visas where sponsor_id = $1", [m.id])).n + 1;
  const code = "V-" + String(m.number).padStart(4, "0") + "-" + n;
  const auto = (await visaMode()) === "auto";
  const row = await one("insert into visas (code, token, sponsor_id, event_id, guest_name, guest_whatsapp, status, decided_at) " +
    "values ($1,$2,$3,$4,$5,$6,$7,$8) returning *",
    [code, randomId(20), m.id, eventId, name, wa, auto ? "approved" : "waiting", auto ? new Date().toISOString() : null]);
  return { visa: row };
}

async function decideVisa(id, approve) {
  const v = await one("select v.*, e.ends_at from visas v join events e on e.id = v.event_id where v.id = $1", [id]);
  if (!v) return { error: "That visa doesn't exist any more." };
  if (v.status !== "waiting") return { error: "You already " + (v.status === "approved" ? "approved" : "declined") + " this visa." };
  if (visaState(v) === "lapsed") return { error: "The event has ended, so this request lapsed." };
  if (approve) {
    const sponsor = await one("select * from members where id = $1", [v.sponsor_id]);
    const ev = await one("select starts_at from events where id = $1", [v.event_id]);
    const a = await visaAllowance(sponsor, ev.starts_at);
    if (a.left < 1) return { error: "They have no visas left this quarter." };
  }
  await q("update visas set status = $2, decided_at = now() where id = $1", [id, approve ? "approved" : "rejected"]);
  return { ok: true };
}

// ---- gender and who an event is for ----
// Gender is private: it decides which women-only / men-only events a member sees,
// and the founder's head counts. It never shows on anything a member or a scanner sees.
const AUDIENCE = { mixed: "Mixed", women: "Women only", men: "Men only" };
function cleanAudience(a) { return a === "women" || a === "men" ? a : "mixed"; }
// "Female", "F", "woman", "أنثى" -> "female"; "Male", "M", "man", "ذكر" -> "male"; anything else -> null.
function cleanGender(g) {
  const s = String(g || "").trim().toLowerCase();
  if (/^(f|female|woman|women|girl|lady|أنثى|انثى|بنت)$/.test(s)) return "female";
  if (/^(m|male|man|men|boy|guy|ذكر|ولد)$/.test(s)) return "male";
  return null;
}
// A member with no gender filled in can join anything (the founder sees them flagged).
function canJoin(m, ev) {
  const a = cleanAudience(ev && ev.audience);
  if (a === "women") return !m || m.gender !== "male";
  if (a === "men") return !m || m.gender !== "female";
  return true;
}
// A station follows its event when the event is women or men only; at a mixed
// event each station can be mixed, women only or men only.
function stationAudience(eventAudience, ownAudience) {
  const e = cleanAudience(eventAudience);
  return e !== "mixed" ? e : cleanAudience(ownAudience);
}
function notForYou(ev) {
  return "This event is " + AUDIENCE[cleanAudience(ev.audience)].toLowerCase() + ".";
}

// ---- events: RSVPs and head counts ----
async function upcomingEvents() {
  return q("select e.*, " +
    "(select count(*)::int from rsvps r where r.event_id = e.id and r.going) as going, " +
    "(select count(*)::int from visas v where v.event_id = e.id and v.status = 'approved') as guests, " +
    "(select count(*)::int from events c where c.parent_id = e.id) as stations, " +
    "(select count(distinct b.member_id)::int from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id " +
    "where c.parent_id = e.id and b.status = 'booked') as booked_members " +
    "from events e where e.ends_at > now() and e.parent_id is null order by e.starts_at asc", []);
}

async function setRsvp(m, eventId, going) {
  const memberId = m.id;
  const ev = await one("select id, ends_at, audience from events where id = $1", [eventId]);
  if (!ev || new Date(ev.ends_at).getTime() < Date.now()) return { error: "This event has ended." };
  if (going && !canJoin(m, ev)) return { error: notForYou(ev) };
  await q("insert into rsvps (member_id, event_id, going) values ($1,$2,$3) " +
    "on conflict (member_id, event_id) do update set going = excluded.going, updated_at = now()", [memberId, eventId, Boolean(going)]);
  return { ok: true };
}

// ---- invite links ----
async function createInvite(firstName, days) {
  const name = String(firstName || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return { error: "Type the first name of the person you're inviting." };
  const d = Math.min(Math.max(parseInt(days, 10) || INVITE_DAYS, 1), 60);
  const row = await one("insert into invites (token, first_name, expires_at) values ($1, $2, now() + ($3::text || ' days')::interval) returning *",
    [randomId(16), name, String(d)]);
  return { invite: row };
}
function inviteState(i, now) {
  if (i.used_at) return "used";
  if (i.revoked) return "revoked";
  if (new Date(i.expires_at).getTime() < (now || Date.now())) return "expired";
  return "open";
}

// "+966 53 193 4016" -> "+966531934016"; 05XXXXXXXX -> +9665XXXXXXXX.
function cleanPhone(p) {
  let s = String(p || "").replace(/[\s()\-.]/g, "");
  if (/^00/.test(s)) s = "+" + s.slice(2);
  if (/^05\d{8}$/.test(s)) s = "+966" + s.slice(1);
  else if (/^5\d{8}$/.test(s)) s = "+966" + s;
  else if (/^9665\d{8}$/.test(s)) s = "+" + s;
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

module.exports = {
  INNER_CIRCLE_LAST_DAY, VISAS_PER_QUARTER, GUEST_VISA_LIMIT, INVITE_DAYS,
  dayOf, tierOf, tierLabel, quarterOf, setting, setSetting, visaMode,
  visaState, visaAllowance, guestVisitCount, requestVisa, decideVisa,
  upcomingEvents, setRsvp, createInvite, inviteState, cleanPhone, memberNo,
  AUDIENCE, cleanAudience, cleanGender, canJoin, notForYou, stationAudience
};
