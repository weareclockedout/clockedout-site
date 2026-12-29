// Booking slots at stations. An event can have stations (workshops), each a small
// event of its own (events.parent_id) with its own stamp, so a station's stamp is
// only given when a host scans the member there. Each station has time slots
// with a number of seats.
//
// Rules (founder, 2026-12-21):
// - Members can book as many stations as they like, but no two bookings may
//   overlap in time (waitlist places count too).
// - Inner Circle can book from the event's "book from" time, Members 24 hours later.
// - Cancelling is free at any time; we ask people to cancel so the waitlist gets a turn.
// - When a seat frees up, the next person on the waitlist moves up automatically.
// - Every booking, cancel, change and move-up is written to booking_log; the
//   founder gets one summary email a day of what happened.
//
// Seats can't be overbooked: slots.booked is only raised by an update that checks
// booked < capacity in the same statement, so two people tapping the last seat at
// once can't both get it.
"use strict";
const { q, one } = require("./db");
const C = require("./club");

const MEMBER_DELAY_HOURS = 24;

const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short" });
function hhmm(d) { return TIME.format(new Date(d)).replace(/\s/g, "").toLowerCase(); }   // "6:00pm"
function dayTime(d) { return DAY.format(new Date(d)) + ", " + hhmm(d); }                  // "Sat 9 Jan, 8:00pm"

// When this member can start booking (null: now).
function opensFor(ev, tier) {
  if (!ev.book_from) return null;
  return new Date(new Date(ev.book_from).getTime() + (tier === "inner" ? 0 : MEMBER_DELAY_HOURS * 3600e3));
}

function overlaps(a, b) {
  return new Date(a.starts_at) < new Date(b.ends_at) && new Date(b.starts_at) < new Date(a.ends_at);
}

// An event's stations in the order they were added, each with its slots.
async function stationsOf(eventId) {
  const stations = await q("select st.*, p.audience as event_audience from events st join events p on p.id = st.parent_id where st.parent_id = $1 order by st.id", [eventId]);
  if (!stations.length) return [];
  // Who each station is for, once its event's rule is applied (see C.stationAudience).
  for (const st of stations) { st.own_audience = st.audience; st.audience = C.stationAudience(st.event_audience, st.audience); }
  const slots = await q("select s.*, (select count(*)::int from bookings b where b.slot_id = s.id and b.status = 'waitlist') as waiting " +
    "from slots s where s.station_id in (select id from events where parent_id = $1) order by s.starts_at, s.id", [eventId]);
  return stations.map((st) => Object.assign(st, { slots: slots.filter((s) => s.station_id === st.id) }));
}

// A member's bookings that still hold a seat or a waitlist place.
async function memberBookings(memberId, eventId) {
  return q("select b.*, s.starts_at, s.ends_at, s.station_id, st.name as station_name, st.parent_id " +
    "from bookings b join slots s on s.id = b.slot_id join events st on st.id = s.station_id " +
    "where b.member_id = $1 and b.status <> 'cancelled'" + (eventId ? " and st.parent_id = $2" : "") + " order by s.starts_at",
    eventId ? [memberId, eventId] : [memberId]);
}

async function slotInfo(slotId) {
  return one("select s.*, st.name as station_name, st.parent_id, p.name as event_name, p.book_from, p.audience as event_audience, p.cities, p.picked_only, " +
    "case when p.audience in ('women','men') then p.audience when st.audience in ('women','men') then st.audience else 'mixed' end as audience " +
    "from slots s join events st on st.id = s.station_id join events p on p.id = st.parent_id where s.id = $1", [slotId]);
}

async function log(eventId, memberId, kind, text) {
  await q("insert into booking_log (event_id, member_id, kind, text) values ($1,$2,$3,$4)", [eventId, memberId || null, kind, text]);
}

