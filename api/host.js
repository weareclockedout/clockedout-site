// The host scanner's API (/host). Hosts sign in with their 6-digit PIN.
"use strict";
const { q, one } = require("./_lib/db");
const U = require("./_lib/util");
const { memberByRef } = require("./_lib/passport");
const { addStamp } = require("./_lib/stamping");
const C = require("./_lib/club");

// A visa from its QR code (…/v/TOKEN) or its number typed in (V-0003-1).
async function findVisa(ref) {
  const s = String(ref || "").trim();
  const t = s.match(/\/v\/([a-z0-9]{12,40})/i);
  const code = s.match(/^V-?(\d{1,6})-(\d{1,4})$/i);
  if (!t && !code) return undefined;
  const sql = "select v.*, e.name as event_name, e.starts_at, e.ends_at, m.name as sponsor_name, m.number as sponsor_number " +
    "from visas v join events e on e.id = v.event_id join members m on m.id = v.sponsor_id where ";
  if (t) return one(sql + "v.token = $1", [t[1]]);
  return one(sql + "v.code = $1", ["V-" + code[1].padStart(4, "0") + "-" + parseInt(code[2], 10)]);
}
function visaOut(v, eventId) {
  const state = C.visaState(v);
  return { id: v.id, code: v.code, guest: v.guest_name, sponsor: v.sponsor_name, sponsor_no: U.memberNo(v.sponsor_number),
    event: v.event_name, event_id: v.event_id, state, consent: Boolean(v.consent_at), used_at: v.used_at,
    wrong_event: Boolean(eventId) && v.event_id !== eventId };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function currentHost(req) {
  const id = U.session(req, "co_host");
  if (!id) return null;
  return one("select id, name from hosts where id = $1 and active", [parseInt(id, 10)]);
}

// Events a host can stamp for now: running, or starting / ending within 3 hours.
async function openEvents() {
  return q("select id, name, place, icon, starts_at, ends_at from events " +
    "where starts_at - interval '3 hours' <= now() and ends_at + interval '3 hours' >= now() order by starts_at", []);
}

module.exports = async (req, res) => {
  try {
    const b = req.method === "POST" ? await U.body(req) : {};
    const action = b.action || req.query.action;

    if (action === "login") {
      const pin = String(b.pin || "");
      if (!/^\d{6}$/.test(pin)) { await wait(400); return U.json(res, 400, { error: "Enter your 6-digit PIN." }); }
      const hosts = await q("select id, name, pin_hash from hosts where active", []);
      const host = hosts.find((h) => U.checkPin(pin, h.pin_hash));
      if (!host) { await wait(800); return U.json(res, 401, { error: "That PIN didn't work." }); }
      U.setCookie(res, "co_host", U.sign(String(host.id), 1), 1);
      return U.json(res, 200, { ok: true, name: host.name });
    }
    if (action === "logout") { U.setCookie(res, "co_host", "", 0); return U.json(res, 200, { ok: true }); }

    const host = await currentHost(req);
    if (!host) return U.json(res, 401, { error: "signin" });

    if (action === "state") {
      return U.json(res, 200, { host: host.name, events: await openEvents() });
    }

    if (action === "lookup") {
      const visa = await findVisa(b.ref);
      if (visa === null) return U.json(res, 404, { error: "No visa with that code." });
      if (visa) return U.json(res, 200, { visa: visaOut(visa, parseInt(b.event_id, 10) || 0) });
      const m = await memberByRef(b.ref);
      if (!m) return U.json(res, 404, { error: "No member with that code." });
      const eventId = parseInt(b.event_id, 10);
      const [tot, has] = await Promise.all([
        one("select count(*)::int as n from stamps where member_id = $1", [m.id]),
        one("select 1 as x from stamps where member_id = $1 and event_id = $2", [m.id, eventId || 0])
      ]);
      return U.json(res, 200, {
        member: { id: m.id, name: m.name, no: U.memberNo(m.number), tier: C.tierOf(m), photo: m.photo ? "/api/photo?c=" + m.code + "&v=" + new Date(m.pass_updated_at).getTime() : null, total: tot.n },
        already: Boolean(has)
      });
    }

    if (action === "stamp") {
      const ev = await one("select id from events where id = $1 and starts_at - interval '3 hours' <= now() and ends_at + interval '3 hours' >= now()",
        [parseInt(b.event_id, 10)]);
      if (!ev) return U.json(res, 400, { error: "This event isn't open for stamps right now." });
      const r = await addStamp(parseInt(b.member_id, 10), ev.id, host.id);
      return U.json(res, 200, r);
    }

    // Let a visa guest in: the visa is used and can't be scanned again.
    if (action === "visa.checkin") {
      const v = await one("select v.*, e.ends_at from visas v join events e on e.id = v.event_id where v.id = $1", [parseInt(b.id, 10)]);
      if (!v) return U.json(res, 404, { error: "That visa doesn't exist any more." });
      const st = C.visaState(v);
      if (st !== "valid") return U.json(res, 400, { error: st === "used" ? "This visa was already used." : "This visa isn't valid.", state: st });
      const open = await one("select 1 from events where id = $1 and starts_at - interval '3 hours' <= now() and ends_at + interval '3 hours' >= now()", [v.event_id]);
      if (!open) return U.json(res, 400, { error: "This visa's event isn't open yet. Visas work from 3 hours before the event starts." });
      const row = await one("update visas set used_at = now(), used_host_id = $2 where id = $1 and used_at is null returning used_at", [v.id, host.id]);
      if (!row) return U.json(res, 400, { error: "This visa was already used.", state: "used" });
      return U.json(res, 200, { ok: true, used_at: row.used_at });
    }

    return U.json(res, 400, { error: "Unknown action" });
  } catch (e) {
    console.error("host", e);
    return U.json(res, 500, { error: String(e.message || e) });
  }
};
