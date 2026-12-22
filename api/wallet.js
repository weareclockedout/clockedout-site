// Apple Wallet web service. iPhones call these addresses (under
// /api/wallet/v1/...) to register a card, find out what changed and download
// the new version. Spec: developer.apple.com/documentation/walletpasses
"use strict";
const { q, one } = require("./_lib/db");
const { passportView } = require("./_lib/passport");
const { buildPass, appleConfig } = require("./_lib/pass");
const { body, cardOrigin } = require("./_lib/util");

function send(res, status, data, type) {
  res.statusCode = status;
  if (type) res.setHeader("Content-Type", type);
  res.end(data || "");
}

async function authed(req, serial) {
  const auth = String(req.headers.authorization || "");
  const token = auth.replace(/^ApplePass\s+/i, "");
  if (!token) return null;
  const m = await one("select * from members where code = $1", [serial]);
  return m && m.auth_token === token ? m : null;
}

module.exports = async (req, res) => {
  try {
    const cfg = appleConfig();
    const parts = String(req.query.p || "").split("/").filter(Boolean);
    // parts[0] === "v1"
    const [v, kind] = parts;
    if (v !== "v1") return send(res, 404);

    if (kind === "log" && req.method === "POST") {
      const b = await body(req);
      for (const line of [].concat(b.logs || []).slice(0, 20)) {
        await q("insert into wallet_log (message) values ($1)", [String(line).slice(0, 1000)]);
      }
      return send(res, 200);
    }

    if (kind === "devices") {
      const deviceId = parts[2], passTypeId = parts[4], serial = parts[5];
      if (parts[3] !== "registrations" || passTypeId !== cfg.passTypeId) return send(res, 404);

      if (serial && req.method === "POST") {
        const m = await authed(req, serial);
        if (!m) return send(res, 401);
        const b = await body(req);
        if (!b.pushToken) return send(res, 400);
        const existing = await one("select 1 from devices where device_id = $1 and member_id = $2", [deviceId, m.id]);
        await q("insert into devices (device_id, member_id, push_token) values ($1,$2,$3) " +
          "on conflict (device_id, member_id) do update set push_token = excluded.push_token", [deviceId, m.id, b.pushToken]);
        return send(res, existing ? 200 : 201);
      }
      if (serial && req.method === "DELETE") {
        const m = await authed(req, serial);
        if (!m) return send(res, 401);
        await q("delete from devices where device_id = $1 and member_id = $2", [deviceId, m.id]);
        return send(res, 200);
      }
      if (!serial && req.method === "GET") {
        const since = req.query.passesUpdatedSince ? new Date(Number(req.query.passesUpdatedSince)) : new Date(0);
        const rows = await q("select m.code, m.pass_updated_at from devices d join members m on m.id = d.member_id " +
          "where d.device_id = $1 and m.pass_updated_at > $2", [deviceId, since.toISOString()]);
        if (!rows.length) return send(res, 204);
        const last = Math.max.apply(null, rows.map((r) => new Date(r.pass_updated_at).getTime()));
        return send(res, 200, JSON.stringify({ serialNumbers: rows.map((r) => r.code), lastUpdated: String(last + 1) }), "application/json");
      }
      return send(res, 405);
    }

    if (kind === "passes" && req.method === "GET") {
      const passTypeId = parts[2], serial = parts[3];
      if (passTypeId !== cfg.passTypeId) return send(res, 404);
      const m = await authed(req, serial);
      if (!m) return send(res, 401);
      const updated = new Date(m.pass_updated_at);
      const ims = req.headers["if-modified-since"];
      if (ims && Math.floor(updated.getTime() / 1000) <= Math.floor(new Date(ims).getTime() / 1000)) return send(res, 304);
      const buf = await buildPass(await passportView(m), cardOrigin());
      res.setHeader("Last-Modified", updated.toUTCString());
      return send(res, 200, buf, "application/vnd.apple.pkpass");
    }

    return send(res, 404);
  } catch (e) {
    console.error("wallet", e);
    return send(res, 500);
  }
};