// Give the next person on the waitlist the seat that has just been taken for
// them (slots.booked already counts it). Skips anyone whose other bookings now
// clash with this time; they stay on the waitlist. Returns who moved up, or null.
async function moveUp(s) {
  if (new Date(s.starts_at).getTime() <= Date.now()) return null;
  const waiters = await q("select b.id, b.member_id, m.name, m.whatsapp, m.gender, m.city from bookings b join members m on m.id = b.member_id " +
    "where b.slot_id = $1 and b.status = 'waitlist' order by b.created_at, b.id", [s.id]);
  for (const w of waiters) {
    // Who the event is for may have changed since they joined the waitlist.
    const picked = await C.isPicked(w.member_id, s.parent_id);
    if (!C.canJoin(w, Object.assign({}, s, { audience: s.event_audience }), picked) || !C.stationFits(w, s, picked)) continue;
    const theirs = (await memberBookings(w.member_id)).filter((x) => x.status === "booked" && x.slot_id !== s.id);
    if (theirs.some((x) => overlaps(x, s))) continue;
    const up = await one("update bookings set status = 'booked', moved_up_at = now(), updated_at = now() where id = $1 and status = 'waitlist' returning id", [w.id]);
    if (!up) continue;
    await log(s.parent_id, w.member_id, "moved_up", w.name + " moved up from the waitlist to " + s.station_name + " " + hhmm(s.starts_at) + ".");
    return { member_id: w.member_id, name: w.name, whatsapp: w.whatsapp, booking_id: w.id };
  }
  return null;
}

// A booked seat was given up: the waitlist gets it, or it goes back to free seats.
async function freeSeat(s) {
  const moved = await moveUp(s);
  if (!moved) await q("update slots set booked = greatest(booked - 1, 0) where id = $1", [s.id]);
  return moved;
}

// Book a slot: a seat if there's one, else a waitlist place.
// opts.ignore: a booking to leave out of the clash check (when changing time).
// opts.seatOnly: don't join the waitlist; fail if it's full.
async function book(m, slotId, opts) {
  opts = opts || {};
  const s = await slotInfo(slotId);
  if (!s) return { error: "That time doesn't exist any more." };
  if (new Date(s.starts_at).getTime() <= Date.now()) return { error: "That time has already started." };
  const picked = await C.isPicked(m.id, s.parent_id);
  if (!C.canJoin(m, Object.assign({}, s, { audience: s.event_audience }), picked) || !C.stationFits(m, s, picked)) return { error: C.notForYou(s) };
  const opens = opensFor(s, C.tierOf(m));
  if (opens && opens.getTime() > Date.now()) return { error: "Booking opens for you on " + dayTime(opens) + "." };
  const mine = await memberBookings(m.id);
  if (mine.some((b) => b.slot_id === s.id)) return { error: "You're already on that time." };
  const clash = mine.find((b) => b.id !== opts.ignore && overlaps(b, s));
  if (clash) {
    return { error: "That clashes with " + clash.station_name + " at " + hhmm(clash.starts_at) +
      (clash.status === "waitlist" ? " (you're on its waitlist)" : "") + ". Cancel that one first, or pick another time." };
  }
  const seat = await one("update slots set booked = booked + 1 where id = $1 and booked < capacity returning booked", [s.id]);
  if (!seat && opts.seatOnly) return { error: "That time just filled up. Pick another one." };
  let row;
  try {
    row = await one("insert into bookings (slot_id, member_id, status) values ($1,$2,$3) returning *", [s.id, m.id, seat ? "booked" : "waitlist"]);
  } catch (e) {
    if (seat) await q("update slots set booked = greatest(booked - 1, 0) where id = $1", [s.id]);
    return { error: "You're already on that time." };
  }
  if (!opts.quiet) {
    await log(s.parent_id, m.id, seat ? "booked" : "waitlist",
      m.name + (seat ? " booked " : " joined the waitlist for ") + s.station_name + " " + hhmm(s.starts_at) + ".");
  }
  return { booking: row, slot: s, status: row.status };
}

// Cancel a booking or leave a waitlist. Always free.
async function cancel(m, bookingId, opts) {
  opts = opts || {};
  const b = await one("select * from bookings where id = $1 and member_id = $2 and status <> 'cancelled'", [bookingId, m.id]);
  if (!b) return { error: "That booking was already cancelled." };
  const s = await slotInfo(b.slot_id);
  const row = await one("update bookings set status = 'cancelled', updated_at = now() where id = $1 and status = $2 returning id", [b.id, b.status]);
  if (!row) return { error: "That booking just changed. Refresh the page and try again." };
  if (!opts.quiet) {
    await log(s.parent_id, m.id, "cancelled", m.name + (b.status === "booked" ? " cancelled " : " left the waitlist for ") + s.station_name + " " + hhmm(s.starts_at) + ".");
  }
  const moved = b.status === "booked" ? await freeSeat(s) : null;
  return { ok: true, moved };
}

