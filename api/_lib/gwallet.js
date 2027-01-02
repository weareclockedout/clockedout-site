// The Android version of the member card: a Google Wallet "generic pass".
// Google keeps the card, so every change is sent to Google and it updates the
// phones. Docs: developers.google.com/wallet/generic
//
// Needs one setting in Vercel, GOOGLE_WALLET_KEY: the whole key file (JSON, or
// base64 of it) of the service account clockedout-wallet.
"use strict";
const crypto = require("crypto");
const { q, one } = require("./db");
const { memberRef, cardOrigin, nextLink, newsLink } = require("./util");
const C = require("./club");

const API = "https://walletobjects.googleapis.com/walletobjects/v1/";
// The issuer account "clocked out". Not a secret.
const ISSUER = "3388000000023268417";
const TIMEOUT = 8000;

function googleConfig() {
  const cfg = { issuerId: String(process.env.GOOGLE_WALLET_ISSUER_ID || ISSUER).trim(), ready: false };
  const raw = String(process.env.GOOGLE_WALLET_KEY || "").trim();
  if (!raw) return cfg;
  try {
    const k = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    cfg.email = k.client_email;
    cfg.key = String(k.private_key || "").replace(/\\n/g, "\n");
    crypto.createPrivateKey(cfg.key);
    cfg.ready = Boolean(cfg.email);
  } catch (e) {
    // Never print the key itself.
    cfg.problem = "GOOGLE_WALLET_KEY can't be read. Paste the whole key file again.";
  }
  return cfg;
}

// Who sees the button: "test" (only the founder's own card, CO-0000) until
// Google approves the card for everyone, then "on". The dashboard switches it.
async function mode() { return (await C.setting("google_wallet", "test")) === "on" ? "on" : "test"; }
async function availableTo(m) {
  return googleConfig().ready && (m.number === 0 || (await mode()) === "on");
}

const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
function signJwt(cfg, claims) {
  const text = b64({ alg: "RS256", typ: "JWT" }) + "." + b64(claims);
  return text + "." + crypto.sign("RSA-SHA256", Buffer.from(text), cfg.key).toString("base64url");
}

