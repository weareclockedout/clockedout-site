// Adding and removing a stamp, then refreshing the member's card.
"use strict";
const { q, one } = require("./db");
const { touchPass } = require("./passport");
const { pushMember } = require("./apns");
const { ART, LABELS, SERIES, stepName, uploadedId } = require("./icons");

// Writes a line in the history (stamp_log).
async function logStamp(memberId, eventId, kind, o) {
  await q("insert into stamp_log (member_id, event_id, number, member_name, stamp, times, kind, note, by_name) " +
    "select m.id, e.id, m.number, coalesce(m.full_name, m.name), $4, $5, $3, $6, $7 from members m, events e where m.id = $1 and e.id = $2",
    [memberId, eventId, kind, o.stamp, o.times || 1, o.note || null, o.by || null]);
}
const stampName = (name, icon, times) => (SERIES[icon] ? name + " · " + stepName(icon, times) : name);

async function addStamp(memberId, eventId, hostId, o) {
  const row = await one(
    "insert into stamps (member_id, event_id, host_id) values ($1,$2,$3) on conflict (member_id, event_id) do nothing returning id",
    [memberId, eventId, hostId || null]
  );
  if (!row) return { added: false, reason: "already" };
  const ev = await one("select e.name, (select h.name from hosts h where h.id = $2) as host from events e where e.id = $1", [eventId, hostId || null]);
  await logStamp(memberId, eventId, "given", { stamp: ev.name, note: o && o.note, by: ev.host || "Dashboard" });
  await touchPass(memberId);
  const push = await pushMember(memberId).catch((e) => ({ error: String(e.message || e) }));
  const total = await one("select count(*)::int as n from stamps where member_id = $1", [memberId]);
  return { added: true, total: total.n, push };
}

// Removes a stamp and all its repeats. It can be restored for 30 days.
async function removeStamp(memberId, eventId) {
  const s = await one("select s.*, e.name, e.icon, coalesce(m.full_name, m.name) as who from stamps s join events e on e.id = s.event_id join members m on m.id = s.member_id " +
    "where s.member_id = $1 and s.event_id = $2", [memberId, eventId]);
  if (!s) return null;
  await q("insert into trash (kind, member_id, label, data) values ('stamp', $1, $2, $3::jsonb)",
    [memberId, s.name + (s.times > 1 ? " ×" + s.times : "") + " · " + s.who, JSON.stringify({ stamp: s })]);
  await logStamp(memberId, eventId, "removed", { stamp: s.name, times: s.times, by: "Dashboard" });
  await q("delete from stamps where member_id = $1 and event_id = $2", [memberId, eventId]);
  await touchPass(memberId);
  return pushMember(memberId).catch(() => null);
}

// A stamp design from the library ("ART:12" or a built-in like "LABRAT"), or null.
async function designFor(key) {
  if (ART[key]) return { key, name: LABELS[key] };
  const id = uploadedId(key);
  if (!id) return null;
  const a = await one("select id, name from stamp_art where id = $1", [id]);
  return a ? { key: "ART:" + a.id, name: a.name } : null;
}

// Stamps given by hand, with no event. Each design gets one hidden "hand" event,
// so cards, member pages, shared stamps and rarity all read it like any other
// stamp. It's never listed as an event or open to the scanner, and its times are
// fixed in the past (1 Jan 2026), so even older code that doesn't know "hand"
// never shows it as open or coming up. The date members see is the day it was
// given (stamped_at). A member holds each hand stamp once.
async function handEvent(design) {
  const ex = await one("select id, name from events where kind = 'hand' and icon = $1", [design.key]);
  if (ex) {
    if (ex.name !== design.name) await q("update events set name = $2 where id = $1", [ex.id, design.name]);
    return ex.id;
  }
  const row = await one(
    "insert into events (name, icon, kind, starts_at, ends_at, rsvp_open, visas_on) values ($1, $2, 'hand', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', false, false) " +
    "on conflict (icon) where kind = 'hand' do nothing returning id", [design.name, design.key]);
  if (row) return row.id;
  return (await one("select id from events where kind = 'hand' and icon = $1", [design.key])).id;
}

