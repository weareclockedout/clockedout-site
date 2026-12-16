// Your dashboard's API (/admin). Signed in with ADMIN_PASSWORD.
"use strict";
const { q, one } = require("./_lib/db");
const U = require("./_lib/util");
const { createMember, touchPass } = require("./_lib/passport");
const { removeStamp, addStamp } = require("./_lib/stamping");
const { pushMember } = require("./_lib/apns");
const { appleConfig } = require("./_lib/pass");
const { LABELS, ART, uploadedId } = require("./_lib/icons");

const MAX_PHOTO = 400 * 1024; // base64 chars; the dashboard shrinks photos first

function photoFrom(dataUrl) {
  const m = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[2].length > MAX_PHOTO) return null;
  return { photo: m[2], photo_type: m[1] };
}

const MAX_ART = 700 * 1024; // base64 chars; the dashboard trims and shrinks stamps to 400 px first

function artFrom(dataUrl) {
  const m = String(dataUrl || "").match(/^data:(image\/(?:png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[2].length > MAX_ART) return null;
  return { image: m[2], image_type: m[1] };
}

// Built-in stamps for the picker (Lab Rat).
function builtIns() {
  return Object.keys(ART).map((k) => ({ key: k, label: LABELS[k], src: "/assets/passport/stamps/" + ART[k] }));
}

function memberFields(b) {
  const f = {
    name: String(b.name || "").trim().slice(0, 30),
    full_name: String(b.full_name || "").trim().slice(0, 100) || null,
    favourite: String(b.favourite || "").trim().slice(0, 80) || null,
    instagram: U.cleanHandle(b.instagram),
    snapchat: U.cleanHandle(b.snapchat),
    tiktok: U.cleanHandle(b.tiktok)
  };
  return f;
}

module.exports = async (req, res) => {
  try {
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
    if (U.session(req, "co_admin") !== "admin") return U.json(res, 401, { error: "signin" });

    if (action === "overview") {
      const [members, events, hosts, art] = await Promise.all([
        q("select m.id, m.number, m.code, m.secret, m.name, m.full_name, m.instagram, m.snapchat, m.tiktok, m.favourite, " +
          "(m.photo is not null) as has_photo, m.clocked_in, (select count(*)::int from stamps s where s.member_id = m.id) as stamps, " +
          "(select count(*)::int from devices d where d.member_id = m.id) as phones from members m order by m.number", []),
        q("select e.*, (select count(*)::int from stamps s where s.event_id = e.id) as stamped from events e order by e.starts_at desc", []),
        q("select id, name, active, created_at from hosts order by name", []),
        q("select a.id, a.name, a.created_at, (select count(*)::int from events e where e.icon = 'ART:' || a.id) as used " +
          "from stamp_art a order by a.created_at desc, a.id desc", [])
      ]);
      const cfg = appleConfig();
      return U.json(res, 200, {
        members: members.map((m) => Object.assign(m, { ref: U.memberRef(m), no: U.memberNo(m.number) })),
        events, hosts, icons: LABELS, builtIns: builtIns(),
        art: art.map((a) => Object.assign(a, { key: "ART:" + a.id, src: "/api/photo?art=" + a.id })),
        origin: U.origin(req),
        apple: { ready: cfg.ready, passTypeId: cfg.passTypeId || null, teamId: cfg.teamId || null }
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
        if (b.number && await one("select 1 from members where number = $1", [parseInt(b.number, 10)])) {
          return U.json(res, 400, { error: "That member number is taken." });
        }
        const m = await createMember(Object.assign(f, ph || {}, { number: b.number || null }));
        return U.json(res, 200, { ok: true, id: m.id });
      }
      const id = parseInt(b.id, 10);
      if (num !== null && await one("select 1 from members where number = $1 and id <> $2", [num, id])) {
        return U.json(res, 400, { error: "That member number is taken." });
      }
      await q("update members set name=$2, full_name=$3, favourite=$4, instagram=$5, snapchat=$6, tiktok=$7 where id=$1",
        [id, f.name, f.full_name, f.favourite, f.instagram, f.snapchat, f.tiktok]);
      if (num !== null) await q("update members set number=$2 where id=$1", [id, num]);
      if (ph) await q("update members set photo=$2, photo_type=$3 where id=$1", [id, ph.photo, ph.photo_type]);
      await touchPass(id);
      await pushMember(id).catch(() => null);
      return U.json(res, 200, { ok: true });
    }

    if (action === "member.stamps") {
      const rows = await q("select e.id as event_id, e.name, s.stamped_at from stamps s join events e on e.id = s.event_id " +
        "where s.member_id = $1 order by s.stamped_at", [parseInt(b.id, 10)]);
      return U.json(res, 200, { stamps: rows });
    }
    if (action === "stamp.remove") {
      await removeStamp(parseInt(b.member_id, 10), parseInt(b.event_id, 10));
      return U.json(res, 200, { ok: true });
    }
    if (action === "stamp.add") {
      const r = await addStamp(parseInt(b.member_id, 10), parseInt(b.event_id, 10), null);
      return U.json(res, 200, r);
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
      await q("insert into events (name, place, icon, starts_at, ends_at) values ($1,$2,$3,$4,$5)",
        [name, String(b.place || "").trim().slice(0, 80) || null, icon, starts.toISOString(), ends.toISOString()]);
      return U.json(res, 200, { ok: true });
    }
    if (action === "event.delete") {
      const n = await one("select count(*)::int as n from stamps where event_id = $1", [parseInt(b.id, 10)]);
      if (n.n > 0) return U.json(res, 400, { error: "This event already has stamps. Remove them first." });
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
      await q("update stamp_art set name = $2 where id = $1", [parseInt(b.id, 10), name]);
      return U.json(res, 200, { ok: true });
    }
    if (action === "art.delete") {
      const id = parseInt(b.id, 10);
      const n = await one("select count(*)::int as n from events where icon = $1", ["ART:" + id]);
      if (n.n > 0) return U.json(res, 400, { error: "An event uses this stamp, so it can't be deleted." });
      await q("delete from stamp_art where id = $1", [id]);
      return U.json(res, 200, { ok: true });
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
