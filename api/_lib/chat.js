// The group chat for sidequests: events set to "Only people I pick". Only people who are
// coming can open it. Everything in it is deleted 2 days after the event ends.
"use strict";
const { q, one } = require("./db");
const C = require("./club");
const E = require("./eventinfo");
const Push = require("./push");
const { memberNo } = require("./util");

const KEEP_DAYS = 2;
const STATUS = { way: "on the way", late: "running late", here: "here" };
const MAX_TEXT = 300, SHOWN = 200;
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
const WD = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short" });
const hhmm = (d) => TIME.format(d).replace(" ", "").toLowerCase();
const at = (t) => { const d = new Date(t); return (DAY.format(d) === DAY.format(new Date()) ? "" : WD.format(d) + " ") + hhmm(d); };
const goneAt = (e) => new Date(new Date(e.ends_at).getTime() + KEEP_DAYS * 864e5);
const goneText = (e) => DAY.format(goneAt(e)) + ", " + hhmm(goneAt(e));
const hasChat = (e) => Boolean(e && e.picked_only && !e.parent_id && e.kind !== "hand" && goneAt(e) > new Date());

// Really deletes old chats. Runs when anyone opens a card page or the dashboard; until
// then an old chat can't be opened anyway.
async function purge() {
  const old = "select id from events where ends_at < now() - interval '" + KEEP_DAYS + " days'";
  await q("delete from chat_messages where event_id in (" + old + ")", []);
  await q("delete from chat_reads where event_id in (" + old + ")", []);
  await q("update events set chat_pin = null where chat_pin is not null and id in (" + old + ")", []);
}

// The event if this member can be in its chat, else null.
async function open(m, eventId) {
  const e = await one("select * from events where id = $1", [parseInt(eventId, 10) || 0]);
  if (!hasChat(e) || e.chat_closed) return null;
  if (!await E.isComing(m.id, e.id) || !C.canJoin(m, e, await C.isPicked(m.id, e.id))) return null;
  if (await one("select 1 as y from chat_removed where event_id = $1 and member_id = $2", [e.id, m.id])) return null;
  return e;
}
async function people(e) {
  const rows = await q("select m.id, m.number, m.name, m.full_name, m.gender, m.city, m.secret, " +
    "exists(select 1 from event_people p where p.event_id = e.id and p.member_id = m.id) as picked, " +
    "exists(select 1 from chat_removed r where r.event_id = e.id and r.member_id = m.id) as removed, " +
    "exists(select 1 from push_subs s where s.member_id = m.id) as push " +
    "from events e, lateral " + C.COMING + " x join members m on m.id = x.member_id where e.id = $1 order by m.number", [e.id]);
  return rows.filter((m) => C.canJoin(m, e, m.picked));
}
const inChat = async (e) => (await people(e)).filter((m) => !m.removed);
const first = (n) => String(n || "").trim().split(/\s+/)[0];
// First names; two people with the same one get what's on their card.
function namer(names) {
  const count = {};
  names.forEach((n) => { const f = first(n).toLowerCase(); count[f] = (count[f] || new Set()).add(n); });
  return (n) => (count[first(n).toLowerCase()] || { size: 1 }).size > 1 ? n : first(n);
}
async function messages(e) {
  return (await q("select c.id, c.member_id, c.kind, c.body, c.created_at, m.name from chat_messages c join members m on m.id = c.member_id where c.event_id = $1 order by c.id desc limit " + SHOWN, [e.id])).reverse();
}

async function feed(m, e) {
  const [rows, who] = await Promise.all([messages(e), inChat(e)]);
  const name = namer(rows.map((r) => r.name).concat(who.map((p) => p.name)));
  const last = rows.length ? rows[rows.length - 1].id : 0;
  if (last) await q("insert into chat_reads (event_id, member_id, last_id) values ($1,$2,$3) on conflict (event_id, member_id) do update set last_id = excluded.last_id where chat_reads.last_id < excluded.last_id", [e.id, m.id, last]);
  return { ok: true, people: who.length, pin: e.chat_pin || "",
    items: rows.map((r) => ({ id: r.id, mine: r.member_id === m.id, kind: r.kind, who: name(r.name), text: r.kind === "status" ? STATUS[r.body] : r.body, at: at(r.created_at) })) };
}

