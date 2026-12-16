// Adding and removing a stamp, then refreshing the member's card.
"use strict";
const { q, one } = require("./db");
const { touchPass } = require("./passport");
const { pushMember } = require("./apns");

async function addStamp(memberId, eventId, hostId) {
  const row = await one(
    "insert into stamps (member_id, event_id, host_id) values ($1,$2,$3) on conflict (member_id, event_id) do nothing returning id",
    [memberId, eventId, hostId || null]
  );
  if (!row) return { added: false, reason: "already" };
  await touchPass(memberId);
  const push = await pushMember(memberId).catch((e) => ({ error: String(e.message || e) }));
  const total = await one("select count(*)::int as n from stamps where member_id = $1", [memberId]);
  return { added: true, total: total.n, push };
}

async function removeStamp(memberId, eventId) {
  await q("delete from stamps where member_id = $1 and event_id = $2", [memberId, eventId]);
  await touchPass(memberId);
  return pushMember(memberId).catch(() => null);
}

module.exports = { addStamp, removeStamp };
