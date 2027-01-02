// The News section: every notification the founder sends has its own page, with the
// whole story, a picture and a button. /pass/SECRET?news=all is the list, ?news=12 one
// story and ?news=latest the newest one. Members see what was sent to them, plus
// anything that went to everyone (so someone who joins later still finds it).
"use strict";
const { q, one } = require("./db");
const C = require("./club");
const E = require("./eventinfo");
const U = require("./util");

const FRESH_DAYS = 14; // after that an unread story stops asking for attention
const MAX_TITLE = 80, MAX_BODY = 4000, MAX_LABEL = 30, MAX_PICTURE = 2800 * 1024;
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short" });
const day = (d) => DAY.format(new Date(d)).toUpperCase();

const COLUMNS = "select n.*, p.opened_at, (p.member_id is not null and p.opened_at is null and n.sent_at > now() - interval '" + FRESH_DAYS + " days') as fresh, " +
  "(select x.key from news_pictures x where x.news_id = n.id) as picture " +
  "from news_log n left join news_people p on p.news_id = n.id and p.member_id = $1 where not n.hidden and (p.member_id is not null or n.everyone)";
const list = (m) => q(COLUMNS + " order by n.id desc limit 50", [m.id]);
const get = (m, id) => one(COLUMNS + " and n.id = $2", [m.id, parseInt(id, 10) || 0]);
const latest = (m) => one(COLUMNS + " order by n.id desc limit 1", [m.id]);
async function unread(m) {
  return (await one("select count(*)::int as n from news_log n join news_people p on p.news_id = n.id where p.member_id = $1 and p.opened_at is null and not n.hidden and n.sent_at > now() - interval '" + FRESH_DAYS + " days'", [m.id])).n;
}
async function opened(m, id) {
  await q("insert into news_people (news_id, member_id, opened_at) values ($1,$2,now()) on conflict (news_id, member_id) do update set opened_at = coalesce(news_people.opened_at, now())", [id, m.id]);
}

// ---- what the founder writes ----
// { title, body, event_id, link_url, link_label, picture }: all optional.
async function cleanStory(b) {
  const s = b || {}, text = (v) => String(v || "").replace(/\r\n?/g, "\n").trim();
  const out = { title: text(s.title).replace(/\s+/g, " ") || null, body: text(s.body).replace(/\n{3,}/g, "\n\n") || null,
    event_id: null, link_url: null, link_label: null, picture: null };
  if (out.title && out.title.length > MAX_TITLE) return { error: "Keep the headline to " + MAX_TITLE + " characters." };
  if (out.body && out.body.length > MAX_BODY) return { error: "Keep the story to " + MAX_BODY + " characters." };
  if (s.event_id) {
    const e = await one("select id from events where id = $1 and parent_id is null and kind <> 'hand'", [parseInt(s.event_id, 10) || 0]);
    if (!e) return { error: "That event isn't there any more. Pick another button." };
    out.event_id = e.id;
  } else if (text(s.link_url)) {
    out.link_url = E.cleanMapUrl(s.link_url);
    if (!out.link_url) return { error: "That link didn't work. It has to start with https://" };
    out.link_label = text(s.link_label).replace(/\s+/g, " ").slice(0, MAX_LABEL) || "Open the link";
  }
  if (s.picture && s.picture !== "remove") {
    const m = String(s.picture).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m || m[2].length > MAX_PICTURE) return { error: "That picture didn't work. Try a JPEG or PNG." };
    out.picture = { type: m[1], image: m[2] };
  }
  return out;
}
async function savePicture(id, p) {
  await q("insert into news_pictures (news_id, key, image, image_type) values ($1,$2,$3,$4) on conflict (news_id) do update set key = excluded.key, image = excluded.image, image_type = excluded.image_type",
    [id, U.randomId(20), p.image, p.type]);
}
// Changes the page only. Nobody is notified.
async function save(id, b) {
  const s = await cleanStory(b);
  if (s.error) return s;
  const row = await one("update news_log set title = $2, body = $3, event_id = $4, link_url = $5, link_label = $6 where id = $1 and not hidden returning id", [id, s.title, s.body, s.event_id, s.link_url, s.link_label]);
  if (!row) return { error: "That news was taken down." };
  if (s.picture) await savePicture(id, s.picture);
  else if (b.picture === "remove") await q("delete from news_pictures where news_id = $1", [id]);
  return { ok: true };
}