// Helping Hand and Sidequest: the 10th brings the gold, and the gold can repeat too.
const BUILT_IN_RULES = {};
Object.keys(SERIES).forEach((k) => {
  BUILT_IN_RULES[k] = { repeats: true, level_at: SERIES[k].steps.length, level_key: SERIES[k].gold };
  BUILT_IN_RULES[SERIES[k].gold] = { repeats: true };
});
const rulesFor = async (key) => (BUILT_IN_RULES[key] || (uploadedId(key) ? one("select repeats, level_at, 'ART:' || level_to as level_key from stamp_art where id = $1", [uploadedId(key)]) : null));

// Adds one of a design that repeats. Returns the member's new count.
async function addOne(memberId, design, note) {
  const eventId = await handEvent(design);
  const row = await one(
    "insert into stamps (member_id, event_id) values ($1,$2) on conflict (member_id, event_id) " +
    "do update set times = stamps.times + 1, last_at = clock_timestamp() returning times", [memberId, eventId]);
  await logStamp(memberId, eventId, "given", { stamp: stampName(design.name, design.key, row.times), times: row.times, note, by: "Dashboard" });
  return row.times;
}

// Gives a design by hand. One that repeats counts up; reaching its level (every 10,
// say) also gives the level stamp. The card is pushed once, so the member gets a
// single notification, about the level stamp when there is one.
async function giveByHand(memberId, design, note) {
  const rules = await rulesFor(design.key);
  if (!rules || !rules.repeats) return addStamp(memberId, await handEvent(design), null, { note });
  const times = await addOne(memberId, design, note);
  let level = null;
  if (rules.level_at && rules.level_key && times % rules.level_at === 0) {
    const up = await designFor(rules.level_key);
    if (up) level = { name: up.name, times: await addOne(memberId, up, "Earned with " + times + " × " + design.name) };
  }
  await touchPass(memberId);
  await pushMember(memberId).catch(() => null);
  return { added: true, times, level };
}

// Takes one back; the last one removes the stamp.
async function dropOne(memberId, eventId) {
  const row = await one("update stamps set times = times - 1 where member_id = $1 and event_id = $2 and times > 1 returning times", [memberId, eventId]);
  if (row) return row.times;
  await q("delete from stamps where member_id = $1 and event_id = $2", [memberId, eventId]);
  return 0;
}

// Undoes one hand stamp, and the level stamp it brought if it was the one that reached it.
async function takeOneBack(memberId, eventId) {
  const s = await one("select s.times, e.icon, e.name from stamps s join events e on e.id = s.event_id where s.member_id = $1 and s.event_id = $2 and e.kind = 'hand'", [memberId, eventId]);
  if (!s) return { left: 0, level: null };
  const rules = await rulesFor(s.icon);
  let level = null;
  if (rules && rules.repeats && rules.level_at && rules.level_key && s.times % rules.level_at === 0) {
    const up = await designFor(rules.level_key);
    const ev = up && await one("select s.event_id from stamps s join events e on e.id = s.event_id where s.member_id = $1 and e.kind = 'hand' and e.icon = $2", [memberId, up.key]);
    if (ev) {
      await logStamp(memberId, ev.event_id, "taken back", { stamp: up.name, by: "Dashboard" });
      level = { name: up.name, left: await dropOne(memberId, ev.event_id) };
    }
  }
  await logStamp(memberId, eventId, "taken back", { stamp: stampName(s.name, s.icon, s.times), times: s.times, by: "Dashboard" });
  const left = await dropOne(memberId, eventId);
  await touchPass(memberId);
  await pushMember(memberId).catch(() => null);
  return { left, level };
}

module.exports = { logStamp, addStamp, removeStamp, designFor, handEvent, giveByHand, takeOneBack };