// Move a booking to another time at the same station. The old seat is kept
// until the new one is confirmed, and only free times can be picked.
async function change(m, bookingId, newSlotId) {
  const b = await one("select b.*, s.station_id, s.starts_at from bookings b join slots s on s.id = b.slot_id " +
    "where b.id = $1 and b.member_id = $2 and b.status = 'booked'", [bookingId, m.id]);
  if (!b) return { error: "That booking isn't active any more." };
  const target = await slotInfo(newSlotId);
  if (!target || target.station_id !== b.station_id) return { error: "Pick another time at the same station." };
  if (target.id === b.slot_id) return { error: "You're already on that time." };
  const r = await book(m, target.id, { ignore: b.id, seatOnly: true, quiet: true });
  if (r.error) return r;
  await cancel(m, b.id, { quiet: true });
  await log(target.parent_id, m.id, "changed", m.name + " changed " + target.station_name + " from " + hhmm(b.starts_at) + " to " + hhmm(target.starts_at) + ".");
  return { ok: true };
}

// The founder changes a slot's seats. More seats are filled from the waitlist.
async function setCapacity(slotId, cap) {
  const s = await slotInfo(slotId);
  if (!s) return { error: "That time doesn't exist any more." };
  if (cap < s.booked) return { error: s.booked + " people are already booked, so the seats can't go below " + s.booked + "." };
  await q("update slots set capacity = $2 where id = $1", [slotId, cap]);
  let moved = 0;
  for (let i = 0; i < cap - s.booked; i++) {
    const seat = await one("update slots set booked = booked + 1 where id = $1 and booked < capacity returning booked", [slotId]);
    if (!seat) break;
    if (!await moveUp(s)) { await q("update slots set booked = greatest(booked - 1, 0) where id = $1", [slotId]); break; }
    moved++;
  }
  return { ok: true, moved };
}

// Stations' start and end follow their slots, so the host scanner opens each
// station from 3 hours before its first slot.
async function syncStationTimes(stationId) {
  await q("update events set starts_at = coalesce((select min(starts_at) from slots where station_id = $1), starts_at), " +
    "ends_at = coalesce((select max(ends_at) from slots where station_id = $1), ends_at) where id = $1", [stationId]);
}

async function markPaid(bookingId, method, hostName) {
  const how = method === "cash" ? "cash" : method === "card" ? "card" : null;
  const b = await one("update bookings set paid = $2, paid_at = case when $2::text is null then null else now() end where id = $1 and status = 'booked' returning *", [bookingId, how]);
  if (!b) return { error: "That booking isn't active." };
  const s = await slotInfo(b.slot_id);
  const m = await one("select name from members where id = $1", [b.member_id]);
  if (how) await log(s.parent_id, b.member_id, "paid", m.name + " paid by " + how + " at " + s.station_name + (hostName ? " (" + hostName + ")" : "") + ".");
  return { ok: true, paid: how };
}

// Everything the dashboard's Live tab shows for one event.
async function liveView(eventId) {
  const ev = await one("select * from events where id = $1", [eventId]);
  if (!ev) return null;
  const stations = await stationsOf(eventId);
  const people = await q("select b.id, b.slot_id, b.status, b.paid, b.moved_up_at, b.created_at, m.id as member_id, m.number, m.name, m.full_name, " +
    "m.whatsapp, m.clocked_in, st.id as station_id, exists(select 1 from stamps x where x.member_id = m.id and x.event_id = st.id) as stamped " +
    "from bookings b join members m on m.id = b.member_id join slots s on s.id = b.slot_id join events st on st.id = s.station_id " +
    "where st.parent_id = $1 and b.status <> 'cancelled' order by b.created_at, b.id", [eventId]);
  const activity = await q("select l.id, l.kind, l.text, l.created_at, l.emailed_at, l.member_id, m.whatsapp from booking_log l " +
    "left join members m on m.id = l.member_id where l.event_id = $1 order by l.id desc limit 80", [eventId]);
  const booked = people.filter((p) => p.status === "booked");
  const totals = {
    seats: stations.reduce((n, st) => n + st.slots.reduce((k, s) => k + s.capacity, 0), 0),
    booked: booked.length,
    waiting: people.length - booked.length,
    members: new Set(booked.map((p) => p.member_id)).size,
    checkedIn: booked.filter((p) => p.stamped).length,
    cash: booked.filter((p) => p.paid === "cash").length,
    card: booked.filter((p) => p.paid === "card").length
  };
  totals.notPaid = booked.filter((p) => p.stamped && !p.paid).length;
  return { event: ev, stations, people, activity, totals, memberDelayHours: MEMBER_DELAY_HOURS };
}

