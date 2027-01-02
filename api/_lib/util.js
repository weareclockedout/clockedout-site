// Small shared helpers for the passport: sessions, ids, request bodies, HTML.
"use strict";
const crypto = require("crypto");

const PER_PAGE = 8;

function secretKey() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("Set SESSION_SECRET (any long random text) in the Vercel project.");
  return s;
}

function randomId(len) {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += abc[bytes[i] % abc.length];
  return out;
}

function memberNo(n) { return "CO-" + String(n).padStart(4, "0"); }

// The public reference printed in the QR code: CO-0001-ab3k9x2m
function memberRef(m) { return memberNo(m.number) + "-" + m.code; }

function parseRef(text) {
  const s = String(text || "").trim();
  const full = s.match(/CO-(\d{1,6})-([a-z0-9]{6,16})/i);
  if (full) return { number: parseInt(full[1], 10), code: full[2].toLowerCase() };
  const num = s.match(/^(?:CO-?)?(\d{1,6})$/i);
  if (num) return { number: parseInt(num[1], 10), code: null };
  return null;
}

// Signed cookie sessions: value.expiry.signature
function sign(value, days) {
  const exp = Date.now() + days * 864e5;
  const body = value + "." + exp;
  const sig = crypto.createHmac("sha256", secretKey()).update(body).digest("base64url");
  return body + "." + sig;
}
function verify(token) {
  if (!token) return null;
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  const body = parts[0] + "." + parts[1];
  const sig = crypto.createHmac("sha256", secretKey()).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() > parseInt(parts[1], 10)) return null;
  return parts[0];
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach((c) => {
    const i = c.indexOf("=");
    if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
function setCookie(res, name, value, days) {
  const parts = [name + "=" + encodeURIComponent(value), "Path=/", "HttpOnly", "SameSite=Lax", "Secure"];
  parts.push(days > 0 ? "Max-Age=" + Math.round(days * 86400) : "Max-Age=0");
  const prev = res.getHeader("Set-Cookie");
  res.setHeader("Set-Cookie", [].concat(prev || [], parts.join("; ")));
}
// Straight to "are you in?" for a member. Written as ?next=1 so it still opens the
// ordinary card page on a site that doesn't have the short page yet.
function nextLink(origin, m) { return origin + "/pass/" + m.secret + "?next=1"; }
// How to put Clocked Out on the Home Screen, for this member's phone.
function appLink(origin, m) { return origin + "/pass/" + m.secret + "?app=1"; }
// The newest story in News, for the links on the card.
function newsLink(origin, m) { return origin + "/pass/" + m.secret + "?news=latest"; }
function session(req, name) { return verify(cookies(req)[name]); }

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(pin), salt, 32).toString("hex");
  return salt + ":" + hash;
}
function checkPin(pin, stored) {
  const [salt, hash] = String(stored).split(":");
  const test = crypto.scryptSync(String(pin), salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(test), Buffer.from(hash));
}
// The key the Google Sheet uses to send new sign-ups to the dashboard. It's worked
// out from SESSION_SECRET, so there's nothing extra to set up; the dashboard shows it.
function syncKey() {
  return crypto.createHmac("sha256", secretKey()).update("sheet-sync-v1").digest("base64url").slice(0, 32);
}
function sameText(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  try { return JSON.parse(raw || "{}"); } catch (e) { return {}; }
}

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function origin(req) {
  if (process.env.PUBLIC_ORIGIN) return process.env.PUBLIC_ORIGIN.replace(/\/$/, "");
  const host = req.headers["x-forwarded-host"] || req.headers.host || "weareclockedout.com";
  return "https://" + host;
}

// Wallet cards always point at the public site, wherever they were added from:
// phones can't get past the login on the test address to fetch updates.
function cardOrigin() {
  return (process.env.PUBLIC_SITE || "https://www.weareclockedout.com").replace(/\/$/, "");
}

// Handles from members: keep letters, digits, dot, underscore, dash.
function cleanHandle(h) {
  const s = String(h || "").trim().replace(/^https?:\/\/[^/]+\//i, "").replace(/^@/, "").replace(/\/.*$/, "");
  return /^[A-Za-z0-9._-]{1,40}$/.test(s) ? s : null;
}

const DATE_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", day: "2-digit", month: "short", year: "numeric" });
// How rare a stamp is: the share of all members who have it. Whole percents,
// "<1%" below one. 5% or less is Ultra rare, 15% or less is Rare.
function rarity(holders, members) {
  const pct = (Number(holders) || 0) / Math.max(Number(members) || 0, 1) * 100;
  const whole = pct < 1 ? 0 : Math.round(pct);
  return { pct, text: whole === 0 ? "<1%" : whole + "%", tier: whole <= 5 ? "Ultra rare" : whole <= 15 ? "Rare" : "" };
}

function stampDate(d) {
  // "21 JAN 2027"
  return DATE_FMT.format(new Date(d)).toUpperCase().replace(/\./g, "");
}

// A station price as typed ("120", "SAR 120", "120 SAR per person") with the
// riyal symbol. Anything that doesn't start with an amount ("Free") stays as is.
function priceHtml(price) {
  const t = String(price || "").trim();
  const m = t.match(/^(?:SAR|SR|﷼|\u20C1|ريال)?\s*(\d[\d.,]*(?:\s*[-–]\s*\d[\d.,]*)?)\s*(?:SAR|SR|riyals?|﷼|\u20C1|ريال)?(?![\w])\s*(.*)$/i);
  if (!m) return esc(t);
  return '<span class="price"><span class="sar" role="img" aria-label="SAR"></span>' + esc(m[1]) + "</span>" + (m[2] ? " " + esc(m[2]) : "");
}

module.exports = {
  priceHtml,
  rarity,
  PER_PAGE, randomId, memberNo, memberRef, parseRef, sign, verify, cookies, setCookie, session, nextLink, appLink, newsLink,
  hashPin, checkPin, syncKey, sameText, body, json, esc, origin, cardOrigin, cleanHandle, stampDate
};
