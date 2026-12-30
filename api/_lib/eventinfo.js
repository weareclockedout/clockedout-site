// What someone gets once they're coming to an event: where it is (with a map
// link) and a calendar entry that reminds them the day before and 2 hours before. Until then the
// location stays hidden. Also the event's flyer. Used by the card page and visas.
"use strict";
const { one } = require("./db");
const { esc } = require("./util");

// "TBA" typed as the place means it isn't decided yet.
function placeOf(e) {
  const p = String(e.place || "").trim();
  return /^(tba|tbc|tbd|to be (announced|confirmed|decided)|soon|-+)?$/i.test(p) ? null : p;
}
const hasWhere = (e) => Boolean(placeOf(e) || e.map_url);

// Accepts a pasted link, or a "Share" text that has one in it. Only https links.
function cleanMapUrl(raw) {
  const m = String(raw || "").match(/https:\/\/[^\s<>"']+/i);
  if (!m || m[0].length > 600) return null;
  try { return new URL(m[0]).toString(); } catch (e) { return null; }
}

function flyerImg(e) {
  return e.flyer_v ? '<img class="flyer" src="/api/photo?flyer=' + e.id + "&amp;v=" + e.flyer_v + '" alt="' + esc(e.name) + ' flyer">' : "";
}

// Coming = tapped I'm in, or holds a booked seat at one of the event's stations.
async function isComing(memberId, eventId) {
  return Boolean(await one("select 1 as y where exists (select 1 from rsvps where member_id = $1 and event_id = $2 and going) or exists (" +
    "select 1 from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id where b.member_id = $1 and c.parent_id = $2 and b.status = 'booked')", [memberId, eventId]));
}

const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// Calendar lines are at most 75 bytes; longer ones continue on the next line after a space.
function fold(line) {
  const out = []; let cur = "", n = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (n + b > 73) { out.push(cur); cur = " "; n = 1; }
    cur += ch; n += b;
  }
  out.push(cur);
  return out.join("\r\n");
}
function details(e, extra) {
  return (extra || []).concat(e.map_url ? ["Directions: " + e.map_url] : [], hasWhere(e) ? [] : ["The location shows on your Clocked Out page once it's set."], ["Log off. Show face."]).join("\n");
}
function calendarFile(e, extra) {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Clocked Out//Events//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    "UID:event-" + e.id + "@weareclockedout.com", "DTSTAMP:" + stamp(Date.now()), "SEQUENCE:" + Math.floor(Date.now() / 60000 - 29000000),
    "DTSTART:" + stamp(e.starts_at), "DTEND:" + stamp(e.ends_at), "SUMMARY:" + icsText(e.name),
    placeOf(e) ? "LOCATION:" + icsText(placeOf(e)) : null, e.map_url ? "URL:" + e.map_url : null, "DESCRIPTION:" + icsText(details(e, extra)),
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-P1D", "DESCRIPTION:" + icsText("Tomorrow: " + e.name), "END:VALARM",
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT2H", "DESCRIPTION:" + icsText("In 2 hours: " + e.name), "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].filter(Boolean).map(fold).join("\r\n") + "\r\n";
}
function googleLink(e, extra) {
  const p = new URLSearchParams({ action: "TEMPLATE", text: e.name, dates: stamp(e.starts_at) + "/" + stamp(e.ends_at), details: details(e, extra) });
  if (hasWhere(e)) p.set("location", placeOf(e) || e.map_url);
  return "https://calendar.google.com/calendar/render?" + p;
}
function sendCalendar(res, e, extra) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="clocked-out-event.ics"');
  res.setHeader("Cache-Control", "no-store");
  return res.end(calendarFile(e, extra));
}

// The box someone who's coming sees. calPath: the address of their calendar file.
function whereBox(e, calPath, extra) {
  const p = placeOf(e);
  return '<div class="where"><p class="label strong">WHERE</p>' +
    (hasWhere(e) ? "<p><b>" + esc(p || "Tap for the location") + "</b></p>" : '<p class="note left">The location isn’t set yet. It shows here as soon as it is.</p>') +
    (e.map_url ? '<a class="btn small dark" href="' + esc(e.map_url) + '" target="_blank" rel="noopener">Open in Maps</a>' : "") +
    '<a class="btn small" href="' + esc(calPath) + '">Add to calendar</a>' +
    '<p class="note left">Reminds you the day before and 2 hours before. On Android, <a href="' + esc(googleLink(e, extra)) + '" target="_blank" rel="noopener">use Google Calendar</a>: it uses your own reminder settings.</p></div>';
}

module.exports = { placeOf, hasWhere, cleanMapUrl, flyerImg, isComing, calendarFile, googleLink, sendCalendar, whereBox };