// ---- the founder's daily summary email ----
const SUMMARY_TO = process.env.SUMMARY_EMAIL_TO || "faisal@weareclockedout.com";
const SUMMARY_FROM = process.env.SUMMARY_EMAIL_FROM || "Clocked Out <onboarding@resend.dev>";
const KIND_WORDS = { booked: "booked", waitlist: "joined a waitlist", cancelled: "cancelled", changed: "changed time", moved_up: "moved up from a waitlist", paid: "paid" };

function escHtml(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// What happened since the last summary, grouped by event, with each slot's seats now.
async function buildSummary() {
  const rows = await q("select l.*, e.name as event_name, e.starts_at as event_starts from booking_log l join events e on e.id = l.event_id " +
    "where l.emailed_at is null order by l.event_id, l.id", []);
  if (!rows.length) return { ids: [], subject: "", text: "", html: "" };
  const byEvent = new Map();
  rows.forEach((r) => { if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, []); byEvent.get(r.event_id).push(r); });
  let text = "", html = "";
  for (const [eventId, list] of byEvent) {
    const ev = list[0];
    const counts = {};
    list.forEach((r) => { counts[r.kind] = (counts[r.kind] || 0) + 1; });
    const countLine = Object.keys(KIND_WORDS).filter((k) => counts[k]).map((k) => counts[k] + " " + KIND_WORDS[k]).join(" · ");
    const stations = await stationsOf(eventId);
    const fill = [];
    stations.forEach((st) => st.slots.forEach((s) => fill.push(st.name + " " + hhmm(s.starts_at) + ": " + s.booked + "/" + s.capacity +
      (s.booked >= s.capacity ? " FULL" : "") + (s.waiting ? ", " + s.waiting + " waiting" : ""))));
    text += ev.event_name.toUpperCase() + " · " + dayTime(ev.event_starts) + "\n" + countLine + "\n\n" +
      list.map((r) => "- " + hhmm(r.created_at) + " " + r.text).join("\n") + "\n\nSeats now:\n" + fill.map((f) => "  " + f).join("\n") + "\n\n";
    html += '<h2 style="font-family:Arial,sans-serif;font-size:18px;margin:24px 0 4px">' + escHtml(ev.event_name) + " · " + escHtml(dayTime(ev.event_starts)) + "</h2>" +
      '<p style="font-family:Arial,sans-serif;font-size:14px;color:#4F483F;margin:0 0 10px">' + escHtml(countLine) + "</p>" +
      '<ul style="font-family:Arial,sans-serif;font-size:14px;padding-left:18px">' + list.map((r) => "<li>" + escHtml(hhmm(r.created_at) + " · " + r.text) + "</li>").join("") + "</ul>" +
      '<p style="font-family:Arial,sans-serif;font-size:13px;color:#4F483F;margin:10px 0 4px"><b>Seats now</b></p>' +
      '<ul style="font-family:Arial,sans-serif;font-size:13px;color:#4F483F;padding-left:18px">' + fill.map((f) => "<li>" + escHtml(f) + "</li>").join("") + "</ul>";
  }
  const subject = "Clocked Out bookings: " + rows.length + (rows.length === 1 ? " change" : " changes") + " since the last summary";
  html = '<div style="max-width:600px"><p style="font-family:Arial,sans-serif;font-size:14px">Here’s what happened with bookings since the last summary. The live view is in your dashboard under <b>Live</b>.</p>' + html + "</div>";
  return { ids: rows.map((r) => r.id), subject, text, html };
}

// Sends the summary with Resend (RESEND_API_KEY) and marks those lines as sent.
async function sendSummary() {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { error: "Email isn't connected yet: add RESEND_API_KEY in Vercel's settings." };
  const s = await buildSummary();
  if (!s.ids.length) return { ok: true, sent: false, reason: "Nothing new since the last summary." };
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from: SUMMARY_FROM, to: [SUMMARY_TO], subject: s.subject, text: s.text, html: s.html })
  });
  if (!r.ok) return { error: "The email service said no (" + r.status + "): " + (await r.text()).slice(0, 200) };
  await q("update booking_log set emailed_at = now() where id in (" + s.ids.map((id) => parseInt(id, 10)).join(",") + ")", []);
  return { ok: true, sent: true, count: s.ids.length, to: SUMMARY_TO };
}

module.exports = {
  MEMBER_DELAY_HOURS, hhmm, dayTime, opensFor, overlaps, stationsOf, memberBookings, slotInfo,
  book, cancel, change, setCapacity, syncStationTimes, markPaid, liveView, buildSummary, sendSummary, SUMMARY_TO
};
