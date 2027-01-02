// Recently removed: deleted members and removed stamps wait here for 30 days and
// can be put back, or deleted for good straight away.
"use strict";
const { q, one } = require("./db");
const { touchPass } = require("./passport");
const { pushMember } = require("./apns");
const { logStamp } = require("./stamping");
const U = require("./util");

const DAYS = 30;
// What goes with a member, in the order it has to come back.
const PARTS = ["members", "stamps", "devices", "rsvps", "visas", "bookings", "member_photos", "event_people", "news_people"];
const OWNER = { members: "id", visas: "sponsor_id" };

async function purge() {
  await q("delete from trash where removed_at < now() - make_interval(days => $1)", [DAYS]);
}

// Keeps a full copy of the member before they're deleted.
async function keepMember(m) {
  const data = {};
  for (const t of PARTS) {
    data[t] = (await q("select to_jsonb(x) as r from " + t + " x where " + (OWNER[t] || "member_id") + " = $1", [m.id])).map((x) => x.r);
  }
  const n = data.stamps.length;
  await q("insert into trash (kind, member_id, label, data) values ('member', $1, $2, $3::jsonb)",
    [m.id, (m.full_name || m.name) + " · " + U.memberNo(m.number) + " · " + n + (n === 1 ? " stamp" : " stamps"), JSON.stringify(data)]);
}

async function list() {
  await purge();
  return q("select id, kind, label, removed_at, removed_at + make_interval(days => $1) as gone_at from trash order by removed_at desc", [DAYS]);
}

const put = (table, row, where) => q("insert into " + table + " select * from jsonb_populate_record(null::" + table + ", $1::jsonb) r " +
  (where || "") + " on conflict do nothing", [JSON.stringify(row)]);

async function restore(id) {
  const t = await one("select * from trash where id = $1", [id]);
  if (!t) return { error: "That's no longer in Recently removed." };
  const d = typeof t.data === "string" ? JSON.parse(t.data) : t.data;
  if (t.kind === "member") {
    const m = d.members[0];
    const taken = await one("select coalesce(full_name, name) as who from members where number = $1", [m.number]);
    if (taken) return { error: U.memberNo(m.number) + " now belongs to " + taken.who + ". Change their number first, then restore." };
    await put("members", m);
    // Events or slots deleted in the meantime can't come back, so their rows are left out.
    for (const p of ["stamps", "rsvps", "visas", "event_people"]) for (const r of d[p] || []) await put(p, r, "where exists (select 1 from events e where e.id = r.event_id)");
    for (const p of ["devices", "member_photos"]) for (const r of d[p] || []) await put(p, r);
    for (const r of d.news_people || []) await put("news_people", r, "where exists (select 1 from news_log n where n.id = r.news_id)");
    for (const r of d.bookings || []) await put("bookings", r, "where exists (select 1 from slots s where s.id = r.slot_id)");
    await q("delete from removed_members where number = $1", [m.number]);
  } else {
    const s = d.stamp;
    if (!await one("select 1 from members where id = $1", [s.member_id])) return { error: "That member was deleted. Restore them first." };
    if (!await one("select 1 from events where id = $1", [s.event_id])) return { error: "That stamp's event was deleted, so it can't come back." };
    if (await one("select 1 from stamps where member_id = $1 and event_id = $2", [s.member_id, s.event_id])) return { error: "They already have that stamp again. Remove it first if you want the old one back." };
    await put("stamps", s);
    await logStamp(s.member_id, s.event_id, "restored", { stamp: s.name, times: s.times, by: "Dashboard" });
  }
  await q("delete from trash where id = $1", [id]);
  await touchPass(t.member_id);
  await pushMember(t.member_id).catch(() => null);
  return { ok: true, label: t.label };
}

// For good: a member's history lines go too.
async function forget(id) {
  const t = await one("delete from trash where id = $1 returning kind, member_id", [id]);
  if (t && t.kind === "member") {
    await q("delete from trash where member_id = $1", [t.member_id]);
    await q("delete from stamp_log where member_id = $1", [t.member_id]);
  }
  return { ok: true };
}

module.exports = { keepMember, list, restore, forget, purge };
