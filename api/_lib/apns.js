// Tells a member's phones that their card changed. For iPhones: Apple then asks our
// /api/wallet service for the new card. Uses the card's own certificate.
"use strict";
const http2 = require("http2");
const { q } = require("./db");
const { appleConfig } = require("./pass");

async function pushApple(memberId) {
  const cfg = appleConfig();
  if (!cfg.ready) return { sent: 0, skipped: "apple-not-ready" };
  const devices = await q("select device_id, push_token from devices where member_id = $1", [memberId]);
  if (!devices.length) return { sent: 0 };
  const client = http2.connect("https://api.push.apple.com:443", { cert: cfg.cert, key: cfg.key, passphrase: cfg.passphrase });
  // A dropped connection must never break a stamp: the card catches up on
  // its next refresh.
  let failed = null;
  client.on("error", (e) => { failed = e; });
  let sent = 0;
  try {
    await Promise.all(devices.map((d) => new Promise((resolve) => {
      const req = client.request({
        ":method": "POST",
        ":path": "/3/device/" + d.push_token,
        "apns-topic": cfg.passTypeId,
        "content-type": "application/json"
      });
      req.setTimeout(8000, () => { req.close(); resolve(); });
      let status = 0;
      req.on("response", (h) => { status = h[":status"]; });
      req.on("data", () => {});
      req.on("end", async () => {
        if (status === 200) sent++;
        else if (status === 410 || status === 400) {
          // The phone no longer has the card (or the token is bad): forget it.
          await q("delete from devices where device_id = $1 and member_id = $2", [d.device_id, memberId]).catch(() => {});
        }
        resolve();
      });
      req.on("error", () => resolve());
      req.on("close", () => resolve());
      req.end("{}");
    })));
  } finally {
    client.close();
  }
  return failed ? { sent, devices: devices.length, error: String(failed.code || failed.message) } : { sent, devices: devices.length };
}

// Every phone that holds the member's card: iPhones through Apple, Android through
// Google. One failing never holds back the other.
async function pushMember(memberId) {
  const problem = (e) => ({ sent: 0, error: String(e.message || e) });
  const [a, g] = await Promise.all([
    pushApple(memberId).catch(problem),
    require("./gwallet").pushGoogle(memberId).catch((e) => { console.error("google wallet", e.message); return problem(e); })
  ]);
  return Object.assign({}, a, { sent: (a.sent || 0) + (g.sent || 0), google: g });
}

module.exports = { pushMember };
