// Notifications the founder sends by hand. Apple shows a lock-screen
// notification only when a line on the card changes, so each message is written
// to the card's LATEST NEWS line. Everything else about events updates quietly.
"use strict";
const { q, one } = require("./db");
const C = require("./club");
const { touchPass } = require("./passport");
const { pushMember } = require("./apns");
const { memberNo } = require("./util");
const News = require("./news");
const Push = require("./push");
const MAX_PICKED = 20;

// Stamps and weird facts notify by themselves unless switched off here.
async function autoSettings() {
  const [s, f] = await Promise.all([C.setting("notify_stamps", "on"), C.setting("notify_facts", "on")]);
  return { stamps: s !== "off", facts: f !== "off" };
}

// audience: "all" | "me" | "members" (the ones picked by id) | "coming:ID" | "unanswered:ID" (can join, hasn't said yes or no) | "invited:ID" (everyone who can see it)
async function audienceOf(audience, ids) {
  const members = await q("select m.id, m.number, m.name, m.gender, m.city, m.news, m.google_at, (select count(*)::int from devices d where d.member_id = m.id) + (case when m.google_saved then 1 else 0 end) as phones, exists(select 1 from push_subs s where s.member_id = m.id) as push from members m order by m.number", []);
  if (audience === "all") return { label: "Everyone", members };
  if (audience === "me") return { label: "Just me (test)", members: members.filter((m) => m.number === 0) };
  if (audience === "members") {
    const want = new Set((Array.isArray(ids) ? ids : []).map((x) => parseInt(x, 10)));
    const some = members.filter((m) => want.has(m.id));
    return { label: some.map((m) => memberNo(m.number) + " " + m.name).join(", "), members: some, missing: want.size - some.length };
  }
  const p = String(audience || "").match(/^(coming|unanswered|invited):(\d+)$/);
  const ev = p && await one("select id, name, audience, cities, picked_only from events e where id = $1 and parent_id is null and kind <> 'hand'", [parseInt(p[2], 10)]);
  if (!ev) return null;
  const picked = new Set((await q("select member_id from event_people where event_id = $1", [ev.id])).map((r) => r.member_id));
  const invited = members.filter((m) => C.canJoin(m, ev, picked.has(m.id)));
  if (p[1] === "invited") return { label: "Everyone who can see " + ev.name, members: invited };
  const coming = new Set((await q("select x.member_id from events e, lateral " + C.COMING + " x where e.id = $1", [ev.id])).map((r) => r.member_id));
  if (p[1] === "coming") return { label: "Coming to " + ev.name, members: members.filter((m) => coming.has(m.id)) };
  const no = new Set((await q("select member_id from rsvps where event_id = $1 and not going", [ev.id])).map((r) => r.member_id));
  return { label: "Haven't answered " + ev.name, members: invited.filter((m) => !coming.has(m.id) && !no.has(m.id)) };
}

// cities: [] means everywhere; otherwise only members based in one of them.
function inCities(members, cities) {
  const want = Array.isArray(cities) ? cities.map(String).filter(Boolean) : [];
  return want.length ? members.filter((m) => C.citiesOf(m.city).some((c) => want.includes(c))) : members;
}

// Each message gets its own page in News (story: what's on it, see news.js). Members with
// our own notifications on get one that opens that page. Everyone else gets the Wallet
// one, which can only open the card.
async function sendNews(audience, text, cities, ids, story) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  if (!t) return { error: "Write the message first." };
  if (t.length > 160) return { error: "Keep it to 160 characters so it fits on the lock screen." };
  const a = await audienceOf(audience, ids);
  if (!a) return { error: "Pick who gets it." };
  if (audience === "members") {
    if (!a.members.length && !a.missing) return { error: "Pick at least one member." };
    if (a.missing) return { error: "Someone you picked isn't in the dashboard any more. Reload and pick again. Nothing was sent." };
    if (a.members.length > MAX_PICKED) return { error: "Pick up to " + MAX_PICKED + " members. For more, choose a group." };
  } else if (audience !== "me" && Array.isArray(cities) && cities.length) {
    a.members = inCities(a.members, cities);
    a.label += " · " + cities.map(String).join(", ").slice(0, 200);
  }
  if (!a.members.length) return { error: audience === "me" ? "Your own card (CO-0000) isn't in the dashboard." : "Nobody is in that group yet." };
  // Phones stay silent when the line doesn't change.
  if (a.members.every((m) => m.news === t)) return { error: "They already have exactly this message. Change a word, or their phones won't show it again." };
  const s = await News.cleanStory(story);
  if (s.error) return s;
  const reach = a.members.filter((m) => m.phones).length, all = a.members.map((m) => m.id);
  const everyone = audience === "all" && !(Array.isArray(cities) && cities.length);
  const { id } = await one("insert into news_log (audience, text, members, in_wallet, phones, title, body, event_id, link_url, link_label, everyone) values ($1,$2,$3,$4,0,$5,$6,$7,$8,$9,$10) returning id",
    [a.label, t, a.members.length, reach, s.title, s.body, s.event_id, s.link_url, s.link_label, everyone]);
  await q("insert into news_people (news_id, member_id) select $1, unnest($2::int[]) on conflict do nothing", [id, all]);
  if (s.picture) await News.savePicture(id, s.picture);
  const direct = new Set(await Push.pushTo(all, (x) => ({ title: s.title || "Clocked Out", body: t, url: "/pass/" + x.secret + "?news=" + id, tag: "news-" + id }))
    .catch((e) => { console.error("news push", e.message); return []; }));
  let phones = direct.size;
  for (let i = 0; i < a.members.length; i += 10) {
    await Promise.all(a.members.slice(i, i + 10).map(async (m) => {
      await q("update members set news = $2, news_at = now(), news_quiet = $3 where id = $1", [m.id, t, direct.has(m.id)]);
      await touchPass(m.id);
      if (!m.phones && !m.google_at) return;
      const sent = (await pushMember(m.id).catch(() => ({ sent: 0 }))).sent || 0;
      if (!direct.has(m.id)) phones += sent;
    }));
  }
  await q("update news_log set phones = $2, direct = $3 where id = $1", [id, phones, direct.size]);
  return { ok: true, id, members: a.members.length, inWallet: reach, direct: direct.size, phones };
}

// Takes a story out of News, and off the cards that still show it. Nobody is notified.
async function takeDown(id) {
  const n = await one("update news_log set hidden = true where id = $1 and not hidden returning text", [id]);
  if (!n) return { error: "That news was already taken down." };
  const rows = await q("update members set news = null, news_at = null, news_quiet = true where news = $2 and id in (select member_id from news_people where news_id = $1) returning id", [id, n.text]);
  for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map(async (m) => { await touchPass(m.id); await pushMember(m.id).catch(() => null); }));
  return { ok: true };
}

module.exports = { autoSettings, audienceOf, sendNews, takeDown };