const link = (secret, e) => "/pass/" + secret + "?chat=" + e.id;
async function post(m, e, kind, raw) {
  let body;
  if (kind === "status") {
    body = Object.prototype.hasOwnProperty.call(STATUS, raw) ? raw : null;
    if (!body) return { error: "Pick one of the buttons." };
    const was = await one("select body from chat_messages where event_id = $1 and member_id = $2 and kind = 'status' and created_at > now() - interval '2 minutes' order by id desc limit 1", [e.id, m.id]);
    if (was && was.body === body) return feed(m, e); // tapped twice
  } else {
    kind = "text";
    body = String(raw || "").replace(/\s+/g, " ").trim();
    if (!body) return { error: "Write something first." };
    if (body.length > MAX_TEXT) return { error: "Keep it under " + MAX_TEXT + " characters." };
  }
  const n = await one("select count(*)::int as n from chat_messages where event_id = $1 and member_id = $2 and created_at > now() - interval '1 minute'", [e.id, m.id]);
  if (n.n >= 12) return { error: "Slow down a little, then try again." };
  await q("insert into chat_messages (event_id, member_id, kind, body) values ($1,$2,$3,$4)", [e.id, m.id, kind, body]);
  const who = await inChat(e), name = namer(who.map((p) => p.name));
  const text = name(m.name) + (kind === "status" ? " is " + STATUS[body] : ": " + body);
  await Push.pushTo(who.filter((p) => p.id !== m.id).map((p) => p.id), (p) => ({ title: e.name, body: text.slice(0, 180), url: link(p.secret, e), tag: "chat-" + e.id }));
  return feed(m, e);
}

// The chats this member can open now, with how many messages they haven't seen.
async function mine(m) {
  const rows = await q("select id from events where picked_only and parent_id is null and kind <> 'hand' and not chat_closed and ends_at > now() - interval '" + KEEP_DAYS + " days' order by starts_at", []);
  const out = [];
  for (const r of rows) {
    const e = await open(m, r.id);
    if (!e) continue;
    const s = await one("select (select count(*)::int from chat_messages c where c.event_id = $1 and c.member_id <> $2 and c.id > coalesce((select last_id from chat_reads where event_id = $1 and member_id = $2), 0)) as fresh", [e.id, m.id]);
    const l = await one("select c.kind, c.body, m.name from chat_messages c join members m on m.id = c.member_id where c.event_id = $1 order by c.id desc limit 1", [e.id]);
    out.push({ e, fresh: s.fresh, last: l && { who: first(l.name), text: l.kind === "status" ? "is " + STATUS[l.body] : l.body, status: l.kind === "status" } });
  }
  return out;
}

// ---- the founder's side ----
async function hostView(e) {
  const [rows, who] = await Promise.all([messages(e), people(e)]);
  const now = {};
  for (const r of rows) if (r.kind === "status") now[r.member_id] = r.body;
  const counts = { here: 0, way: 0, late: 0 };
  who.forEach((p) => { if (!p.removed && now[p.id]) counts[now[p.id]]++; });
  return { ok: true, closed: e.chat_closed, pin: e.chat_pin || "", gone: goneText(e), counts,
    people: who.map((p) => ({ id: p.id, no: memberNo(p.number), name: p.full_name || p.name, removed: p.removed, push: p.push, status: now[p.id] ? STATUS[now[p.id]] : "" })),
    items: rows.map((r) => ({ id: r.id, who: r.name, text: r.kind === "status" ? "is " + STATUS[r.body] : r.body, at: at(r.created_at) })).reverse() };
}
async function hostDo(b) {
  const id = parseInt(b.id, 10) || 0;
  let e = await one("select * from events where id = $1", [id]), sent;
  if (!hasChat(e)) return { error: "This event has no chat. Chats are for events set to Only people I pick, until " + KEEP_DAYS + " days after they end." };
  if (b.op === "delete") await q("delete from chat_messages where id = $1 and event_id = $2", [parseInt(b.message_id, 10) || 0, id]);
  else if (b.op === "remove") await q("insert into chat_removed (event_id, member_id) values ($1,$2) on conflict do nothing", [id, parseInt(b.member_id, 10) || 0]);
  else if (b.op === "restore") await q("delete from chat_removed where event_id = $1 and member_id = $2", [id, parseInt(b.member_id, 10) || 0]);
  else if (b.op === "close" || b.op === "open") await q("update events set chat_closed = $2 where id = $1", [id, b.op === "close"]);
  else if (b.op === "pin") {
    const pin = String(b.pin || "").replace(/\s+/g, " ").trim().slice(0, 140);
    await q("update events set chat_pin = $2 where id = $1", [id, pin || null]);
    if (pin && b.notify && !e.chat_closed) {
      const who = await inChat(e);
      const got = await Push.pushTo(who.map((p) => p.id), (p) => ({ title: e.name, body: pin, url: link(p.secret, e), tag: "pin-" + e.id }));
      // Anyone without our notifications gets it on their card instead.
      const rest = who.filter((p) => !got.includes(p.id)).map((p) => p.id);
      let cards = 0;
      for (let i = 0; i < rest.length; i += 20) {
        const r = await require("./notify").sendNews("members", (e.name + ": " + pin).slice(0, 160), [], rest.slice(i, i + 20), { event_id: id });
        cards += r.inWallet || 0;
      }
      sent = { chat: got.length, cards, missed: who.length - got.length - cards };
    }
  }
  e = await one("select * from events where id = $1", [id]);
  return Object.assign(await hostView(e), sent ? { sent } : {});
}

module.exports = { purge, open, feed, post, mine, hostDo, goneText, KEEP_DAYS };
