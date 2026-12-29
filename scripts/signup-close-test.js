// Public sign-ups close after 14 Jan 2027 (Jeddah time); invite links keep working.
// Runs the real sheet script against a pretend sheet and clock, and the real
// /join page against an in-memory database: node scripts/signup-close-test.js
// Nothing here touches the network, the live sheet or the live database.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
process.chdir(path.join(__dirname, ".."));

const KEY = "test-invite-key-0123456789abcdef";
process.env.INVITE_SIGNUP_KEY = KEY;
process.env.REGISTRATION_ENDPOINT = "https://sheet.invalid/exec"; // never the real one

const ok = (cond, msg) => { if (!cond) throw new Error("FAIL: " + msg); console.log("ok  " + msg); };
const LAST_SECOND = Date.parse("2027-01-14T23:59:59+03:00");
const CLOSED = Date.parse("2027-01-15T00:00:00+03:00");
const LATER = Date.parse("2027-02-01T12:00:00+03:00");

// A pretend Google: one sheet in memory, script properties and a clock we set.
function sheetScript() {
  const g = { now: LAST_SECOND, rows: [], props: {}, log: [] };
  const sheet = {
    getLastRow: () => g.rows.length,
    appendRow: (r) => g.rows.push(r),
    setFrozenRows() {}, setColumnWidths() {}, setName() {},
    getRange: (r, c, n, m) => {
      const range = {
        getValues: () => g.rows.slice(r - 1, r - 1 + n).map((x) => x.slice(c - 1, c - 1 + m)),
        setValues: (v) => { v.forEach((x, i) => { g.rows[r - 1 + i] = x.slice(); }); return range; },
        setFontWeight: () => range, setBackground: () => range
      };
      return range;
    }
  };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(g.now); }
    static now() { return g.now; }
  }
  const ctx = vm.createContext({
    Date: FakeDate,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ setSpreadsheetTimeZone() {}, getSheetByName: () => sheet, getSheets: () => [sheet] }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in g.props ? g.props[k] : null), setProperty: (k, v) => { g.props[k] = v; } }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    Utilities: { getUuid: () => require("crypto").randomUUID() },
    Logger: { log: (t) => g.log.push(t) }
  });
  vm.runInContext(fs.readFileSync("apps-script/inner-circle.gs", "utf8"), ctx);
  g.run = (name) => ctx[name]();
  g.post = (d) => JSON.parse(ctx.doPost({ postData: { contents: typeof d === "string" ? d : JSON.stringify(d) } }).text);
  g.people = () => Math.max(0, g.rows.length - 1); // without the headings
  return g;
}

const person = (extra) => Object.assign({ fullName: "Test Person", whatsapp: "+966500000000", email: "test@example.com", consent: true, submittedAt: "2027-01-10T09:00:00.000Z" }, extra);

(async () => {
  // ---- the sheet script ----
  const s = sheetScript();
  s.props.INVITE_SIGNUP_KEY = KEY;
  let r = s.post(person());
  ok(r.ok && r.member === 1 && s.people() === 1, "public sign-up accepted at 23:59:59 on 14 Jan, Jeddah time");
  s.now = CLOSED;
  r = s.post(person());
  ok(r.ok === false && r.error === "closed" && s.people() === 1, "public sign-up refused at 00:00:00 on 15 Jan, nothing added");
  s.now = LATER;
  ok(s.post(person()).error === "closed", "public sign-up refused weeks later, whatever date it claims");
  ok(s.post(person({ heardFrom: "Invite link (Rana)", page: "https://www.weareclockedout.com/join (invite link)" })).error === "closed", "pretending to be an invite without the key is refused");
  for (const bad of ["", "wrong", null, true, [KEY]]) ok(s.post(person({ inviteKey: bad })).error === "closed", "wrong key refused: " + JSON.stringify(bad));
  ok(s.people() === 1, "none of those reached the sheet");
  r = s.post(person({ inviteKey: KEY }));
  ok(r.ok && r.member === 2 && s.people() === 2, "invite sign-up accepted after the deadline, with the next number");
  ok(!JSON.stringify(s.rows).includes(KEY), "the key is never written to the sheet");
  ok(s.post(person({ inviteKey: KEY, email: "" })).error === "missing", "an invite still needs the required details");

  const fresh = sheetScript(); // the owner hasn't set a key yet
  ok(fresh.post(person({ inviteKey: "" })).ok, "no key set: invites still work before the deadline");
  fresh.now = CLOSED;
  for (const k of ["", null, undefined]) ok(fresh.post(person({ inviteKey: k })).error === "closed", "no key set: an empty key doesn't open the door (" + k + ")");
  fresh.run("showInviteKey"); fresh.run("showInviteKey");
  ok(/^[0-9a-f]{64}$/.test(fresh.props.INVITE_SIGNUP_KEY) && fresh.log.length === 2 && fresh.log[0] === fresh.log[1], "showInviteKey makes one long key and keeps it");
  ok(fresh.post(person({ inviteKey: fresh.props.INVITE_SIGNUP_KEY })).ok, "that key lets an invite in");

  // ---- the two closing dates agree ----
  const site = { window: {} };
  vm.runInNewContext(fs.readFileSync("js/content.js", "utf8"), site);
  const day = site.window.CLOCKED_OUT.settings.REGISTRATION_CLOSES;
  const src = fs.readFileSync("apps-script/inner-circle.gs", "utf8");
  ok(src.includes('PUBLIC_SIGNUPS_CLOSE = "' + day + 'T00:00:00+03:00"'), "the website and the sheet script close at the same moment");

  // ---- the real /join page, talking to the script above ----
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  require("../api/_lib/db").setDriver(async (t, p) => (await pg.query(t, p)).rows);
  const { one, q } = require("../api/_lib/db");
  const visa = require("../api/visa");
  const token = "testinvitetoken12345";
  await q("insert into invites (token, first_name, expires_at) values ($1, 'Rana', now() + interval '3650 days')", [token]);
  const invite = () => one("select * from invites where token = $1", [token]);
  let posts = 0;
  global.fetch = async (url, o) => {
    if (url !== process.env.REGISTRATION_ENDPOINT) throw new Error("unexpected request to " + url);
    posts++;
    const text = JSON.stringify(s.post(o.body));
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  };
  const submit = async () => {
    let body = "";
    const res = { statusCode: 200, setHeader() {}, getHeader() {}, end(b) { body = String(b || ""); } };
    await visa({ method: "POST", url: "/join/" + token, query: { join: "1", token }, headers: { host: "www.weareclockedout.com" },
      body: { fullName: "Rana Saleh", whatsapp: "0551112222", email: "rana@example.com", consent: "on" } }, res);
    return body;
  };

  s.props.INVITE_SIGNUP_KEY = "a different key";
  const quiet = console.error; console.error = () => {};
  let page = await submit();
  console.error = quiet;
  ok(/wrong on our side/.test(page) && !(await invite()).used_at && s.people() === 2, "keys don't match: the guest is told, and their link stays unused");
  s.props.INVITE_SIGNUP_KEY = KEY;
  page = await submit();
  ok(/YOU’RE IN/.test(page) && /003/.test(page) && s.people() === 3, "invite link signs Rana up after the deadline");
  const inv = await invite();
  ok(inv.used_at && inv.member_number === 3, "the invite is marked used, with the member number");
  ok(/ALREADY IN/.test(await submit()) && posts === 2 && s.people() === 3, "the same link can't be used twice");
  ok(!page.includes(KEY), "the key never appears on the page");

  console.log("\nAll sign-up closing checks passed.");
})().catch((e) => { console.error(e); process.exit(1); });
