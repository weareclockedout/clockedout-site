// GET /api/chapter?n=1
// Returns a chapter's text only once its date has arrived in Jeddah time.
// On preview links (never on the live domain) ?date=YYYY-MM-DD pretends
// it is that date, so the unlock can be tested early.
const CHAPTERS = require("./_chapters.js");

const PRODUCTION_HOSTS = ["weareclockedout.com", "www.weareclockedout.com"];

function jeddahMidnight(ymd) {
  return Date.parse(ymd + "T00:00:00+03:00");
}

module.exports = (req, res) => {
  const url = new URL(req.url, "http://x");
  const n = String(url.searchParams.get("n") || "");
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(":")[0].toLowerCase();

  let now = Date.now();
  const debugDate = url.searchParams.get("date");
  const debugAllowed = !PRODUCTION_HOSTS.includes(host) &&
    (host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app"));
  if (debugAllowed && debugDate && /^\d{4}-\d{2}-\d{2}/.test(debugDate)) {
    const t = Date.parse(debugDate.length === 10 ? debugDate + "T12:00:00+03:00" : debugDate + "+03:00");
    if (!Number.isNaN(t)) now = t;
  }

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Robots-Tag", "noindex");

  const chapter = CHAPTERS[n];
  if (!chapter || now < jeddahMidnight(chapter.date)) {
    // Same answer for "doesn't exist" and "not yet": nothing to peek at.
    res.setHeader("Cache-Control", "no-store");
    res.statusCode = 404;
    res.end(JSON.stringify({ ok: false }));
    return;
  }

  res.setHeader("Cache-Control", debugDate ? "no-store" : "public, max-age=60, s-maxage=300");
  res.statusCode = 200;
  res.end(JSON.stringify({ ok: true, chapter }));
};
