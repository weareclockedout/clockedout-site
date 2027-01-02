// Member photos (/api/photo?c=CODE), card pictures (/api/photo?c=CODE&strip=2)
// uploaded stamp pictures (/api/photo?art=ID), event flyers (/api/photo?flyer=ID)
// and news pictures (/api/photo?news=ID&v=KEY).
"use strict";
const { memberByCode, passportView } = require("./_lib/passport");
const { renderStrip } = require("./_lib/strip");
const { one } = require("./_lib/db");

module.exports = async (req, res) => {
  try {
    if (req.query.art) {
      const id = parseInt(req.query.art, 10);
      const a = Number.isInteger(id) && id > 0 ? await one("select image, image_type from stamp_art where id = $1", [id]) : null;
      if (!a) { res.statusCode = 404; return res.end(); }
      res.setHeader("Content-Type", a.image_type);
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.end(Buffer.from(a.image, "base64"));
    }
    if (req.query.flyer) {
      const id = parseInt(req.query.flyer, 10);
      const f = Number.isInteger(id) && id > 0 ? await one("select f.image, f.image_type, extract(epoch from f.updated_at)::int as v, (e.picked_only or e.cities is not null) as limited from event_flyers f join events e on e.id = f.event_id where f.event_id = $1", [id]) : null;
      // An event for certain people: guessing its number isn't enough to see the flyer.
      if (!f || (f.limited && String(f.v) !== String(req.query.v || ""))) { res.statusCode = 404; return res.end(); }
      res.setHeader("Content-Type", f.image_type);
      res.setHeader("Cache-Control", req.query.v ? "public, max-age=31536000, immutable" : "no-cache");
      return res.end(Buffer.from(f.image, "base64"));
    }
    if (req.query.news) {
      // Only with its key: some news is for certain members.
      const n = await one("select image, image_type from news_pictures where news_id = $1 and key = $2", [parseInt(req.query.news, 10) || 0, String(req.query.v || "")]);
      if (!n) { res.statusCode = 404; return res.end(); }
      res.setHeader("Content-Type", n.image_type);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.end(Buffer.from(n.image, "base64"));
    }
    const m = await memberByCode(req.query.c);
    if (!m) { res.statusCode = 404; return res.end(); }
    if (req.query.strip) {
      const scale = Math.min(3, Math.max(1, parseInt(req.query.strip, 10) || 2));
      // ?theme=red or white: that colour (the card colour picker shows both); none: the member's own choice.
      const png = await renderStrip(await passportView(m), scale, req.query.theme === "red" || req.query.theme === "white" ? req.query.theme : undefined);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store");
      return res.end(png);
    }
    if (!m.photo) { res.statusCode = 404; return res.end(); }
    res.setHeader("Content-Type", m.photo_type || "image/jpeg");
    // With a version (?v=) the address is new for every new photo, so it can be kept;
    // without one, always check for a newer photo.
    res.setHeader("Cache-Control", req.query.v ? "public, max-age=31536000, immutable" : "no-cache");
    return res.end(Buffer.from(m.photo, "base64"));
  } catch (e) {
    console.error("photo", e);
    res.statusCode = 500;
    return res.end();
  }
};
