// Member photos (/api/photo?c=CODE) and card pictures (/api/photo?c=CODE&strip=2).
"use strict";
const { memberByCode, passportView } = require("./_lib/passport");
const { renderStrip } = require("./_lib/strip");

module.exports = async (req, res) => {
  try {
    const m = await memberByCode(req.query.c);
    if (!m) { res.statusCode = 404; return res.end(); }
    if (req.query.strip) {
      const scale = Math.min(3, Math.max(1, parseInt(req.query.strip, 10) || 2));
      const png = await renderStrip(await passportView(m), scale);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store");
      return res.end(png);
    }
    if (!m.photo) { res.statusCode = 404; return res.end(); }
    res.setHeader("Content-Type", m.photo_type || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.end(Buffer.from(m.photo, "base64"));
  } catch (e) {
    console.error("photo", e);
    res.statusCode = 500;
    return res.end();
  }
};