let token = null; // { value, until, email }
async function accessToken(cfg) {
  if (token && token.email === cfg.email && token.until > Date.now()) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(cfg, { iss: cfg.email, scope: "https://www.googleapis.com/auth/wallet_object.issuer",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: AbortSignal.timeout(TIMEOUT),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error("Google sign-in failed (" + r.status + " " + (j.error || "") + ")");
  token = { value: j.access_token, until: Date.now() + ((j.expires_in || 3600) - 300) * 1000, email: cfg.email };
  return token.value;
}

async function call(cfg, method, path, body) {
  const r = await fetch(API + path, { method, signal: AbortSignal.timeout(TIMEOUT),
    headers: { Authorization: "Bearer " + await accessToken(cfg), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ok: r.ok, body: await r.json().catch(() => ({})) };
}
function failed(what, r) {
  const e = r.body && r.body.error;
  return new Error("Google Wallet " + what + " failed: " + r.status + " " + String((e && e.message) || "").slice(0, 300));
}

// The layout every card shares: two rows under the name.
const field = (id) => ({ firstValue: { fields: [{ fieldPath: "object.textModulesData['" + id + "']" }] } });
function classJson(cfg) {
  return {
    id: cfg.issuerId + ".clockedout_member",
    multipleDevicesAndHoldersAllowedStatus: "ONE_USER_ALL_DEVICES",
    classTemplateInfo: { cardTemplateOverride: { cardRowTemplateInfos: [
      { threeItems: { startItem: field("number"), middleItem: field("page"), endItem: field("total") } },
      { twoItems: { startItem: field("latest"), endItem: field("next") } }
    ] } }
  };
}

const loc = (value) => ({ defaultValue: { language: "en", value: String(value) } });
const objectId = (cfg, m) => cfg.issuerId + ".m_" + m.code;

function objectJson(view, cfg) {
  const m = view.member, site = cardOrigin(), white = m.card_colour === "white";
  const image = (uri, text) => ({ sourceUri: { uri }, contentDescription: loc(text) });
  const text = (id, header, body) => ({ id, header, body: String(body) });
  const rare = view.rarest;
  return {
    id: objectId(cfg, m),
    classId: cfg.issuerId + ".clockedout_member",
    state: "ACTIVE",
    cardTitle: loc("Clocked Out"),
    subheader: loc(C.tierOf(m) === "inner" ? "★ Inner Circle" : "Member"),
    header: loc(m.name),
    hexBackgroundColor: white ? "#FBF9F4" : "#B4281E",
    logo: image(site + "/assets/logo/" + (white ? "icon-512.png" : "dashboard-icon-512.png"), "Clocked Out"),
    // Same picture as the iPhone card. The version makes Google fetch it again after a change.
    heroImage: image(site + "/api/photo?c=" + encodeURIComponent(m.code) + "&strip=3&theme=" + (white ? "white" : "red") +
      "&v=" + new Date(m.pass_updated_at).getTime(), "Your photo and this page’s stamps"),
    barcode: { type: "QR_CODE", value: site + "/m/" + memberRef(m), alternateText: view.number + " · Scan to connect" },
    textModulesData: [
      text("number", "MEMBER NO.", view.number),
      text("page", "PAGE " + view.page, view.onPage.length + " / 8"),
      text("total", "ALL STAMPS", view.total),
      text("latest", "LATEST STAMP", view.latest ? view.latest.name + (view.latest.times > 1 ? " ×" + view.latest.times : "") : "Your first one is coming"),
      text("next", "NEXT", view.next ? view.next.name : "See you soon"),
      text("news", "LATEST NEWS", m.news || "Nothing new yet."),
      text("weird_fact", "NEJAIM’S WEIRD FACT", m.weird_fact || "Coming soon. Nejaim is still thinking about you."),
      text("rarest", "YOUR RAREST STAMP", rare ? rare.name + " · " + rare.rarity.text + " of members have it" + (rare.rarity.tier ? " · " + rare.rarity.tier : "")
        : "Collect a few and we’ll tell you how rare they are."),
      text("how", "HOW STAMPS WORK", "Show this card at the door. Our host scans it and your stamp lands here. Eight stamps fill a page."),
      text("note", "GOOD TO KNOW", "A keepsake for Clocked Out members. Not a travel document or proof of identity.")
    ],
    // The button on the card itself (30 characters at most).
    appLinkData: { webAppLinkInfo: { appTarget: { targetUri: { uri: nextLink(site, m), description: "Say if you’re coming" } } },
      displayText: loc("What’s next: are you in?") },
    linksModuleData: { uris: [
      ...(m.news ? [{ id: "news", uri: newsLink(site, m), description: "Read the latest news" }] : []),
      { id: "page", uri: site + "/m/" + memberRef(m), description: "See every stamp" },
      { id: "settings", uri: site + "/pass/" + m.secret, description: "Your card settings" }
    ] }
  };
}

// What a notification would be about. Kept on the member, so the next change
// can be compared with it.
function stateOf(view) {
  const l = view.latest;
  return { stamp: l ? l.event_id + "x" + l.times : "", at: l ? new Date(l.last_at || l.stamped_at).getTime() : 0,
    fact: view.member.weird_fact || "", news: view.member.news || "" };
}
function messagesFor(was, now, view, auto) {
  const out = [];
  const l = view.latest;
  if (auto.stamps && l && now.stamp !== was.stamp && now.at > (was.at || 0)) out.push({ header: "New stamp", body: "You collected the " + l.name + " stamp." });
  // Google opens the message on a tap, so the way to the whole story is inside it.
  if (now.news && now.news !== was.news && !view.member.news_quiet) out.push({ header: "Clocked Out", body: now.news + "\n<a href=\"" + newsLink(cardOrigin(), view.member) + "\">Read more</a>" });
  if (auto.facts && now.fact && now.fact !== was.fact) out.push({ header: "Nejaim’s weird fact", body: "Nejaim wrote something about you. Open your card." });
  return out;
}

async function viewOf(memberId) {
  const P = require("./passport");
  const m = await one("select * from members where id = $1", [memberId]);
  return m ? P.passportView(m) : null;
}

let classDone = "";
async function ensureClass(cfg) {
  if (classDone === cfg.issuerId) return;
  const c = classJson(cfg);
  const got = await call(cfg, "GET", "genericClass/" + c.id);
  const r = got.status === 404 ? await call(cfg, "POST", "genericClass", c) : got.ok ? await call(cfg, "PATCH", "genericClass/" + c.id, c) : got;
  if (!r.ok && r.status !== 409) throw failed("set-up", r);
  classDone = cfg.issuerId;
}

// Makes (or refreshes) the member's card at Google and gives the address that
// adds it to their phone.
async function saveLink(memberId) {
  const cfg = googleConfig();
  if (!cfg.ready) { const e = new Error("Google Wallet isn't set up yet."); e.code = "GOOGLE_NOT_READY"; throw e; }
  const view = await viewOf(memberId);
  await ensureClass(cfg);
  const o = objectJson(view, cfg);
  let r = await call(cfg, "PATCH", "genericObject/" + o.id, o);
  if (r.status === 404) r = await call(cfg, "POST", "genericObject", o);
  if (r.status === 409) r = await call(cfg, "PATCH", "genericObject/" + o.id, o); // tapped twice
  if (!r.ok) throw failed("card", r);
  await q("update members set google_at = coalesce(google_at, now()), google_saved = $2, google_state = $3 where id = $1",
    [memberId, r.body.hasUsers === true, JSON.stringify(stateOf(view))]);
  return "https://pay.google.com/gp/v/save/" + signJwt(cfg, { iss: cfg.email, aud: "google", typ: "savetowallet", origins: [],
    iat: Math.floor(Date.now() / 1000), payload: { genericObjects: [{ id: o.id, classId: o.classId }] } });
}

// Sends the member's changes to Google. { sent: 1 } when the card is on a phone.
async function pushGoogle(memberId) {
  const cfg = googleConfig();
  if (!cfg.ready) return { sent: 0, skipped: "google-not-ready" };
  const row = await one("select google_at, google_state from members where id = $1", [memberId]);
  if (!row || !row.google_at) return { sent: 0 };
  const view = await viewOf(memberId);
  const o = objectJson(view, cfg);
  const r = await call(cfg, "PATCH", "genericObject/" + o.id, o);
  if (!r.ok) throw failed("update", r);
  const saved = r.body.hasUsers === true;
  await q("update members set google_saved = $2 where id = $1", [memberId, saved]);

  let was = {};
  try { was = JSON.parse(row.google_state || "{}"); } catch (e) { /* start fresh */ }
  const now = stateOf(view), next = JSON.stringify(now);
  if (next === row.google_state) return { sent: saved ? 1 : 0 };
  // Two updates at once: only the one that moves the state on sends the message.
  const won = await one("update members set google_state = $2 where id = $1 and google_state is not distinct from $3 returning id", [memberId, next, row.google_state]);
  if (!won || !saved) return { sent: saved ? 1 : 0 };
  const msgs = messagesFor(was, now, view, await require("./notify").autoSettings());
  if (!msgs.length) return { sent: 1 };
  // Google keeps 10 messages on a card, so older ones make room.
  const old = r.body.messages || [];
  if (old.length + msgs.length > 8) {
    await call(cfg, "PATCH", "genericObject/" + o.id, { messages: old.slice(-4).map((x) => Object.assign({}, x, { messageType: "TEXT" })) });
  }
  for (const x of msgs) {
    const message = Object.assign({ id: "n" + crypto.randomBytes(8).toString("hex"), messageType: "TEXT_AND_NOTIFY" }, x);
    const s = await call(cfg, "POST", "genericObject/" + o.id + "/addMessage", { message });
    // More than 3 notifications in 24 hours: Google refuses, so it's added quietly.
    if (!s.ok) await call(cfg, "POST", "genericObject/" + o.id + "/addMessage", { message: Object.assign(message, { messageType: "TEXT" }) });
  }
  return { sent: 1 };
}

// A deleted member's card moves to the phone's expired passes.
async function expireGoogle(m) {
  const cfg = googleConfig();
  if (!cfg.ready || !m.google_at) return;
  await call(cfg, "PATCH", "genericObject/" + objectId(cfg, m), { state: "INACTIVE" });
}

// Google doesn't say when a card is added, so the dashboard asks for the ones
// that were opened and not yet seen on a phone.
async function checkSaved() {
  const cfg = googleConfig();
  if (!cfg.ready) return [];
  const rows = await q("select id, code from members where google_at is not null and google_saved is not true order by google_at desc limit 20", []);
  const out = [];
  await Promise.all(rows.map(async (m) => {
    const r = await call(cfg, "GET", "genericObject/" + objectId(cfg, m)).catch(() => null);
    if (r && r.ok && r.body.hasUsers === true) { await q("update members set google_saved = true where id = $1", [m.id]); out.push(m.id); }
  }));
  return out;
}

module.exports = { googleConfig, mode, availableTo, objectJson, classJson, messagesFor, stateOf, saveLink, pushGoogle, expireGoogle, checkSaved,
  reset() { token = null; classDone = ""; } };
