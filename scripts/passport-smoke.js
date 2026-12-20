// End-to-end check of the passport with an in-memory database and a throwaway
// signing certificate: node scripts/passport-smoke.js [photo.jpg]
"use strict";
const fs = require("fs");
const path = require("path");
const forge = require("node-forge");
process.chdir(path.join(__dirname, ".."));

function selfSigned(cn) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey; cert.serialNumber = "01";
  cert.validity.notBefore = new Date(); cert.validity.notAfter = new Date(Date.now() + 864e5 * 30);
  const attrs = [{ name: "commonName", value: cn }];
  cert.setSubject(attrs); cert.setIssuer(attrs); cert.sign(keys.privateKey, forge.md.sha256.create());
  return { cert: forge.pki.certificateToPem(cert), key: forge.pki.privateKeyToPem(keys.privateKey) };
}

function mockReqRes(method, url, opts) {
  const u = new URL(url, "https://test.local");
  const req = { method, url: u.pathname + u.search, query: Object.fromEntries(u.searchParams), headers: Object.assign({ host: "test.local" }, (opts || {}).headers || {}), body: (opts || {}).body };
  const out = { status: 200, headers: {}, body: null };
  const res = {
    set statusCode(v) { out.status = v; }, get statusCode() { return out.status; },
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; }, getHeader(k) { return out.headers[k.toLowerCase()]; },
    end(b) { out.body = b; }
  };
  return { req, res, out };
}
async function call(handler, method, url, opts) {
  const { req, res, out } = mockReqRes(method, url, opts);
  await handler(req, res);
  return out;
}
const cookieOf = (out) => [].concat(out.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");

(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  require("../api/_lib/db").setDriver(async (t, p) => (await pg.query(t, p)).rows);

  const signer = selfSigned("Pass Type ID: pass.test"), wwdr = selfSigned("WWDR test");
  Object.assign(process.env, {
    SESSION_SECRET: "test-secret-test-secret-123", ADMIN_PASSWORD: "test-password",
    APPLE_PASS_TYPE_ID: "pass.com.weareclockedout.passport", APPLE_TEAM_ID: "ABCDE12345",
    APPLE_PASS_CERT: signer.cert, APPLE_PASS_KEY: signer.key, APPLE_WWDR_CERT: wwdr.cert
  });

  const admin = require("../api/admin"), host = require("../api/host"), member = require("../api/member");
  const pass = require("../api/pass"), photo = require("../api/photo"), wallet = require("../api/wallet");
  const ok = (cond, msg) => { if (!cond) throw new Error("FAIL: " + msg); console.log("ok  " + msg); };

  let r = await call(admin, "POST", "/api/admin", { body: { action: "login", password: "test-password" } });
  ok(r.status === 200, "admin signs in");
  const adminCookie = cookieOf(r);
  const A = (body) => call(admin, "POST", "/api/admin", { body, headers: { cookie: adminCookie } });

  const photoFile = process.argv[2];
  const photoB64 = photoFile ? "data:image/jpeg;base64," + fs.readFileSync(photoFile).toString("base64") : null;
  r = await A({ action: "member.create", name: "Faisal N.", full_name: "Faisal N", number: 1, photo: photoB64, instagram: "@clockedout.test", favourite: "Coffee on the Corniche" });
  ok(r.status === 200, "member created");
  r = await A({ action: "member.create", name: "Lama A.", number: 7 });
  ok(r.status === 200, "second member created");

  const now = Date.now();
  const names = [["Weekend Shift", "LABRAT"], ["Lunch Break", "LABRAT"], ["Short Shift", "LABRAT"]];
  for (let i = 0; i < names.length; i++) {
    r = await A({ action: "event.create", name: names[i][0], icon: names[i][1], place: "Jeddah",
      starts_at: new Date(now - 3600e3 + i * 1000).toISOString(), ends_at: new Date(now + 3600e3).toISOString() });
    ok(r.status === 200, "event " + names[i][0]);
  }
  r = await A({ action: "host.create", name: "Faisal", pin: "246810" });
  ok(r.status === 200, "host created");

  const ov = JSON.parse((await A({ action: "overview" })).body);
  ok(ov.members.length === 2 && ov.events.length === 3 && ov.apple.ready, "overview lists everything, Apple ready");
  const faisal = ov.members.find((m) => m.number === 1), lama = ov.members.find((m) => m.number === 7);

  r = await call(host, "POST", "/api/host", { body: { action: "login", pin: "000000" } });
  ok(r.status === 401, "wrong PIN refused");
  r = await call(host, "POST", "/api/host", { body: { action: "login", pin: "246810" } });
  ok(r.status === 200, "host signs in");
  const hostCookie = cookieOf(r);
  const H = (body) => call(host, "POST", "/api/host", { body, headers: { cookie: hostCookie } });
  const st = JSON.parse((await H({ action: "state" })).body);
  ok(st.events.length === 3, "scanner sees 3 open events");

  const qr = "https://test.local/m/" + faisal.ref;
  for (const ev of st.events) {
    const look = JSON.parse((await H({ action: "lookup", ref: qr, event_id: ev.id })).body);
    ok(look.member && look.member.name === "Faisal N." && !look.already, "scan finds Faisal for " + ev.name);
    const s = JSON.parse((await H({ action: "stamp", member_id: look.member.id, event_id: ev.id })).body);
    ok(s.added, "stamp added: " + ev.name + " (total " + s.total + ")");
  }
  const again = JSON.parse((await H({ action: "stamp", member_id: faisal.id, event_id: st.events[0].id })).body);
  ok(!again.added && again.reason === "already", "second stamp for the same event refused");
  const byNumber = JSON.parse((await H({ action: "lookup", ref: "CO-0007", event_id: st.events[2].id })).body);
  ok(byNumber.member && byNumber.member.name === "Lama A.", "typed number finds Lama");
  await H({ action: "stamp", member_id: lama.id, event_id: st.events[2].id });

  // Lama opens her card page (sets her member cookie), then views Faisal's page.
  r = await call(pass, "GET", "/pass/" + lama.secret + "?secret=" + lama.secret);
  ok(r.status === 200 && /Add to Apple Wallet/.test(r.body), "Lama's card page shows Add to Apple Wallet");
  const lamaCookie = cookieOf(r);
  r = await call(member, "GET", "/m/" + faisal.ref + "?ref=" + faisal.ref, { headers: { cookie: lamaCookie } });
  ok(r.status === 200 && /You both have 1/.test(r.body) && /SHORT SHIFT/.test(r.body), "Faisal's page shows stamps and 'You both have 1'");
  fs.writeFileSync("/tmp/member-page.html", r.body);
  r = await call(member, "GET", "/m/CO-0001-wrongcode?ref=CO-0001-wrongcode");
  ok(r.status === 404, "a guessed page address is refused");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref + "&vcard=1");
  ok(/BEGIN:VCARD/.test(r.body) && /instagram\.com\/clockedout\.test/.test(r.body), "Save contact gives a vCard with Instagram");

  // Uploaded stamp: save it to the library, use it for an event, stamp Faisal.
  const artPng = "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", "assets", "passport", "stamps", "labrat.png")).toString("base64");
  r = await A({ action: "art.create", name: "", image: artPng });
  ok(r.status === 400, "stamp without a name refused");
  r = await A({ action: "art.create", name: "Lab Rat Upload", image: "data:text/plain;base64,aGk=" });
  ok(r.status === 400, "non-picture refused");
  r = await A({ action: "art.create", name: "Lab Rat Upload", image: artPng });
  const art = JSON.parse(r.body);
  ok(r.status === 200 && /^ART:\d+$/.test(art.key), "stamp uploaded to the library (" + art.key + ")");
  r = await A({ action: "art.create", name: "Spare", image: artPng });
  const spare = JSON.parse(r.body);
  r = await A({ action: "event.create", name: "Lab Rat Night", icon: art.key, place: "Jeddah",
    starts_at: new Date(now - 3600e3).toISOString(), ends_at: new Date(now + 3600e3).toISOString() });
  ok(r.status === 200, "event uses the uploaded stamp");
  let ov2 = JSON.parse((await A({ action: "overview" })).body);
  const labEv = ov2.events.find((e) => e.name === "Lab Rat Night");
  ok(labEv.icon === art.key && ov2.art.length === 2 && ov2.art.find((a) => a.key === art.key).used === 1, "overview lists the library and which stamps are in use");
  ok(ov2.builtIns.length === 1 && ov2.builtIns[0].key === "LABRAT" && ov2.builtIns[0].src, "Lab Rat is the only built-in stamp");
  r = await A({ action: "event.create", name: "Old drawing", icon: "STAR", starts_at: new Date(now).toISOString(), ends_at: new Date(now + 3600e3).toISOString() });
  ok(r.status === 400, "the old line drawings can't be picked any more");
  r = await A({ action: "art.delete", id: art.id });
  ok(r.status === 400, "a stamp an event uses can't be deleted");
  r = await A({ action: "art.delete", id: spare.id });
  ok(r.status === 200, "an unused stamp can be deleted");
  r = await A({ action: "event.create", name: "Ghost", icon: spare.key, starts_at: new Date(now).toISOString(), ends_at: new Date(now + 3600e3).toISOString() });
  ok(r.status === 400, "event with a deleted stamp refused");
  r = await A({ action: "stamp.add", member_id: faisal.id, event_id: labEv.id });
  ok(r.status === 200, "Faisal stamped at Lab Rat Night");
  r = await call(photo, "GET", "/api/photo?art=" + art.id);
  ok(r.status === 200 && r.headers["content-type"] === "image/png" && r.body.length > 1000, "uploaded stamp picture is served");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(r.body.indexOf('/api/photo?art=' + art.id) > -1, "member page shows the uploaded stamp");

  r = await call(photo, "GET", "/api/photo?c=" + faisal.code + "&strip=3");
  ok(r.status === 200 && r.headers["content-type"] === "image/png", "card picture renders");
  fs.writeFileSync("/tmp/strip-faisal.png", r.body);

  r = await call(pass, "GET", "/pass/x?secret=" + faisal.secret + "&file=1");
  ok(r.status === 200 && r.headers["content-type"] === "application/vnd.apple.pkpass" && r.body.length > 10000, "signed .pkpass built (" + r.body.length + " bytes)");
  fs.writeFileSync("/tmp/faisal.pkpass", r.body);

  // Apple's side: register a phone, ask what changed, download the card.
  const full = (await require("../api/_lib/db").q("select * from members where id = $1", [faisal.id]))[0];
  const auth = { authorization: "ApplePass " + full.auth_token };
  const pt = process.env.APPLE_PASS_TYPE_ID;
  r = await call(wallet, "POST", "/api/wallet?p=v1/devices/dev1/registrations/" + pt + "/" + full.code, { headers: auth, body: { pushToken: "abc123" } });
  ok(r.status === 201, "iPhone registers the card");
  r = await call(wallet, "POST", "/api/wallet?p=v1/devices/dev1/registrations/" + pt + "/" + full.code, { headers: { authorization: "ApplePass nope" }, body: { pushToken: "x" } });
  ok(r.status === 401, "wrong card token refused");
  r = await call(wallet, "GET", "/api/wallet?p=v1/devices/dev1/registrations/" + pt);
  const changed = JSON.parse(r.body);
  ok(r.status === 200 && changed.serialNumbers[0] === full.code, "phone learns its card changed");
  r = await call(wallet, "GET", "/api/wallet?p=v1/devices/dev1/registrations/" + pt + "&passesUpdatedSince=" + changed.lastUpdated);
  ok(r.status === 204, "nothing new after that");
  r = await call(wallet, "GET", "/api/wallet?p=v1/passes/" + pt + "/" + full.code, { headers: auth });
  ok(r.status === 200 && r.headers["content-type"] === "application/vnd.apple.pkpass", "phone downloads the new card");

  r = await call(pass, "POST", "/pass/x?secret=" + faisal.secret, { body: { favourite: "Sunset walks", instagram: "@new.handle", show_socials: "on" } });
  ok(r.status === 303, "member saves what they share");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(/new\.handle/.test(r.body) && !/THEIR STAMPS/.test(r.body), "page shows new handle and hides stamps when switched off");
  // Importing the Inner Circle sign-up sheet.
  const rows = [
    { number: "1", full_name: "Faisal N", whatsapp: "+966 50 000 0001", wants: "Pottery", clocked_in: "2026-12-01" }, // same person as #1: updated
    { number: "7", full_name: "Someone Else", whatsapp: "+966500000007", wants: "", clocked_in: "2026-12-02" },     // #7 is Lama: skipped
    { number: "12", full_name: "leen zaher", whatsapp: "+966500000012", wants: "Smash Room", clocked_in: "2026-12-02" }, // new
    { number: "", full_name: "No Number", whatsapp: "", wants: "", clocked_in: "" }                                  // refused
  ];
  r = await A({ action: "member.import", rows });
  let imp = JSON.parse(r.body);
  ok(r.status === 200 && imp.created === 1 && imp.updated === 1 && imp.skipped.length === 2, "import adds new, updates the same person, skips clashes");
  ok(/already belongs to/.test(imp.skipped.map((s) => s.why).join(" ")), "a clash says who has the number");
  r = await A({ action: "member.import", rows });
  imp = JSON.parse(r.body);
  ok(imp.created === 0 && imp.updated === 2, "importing again never makes doubles");
  const ovImp = JSON.parse((await A({ action: "overview" })).body);
  const leen = ovImp.members.find((m) => m.number === 12), fN = ovImp.members.find((m) => m.number === 1);
  ok(leen && leen.name === "Leen Z." && leen.full_name === "leen zaher" && leen.whatsapp === "+966500000012" && leen.wants === "Smash Room", "imported member has card name, WhatsApp and what they want to try");
  ok(String(leen.clocked_in).slice(0, 10) === "2026-12-02", "imported member keeps their sign-up date");
  ok(fN.name === "Faisal N." && fN.whatsapp === "+966500000001" && String(fN.clocked_in).slice(0, 10) === "2026-12-01", "update keeps the card name and sets WhatsApp and date");
  r = await A({ action: "member.update", id: leen.id, name: "Leen Z.", full_name: "Leen Zaher", number: 12, whatsapp: "+966 55 111 2222", wants: "Smash Room", clocked_in: "2026-12-03" });
  const leen2 = JSON.parse((await A({ action: "overview" })).body).members.find((m) => m.number === 12);
  ok(r.status === 200 && leen2.full_name === "Leen Zaher" && leen2.whatsapp === "+966551112222" && String(leen2.clocked_in).slice(0, 10) === "2026-12-03", "edit changes WhatsApp and join date");

  // Automatic sync from the sign-up sheet (no sign-in, sync key instead).
  const ovSync = JSON.parse((await A({ action: "overview" })).body).sheetSync;
  ok(ovSync && ovSync.key.length === 32 && /\/api\/admin$/.test(ovSync.url) && ovSync.lastContact === null, "dashboard shows the sync key and address, not connected yet");
  const S = (body) => call(admin, "POST", "/api/admin", { body: Object.assign({ action: "sheet.sync" }, body) });
  r = await S({ key: "wrong-key", rows: [{ number: "40", full_name: "Nope" }] });
  ok(r.status === 401, "sync refuses a wrong key");
  r = await S({ rows: [{ number: "40", full_name: "Nope" }] });
  ok(r.status === 401, "sync refuses no key");
  const syncRows = [
    { number: "81", full_name: "Sara Ahmed", whatsapp: "", wants: "Padel", clocked_in: "2026-12-17" },              // new, no WhatsApp yet
    { number: "12", full_name: "Different Name", whatsapp: "+966 55 111 2222", wants: "Karaoke", clocked_in: "" },     // Leen by WhatsApp: nothing empty to fill
    { number: "7", full_name: "Someone Else", whatsapp: "+966500000077", wants: "", clocked_in: "" },                  // clash
    { number: "82", full_name: "", whatsapp: "", wants: "", clocked_in: "" }                                           // half-typed row
  ];
  r = await S({ key: ovSync.key, rows: syncRows });
  let sy = JSON.parse(r.body);
  const sst = (n) => sy.results.find((x) => String(x.number) === String(n)).status;
  ok(r.status === 200 && sst(81) === "added" && sst(12) === "same" && sst(7) === "clash" && sst(82) === "incomplete", "sync adds new, leaves the same person alone, skips clashes and half rows");
  let ovS = JSON.parse((await A({ action: "overview" })).body);
  const sara = ovS.members.find((m) => m.number === 81), leen3 = ovS.members.find((m) => m.number === 12);
  ok(sara && sara.name === "Sara A." && sara.wants === "Padel" && !sara.whatsapp && String(sara.clocked_in).slice(0, 10) === "2026-12-17", "synced member gets card name, date and what they want to try");
  ok(leen3.full_name === "Leen Zaher" && leen3.wants === "Smash Room", "sync never overwrites dashboard edits");
  ok(ovS.sheetSync.lastContact && ovS.sheetSync.lastAdded.names[0] === "CO-0081 Sara Ahmed" && ovS.sheetSync.skipped.length === 1 && ovS.sheetSync.skipped[0].number === 7, "dashboard shows the last sync, who was added and the clash");
  r = await S({ key: ovSync.key, rows: [{ number: "81", full_name: "Sara Ahmed", whatsapp: "+966 50 123 4567", wants: "Padel", clocked_in: "2026-12-17" }] });
  sy = JSON.parse(r.body);
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(sy.results[0].status === "filled" && ovS.members.find((m) => m.number === 81).whatsapp === "+966501234567" && ovS.members.filter((m) => m.number === 81).length === 1, "a later WhatsApp fills the gap without a double");
  ok(ovS.sheetSync.skipped.length === 1, "the clash stays listed after later syncs");
  const lama7 = ovS.members.find((m) => m.number === 7);
  await A({ action: "member.update", id: lama7.id, name: lama7.name, full_name: lama7.full_name || "", number: 77 });
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(ovS.sheetSync.skipped.length === 1 && /is free now/.test(ovS.sheetSync.skipped[0].why), "once the number is free, the clash says the sheet will add them");
  r = await S({ key: ovSync.key, rows: [{ number: "7", full_name: "Someone Else", whatsapp: "+966500000077", wants: "", clocked_in: "" }] });
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(JSON.parse(r.body).results[0].status === "added" && ovS.sheetSync.skipped.length === 0, "a retried row goes in and the clash disappears from the dashboard");
  const se = ovS.members.find((m) => m.number === 7);
  await A({ action: "member.update", id: se.id, name: se.name, full_name: "Someone Elsee" });
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(ovS.sheetSync.skipped.length === 0, "a small spelling change on the dashboard doesn't bring the clash back");
  await A({ action: "member.delete", id: ovS.members.find((m) => m.number === 7).id });
  await A({ action: "member.update", id: lama7.id, name: lama7.name, full_name: lama7.full_name || "", number: 7 });
  ovS = JSON.parse((await A({ action: "overview" })).body);

  // Deleting a member: stamps go with them, and the sheet sync doesn't add them back.
  const saraRow = ovS.members.find((m) => m.number === 81);
  r = await A({ action: "member.delete", id: saraRow.id });
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(r.status === 200 && !ovS.members.some((m) => m.number === 81), "delete removes the member from the dashboard");
  r = await A({ action: "member.delete", id: saraRow.id });
  ok(r.status === 404, "deleting twice says they're already gone");
  r = await S({ key: ovSync.key, rows: [{ number: "81", full_name: "Sara Ahmed", whatsapp: "+966 50 123 4567", wants: "Padel", clocked_in: "2026-12-17" }] });
  sy = JSON.parse(r.body);
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(sy.results[0].status === "removed" && !ovS.members.some((m) => m.number === 81), "the sheet sync doesn't bring a deleted member back");
  r = await call(admin, "POST", "/api/admin", { body: { action: "member.delete", id: 1 } });
  ok(r.status === 401, "deleting needs the dashboard sign-in");
  r = await S({ key: ovSync.key, rows: [{ number: "81", full_name: "Halla Ali", whatsapp: "+966551619999", wants: "", clocked_in: "2026-12-20" }] });
  sy = JSON.parse(r.body);
  ovS = JSON.parse((await A({ action: "overview" })).body);
  ok(sy.results[0].status === "added" && ovS.members.find((m) => m.number === 81).full_name === "Halla Ali", "a deleted number doesn't block someone else who has it in the sheet");
  r = await A({ action: "member.delete", id: ovS.members.find((m) => m.number === 81).id });
  r = await A({ action: "member.create", name: "No Number" });
  ok(r.status === 400 && /sign-up sheet/.test(r.body), "adding by hand needs the member number from the sheet, so it never takes the next sign-up's spot");
  r = await A({ action: "member.create", name: "Sara A.", full_name: "Sara Ahmed", number: 81 });
  ok(r.status === 200, "a deleted member's number can be added again by hand");
  r = await S({ key: ovSync.key, rows: [{ number: "81", full_name: "Sara Ahmed", whatsapp: "+966 50 123 4567", wants: "Padel", clocked_in: "2026-12-17" }] });
  ok(JSON.parse(r.body).results[0].status === "filled", "after re-adding by hand, the sync treats them as a member again");

  // A new photo gets a new address, so the member page never shows an old one.
  const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const photoSrc = async () => ((await call(member, "GET", "/m/x?ref=" + faisal.ref)).body.match(/class="photo" src="([^"]+)"/) || [null, ""])[1].replace(/&amp;/g, "&");
  const before = await photoSrc();
  await new Promise((ok2) => setTimeout(ok2, 5));
  const fRow = JSON.parse((await A({ action: "overview" })).body).members.find((m) => m.number === 1);
  r = await A({ action: "member.update", id: fRow.id, name: fRow.name, full_name: fRow.full_name, number: 1, photo: tiny });
  const after = await photoSrc();
  r = await A({ action: "member.update", id: fRow.id, name: fRow.name, full_name: fRow.full_name, number: 1, photo: tiny });
  const after2 = await photoSrc();
  ok(r.status === 200 && /&v=\d+$/.test(after) && before !== after && after2 !== after, "a new photo gets a new address on the member page, every time");
  r = await call(photo, "GET", after);
  ok(/immutable/.test(r.headers["cache-control"]) && r.headers["content-type"] === "image/png", "versioned photo can be kept; it's the new one");
  r = await call(photo, "GET", "/api/photo?c=" + faisal.code);
  ok(r.headers["cache-control"] === "no-cache", "a photo address without a version is always checked");

  // Nejaim's weird fact: set in the dashboard, shown on the public page, the
  // member's own page and the back of the Wallet card (with a notification).
  const { passJson } = require("../api/_lib/pass");
  const { passportView } = require("../api/_lib/passport");
  const dbq = require("../api/_lib/db").q;
  const ovF = JSON.parse((await A({ action: "overview" })).body);
  const fF = ovF.members.find((m) => m.number === 1);
  const cardBack = async (number) => {
    const row = (await dbq("select * from members where number = $1", [number]))[0];
    return passJson(await passportView(row), { passTypeId: "p", teamId: "t", origin: "https://test.local" }).storeCard.backFields;
  };
  let back = await cardBack(1);
  const factField = (b) => b.find((f) => f.key === "weird_fact");
  ok(factField(back) && /Coming soon/.test(factField(back).value) && /Flip your card/.test(factField(back).changeMessage), "card back has a weird-fact stand-in before one is written");
  ok(!fF.weird_fact && (await A({ action: "overview" })).body.indexOf('"weird_fact":null') > -1, "dashboard knows who has no weird fact yet");
  r = await A({ action: "member.update", id: fF.id, name: fF.name, full_name: fF.full_name, number: 1, weird_fact: "  Has   never once finished a cup of karak while it was hot.  " + "x".repeat(200) });
  const fF2 = JSON.parse((await A({ action: "overview" })).body).members.find((m) => m.number === 1);
  ok(r.status === 200 && fF2.weird_fact.startsWith("Has never once finished") && fF2.weird_fact.length === 140, "weird fact saves, tidied and capped at 140 characters");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(r.body.indexOf("NEJAIM’S WEIRD FACT") > -1 && r.body.indexOf("Has never once finished") > -1, "public page shows the weird fact");
  back = await cardBack(1);
  ok(factField(back).value.startsWith("Has never once finished"), "card back shows the weird fact");
  r = await call(pass, "GET", "/pass/" + fF2.secret + "?secret=" + fF2.secret);
  ok(r.body.indexOf("Has never once finished") > -1 && r.body.indexOf("Want it changed or hidden?") > -1, "member sees their weird fact on their own card page");
  r = await call(member, "GET", "/m/x?ref=" + lama.ref);
  ok(r.body.indexOf("WEIRD FACT") === -1, "no weird-fact box on a page without one");

  // Rare stamp flex: share of all members, held back while the event is still on.
  const memberTotal = ovF.members.length;
  await call(pass, "POST", "/pass/x?secret=" + faisal.secret, { body: { show_socials: "on", show_stamps: "on" } }); // an earlier check hid them
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(r.body.indexOf("Its rarity shows once the event ends") > -1 && r.body.indexOf('class="stamp-pct') === -1, "stamps from an event that's still on show no % yet");
  r = await A({ action: "event.create", name: "Old Night", icon: "LABRAT", place: "Jeddah",
    starts_at: new Date(now - 864e5 * 3).toISOString(), ends_at: new Date(now - 864e5 * 3 + 7200e3).toISOString() });
  const oldEv = JSON.parse((await A({ action: "overview" })).body).events.find((e) => e.name === "Old Night");
  await A({ action: "stamp.add", member_id: faisal.id, event_id: oldEv.id });
  const expect = require("../api/_lib/util").rarity(1, memberTotal);
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  const cls = expect.tier === "Ultra rare" ? " ultra" : expect.tier === "Rare" ? " rare" : "";
  ok(r.body.indexOf('<span class="stamp-pct' + cls + '">' + expect.text + "</span>") > -1 && r.body.indexOf(expect.text + " of members</b> have this stamp" + (expect.tier ? " · " + expect.tier : "") + ".") > -1,
    "a finished event's stamp shows its % (" + expect.text + " of " + memberTotal + " members)");
  back = await cardBack(1);
  const rarest = back.find((f) => f.key === "rarest");
  ok(rarest && rarest.value === "Old Night · " + expect.text + " of members have it" + (expect.tier ? " · " + expect.tier : "") && !rarest.changeMessage, "card back names the rarest stamp, without a notification");
  ok(/Collect a few/.test((await cardBack(81)).find((f) => f.key === "rarest").value), "a member with no finished stamps gets the stand-in line");
  const U2 = require("../api/_lib/util");
  ok(U2.rarity(0.4, 100).text === "<1%" && U2.rarity(5, 100).tier === "Ultra rare" && U2.rarity(6, 100).tier === "Rare" && U2.rarity(15, 100).tier === "Rare" && U2.rarity(16, 100).tier === "", "rarity labels: <1%, Ultra rare to 5%, Rare to 15%");

  // Change an event's stamp: an event left on a removed stand-in drawing shows the
  // red ring until it's switched to Lab Rat; then the member page shows the artwork.
  await dbq("update events set icon = 'COFFEE' where name = 'Old Night'");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(r.body.indexOf("/assets/passport/ring-red.png") > -1, "an event on a removed stand-in stamp shows the plain red ring");
  r = await A({ action: "event.stamp", id: oldEv.id, icon: "NOPE" });
  ok(r.status === 400, "changing to an unknown stamp is refused");
  r = await A({ action: "event.stamp", id: oldEv.id, icon: "LABRAT" });
  ok(r.status === 200 && JSON.parse(r.body).updated === 1, "event stamp changed to Lab Rat; the 1 member with it gets a card update");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(r.body.indexOf("/assets/passport/ring-red.png") === -1 && r.body.indexOf("/assets/passport/stamps/labrat.png") > -1, "member page now shows the Lab Rat artwork");

  // Sending cards: links always point at the public site, "sent" is remembered,
  // and the dashboard never answers on the public site.
  const ovSend = JSON.parse((await A({ action: "overview" })).body);
  ok(ovSend.publicOrigin === "https://www.weareclockedout.com", "dashboard links use the public site");
  const mSend = ovSend.members.find((m) => m.number === 1);
  ok(mSend.card_sent_at === null, "a member starts as card not sent");
  r = await A({ action: "member.sent", id: mSend.id });
  ok(r.status === 200 && JSON.parse(r.body).card_sent_at, "tapping Send card on WhatsApp marks the card as sent");
  ok(JSON.parse((await A({ action: "overview" })).body).members.find((m) => m.number === 1).card_sent_at, "sent stays marked");
  r = await call(admin, "POST", "/api/admin", { body: { action: "overview" }, headers: { cookie: adminCookie, host: "www.weareclockedout.com" } });
  ok(r.status === 404, "dashboard doesn't answer on www.weareclockedout.com");
  r = await call(admin, "POST", "/api/admin", { body: { action: "login", password: "x" }, headers: { host: "weareclockedout.com" } });
  ok(r.status === 404, "dashboard sign-in doesn't answer on weareclockedout.com");
  const vj = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../vercel.json"), "utf8"));
  ok((vj.redirects || []).some((x) => x.source === "/admin" && /app\.weareclockedout\.com\/admin/.test(x.destination)), "weareclockedout.com/admin sends you to app.weareclockedout.com/admin");

  console.log("\nAll passport checks passed.");
})().catch((e) => { console.error(e); process.exit(1); });
