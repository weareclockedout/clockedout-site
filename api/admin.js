// Your dashboard's API (/admin). Signed in with ADMIN_PASSWORD.
"use strict";
const { q, one } = require("./_lib/db");
const U = require("./_lib/util");
const { createMember, touchPass } = require("./_lib/passport");
const { removeStamp, addStamp, designFor, giveByHand, takeOneBack } = require("./_lib/stamping");
const { pushMember } = require("./_lib/apns");
const { appleConfig } = require("./_lib/pass");
const G = require("./_lib/gwallet");
const { LABELS, ART, BY_HAND, SERIES, uploadedId } = require("./_lib/icons");
const C = require("./_lib/club");
const T = require("./_lib/trash");
const B = require("./_lib/booking");
const E = require("./_lib/eventinfo");
const N = require("./_lib/notify");
const News = require("./_lib/news");
const P = require("./_lib/photos");
const Chat = require("./_lib/chat");

const MAX_PHOTO = 400 * 1024; // base64 chars; the dashboard shrinks photos first

const photoFrom = (dataUrl) => P.photoFrom(dataUrl, MAX_PHOTO);

const MAX_ART = 700 * 1024; // base64 chars; the dashboard trims and shrinks stamps to 400 px first

function artFrom(dataUrl) {
  const m = String(dataUrl || "").match(/^data:(image\/(?:png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[2].length > MAX_ART) return null;
  return { image: m[2], image_type: m[1] };
}

const MAX_FLYER = 2800 * 1024; // base64 chars; the dashboard shrinks flyers to 1080 px wide first
function flyerFrom(dataUrl) {
  const m = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  return m && m[2].length <= MAX_FLYER ? { image: m[2], image_type: m[1] } : null;
}
async function saveFlyer(eventId, f) {
  await q("insert into event_flyers (event_id, image, image_type) values ($1,$2,$3) on conflict (event_id) do update set image = excluded.image, image_type = excluded.image_type, updated_at = now()",
    [eventId, f.image, f.image_type]);
}
const BAD_MAP = "That map link didn't work. In Google Maps tap Share, copy the link and paste it here. It starts with https://";
const BAD_FLYER = "That flyer didn't work. Try a JPEG or PNG.";

// Built-in stamps for the picker (Lab Rat).
function builtIns() {
  return Object.keys(ART).map((k) => ({ key: k, label: LABELS[k], src: "/assets/passport/stamps/" + ART[k], byHand: BY_HAND.includes(k) }));
}

function memberFields(b) {
  const f = {
    name: String(b.name || "").trim().slice(0, 30),
    full_name: String(b.full_name || "").trim().slice(0, 100) || null,
    favourite: String(b.favourite || "").trim().slice(0, 80) || null,
    instagram: U.cleanHandle(b.instagram),
    snapchat: U.cleanHandle(b.snapchat),
    tiktok: U.cleanHandle(b.tiktok),
    whatsapp: cleanPhone(b.whatsapp),
    wants: String(b.wants || "").trim().slice(0, 160) || null,
    weird_fact: String(b.weird_fact || "").trim().replace(/\s+/g, " ").slice(0, 140) || null,
    clocked_in: cleanDate(b.clocked_in),
    gender: C.cleanGender(b.gender)
  };
  return f;
}

// "+966 53 193 4016" -> "+966531934016"; anything that isn't a phone number -> null.
function cleanPhone(p) {
  const s = String(p || "").replace(/[\s()\-.]/g, "");
  return /^\+?\d{7,15}$/.test(s) ? s : null;
}
// "2026-12-09" -> "2026-12-09"; anything else -> null.
function cleanDate(d) {
  const s = String(d || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = new Date(s + "T12:00:00Z");
  return isNaN(t) || t.toISOString().slice(0, 10) !== s ? null : s;
}
// "Leen Zaher" -> "Leen Z."; one word stays as it is. Fits the card's 30 characters.
function cardName(full) {
  const w = String(full || "").trim().split(/\s+/).filter(Boolean);
  if (!w.length) return "";
  const first = w[0].charAt(0).toUpperCase() + w[0].slice(1);
  const short = w.length > 1 ? first + " " + w[w.length - 1].charAt(0).toUpperCase() + "." : first;
  return short.slice(0, 30);
}
// For the dashboard's list of clashes: is the member who has the number now the
// person the sheet sent? Same WhatsApp, or the same name give or take a small
// spelling change ("Alhadiya" / "Alhadiyah").
function looksSame(m, s) {
  if (m.whatsapp && s.whatsapp && m.whatsapp === s.whatsapp) return true;
  const a = String(m.full_name || m.name || "").toLowerCase().replace(/[^a-z\u0600-\u06ff]/g, "");
  const b = String(s.name || "").toLowerCase().replace(/[^a-z\u0600-\u06ff]/g, "");
  return !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 6 && (a.startsWith(b) || b.startsWith(a))));
}
const sameName = (a, b) => String(a || "").trim().toLowerCase().replace(/\s+/g, " ") === String(b || "").trim().toLowerCase().replace(/\s+/g, " ");

// The public site. Links that go to members (card links, public pages) always
// use it, even when the dashboard is opened on app.weareclockedout.com, which
// sits behind Vercel's login.
const PUBLIC_SITE = (process.env.PUBLIC_SITE || "https://www.weareclockedout.com").replace(/\/$/, "");
// The dashboard only answers on app.weareclockedout.com (and test addresses),
// never on the public site.
const PUBLIC_HOST = /^(www\.)?weareclockedout\.com$/i;

// Who an event is for, from the dashboard's form. audience "picked": only the people
// in b.people. Otherwise everyone who fits the audience and cities, plus b.people.
async function whoFrom(b) {
  const only = b.audience === "picked";
  const cities = only ? null : C.citiesOf([].concat(b.cities || []).join(", ")).join(", ").slice(0, 400) || null;
  const people = [...new Set([].concat(b.people || []).map((x) => parseInt(x, 10)).filter((x) => x > 0))];
  if (only && !people.length) return { error: "Pick at least one person for this event." };
  if (people.length) {
    const have = new Set((await q("select id from members", [])).map((m) => m.id));
    if (people.some((x) => !have.has(x))) return { error: "Someone you picked isn't in the dashboard any more. Reload and pick again. Nothing was saved." };
  }
  if ((only || cities) && !await C.limitsReady()) {
    return { error: "Not saved: events for certain people or cities work once this update is on the live site. Until then other members could see them." };
  }
  return { audience: C.cleanAudience(b.audience), picked_only: only, cities, people };
}
// What an event is, in the founder's words. Everyone who can see the event reads it, before I'm in too.
function aboutText(t) { return String(t || "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 500) || null; }
async function savePeople(eventId, people) {
  await q("delete from event_people where event_id = $1 and not (member_id = any($2::int[]))", [eventId, people]);
  await q("insert into event_people (event_id, member_id) select $1, x from unnest($2::int[]) x on conflict do nothing", [eventId, people]);
}
// Quietly updates every card in a Wallet, so NEXT never keeps an event that's no longer for them.
async function refreshCards() {
  const rows = await q("select member_id from devices union select id from members where google_at is not null", []);
  for (let i = 0; i < rows.length; i += 10) {
    await Promise.all(rows.slice(i, i + 10).map(async (r) => { await touchPass(r.member_id); await pushMember(r.member_id).catch(() => null); }));
  }
}

module.exports = async (req, res) => {
  try {
    // The founder's daily booking summary, sent by Vercel's scheduled job (vercel.json
    // "crons", 9pm Jeddah time). Vercel signs the request with CRON_SECRET.
    if (req.query.action === "summary.cron") {
      const secret = process.env.CRON_SECRET;
      if (!secret || !U.sameText(String(req.headers.authorization || ""), "Bearer " + secret)) return U.json(res, 401, { error: "Not allowed." });
      const r = await B.sendSummary();
      return U.json(res, r.error ? 500 : 200, r);
    }
    const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(":")[0];
    if (PUBLIC_HOST.test(reqHost)) return U.json(res, 404, { error: "The dashboard lives at app.weareclockedout.com/admin." });
    const b = req.method === "POST" ? await U.body(req) : {};
    const action = b.action || req.query.action;

    if (action === "login") {
      const pw = process.env.ADMIN_PASSWORD;
      if (!pw || pw.length < 8) return U.json(res, 500, { error: "Set ADMIN_PASSWORD (8+ characters) in the Vercel project." });
      if (!U.sameText(b.password || "", pw)) return U.json(res, 401, { error: "That password didn't work." });
      U.setCookie(res, "co_admin", U.sign("admin", 14), 14);
      return U.json(res, 200, { ok: true });
    }
    if (action === "logout") { U.setCookie(res, "co_admin", "", 0); return U.json(res, 200, { ok: true }); }

    // New and changed rows from the Inner Circle sign-up sheet, sent by the sheet's
    // script (apps-script/dashboard-sync.gs) with the sync key instead of a sign-in.
    // A free member number becomes a new member. The same person (same WhatsApp or
    // same full name) only gets empty details filled in, so edits made here stay.
    // A number that belongs to someone else is skipped and shown on the dashboard.
    if (action === "sheet.sync") {
      if (!U.sameText(b.key || "", U.syncKey())) return U.json(res, 401, { error: "That sync key didn't work. Copy it again from the dashboard." });
      const rows = Array.isArray(b.rows) ? b.rows.slice(0, 25) : [];
      const results = [], added = [], skipped = [];
      for (const r of rows) {
        const number = parseInt(r.number, 10);
        const full = String(r.full_name || "").trim().replace(/\s+/g, " ").slice(0, 100);
        if (!Number.isInteger(number) || number < 1 || number > 999999 || !full) {
          results.push({ number: r.number || "", status: "incomplete" });
          continue;
        }
        const f = { full_name: full, whatsapp: cleanPhone(r.whatsapp), wants: String(r.wants || "").trim().slice(0, 160) || null, clocked_in: cleanDate(r.clocked_in) };
        // The sheet's Gender column (filled in by hand) is the one to trust: when it has
        // a value it replaces the dashboard's. An empty cell changes nothing.
        const gender = C.cleanGender(r.gender);
        const ex = await one("select id, name, full_name, whatsapp, gender from members where number = $1", [number]);
        const gone = ex ? null : await one("select full_name from removed_members where number = $1", [number]);
        if (gone && sameName(gone.full_name, full)) {
          results.push({ number, status: "removed" }); // this person was deleted in the dashboard: the sheet doesn't bring them back
          continue;
        }
        if (!ex) {
          // A deleted number only blocks the person who was deleted. Someone else
          // with that number in the sheet (e.g. a test member was deleted) is added.
          if (gone) await q("delete from removed_members where number = $1", [number]);
          const made = await createMember(Object.assign({ name: cardName(full), number }, f));
          if (gender) await q("update members set gender = $2 where id = $1", [made.id, gender]);
          if (C.cleanCity(r.city)) await q("update members set city = $2 where id = $1", [made.id, C.cleanCity(r.city)]);
          added.push(U.memberNo(number) + " " + full);
          results.push({ number, status: "added" });
        } else if ((ex.whatsapp && f.whatsapp && ex.whatsapp === f.whatsapp) || sameName(ex.full_name, full)) {
          const filled = await one("update members set whatsapp = coalesce(whatsapp, $2), wants = coalesce(wants, $3) where id = $1 " +
            "and ((whatsapp is null and $2::text is not null) or (wants is null and $3::text is not null)) returning id", [ex.id, f.whatsapp, f.wants]);
          if (filled) await touchPass(ex.id);
          // Gender never shows on the card, so changing it doesn't update their card.
          const sexSet = gender && gender !== ex.gender ? await one("update members set gender = $2 where id = $1 returning id", [ex.id, gender]) : null;
          const citySet = C.cleanCity(r.city) ? await one("update members set city = $2 where id = $1 and city is null returning id", [ex.id, C.cleanCity(r.city)]) : null;
          results.push({ number, status: filled || sexSet || citySet ? "filled" : "same" });
        } else {
          const why = U.memberNo(number) + " already belongs to " + (ex.full_name || ex.name);
          skipped.push({ number, name: full, whatsapp: f.whatsapp, why });
          results.push({ number, status: "clash", why });
        }
      }
      await q("insert into sheet_sync_log (rows_seen, added, skipped) values ($1, $2, $3)",
        [rows.length, JSON.stringify(added), JSON.stringify(skipped)]);
      // The sheet retries a clash every minute until it's fixed, so keep the log short.
      await q("delete from sheet_sync_log where created_at < now() - interval '30 days'", []);
      return U.json(res, 200, { ok: true, results });
    }
    // Everything the nightly backup sheet needs (apps-script/stamp-backup.gs), with the
    // sync key. No phone numbers, photos or card links.
    if (action === "backup.read") {
      if (!U.sameText(b.key || "", U.syncKey())) return U.json(res, 401, { error: "That sync key didn't work. Copy it again from the dashboard." });
      await T.purge();
      const day = (d) => (d ? new Date(d).toISOString() : "");
      const [ms, st, lg] = await Promise.all([
        q("select id, number, coalesce(full_name, name) as name, clocked_in from members order by number", []),
        q("select s.member_id, s.times, s.stamped_at, s.last_at, e.name, e.icon, e.kind from stamps s join events e on e.id = s.event_id order by s.stamped_at, s.id", []),
        q("select number, member_name, stamp, times, kind, note, by_name, at from stamp_log order by at desc, id desc limit 20000", [])
      ]);
      const by = new Map(ms.map((m) => [m.id, m]));
      await C.setSetting("backup_at", new Date().toISOString());
      return U.json(res, 200, { ok: true,
        members: ms.map((m) => {
          const mine = st.filter((s) => s.member_id === m.id), n = mine.length, t = (k) => (mine.find((s) => s.kind === "hand" && s.icon === k) || { times: 0 }).times;
          return [U.memberNo(m.number), m.name, C.tierOf(m) === "inner" ? "Inner Circle" : "Member", n, n ? Math.floor((n - 1) / 8) + 1 : 1, n ? ((n - 1) % 8) + 1 : 0, t("HELP"), t("HELPGOLD"),
            day(mine.reduce((a, s) => Math.max(a, new Date(s.last_at || s.stamped_at).getTime()), 0) || null)];
        }),
        stamps: st.map((s) => { const m = by.get(s.member_id); return [U.memberNo(m.number), m.name, s.name, s.times, s.kind === "hand" ? "By hand" : "Event", day(s.stamped_at), day(s.last_at || s.stamped_at)]; }),
        history: lg.map((l) => [day(l.at), l.number ? U.memberNo(l.number) : "", l.member_name || "", l.stamp, l.kind, l.times, l.note || "", l.by_name || ""])
      });
    }
    if (U.session(req, "co_admin") !== "admin") return U.json(res, 401, { error: "signin" });

    if (action === "overview") {
      await Chat.purge().catch((err) => console.error("chat purge", err.message));
      const [members, events, hosts, art, syncLog, lastAddRows, holderRows, handRows] = await Promise.all([
        q("select m.id, m.number, m.code, m.secret, m.name, m.full_name, m.instagram, m.snapchat, m.tiktok, m.favourite, m.whatsapp, m.wants, m.weird_fact, m.card_sent_at, m.card_colour, m.gender, m.city, " +
          "(m.photo is not null) as has_photo, m.clocked_in, m.pass_updated_at, (select count(*)::int from stamps s where s.member_id = m.id) as stamps, " +
          "(select max(coalesce(s.last_at, s.stamped_at)) from stamps s where s.member_id = m.id) as last_stamp, " +
          "(select count(*)::int from devices d where d.member_id = m.id) as phones, exists(select 1 from push_subs s where s.member_id = m.id) as push, (m.google_saved is true) as android, (m.google_at is not null) as google_opened from members m order by m.number", []),
        q("select e.*, (select count(*)::int from stamps s where s.event_id = e.id) as stamped, " +
          "(select extract(epoch from f.updated_at)::int from event_flyers f where f.event_id = e.id) as flyer_v, " +
          "(select count(*)::int from " + C.COMING + " x) as going, " +
          "(select count(*)::int from rsvps r where r.event_id = e.id and not r.going) as not_going, " +
          // Who's coming by gender (members only; visa guests have none on file).
          "(select count(*)::int from " + C.COMING + " x join members m on m.id = x.member_id where m.gender = 'female') as going_women, " +
          "(select count(*)::int from " + C.COMING + " x join members m on m.id = x.member_id where m.gender = 'male') as going_men, " +
          "(select count(distinct b.member_id)::int from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id join members m on m.id = b.member_id " +
          "where c.parent_id = e.id and b.status = 'booked' and m.gender = 'female') as booked_women, " +
          "(select count(distinct b.member_id)::int from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id join members m on m.id = b.member_id " +
          "where c.parent_id = e.id and b.status = 'booked' and m.gender = 'male') as booked_men, " +
          "(select count(*)::int from visas v where v.event_id = e.id and v.status = 'approved') as guests, " +
          "(select count(*)::int from visas v where v.event_id = e.id and v.status = 'waiting') as guests_waiting, " +
          "(select count(*)::int from visas v where v.event_id = e.id and v.used_at is not null) as guests_in, " +
          "(select count(*)::int from events c where c.parent_id = e.id) as stations, " +
          "(select count(distinct b.member_id)::int from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id " +
          "where c.parent_id = e.id and b.status = 'booked') as booked_members, " +
          "(select coalesce(sum(s.capacity), 0)::int from slots s join events c on c.id = s.station_id where c.parent_id = e.id) as seats, " +
          "(select coalesce(sum(s.booked), 0)::int from slots s join events c on c.id = s.station_id where c.parent_id = e.id) as seats_booked " +
          "from events e where e.kind <> 'hand' order by e.starts_at desc", []),
        q("select id, name, active, created_at from hosts order by name", []),
        // "used": real events and stations that use the design (stamps given by hand don't count).
        q("select a.id, a.name, a.created_at, a.repeats, a.level_at, a.level_to, (select count(*)::int from events e where e.icon = 'ART:' || a.id and e.kind <> 'hand') as used " +
          "from stamp_art a order by a.created_at desc, a.id desc", []),
        q("select rows_seen, added, skipped, created_at from sheet_sync_log order by id desc limit 20", []),
        q("select added, created_at from sheet_sync_log where added <> '[]' order by id desc limit 1", []),
        // How many members hold each design, from events or by hand.
        q("select e.icon, count(distinct s.member_id)::int as n from stamps s join events e on e.id = s.event_id group by e.icon", []),
        // Who already has each design given by hand, and how many (more than one only for designs that repeat).
        q("select e.icon, s.member_id, s.times from stamps s join events e on e.id = s.event_id where e.kind = 'hand'", [])
      ]);
      // Who each event is for: the people picked by hand, and how many members can see it.
      const peopleRows = await q("select event_id, member_id from event_people", []);
      for (const e of events) {
        const ids = new Set(peopleRows.filter((r) => r.event_id === e.id).map((r) => r.member_id));
        Object.assign(e, { people: [...ids], limited: C.isLimited(e), city_list: C.citiesOf(e.cities), can_see: members.filter((m) => C.canJoin(m, e, ids.has(m.id))).length });
      }
      const holders = new Map(holderRows.map((r) => [r.icon, r.n]));
      const handHolders = {}, handTimes = {};
      handRows.forEach((r) => { (handHolders[r.icon] = handHolders[r.icon] || []).push(r.member_id); (handTimes[r.icon] = handTimes[r.icon] || {})[r.member_id] = r.times; });
      const parse = (t) => { try { return JSON.parse(t || "[]"); } catch (e) { return []; } };
      const lastAdd = lastAddRows[0] && parse(lastAddRows[0].added).length ? lastAddRows[0] : null;
      const sheetSync = {
        key: U.syncKey(),
        url: U.origin(req) + "/api/admin",
        lastContact: syncLog[0] ? syncLog[0].created_at : null,
        lastAdded: lastAdd ? { at: lastAdd.created_at, names: parse(lastAdd.added) } : null,
        skipped: []
      };
      // Clashes from recent syncs, newest first, once per member number. Only ones
      // that still stand: once the number is free or holds that person, it's gone.
      const seen = new Set(), byNumber = new Map(members.map((m) => [m.number, m]));
      syncLog.forEach((l) => parse(l.skipped).forEach((s) => {
        if (seen.has(s.number)) return;
        seen.add(s.number);
        const now = byNumber.get(Number(s.number));
        if (now && looksSame(now, s)) return;
        sheetSync.skipped.push(Object.assign({}, s, { why: now
          ? U.memberNo(s.number) + " already belongs to " + (now.full_name || now.name) + ". Fix the number in the sheet or here"
          : U.memberNo(s.number) + " is free now, so the sheet adds them on its next check (within a minute)" }));
      }));
      const cfg = appleConfig();
      const [visaRows, inviteRows, mode] = await Promise.all([
        q("select v.id, v.code, v.token, v.guest_name, v.guest_whatsapp, v.status, v.consent_at, v.decided_at, v.used_at, v.created_at, " +
          "e.id as event_id, e.name as event_name, e.starts_at, e.ends_at, m.id as sponsor_id, m.number as sponsor_number, m.name as sponsor_name, " +
          "m.full_name as sponsor_full, m.clocked_in as sponsor_joined, " +
          "(select count(*)::int from visas g where g.guest_whatsapp = v.guest_whatsapp and g.used_at is not null and g.id <> v.id) as guest_visits " +
          "from visas v join events e on e.id = v.event_id join members m on m.id = v.sponsor_id order by v.created_at desc limit 300", []),
        q("select * from invites order by created_at desc limit 200", []),
        C.visaMode()
      ]);
      const now = Date.now();
      const visas = [];
      for (const v of visaRows) {
        const state = C.visaState(v, now);
        const tier = C.tierOf({ clocked_in: v.sponsor_joined });
        const item = Object.assign(v, { state, tier, sponsor_no: U.memberNo(v.sponsor_number), link: PUBLIC_SITE + "/v/" + v.token,
          guest_limit: C.GUEST_VISA_LIMIT });
        if (state === "waiting") item.allowance = await C.visaAllowance({ id: v.sponsor_id, clocked_in: v.sponsor_joined }, v.starts_at);
        visas.push(item);
      }
      const invites = inviteRows.map((i) => Object.assign(i, { state: C.inviteState(i, now), link: PUBLIC_SITE + "/join/" + i.token }));
      return U.json(res, 200, {
        members: members.map((m) => Object.assign(m, { cities: C.citiesOf(m.city), ref: U.memberRef(m), no: U.memberNo(m.number), tier: C.tierOf(m) })),
        photos: await P.waiting(), visas, invites, visaMode: mode, innerCircleLastDay: C.INNER_CIRCLE_LAST_DAY, visasPerQuarter: C.VISAS_PER_QUARTER,
        events, hosts, icons: LABELS, handHolders, handTimes, series: SERIES, sidequestLive: await C.sidequestReady(), backupAt: await C.setting("backup_at", null),
        builtIns: builtIns().map((x) => Object.assign(x, { holders: holders.get(x.key) || 0 })),
        art: art.map((a) => Object.assign(a, { key: "ART:" + a.id, src: "/api/photo?art=" + a.id, holders: holders.get("ART:" + a.id) || 0 })),
        origin: U.origin(req), publicOrigin: PUBLIC_SITE, sheetSync,
        apple: { ready: cfg.ready, passTypeId: cfg.passTypeId || null, teamId: cfg.teamId || null },
        google: { ready: G.googleConfig().ready, problem: G.googleConfig().problem || null, mode: await G.mode() }
      });
    }

    if (action === "member.create" || action === "member.update") {
      const f = memberFields(b);
      if (!f.name) return U.json(res, 400, { error: "Add the name shown on the card, e.g. Faisal N." });
      const ph = b.photo ? photoFrom(b.photo) : null;
      if (b.photo && !ph) return U.json(res, 400, { error: "That photo didn't work. Try a JPEG or PNG." });
      const num = b.number === "" || b.number == null ? null : parseInt(b.number, 10);
      if (num !== null && (!Number.isInteger(num) || num < 1 || num > 999999)) return U.json(res, 400, { error: "Member numbers start at 1." });
      if (action === "member.create") {
        // Member numbers come from the sign-up sheet. Taking "the next number" here
        // would take the spot of whoever signs up next on the website.
        if (num === null) return U.json(res, 400, { error: "Type their member number from the sign-up sheet. Leaving it blank would take the next sign-up's number." });
        if (b.number && await one("select 1 from members where number = $1", [parseInt(b.number, 10)])) {
          return U.json(res, 400, { error: "That member number is taken." });
        }
        const m = await createMember(Object.assign(f, ph || {}, { number: b.number || null }));
        if (f.gender) await q("update members set gender = $2 where id = $1", [m.id, f.gender]);
        if (C.cleanCity(b.city)) await q("update members set city = $2 where id = $1", [m.id, C.cleanCity(b.city)]);
        if (b.number) await q("delete from removed_members where number = $1", [parseInt(b.number, 10)]);
        return U.json(res, 200, { ok: true, id: m.id });
      }
      const id = parseInt(b.id, 10);
      if (num !== null && await one("select 1 from members where number = $1 and id <> $2", [num, id])) {
        return U.json(res, 400, { error: "That member number is taken." });
      }
      await q("update members set name=$2, full_name=$3, favourite=$4, instagram=$5, snapchat=$6, tiktok=$7, whatsapp=$8, wants=$9, " +
        "clocked_in=coalesce($10::date, clocked_in), weird_fact=$11, gender=$12 where id=$1",
        [id, f.name, f.full_name, f.favourite, f.instagram, f.snapchat, f.tiktok, f.whatsapp, f.wants, f.clocked_in, f.weird_fact, f.gender]);
      if (b.city !== undefined) await q("update members set city=$2 where id=$1", [id, C.cleanCity(b.city)]);
      if (num !== null) await q("update members set number=$2 where id=$1", [id, num]);
      if (ph) {
        await q("update members set photo=$2, photo_type=$3 where id=$1", [id, ph.photo, ph.photo_type]);
        await P.withdraw(id); // a photo you upload yourself settles the one they sent
      }
      await touchPass(id);
      await pushMember(id).catch(() => null);
      return U.json(res, 200, { ok: true });
    }

    // Photos members sent: look at one, approve it, or ask for another.
    if (action === "photo.get" || action === "photo.approve" || action === "photo.ask") {
      const id = parseInt(b.id, 10) || 0;
      const p = await P.current(id, b.token);
      if (!p) return U.json(res, 409, { error: "That photo has changed or is already dealt with. Tap Refresh to see the latest." });
      if (action === "photo.get") return U.json(res, 200, { photo: "data:" + p.image_type + ";base64," + p.image });
      if (action === "photo.ask") {
        await P.ask(id, b.token, b.note);
        return U.json(res, 200, { ok: true });
      }
      const ph = photoFrom(b.photo);
      if (!ph) return U.json(res, 400, { error: "That photo didn't save. Tap Refresh and try again." });
      await q("update members set photo=$2, photo_type=$3 where id=$1", [id, ph.photo, ph.photo_type]);
      await q("delete from member_photos where member_id = $1 and token = $2", [id, p.token]);
      await touchPass(id);
      await pushMember(id).catch(() => null);
      return U.json(res, 200, { ok: true });
    }

    // Import rows from the Inner Circle sign-up sheet (the dashboard reads the CSV
    // and sends up to 25 rows at a time). A member number that's free becomes a new
    // member. A number that's already this person (same WhatsApp, or same full name)
    // is updated. A number that belongs to someone else is skipped and reported.
    if (action === "member.import") {
      const rows = Array.isArray(b.rows) ? b.rows.slice(0, 25) : [];
      const out = { created: 0, updated: 0, skipped: [] };
      for (const r of rows) {
        const number = parseInt(r.number, 10);
        const full = String(r.full_name || "").trim().slice(0, 100);
        if (!Number.isInteger(number) || number < 1 || number > 999999 || !full) {
          out.skipped.push({ number: r.number || "?", name: full || "(no name)", why: "missing a member number or name" });
          continue;
        }
        const f = { full_name: full, whatsapp: cleanPhone(r.whatsapp), wants: String(r.wants || "").trim().slice(0, 160) || null, clocked_in: cleanDate(r.clocked_in) };
        const gender = C.cleanGender(r.gender);
        const ex = await one("select id, name, full_name, whatsapp from members where number = $1", [number]);
        if (!ex) {
          const made = await createMember(Object.assign({ name: cardName(full), number }, f));
          if (gender) await q("update members set gender = $2 where id = $1", [made.id, gender]);
          if (C.cleanCity(r.city)) await q("update members set city = $2 where id = $1", [made.id, C.cleanCity(r.city)]);
          await q("delete from removed_members where number = $1", [number]);
          out.created++;
        } else if ((ex.whatsapp && f.whatsapp && ex.whatsapp === f.whatsapp) || sameName(ex.full_name, full)) {
          await q("update members set full_name=$2, whatsapp=coalesce($3, whatsapp), wants=$4, clocked_in=coalesce($5::date, clocked_in), gender=coalesce($6, gender) where id=$1",
            [ex.id, full, f.whatsapp, f.wants, f.clocked_in, gender]);
          if (C.cleanCity(r.city)) await q("update members set city = coalesce(city, $2) where id = $1", [ex.id, C.cleanCity(r.city)]);
          await touchPass(ex.id);
          out.updated++;
        } else {
          out.skipped.push({ number, name: full, why: U.memberNo(number) + " already belongs to " + (ex.full_name || ex.name) });
        }
      }
      return U.json(res, 200, out);
    }

    // Delete a member for good: their stamps and the iPhones holding their card go
    // with them. Their number is remembered so the sheet sync doesn't add them back;
    // adding that number again by hand (or by importing the sheet) clears it.
    if (action === "member.delete") {
      const id = parseInt(b.id, 10);
      const m = await one("select id, number, full_name, name from members where id = $1", [id]);
      if (!m) return U.json(res, 404, { error: "That member was already deleted." });
      await T.keepMember(m); // can be restored for 30 days
      const card = await one("select code, google_at from members where id = $1", [id]);
      await q("delete from members where id = $1", [id]);
      await q("insert into removed_members (number, full_name) values ($1, $2) on conflict (number) do update set full_name = excluded.full_name, removed_at = now()",
        [m.number, m.full_name || m.name]);
      await G.expireGoogle(card).catch(() => null);
      return U.json(res, 200, { ok: true });
    }

    if (action === "member.stamps") {
      const rows = await q("select e.id as event_id, e.name, e.kind, s.stamped_at, s.times, s.last_at from stamps s join events e on e.id = s.event_id " +
        "where s.member_id = $1 order by s.stamped_at", [parseInt(b.id, 10)]);
      const history = await q("select stamp, times, kind, note, by_name, at from stamp_log where member_id = $1 order by at desc, id desc limit 200", [parseInt(b.id, 10)]);
      return U.json(res, 200, { stamps: rows, history });
    }
    if (action === "stamp.remove") {
      await removeStamp(parseInt(b.member_id, 10), parseInt(b.event_id, 10));
      return U.json(res, 200, { ok: true });
    }
    if (action === "trash.list") return U.json(res, 200, { items: await T.list() });
    if (action === "trash.restore" || action === "trash.forget") {
      const r = await (action === "trash.restore" ? T.restore : T.forget)(parseInt(b.id, 10));
      return U.json(res, r.error ? 400 : 200, r);
    }
    if (action === "stamp.takeback") {
      return U.json(res, 200, Object.assign({ ok: true }, await takeOneBack(parseInt(b.member_id, 10), parseInt(b.event_id, 10))));
    }
    if (action === "stamp.add") {
      const r = await addStamp(parseInt(b.member_id, 10), parseInt(b.event_id, 10), null);
      return U.json(res, 200, r);
    }
    // Give a stamp from the library by hand, with no event, to one or more members.
    // The dashboard sends at most 25 members a call.
    if (action === "stamp.give") {
      const design = await designFor(b.icon);
      if (!design) return U.json(res, 400, { error: "That stamp isn't in your library any more. Pick another one." });
      const ids = [...new Set([].concat(b.member_ids || []).map((x) => parseInt(x, 10)).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 25);
      if (!ids.length) return U.json(res, 400, { error: "Pick at least one member." });
      if ((design.key === "QUEST" || design.key === SERIES.QUEST.gold) && !await C.sidequestReady() &&
        (await one("select count(*)::int as n from members where id = any($1::int[]) and number <> 0", [ids])).n) {
        return U.json(res, 400, { error: "Sidequest isn't on the live site yet, so for now it can only go to your own card (CO-0000)." });
      }
      let added = 0, already = 0, missing = 0;
      const levels = [];
      for (const id of ids) {
        if (!await one("select 1 from members where id = $1", [id])) { missing++; continue; }
        const r = await giveByHand(id, design, String(b.note || "").trim().slice(0, 140) || null);
        if (r.added) added++; else already++;
        if (r.level) levels.push({ member_id: id, name: r.level.name, times: r.level.times });
      }
      return U.json(res, 200, { ok: true, name: design.name, added, already, missing, levels });
    }

    if (action === "event.create") {
      const name = String(b.name || "").trim().slice(0, 40);
      const starts = new Date(b.starts_at), ends = new Date(b.ends_at);
      if (!name || isNaN(starts) || isNaN(ends) || ends <= starts) return U.json(res, 400, { error: "Add a name, a start and an end after the start." });
      let icon = ART[b.icon] ? b.icon : null;
      const artId = uploadedId(b.icon);
      if (artId) {
        if (!await one("select 1 from stamp_art where id = $1", [artId])) return U.json(res, 400, { error: "That stamp was deleted. Pick another one." });
        icon = "ART:" + artId;
      }
      if (!icon) return U.json(res, 400, { error: "Pick a stamp for the event, or upload one." });
      const cap = parseInt(b.capacity, 10);
      const map = E.cleanMapUrl(b.map_url), flyer = b.flyer ? flyerFrom(b.flyer) : null;
      if (String(b.map_url || "").trim() && !map) return U.json(res, 400, { error: BAD_MAP });
      if (b.flyer && !flyer) return U.json(res, 400, { error: BAD_FLYER });
      const who = await whoFrom(b);
      if (who.error) return U.json(res, 400, who);
      const made = await one("insert into events (name, place, icon, starts_at, ends_at, capacity, visas_on, rsvp_open, audience, map_url, cities, picked_only, about) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id",
        [name, String(b.place || "").trim().slice(0, 80) || null, icon, starts.toISOString(), ends.toISOString(),
          cap > 0 ? cap : null, Boolean(b.visas_on), b.rsvp_open !== false, who.audience, map, who.cities, who.picked_only, aboutText(b.about)]);
      await savePeople(made.id, who.people);
      if (flyer) await saveFlyer(made.id, flyer);
      return U.json(res, 200, { ok: true, id: made.id });
    }
    // Head count, visas and RSVPs for one event, changed after it was made.
    if (action === "event.settings") {
      const id = parseInt(b.id, 10);
      const cap = b.capacity === "" || b.capacity == null ? null : parseInt(b.capacity, 10);
      if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 5000)) return U.json(res, 400, { error: "Capacity is a number of people, e.g. 40." });
      // Place, map link, times and flyer: only what the form sent is changed.
      const map = E.cleanMapUrl(b.map_url), flyer = b.flyer && b.flyer !== "remove" ? flyerFrom(b.flyer) : null;
      if (String(b.map_url || "").trim() && !map) return U.json(res, 400, { error: BAD_MAP });
      if (b.flyer && b.flyer !== "remove" && !flyer) return U.json(res, 400, { error: BAD_FLYER });
      const from = b.starts_at === undefined ? null : new Date(b.starts_at), to = b.ends_at === undefined ? null : new Date(b.ends_at);
      if ((from || to) && !(from && to && from.getTime() < to.getTime())) return U.json(res, 400, { error: "Check the date and times: the event needs to end after it starts." });
      const who = b.audience === undefined ? null : await whoFrom(b);
      if (who && who.error) return U.json(res, 400, who);
      const was = await one("select audience, cities, picked_only, array(select member_id from event_people where event_id = $1 order by 1) as people from events where id = $1 and parent_id is null", [id]);
      // A dashboard tab opened before this existed doesn't send the list: never let it open the event to everyone.
      if (who && was && C.isLimited(was) && b.people === undefined) return U.json(res, 409, { error: "The dashboard has been updated. Reload this page, then save again." });
      const row = b.audience === undefined
        ? await one("update events set capacity = $2, visas_on = $3, rsvp_open = $4 where id = $1 returning id", [id, cap, Boolean(b.visas_on), b.rsvp_open !== false])
        : await one("update events set capacity = $2, visas_on = $3, rsvp_open = $4, audience = $5, cities = $6, picked_only = $7 where id = $1 returning id", [id, cap, Boolean(b.visas_on), b.rsvp_open !== false, who.audience, who.cities, who.picked_only]);
      if (!row) return U.json(res, 404, { error: "That event doesn't exist any more." });
      if (who) await savePeople(id, who.people);
      const whoKey = (w) => JSON.stringify([w.audience, w.cities, w.picked_only, [].concat(w.people).map(Number).sort((x, y) => x - y)]);
      const whoChanged = Boolean(who && was && whoKey(who) !== whoKey(was));
      // Stations keep their event's place and hours (their own slots don't move).
      if (b.place !== undefined) await q("update events set place = $2 where id = $1 or parent_id = $1", [id, String(b.place || "").trim().slice(0, 80) || null]);
      if (b.about !== undefined) await q("update events set about = $2 where id = $1", [id, aboutText(b.about)]);
      if (b.map_url !== undefined) await q("update events set map_url = $2 where id = $1", [id, map]);
      if (from) await q("update events set starts_at = $2, ends_at = $3 where id = $1 or parent_id = $1", [id, from.toISOString(), to.toISOString()]);
      if (flyer) await saveFlyer(id, flyer);
      else if (b.flyer === "remove") await q("delete from event_flyers where event_id = $1", [id]);
      if (whoChanged) await refreshCards();
      return U.json(res, 200, { ok: true });
    }
    // Who's coming: members who tapped I'm in (or can't make it), and visa guests.
    if (action === "event.guests") {
      const id = parseInt(b.id, 10);
      const [rsvps, visas] = await Promise.all([
        q("select r.going, r.updated_at, m.id, m.number, m.name, m.full_name, m.clocked_in, m.whatsapp, m.gender, m.city, " +
          "exists(select 1 from stamps s where s.member_id = m.id and s.event_id = r.event_id) as came " +
          "from rsvps r join members m on m.id = r.member_id where r.event_id = $1 order by r.going desc, r.updated_at asc", [id]),
        q("select v.code, v.guest_name, v.status, v.used_at, v.decided_at, e.ends_at, m.number, m.name as sponsor_name " +
          "from visas v join members m on m.id = v.sponsor_id join events e on e.id = v.event_id where v.event_id = $1 and v.status <> 'rejected' order by v.created_at", [id])
      ]);
      // Someone who booked a station is coming too, even if they never tapped I'm in.
      const booked = await q("select distinct m.id, m.number, m.name, m.full_name, m.clocked_in, m.whatsapp, m.gender, m.city, " +
        "exists(select 1 from stamps s where s.member_id = m.id and s.event_id = $1) as came " +
        "from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id join members m on m.id = b.member_id " +
        "where c.parent_id = $1 and b.status = 'booked' order by m.number", [id]);
      for (const m of booked) {
        const r = rsvps.find((x) => x.id === m.id);
        if (r) r.going = true; else rsvps.push(Object.assign(m, { going: true }));
      }
      // Limited events: flag anyone who's coming but no longer on the list, and show who hasn't answered.
      const ev = await one("select id, audience, cities, picked_only from events where id = $1", [id]);
      const picked = new Set((await q("select member_id from event_people where event_id = $1", [id])).map((r) => r.member_id));
      const limited = Boolean(ev && (C.isLimited(ev) || picked.size));
      const silent = !ev ? [] : (await q("select id, number, name, full_name, clocked_in, whatsapp, gender, city from members order by number", []))
        .filter((m) => C.canJoin(m, ev, picked.has(m.id)) && !rsvps.some((r) => r.id === m.id));
      const out = (r) => Object.assign(r, { no: U.memberNo(r.number), tier: C.tierOf(r), picked: picked.has(r.id), off_list: limited && !C.canJoin(r, ev, picked.has(r.id)) });
      return U.json(res, 200, {
        limited, silent: silent.map(out),
        rsvps: rsvps.map(out),
        visas: visas.map((v) => Object.assign(v, { state: C.visaState(v), sponsor_no: U.memberNo(v.number) }))
      });
    }

    // A sidequest's chat: see it, pin a message, delete one, take someone out, close it.
    if (action === "event.chat") {
      const r = await Chat.hostDo(b);
      return U.json(res, r.error ? 400 : 200, r);
    }
    if (action === "visa.decide") {
      const r = await C.decideVisa(parseInt(b.id, 10), b.approve === true);
      return U.json(res, r.error ? 400 : 200, r);
    }
    if (action === "visa.mode") {
      await C.setSetting("visa_mode", b.mode === "auto" ? "auto" : "approve");
      return U.json(res, 200, { ok: true, mode: await C.visaMode() });
    }
    if (action === "invite.create") {
      const r = await C.createInvite(b.first_name, b.days);
      if (r.error) return U.json(res, 400, r);
      return U.json(res, 200, { ok: true, invite: Object.assign(r.invite, { state: "open", link: PUBLIC_SITE + "/join/" + r.invite.token }) });
    }
    if (action === "invite.revoke") {
      const row = await one("update invites set revoked = true where id = $1 and used_at is null returning id", [parseInt(b.id, 10)]);
      if (!row) return U.json(res, 400, { error: "That link was already used, so it can't be switched off." });
      return U.json(res, 200, { ok: true });
    }
    // The founder tapped "Send card on WhatsApp" for this member.
    // ---- Notify: messages the founder sends to members' lock screens ----
    if (action === "news.info") {
      const evs = (await C.upcomingEvents())
        .map((e) => ({ id: e.id, name: e.name, limited: C.isLimited(e) }));
      const keys = ["me", "all"].concat(...evs.map((e) => (e.limited ? ["invited:" + e.id] : []).concat("coming:" + e.id, "unanswered:" + e.id)));
      const groups = [];
      for (const k of keys) {
        const a = await N.audienceOf(k);
        if (a) groups.push({ key: k, label: a.label, members: a.members.length, inWallet: a.members.filter((m) => m.phones || m.push).length,
          people: a.members.map((m) => ({ c: C.citiesOf(m.city), w: m.phones > 0 || m.push, d: m.push })) });
      }
      return U.json(res, 200, { groups, auto: await N.autoSettings(), events: evs.map((e) => ({ id: e.id, name: e.name })),
        log: await q("select n.id, n.audience, n.text, n.members, n.in_wallet, n.phones, n.direct, n.sent_at, n.title, n.body, n.event_id, n.link_url, n.link_label, " +
          "(select x.key from news_pictures x where x.news_id = n.id) as picture, (select count(*)::int from news_people p where p.news_id = n.id and p.opened_at is not null) as opened " +
          "from news_log n where not n.hidden order by n.id desc limit 20", []) });
    }
    if (action === "news.send") {
      const r = await N.sendNews(b.audience, b.text, b.cities, b.members, b.story);
      return U.json(res, r.error ? 400 : 200, r);
    }
    // Changes the story's page, or takes it down. Neither notifies anyone.
    if (action === "news.save" || action === "news.hide") {
      const id = parseInt(b.id, 10) || 0;
      const r = action === "news.save" ? await News.save(id, b.story || {}) : await N.takeDown(id);
      return U.json(res, r.error ? 400 : 200, r);
    }
    // Fills in where members are based, from the sign-up sheet. Never replaces a city already there.
    if (action === "member.cities") {
      let filled = 0;
      for (const r of (Array.isArray(b.rows) ? b.rows : []).slice(0, 500)) {
        const city = C.cleanCity(r.city), n = parseInt(r.number, 10);
        if (city && n > 0 && await one("update members set city = $2 where number = $1 and city is null returning id", [n, city])) filled++;
      }
      return U.json(res, 200, { ok: true, filled });
    }
    if (action === "news.auto") {
      if (b.key !== "stamps" && b.key !== "facts") return U.json(res, 400, { error: "Unknown setting." });
      await C.setSetting("notify_" + b.key, b.on ? "on" : "off");
      return U.json(res, 200, { ok: true });
    }
    // After a design change: every card already in a Wallet fetches the new look.
    // No field changes, so phones update without a notification.
    if (action === "cards.refresh") {
      const rows = await q("select member_id from devices union select id from members where google_at is not null", []);
      let sent = 0;
      for (const r of rows) {
        await touchPass(r.member_id);
        sent += (await pushMember(r.member_id).catch(() => ({ sent: 0 }))).sent || 0;
      }
      return U.json(res, 200, { ok: true, members: rows.length, phones: sent });
    }
    // Google Wallet: "test" shows the button on the founder's own card only.
    if (action === "google.mode") {
      if (b.mode === "on" && !G.googleConfig().ready) return U.json(res, 400, { error: "Google Wallet isn't connected yet." });
      await C.setSetting("google_wallet", b.mode === "on" ? "on" : "test");
      return U.json(res, 200, { ok: true });
    }
    if (action === "google.check") return U.json(res, 200, { ok: true, saved: await G.checkSaved().catch(() => []) });
    if (action === "member.sent") {
      const row = await one("update members set card_sent_at = now() where id = $1 returning card_sent_at", [parseInt(b.id, 10)]);
      if (!row) return U.json(res, 404, { error: "That member doesn't exist any more." });
      return U.json(res, 200, { ok: true, card_sent_at: row.card_sent_at });
    }
    if (action === "event.stamp") {
      const id = parseInt(b.id, 10);
      if (!await one("select 1 from events where id = $1", [id])) return U.json(res, 404, { error: "That event doesn't exist any more." });
      let icon = ART[b.icon] ? b.icon : null;
      const artId = uploadedId(b.icon);
      if (artId) {
        if (!await one("select 1 from stamp_art where id = $1", [artId])) return U.json(res, 400, { error: "That stamp was deleted. Pick another one." });
        icon = "ART:" + artId;
      }
      if (!icon) return U.json(res, 400, { error: "Pick a stamp." });
      await q("update events set icon = $2 where id = $1", [id, icon]);
      // Everyone who already has this stamp gets the new picture on their Wallet card.
      const holders = await q("select distinct member_id from stamps where event_id = $1", [id]);
      for (const h of holders) { await touchPass(h.member_id); await pushMember(h.member_id).catch(() => null); }
      return U.json(res, 200, { ok: true, updated: holders.length });
    }
    if (action === "event.delete") {
      const n = await one("select count(*)::int as n from stamps where event_id = $1 or event_id in (select id from events where parent_id = $1)", [parseInt(b.id, 10)]);
      if (n.n > 0) return U.json(res, 400, { error: "This event (or one of its stations) already has stamps. Remove them first." });
      await q("delete from events where id = $1", [parseInt(b.id, 10)]);
      return U.json(res, 200, { ok: true });
    }

    if (action === "art.create") {
      const name = String(b.name || "").trim().slice(0, 40);
      if (!name) return U.json(res, 400, { error: "Give the stamp a name." });
      const a = artFrom(b.image);
      if (!a) return U.json(res, 400, { error: "That picture didn't work. Try a PNG or JPEG under 10 MB." });
      const row = await one("insert into stamp_art (name, image, image_type) values ($1,$2,$3) returning id", [name, a.image, a.image_type]);
      return U.json(res, 200, { ok: true, id: row.id, key: "ART:" + row.id });
    }
    if (action === "art.rename") {
      const name = String(b.name || "").trim().slice(0, 40);
      if (!name) return U.json(res, 400, { error: "Give the stamp a name." });
      const id = parseInt(b.id, 10);
      await q("update stamp_art set name = $2 where id = $1", [id, name]);
      // Stamps given by hand carry the design's name, so they follow the new one.
      const hand = await one("update events set name = $2 where kind = 'hand' and icon = $1 returning id", ["ART:" + id, name]);
      if (hand) {
        const owners = await q("select member_id from stamps where event_id = $1", [hand.id]);
        for (const o of owners) await touchPass(o.member_id);
      }
      return U.json(res, 200, { ok: true });
    }
    // Whether a design can be collected more than once, and the stamp that every so many bring.
    if (action === "art.repeat") {
      const id = parseInt(b.id, 10);
      if (!await one("select 1 from stamp_art where id = $1", [id])) return U.json(res, 404, { error: "That stamp isn't in your library any more." });
      const repeats = Boolean(b.repeats), to = repeats && b.level_to ? parseInt(b.level_to, 10) : null;
      const at = to ? parseInt(b.level_at, 10) : null;
      if (!repeats && await one("select 1 from stamps s join events e on e.id = s.event_id where e.kind = 'hand' and e.icon = $1 and s.times > 1 limit 1", ["ART:" + id])) {
        return U.json(res, 400, { error: "Some members already have more than one of this stamp, so it has to stay on." });
      }
      if (to) {
        if (!Number.isInteger(at) || at < 2 || at > 100) return U.json(res, 400, { error: "Pick a number from 2 to 100." });
        const t = to !== id && await one("select level_to from stamp_art where id = $1", [to]);
        if (!t) return U.json(res, 400, { error: "Pick a different stamp from your library as the rare one." });
        if (t.level_to || await one("select 1 from stamp_art where level_to = $1", [id])) return U.json(res, 400, { error: "A rare stamp can't lead to another rare stamp." });
        await q("update stamp_art set repeats = true where id = $1", [to]); // 20 Helping Hands = 2 golds
      }
      await q("update stamp_art set repeats = $2, level_at = $3, level_to = $4 where id = $1", [id, repeats, at, to]);
      return U.json(res, 200, { ok: true });
    }
    if (action === "art.delete") {
      const id = parseInt(b.id, 10);
      const n = await one("select count(*)::int as n from events where icon = $1 and kind <> 'hand'", ["ART:" + id]);
      if (n.n > 0) return U.json(res, 400, { error: "An event uses this stamp, so it can't be deleted." });
      const given = await one("select count(*)::int as n from stamps s join events e on e.id = s.event_id where e.kind = 'hand' and e.icon = $1", ["ART:" + id]);
      if (given.n > 0) return U.json(res, 400, { error: "Members have this stamp (given by hand), so it can't be deleted. Remove it from them first." });
      await q("delete from events where kind = 'hand' and icon = $1", ["ART:" + id]);
      await q("update stamp_art set level_at = null, level_to = null where level_to = $1", [id]);
      await q("delete from stamp_art where id = $1", [id]);
      return U.json(res, 200, { ok: true });
    }

    // ---- stations and slots ----
    if (action === "event.booking") {
      const id = parseInt(b.id, 10);
      const from = b.book_from ? new Date(b.book_from) : null;
      if (b.book_from && isNaN(from)) return U.json(res, 400, { error: "Pick when Inner Circle can start booking." });
      const row = await one("update events set book_from = $2 where id = $1 and parent_id is null returning id", [id, from ? from.toISOString() : null]);
      if (!row) return U.json(res, 404, { error: "That event doesn't exist any more." });
      return U.json(res, 200, { ok: true });
    }
    if (action === "station.save") {
      const name = String(b.name || "").trim().slice(0, 40);
      if (!name) return U.json(res, 400, { error: "Give the station a name, e.g. Pottery." });
      const host = String(b.host_name || "").trim().slice(0, 60) || null;
      const price = String(b.price || "").trim().slice(0, 40) || null;
      let icon = ART[b.icon] ? b.icon : null;
      const artId = uploadedId(b.icon);
      if (artId && await one("select 1 from stamp_art where id = $1", [artId])) icon = "ART:" + artId;
      const aud = C.cleanAudience(b.audience);
      if (b.id) {
        const row = await one("update events set name = $2, host_name = $3, price = $4, icon = coalesce($5, icon), audience = $6 where id = $1 and parent_id is not null returning id",
          [parseInt(b.id, 10), name, host, price, icon, aud]);
        if (!row) return U.json(res, 404, { error: "That station doesn't exist any more." });
        return U.json(res, 200, { ok: true });
      }
      const parent = await one("select * from events where id = $1 and parent_id is null", [parseInt(b.event_id, 10)]);
      if (!parent) return U.json(res, 404, { error: "That event doesn't exist any more." });
      const row = await one("insert into events (name, place, icon, starts_at, ends_at, parent_id, host_name, price, rsvp_open, visas_on, audience) " +
        "values ($1,$2,$3,$4,$5,$6,$7,$8,false,false,$9) returning id",
        [name, parent.place, icon || parent.icon, parent.starts_at, parent.ends_at, parent.id, host, price, aud]);
      return U.json(res, 200, { ok: true, id: row.id });
    }
    if (action === "station.delete") {
      const id = parseInt(b.id, 10);
      const st = await one("select (select count(*)::int from stamps where event_id = $1) as stamps, " +
        "(select count(*)::int from bookings bk join slots s on s.id = bk.slot_id where s.station_id = $1 and bk.status <> 'cancelled') as live", [id]);
      if (st.stamps) return U.json(res, 400, { error: "This station already gave stamps, so it can't be removed." });
      if (st.live) return U.json(res, 400, { error: st.live + " people are booked or waiting here. Ask them to cancel first, or keep the station." });
      await q("delete from events where id = $1 and parent_id is not null", [id]);
      return U.json(res, 200, { ok: true });
    }
    if (action === "slot.add") {
      const stationId = parseInt(b.station_id, 10);
      const starts = new Date(b.starts_at);
      const minutes = parseInt(b.minutes, 10), cap = parseInt(b.capacity, 10);
      if (isNaN(starts)) return U.json(res, 400, { error: "Pick a start time." });
      if (!(minutes >= 5 && minutes <= 600)) return U.json(res, 400, { error: "How long is each slot? Between 5 and 600 minutes." });
      if (!(cap >= 1 && cap <= 500)) return U.json(res, 400, { error: "Seats is a number of people, e.g. 8." });
      if (!await one("select 1 from events where id = $1 and parent_id is not null", [stationId])) return U.json(res, 404, { error: "That station doesn't exist any more." });
      const ends = new Date(starts.getTime() + minutes * 60000);
      if (await one("select 1 from slots where station_id = $1 and starts_at < $3 and ends_at > $2", [stationId, starts.toISOString(), ends.toISOString()])) {
        return U.json(res, 400, { error: "That overlaps another slot at this station." });
      }
      await q("insert into slots (station_id, starts_at, ends_at, capacity) values ($1,$2,$3,$4)", [stationId, starts.toISOString(), ends.toISOString(), cap]);
      await B.syncStationTimes(stationId);
      return U.json(res, 200, { ok: true });
    }
    if (action === "slot.update") {
      const cap = parseInt(b.capacity, 10);
      if (!(cap >= 1 && cap <= 500)) return U.json(res, 400, { error: "Seats is a number of people, e.g. 8." });
      const r = await B.setCapacity(parseInt(b.id, 10), cap);
      return U.json(res, r.error ? 400 : 200, r);
    }
    if (action === "slot.delete") {
      const id = parseInt(b.id, 10);
      const live = await one("select count(*)::int as n from bookings where slot_id = $1 and status <> 'cancelled'", [id]);
      if (live.n) return U.json(res, 400, { error: live.n + " people are booked or waiting for this time. Ask them to cancel first." });
      const row = await one("delete from slots where id = $1 returning station_id", [id]);
      if (row) await B.syncStationTimes(row.station_id);
      return U.json(res, 200, { ok: true });
    }
    if (action === "event.stations") {
      return U.json(res, 200, { stations: await B.stationsOf(parseInt(b.id, 10)) });
    }
    if (action === "event.live") {
      const v = await B.liveView(parseInt(b.id, 10));
      if (!v) return U.json(res, 404, { error: "That event doesn't exist any more." });
      v.people = v.people.map((p) => Object.assign(p, { no: U.memberNo(p.number), tier: C.tierOf(p) }));
      return U.json(res, 200, v);
    }
    if (action === "booking.paid") {
      const r = await B.markPaid(parseInt(b.id, 10), b.method, null);
      return U.json(res, r.error ? 400 : 200, r);
    }
    if (action === "summary.preview") {
      const s = await B.buildSummary();
      return U.json(res, 200, { count: s.ids.length, subject: s.subject, text: s.text, to: B.SUMMARY_TO, emailReady: Boolean(process.env.RESEND_API_KEY) });
    }
    if (action === "summary.send") {
      const r = await B.sendSummary();
      return U.json(res, r.error ? 400 : 200, r);
    }

    if (action === "host.create") {
      const name = String(b.name || "").trim().slice(0, 40);
      const pin = String(b.pin || "").trim();
      if (!name || !/^\d{6}$/.test(pin)) return U.json(res, 400, { error: "Add a name and a 6-digit PIN." });
      await q("insert into hosts (name, pin_hash) values ($1,$2)", [name, U.hashPin(pin)]);
      return U.json(res, 200, { ok: true });
    }
    if (action === "host.toggle") {
      await q("update hosts set active = not active where id = $1", [parseInt(b.id, 10)]);
      return U.json(res, 200, { ok: true });
    }

    return U.json(res, 400, { error: "Unknown action" });
  } catch (e) {
    console.error("admin", e);
    return U.json(res, 500, { error: String(e.message || e) });
  }
};