// ---- what members see ----
const base = (m) => "/pass/" + U.esc(m.secret);
const pill = '<span class="ev-st new">NEW</span>';
const teaser = (n) => {
  const t = n.title ? n.text : n.body || "";
  return t.length > 130 ? t.slice(0, 130).replace(/\s+\S*$/, "") + "…" : t;
};
function card(m, n) {
  return '<a class="news-card' + (n.fresh ? " fresh" : "") + '" href="' + base(m) + "?news=" + n.id + '">' +
    (n.picture ? '<img src="/api/photo?news=' + n.id + "&amp;v=" + n.picture + '" alt="" loading="lazy">' : "") +
    '<span class="news-in"><span class="ev-sub"><span class="label">' + U.esc(day(n.sent_at)) + "</span>" + (n.fresh ? pill : "") + "</span>" +
    "<b>" + U.esc(n.title || n.text) + "</b>" + (teaser(n) ? "<span>" + U.esc(teaser(n)) + "</span>" : "") + '<span class="news-go">Read more</span></span></a>';
}
// The newest story, on What's next and the card pages.
function box(m, n) {
  if (!n || (!n.fresh && Date.now() - new Date(n.sent_at).getTime() > FRESH_DAYS * 864e5)) return "";
  return '<div class="section"><div class="row-between"><p class="label strong">LATEST NEWS</p><a class="news-all" href="' + base(m) + '?news=all">All news</a></div>' + card(m, n) + "</div>";
}
// Blank lines make paragraphs, and https links can be tapped.
function paragraphs(text) {
  return String(text).split(/\n\s*\n/).map((p) => "<p>" + p.split(/(https:\/\/[^\s<>"']*[^\s<>"'.,;:!?)])/).map((x, i) => (i % 2
    ? '<a href="' + U.esc(x) + '" target="_blank" rel="noopener">' + U.esc(x) + "</a>" : U.esc(x))).join("") + "</p>").join("");
}
// The event's button: only while it's on, and only for members who can join it.
async function eventPart(m, n) {
  const e = n.event_id && (await C.upcomingEvents()).find((x) => x.id === n.event_id);
  if (!e || !(e.rsvp_open || e.visas_on || e.stations) || !C.canJoin(m, e, await C.isPicked(m.id, e.id))) return { html: "", flyer: "" };
  const ask = e.rsvp_open && new Date(e.starts_at) > new Date() && !await E.isComing(m.id, e.id) &&
    !await one("select 1 as y from rsvps where member_id = $1 and event_id = $2", [m.id, e.id]);
  return { flyer: E.flyerImg(e), html: '<a class="btn primary" href="' + base(m) + "?next=1&amp;ev=" + e.id + "#ev" + e.id + '">' +
    (ask ? "Say if you’re in" : "See the event") + '</a><p class="note">' + U.esc(e.name) + " · " + U.esc(DAY.format(new Date(e.starts_at))) + "</p>" };
}
async function story(m, n) {
  const ev = await eventPart(m, n), others = (await list(m)).filter((x) => x.id !== n.id).slice(0, 2);
  return '<a class="back" href="' + base(m) + '?news=all"><span aria-hidden="true">‹</span> All news</a>' +
    '<article class="story"><p class="label">' + U.esc(day(n.sent_at)) + "</p><h1>" + U.esc(n.title || n.text) + "</h1>" +
    (n.title ? '<p class="lead">' + U.esc(n.text) + "</p>" : "") +
    (n.picture ? '<img class="flyer" src="/api/photo?news=' + n.id + "&amp;v=" + n.picture + '" alt="">' : ev.flyer) +
    (n.body ? paragraphs(n.body) : "") + ev.html +
    (n.link_url ? '<a class="btn primary" href="' + U.esc(n.link_url) + '" target="_blank" rel="noopener">' + U.esc(n.link_label) + "</a>" : "") + "</article>" +
    (others.length ? '<div class="section"><p class="label strong">MORE NEWS</p>' + others.map((x) => card(m, x)).join("") + "</div>" : "");
}
async function listing(m) {
  const all = await list(m);
  return '<h1 style="font-size:34px">NEWS.</h1>' + (all.length ? '<div class="section">' + all.map((n) => card(m, n)).join("") + "</div>"
    : "<p>Nothing yet. When we send you a notification, the whole story is here.</p>");
}

module.exports = { list, get, latest, unread, opened, cleanStory, savePicture, save, box, story, listing, FRESH_DAYS };
