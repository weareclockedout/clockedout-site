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
  ok(ov.builtIns.map((x) => x.key).join() === "LABRAT,HELP,HELPGOLD,QUEST,QUESTGOLD" && ov.builtIns.filter((x) => !x.byHand).length === 1, "Lab Rat, Helping Hand, Sidequest and their golds are built in; only Lab Rat is for events");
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

  // ---- Tiers, RSVPs, visas and invite links (2026-12-20) ----
  const visaApi = require("../api/visa");
  const dbq2 = async (t, p) => (await pg.query(t, p || [])).rows;
  r = await A({ action: "member.create", name: "Nour K.", full_name: "Nour Khalid", number: 120, clocked_in: "2027-01-10", whatsapp: "+966500000120" });
  ok(r.status === 200, "a member who joined after the cut-off is created");
  let ovT = JSON.parse((await A({ action: "overview" })).body);
  const nour = ovT.members.find((m) => m.number === 120), fz = ovT.members.find((m) => m.number === 1);
  ok(fz.tier === "inner" && nour.tier === "member", "tiers: signed up by 6 Jan = Inner Circle, after = Member");
  r = await A({ action: "event.create", name: "Launch Night", icon: "LABRAT", place: "Jeddah", capacity: 40, visas_on: true,
    starts_at: new Date(Date.now() + 2 * 3600e3).toISOString(), ends_at: new Date(Date.now() + 5 * 3600e3).toISOString() });
  ok(r.status === 200, "event with capacity and visas created");
  ovT = JSON.parse((await A({ action: "overview" })).body);
  const launch = ovT.events.find((e) => e.name === "Launch Night");
  ok(launch.capacity === 40 && launch.visas_on && launch.rsvp_open && launch.going === 0, "event keeps capacity, visas on, RSVPs on");

  const P = (m, body) => call(pass, "POST", "/pass/" + m.secret + "?secret=" + m.secret, { body });
  const G = async (m) => (await call(pass, "GET", "/pass/" + m.secret + "?secret=" + m.secret)).body;
  let page = await G(fz);
  ok(/★ INNER CIRCLE/.test(page) && /COMING UP/.test(page) && /LAUNCH NIGHT/.test(page) && /I’m in/.test(page) && /VISAS LEFT · 6 \/ 6/.test(page), "Inner Circle card page: tier, Coming up, I'm in, 6 visas");
  ok(/>MEMBER</.test(await G(nour)) && /VISAS LEFT · 3 \/ 3/.test(await G(nour)), "Member card page: tier and 3 visas");
  r = await P(fz, { do: "rsvp", event_id: String(launch.id), going: "1" });
  ok(r.status === 303 && /m=in/.test(r.headers.location), "tapping I'm in saves the RSVP");
  ok(/YOU’RE IN/.test(await G(fz)), "card page shows You're in");
  await P(nour, { do: "rsvp", event_id: String(launch.id), going: "0" });

  r = await P(fz, { do: "visa", event_id: String(launch.id), guest_name: "Sara", guest_whatsapp: "0551234567" });
  ok(/m=asked/.test(r.headers.location), "Faisal asks for a visa for Sara (waiting for approval)");
  r = await P(fz, { do: "visa", event_id: String(launch.id), guest_name: "Sara", guest_whatsapp: "+966551234567" });
  ok(/e=/.test(r.headers.location) && /already/.test(decodeURIComponent(r.headers.location)), "the same guest can't get two visas for one event");
  r = await P(fz, { do: "visa", event_id: String(launch.id), guest_name: "Nour", guest_whatsapp: "+966500000120" });
  ok(/member/.test(decodeURIComponent(r.headers.location)), "a member's number can't get a visa");
  for (const n of [1, 2, 3]) await P(nour, { do: "visa", event_id: String(launch.id), guest_name: "Guest" + n, guest_whatsapp: "+96655000000" + n });
  r = await P(nour, { do: "visa", event_id: String(launch.id), guest_name: "Guest4", guest_whatsapp: "+966550000004" });
  ok(/e=/.test(r.headers.location), "a Member can't ask for a 4th visa this quarter");
  ok(/Waiting for approval/.test(await G(fz)), "card page shows Waiting for approval");

  ovT = JSON.parse((await A({ action: "overview" })).body);
  let waiting = ovT.visas.filter((v) => v.state === "waiting");
  ok(waiting.length === 4 && ovT.visaMode === "approve", "dashboard lists 4 visas waiting, approve mode");
  const saraV = waiting.find((v) => v.guest_name === "Sara");
  ok(saraV.code === "V-0001-1" && saraV.allowance.total === 6, "visa numbers carry the sponsor's number (V-0001-1)");
  r = await A({ action: "visa.decide", id: saraV.id, approve: true });
  ok(r.status === 200, "founder approves Sara's visa");
  r = await A({ action: "visa.decide", id: saraV.id, approve: false });
  ok(r.status === 400, "a decided visa can't be decided again");
  const g1 = waiting.find((v) => v.guest_name === "Guest1");
  await A({ action: "visa.decide", id: g1.id, approve: false });
  ok(/Not this time/.test(await G(nour)), "a declined visa shows Not this time");
  ok(/VISAS LEFT · 3 \/ 3/.test(await G(nour)), "a declined visa doesn't count toward the member's visas");
  page = await G(fz);
  ok(/Send Sara the visa/.test(page) && /wa\.me\/966551234567/.test(page), "approved visa: Send Sara the visa on WhatsApp");

  const V = (token, method, body) => call(visaApi, method || "GET", "/v/" + token + "?token=" + token, { body });
  r = await V(saraV.token);
  ok(r.status === 200 && /VISA · SINGLE ENTRY/.test(r.body) && /SARA/.test(r.body) && /I agree/.test(r.body) && !/<svg/.test(r.body), "visa page: green visa, consent first, no QR yet");
  r = await V(saraV.token, "POST", { consent: "on" });
  ok(r.status === 303, "guest ticks consent");
  r = await V(saraV.token);
  ok(/<svg/.test(r.body) && /GUEST OF FAISAL N\./.test(r.body), "visa page now shows the QR code");
  fs.writeFileSync("/tmp/visa-page.html", r.body);
  r = await V(g1.token);
  ok(/NOT READY/.test(r.body), "a declined visa's page says it wasn't issued");

  const vl = JSON.parse((await H({ action: "lookup", ref: "https://test.local/v/" + saraV.token, event_id: launch.id })).body);
  ok(vl.visa && vl.visa.state === "valid" && !vl.visa.wrong_event && vl.visa.consent, "scanner reads the visa QR: valid tonight");
  const vw = JSON.parse((await H({ action: "lookup", ref: "V-1-1", event_id: st.events[0].id })).body);
  ok(vw.visa && vw.visa.wrong_event, "typed visa number works; flags a visa for another event");
  r = await H({ action: "visa.checkin", id: vl.visa.id });
  ok(r.status === 200, "host lets Sara in");
  r = await H({ action: "visa.checkin", id: vl.visa.id });
  ok(r.status === 400, "the visa can't be used twice");
  ok(JSON.parse((await H({ action: "lookup", ref: "V-0001-1", event_id: launch.id })).body).visa.state === "used", "scanner now shows the visa as used");
  ok(/USED · CHECKED IN/.test((await V(saraV.token)).body), "guest's visa page shows Used");
  ok(JSON.parse((await H({ action: "lookup", ref: "CO-0001", event_id: launch.id })).body).member.tier === "inner", "member scan includes their tier");

  ovT = JSON.parse((await A({ action: "overview" })).body);
  const l2 = ovT.events.find((e) => e.name === "Launch Night");
  ok(l2.going === 1 && l2.not_going === 1 && l2.guests === 1 && l2.guests_in === 1 && l2.guests_waiting === 2, "head count: 1 member, 1 can't, 1 guest (checked in), 2 visas waiting");
  const gl = JSON.parse((await A({ action: "event.guests", id: launch.id })).body);
  ok(gl.rsvps.length === 2 && gl.visas.length === 3, "Who's coming lists members and visa guests");
  r = await A({ action: "event.settings", id: launch.id, capacity: "60", visas_on: false, rsvp_open: true });
  ok(r.status === 200, "event settings saved");
  ok(!/BRING A GUEST/.test(await G(fz)), "visas switched off: no Bring a guest on the card page");
  await A({ action: "event.settings", id: launch.id, capacity: "60", visas_on: true, rsvp_open: true });

  await A({ action: "visa.mode", mode: "auto" });
  r = await P(fz, { do: "visa", event_id: String(launch.id), guest_name: "Omar", guest_whatsapp: "+966550000099" });
  ok(/m=approved/.test(r.headers.location), "Just tell me mode: a visa is approved straight away");
  await A({ action: "visa.mode", mode: "approve" });

  // Invite links
  r = await A({ action: "invite.create", first_name: "Rana", days: 7 });
  const inv = JSON.parse(r.body).invite;
  ok(r.status === 200 && /\/join\//.test(inv.link) && inv.state === "open", "invite link made");
  const J = (token, method, body) => call(visaApi, method || "GET", "/join/" + token + "?join=1&token=" + token, { body });
  r = await J(inv.token);
  ok(r.status === 200 && /HI RANA/.test(r.body) && /TEST SITE/.test(r.body), "invite page greets Rana (test site: nothing sent to the sheet)");
  r = await J(inv.token, "POST", { fullName: "Rana Saleh", whatsapp: "0551112222", email: "nope" });
  ok(/Add an email/.test(r.body), "invite form checks the email");
  r = await J(inv.token, "POST", { fullName: "Rana Saleh", whatsapp: "0551112222", email: "rana@example.com", consent: "on" });
  ok(/YOU’RE IN/.test(r.body), "Rana joins through her invite");
  r = await J(inv.token);
  ok(/ALREADY IN/.test(r.body), "the invite only works once");
  ok((await A({ action: "invite.revoke", id: inv.id })).status === 400, "a used invite can't be switched off");
  const inv2 = JSON.parse((await A({ action: "invite.create", first_name: "Late", days: 1 })).body).invite;
  await dbq2("update invites set expires_at = now() - interval '1 hour' where id = $1", [inv2.id]);
  ok(/EXPIRED/.test((await J(inv2.token)).body), "an expired invite stops working");
  const inv3 = JSON.parse((await A({ action: "invite.create", first_name: "Off", days: 7 })).body).invite;
  await A({ action: "invite.revoke", id: inv3.id });
  ok(/SWITCHED OFF/.test((await J(inv3.token)).body), "a switched-off invite stops working");
  ovT = JSON.parse((await A({ action: "overview" })).body);
  ok(ovT.invites.find((i) => i.first_name === "Rana").state === "used", "dashboard shows Rana's invite as Joined");
  fs.writeFileSync("/tmp/card-page.html", await G(fz));


  // ---- Booking slots at stations, the Live tab, the summary email, card colour (2026-12-21) ----
  ovT = JSON.parse((await A({ action: "overview" })).body);
  const lamaB = ovT.members.find((m) => m.number === 7), leenB = ovT.members.find((m) => m.number === 12), saraB = ovT.members.find((m) => m.number === 81);
  const fzB = ovT.members.find((m) => m.number === 1), nourB = ovT.members.find((m) => m.number === 120);
  const base = Math.floor((Date.now() + 3 * 3600e3) / 60000) * 60000;
  const at = (min) => new Date(base + min * 60000).toISOString();
  r = await A({ action: "event.create", name: "Workshop Night", icon: "LABRAT", place: "Jeddah", starts_at: at(-30), ends_at: at(240) });
  ok(r.status === 200, "workshop event created");
  ovT = JSON.parse((await A({ action: "overview" })).body);
  const wn = ovT.events.find((e) => e.name === "Workshop Night");
  r = await A({ action: "station.save", event_id: wn.id, name: "Pottery", host_name: "Partner studio", price: "SAR 150", icon: art.key });
  ok(r.status === 200, "station added with its own stamp");
  const potId = JSON.parse(r.body).id;
  const cofId = JSON.parse((await A({ action: "station.save", event_id: wn.id, name: "Coffee cupping", price: "SAR 60" })).body).id;
  ok((await A({ action: "slot.add", station_id: potId, starts_at: at(0), minutes: 60, capacity: 1 })).status === 200, "slot added: Pottery, 1 seat");
  ok((await A({ action: "slot.add", station_id: potId, starts_at: at(60), minutes: 60, capacity: 2 })).status === 200, "second Pottery slot added");
  ok((await A({ action: "slot.add", station_id: cofId, starts_at: at(30), minutes: 60, capacity: 2 })).status === 200, "Coffee slot added (overlaps the first Pottery slot)");
  r = await A({ action: "slot.add", station_id: potId, starts_at: at(30), minutes: 30, capacity: 4 });
  ok(r.status === 400 && /overlaps/.test(r.body), "two slots at the same station can't overlap");
  let sts = JSON.parse((await A({ action: "event.stations", id: wn.id })).body).stations;
  const pot1 = sts[0].slots[0].id, pot2 = sts[0].slots[1].id, cof1 = sts[1].slots[0].id;
  ovT = JSON.parse((await A({ action: "overview" })).body);
  const wn2 = ovT.events.find((e) => e.name === "Workshop Night");
  ok(wn2.stations === 2 && wn2.seats === 5, "overview counts 2 stations and 5 seats");
  ok(ovT.events.find((e) => e.id === potId).parent_id === wn.id, "a station is an event inside the main event");

  r = await P(fzB, { do: "book", slot_id: String(pot1) });
  ok(/m=booked/.test(r.headers.location), "Faisal books Pottery (the only seat)");
  r = await P(nourB, { do: "book", slot_id: String(pot1) });
  ok(/m=waitlist/.test(r.headers.location), "Nour joins the waitlist: it's full");
  r = await P(fzB, { do: "book", slot_id: String(cof1) });
  ok(/e=/.test(r.headers.location) && /clashes/.test(decodeURIComponent(r.headers.location)), "Faisal can't book a Coffee time that clashes with his Pottery time");
  r = await P(lamaB, { do: "book", slot_id: String(cof1) });
  ok(/m=booked/.test(r.headers.location), "Lama books Coffee");
  r = await P(lamaB, { do: "book", slot_id: String(cof1) });
  ok(/already/.test(decodeURIComponent(r.headers.location)), "booking the same time twice is refused");
  page = await G(fzB);
  ok(/✓ BOOKED/.test(page) && /CLASHES/.test(page) && /PAY ON THE DAY · <span class="price"><span class="sar" role="img" aria-label="SAR"><\/span>150<\/span>/.test(page) && /Can’t make it/.test(page), "card page: booked, clash greyed out, price, Can't make it");
  ok(/WAITLIST #1/.test(await G(nourB)), "Nour sees she's number 1 on the waitlist");

  const fzPot = (await dbq2("select id from bookings where member_id = $1 and slot_id = $2 and status = 'booked'", [fzB.id, pot1]))[0];
  r = await P(fzB, { do: "cancel", booking_id: String(fzPot.id) });
  ok(/m=cancelled/.test(r.headers.location), "Faisal cancels for free");
  const nourBk = (await dbq2("select status, moved_up_at from bookings where member_id = $1 and slot_id = $2 and status <> 'cancelled'", [nourB.id, pot1]))[0];
  ok(nourBk.status === "booked" && nourBk.moved_up_at, "Nour moves up from the waitlist automatically");
  ok((await dbq2("select booked from slots where id = $1", [pot1]))[0].booked === 1, "the seat count stays right (1 of 1)");
  ok(/Moved up from the waitlist/.test(await G(nourB)), "Nour's card page says she moved up");

  r = await A({ action: "slot.update", id: pot1, capacity: 0 });
  ok(r.status === 400, "seats must be at least 1");
  r = await P(leenB, { do: "book", slot_id: String(pot1) });
  ok(/m=waitlist/.test(r.headers.location), "Leen waits for Pottery 1");
  r = await A({ action: "slot.update", id: pot1, capacity: 2 });
  ok(r.status === 200 && JSON.parse(r.body).moved === 1, "adding a seat moves Leen up from the waitlist");
  r = await P(fzB, { do: "book", slot_id: String(pot2) });
  ok(/m=booked/.test(r.headers.location), "Faisal books the later Pottery time");
  const fzPot2 = (await dbq2("select id from bookings where member_id = $1 and slot_id = $2 and status = 'booked'", [fzB.id, pot2]))[0];
  r = await P(fzB, { do: "change", booking_id: String(fzPot2.id), slot_id: String(pot1) });
  ok(/e=/.test(r.headers.location) && /filled up/.test(decodeURIComponent(r.headers.location)), "changing to a full time is refused, and he keeps his seat");
  ok((await dbq2("select status from bookings where id = $1", [fzPot2.id]))[0].status === "booked", "his seat is kept");
  await A({ action: "slot.update", id: pot1, capacity: 3 });
  r = await P(fzB, { do: "change", booking_id: String(fzPot2.id), slot_id: String(pot1) });
  ok(/m=changed/.test(r.headers.location), "Faisal changes to the earlier time once there's a seat");
  const cnt = await dbq2("select id, booked from slots where id in ($1, $2) order by id", [pot1, pot2]);
  ok(cnt[0].booked === 3 && cnt[1].booked === 0, "seat counts follow the change (3 and 0)");

  // Two people tapping the last seat at once: only one gets it.
  ok((await A({ action: "slot.add", station_id: cofId, starts_at: at(150), minutes: 30, capacity: 1 })).status === 200, "a 1-seat Coffee time");
  sts = JSON.parse((await A({ action: "event.stations", id: wn.id })).body).stations;
  const cofLast = sts[1].slots[1].id;
  const [x1, x2] = await Promise.all([P(saraB, { do: "book", slot_id: String(cofLast) }), P(leenB, { do: "book", slot_id: String(cofLast) })]);
  const got = [x1, x2].map((x) => /m=booked/.test(x.headers.location));
  ok(got.filter(Boolean).length === 1 && (await dbq2("select booked from slots where id = $1", [cofLast]))[0].booked === 1, "two people tap the last seat at once: one books, one waits");

  // Inner Circle books first; Members 24 hours later.
  await A({ action: "event.booking", id: wn.id, book_from: new Date(Date.now() - 3600e3).toISOString() });
  r = await P(nourB, { do: "book", slot_id: String(cof1) });
  ok(/opens for you/.test(decodeURIComponent(r.headers.location)), "a Member can't book yet: Inner Circle goes first");
  ok(/Inner Circle members book first/.test(await G(nourB)), "Nour's page says when booking opens for her");
  r = await P(saraB, { do: "book", slot_id: String(pot2) });
  ok(/m=booked/.test(r.headers.location), "an Inner Circle member can book now");
  await A({ action: "event.booking", id: wn.id, book_from: "" });

  // Live tab
  let live = JSON.parse((await A({ action: "event.live", id: wn.id })).body);
  ok(live.stations.length === 2 && live.totals.booked >= 5 && live.activity.some((a) => a.kind === "moved_up"), "Live: stations, seats and the move-up in the activity feed");

  // Host scanner at a station: booking, Paid, and the station's own stamp
  const hs = JSON.parse((await H({ action: "state" })).body);
  const potEv = hs.events.find((e) => e.id === potId);
  ok(potEv && potEv.name === "Workshop Night · Pottery", "the scanner lists the station as Workshop Night · Pottery");
  let lk = JSON.parse((await H({ action: "lookup", ref: "CO-0120", event_id: potId })).body);
  ok(lk.bookings && lk.bookings[0].status === "booked" && !lk.bookings[0].paid, "scanning Nour at Pottery shows her booking, not paid yet");
  r = await H({ action: "booking.paid", id: lk.bookings[0].id, method: "cash" });
  ok(r.status === 200, "host marks Nour paid by cash");
  r = await H({ action: "stamp", member_id: lk.member.id, event_id: potId });
  ok(JSON.parse(r.body).added, "Nour gets the Pottery stamp when scanned there");
  lk = JSON.parse((await H({ action: "lookup", ref: "CO-0007", event_id: potId })).body);
  ok(lk.bookings && lk.bookings.length === 0, "Lama isn't booked at Pottery: walk-in");
  live = JSON.parse((await A({ action: "event.live", id: wn.id })).body);
  ok(live.totals.checkedIn === 1 && live.totals.cash === 1, "Live counts 1 checked in, 1 paid cash");
  ok((await A({ action: "station.delete", id: potId })).status === 400, "a station that gave stamps can't be removed");
  ok((await A({ action: "slot.delete", id: cof1 })).status === 400, "a time with bookings can't be removed");
  ok((await A({ action: "event.delete", id: wn.id })).status === 400, "an event whose station gave stamps can't be deleted");

  // Daily summary email
  let sp = JSON.parse((await A({ action: "summary.preview" })).body);
  ok(sp.count > 5 && /WORKSHOP NIGHT/.test(sp.text) && /moved up from the waitlist/.test(sp.text) && /Seats now/.test(sp.text) && !sp.emailReady, "summary preview lists what happened and the seats now");
  r = await A({ action: "summary.send" });
  ok(r.status === 400 && /RESEND_API_KEY/.test(r.body), "without email connected, sending says what's missing");
  const realFetch = global.fetch;
  let sentBody = null;
  global.fetch = async (url, o) => { sentBody = JSON.parse(o.body); return { ok: true, status: 200, text: async () => "" }; };
  process.env.RESEND_API_KEY = "test-key";
  r = await A({ action: "summary.send" });
  ok(r.status === 200 && JSON.parse(r.body).sent && sentBody.to[0] === "faisal@weareclockedout.com" && /changes since the last summary/.test(sentBody.subject), "summary emailed to faisal@weareclockedout.com");
  sp = JSON.parse((await A({ action: "summary.preview" })).body);
  ok(sp.count === 0, "after sending, nothing is left for the next summary");
  r = await call(admin, "GET", "/api/admin?action=summary.cron");
  ok(r.status === 401, "the scheduled summary needs Vercel's secret");
  process.env.CRON_SECRET = "cron-test-secret";
  r = await call(admin, "GET", "/api/admin?action=summary.cron", { headers: { authorization: "Bearer cron-test-secret", host: "www.weareclockedout.com" } });
  ok(r.status === 200, "the 9pm scheduled summary runs (even on the public address)");
  global.fetch = realFetch; delete process.env.RESEND_API_KEY;

  // Card colour: red by default, white if the member picks it
  page = await G(fzB);
  ok(/card-preview red/.test(page) && /YOUR CARD COLOUR/.test(page) && /value="red" checked/.test(page), "card page: red card by default, colour picker shown");
  r = await P(fzB, { do: "colour", colour: "white" });
  ok(/m=colour/.test(r.headers.location), "Faisal picks the white card");
  page = await G(fzB);
  ok(!/card-preview red/.test(page) && /value="white" checked/.test(page), "his card page now shows the white card");
  for (const th of ["red", "white", ""]) {
    r = await call(photo, "GET", "/api/photo?c=" + fzB.code + "&strip=1" + (th ? "&theme=" + th : ""));
    ok(r.status === 200 && /png/.test(r.headers["content-type"]), "stamp picture renders" + (th ? " in " + th : " in his own colour"));
  }
  fs.writeFileSync("/tmp/card-page-booking.html", await G(nourB));
  // WhatsApp as a social: opt-in, separate from the private sign-up number.
  const q = dbq2, one = async (t, p) => (await dbq2(t, p))[0];
  await q("update members set whatsapp = '+966500000001', whatsapp_public = null where id = $1", [faisal.id]);
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(!/966500000001|wa\.me/.test(r.body), "private sign-up WhatsApp never shows on the public page");
  r = await call(pass, "GET", "/pass/x?secret=" + faisal.secret);
  ok(/name="whatsapp_public"/.test(r.body) && !/966500000001/.test(r.body), "card page has an empty WhatsApp box, not prefilled from the sheet");
  r = await call(pass, "POST", "/pass/x?secret=" + faisal.secret, { body: { instagram: "@new.handle", whatsapp_public: "not a number", show_socials: "on", show_stamps: "on" } });
  ok(r.status === 303 && /e=/.test(r.headers.location) && /#share$/.test(r.headers.location), "a wrong WhatsApp number is refused with a message");
  ok(!(await one("select whatsapp_public from members where id = $1", [faisal.id])).whatsapp_public, "nothing saved after a wrong number");
  r = await call(pass, "POST", "/pass/x?secret=" + faisal.secret, { body: { instagram: "@new.handle", whatsapp_public: "053 193 4016", show_socials: "on", show_stamps: "on" } });
  ok(r.status === 303 && /m=saved/.test(r.headers.location), "member adds their WhatsApp");
  ok((await one("select whatsapp_public from members where id = $1", [faisal.id])).whatsapp_public === "+966531934016", "05 number saved as +9665...");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(/href="https:\/\/wa\.me\/966531934016"/.test(r.body) && />WhatsApp<span>\+966531934016<\/span>/.test(r.body) && /@new\.handle/.test(r.body), "public page shows WhatsApp with the other socials");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref + "&vcard=1");
  ok(/TEL;type=CELL:\+966531934016/.test(r.body) && !/URL;type=WhatsApp/.test(r.body), "Save contact includes the WhatsApp number");
  await call(pass, "POST", "/pass/x?secret=" + faisal.secret, { body: { instagram: "@new.handle", whatsapp_public: "+966531934016", show_stamps: "on" } });
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(!/wa\.me/.test(r.body), "hiding socials hides WhatsApp too");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref + "&vcard=1");
  ok(!/TEL/.test(r.body), "and leaves it out of Save contact");
  await call(pass, "POST", "/pass/x?secret=" + faisal.secret, { body: { instagram: "@new.handle", whatsapp_public: "", show_socials: "on", show_stamps: "on" } });
  ok(!(await one("select whatsapp_public from members where id = $1", [faisal.id])).whatsapp_public, "emptying the box removes it");

  // ---- Gender (private, dashboard only) and who an event or station is for (2026-12-21) ----
  const d1 = async (t, p) => (await dbq2(t, p))[0];
  let ovG = JSON.parse((await A({ action: "overview" })).body);
  const gM = (n) => ovG.members.find((m) => m.number === n);
  const lamaG = gM(7), leenG = gM(12), fzG = gM(1), nourG = gM(120);
  await dbq2("update members set full_name = 'Lama Ahmed', whatsapp = '+966500000007' where id = $1", [lamaG.id]);
  lamaG.full_name = "Lama Ahmed"; lamaG.whatsapp = "+966500000007";
  r = await S({ key: ovSync.key, rows: [{ number: "7", full_name: lamaG.full_name, whatsapp: lamaG.whatsapp || "", wants: "", clocked_in: "", gender: "Female" }] });
  ok(JSON.parse(r.body).results[0].status === "filled" && (await d1("select gender from members where id = $1", [lamaG.id])).gender === "female", "the sheet's Gender column sets a member's gender");
  r = await S({ key: ovSync.key, rows: [{ number: "7", full_name: lamaG.full_name, whatsapp: lamaG.whatsapp || "", wants: "", clocked_in: "", gender: "" }] });
  ok(JSON.parse(r.body).results[0].status === "same" && (await d1("select gender from members where id = $1", [lamaG.id])).gender === "female", "an empty Gender cell changes nothing");
  r = await S({ key: ovSync.key, rows: [{ number: "990", full_name: "Rana Test", whatsapp: "+966500000990", wants: "", clocked_in: "2026-12-20", gender: "F" }] });
  ok(JSON.parse(r.body).results[0].status === "added" && (await d1("select gender from members where number = 990", [])).gender === "female", "a new sign-up arrives with their gender");
  r = await A({ action: "member.update", id: leenG.id, name: leenG.name, full_name: leenG.full_name, number: leenG.number, whatsapp: leenG.whatsapp, wants: leenG.wants,
    favourite: leenG.favourite, instagram: leenG.instagram, snapchat: leenG.snapchat, tiktok: leenG.tiktok, weird_fact: leenG.weird_fact, gender: "male" });
  ok(r.status === 200 && JSON.parse((await A({ action: "overview" })).body).members.find((m) => m.id === leenG.id).gender === "male", "gender can be set in the dashboard's member form");
  await dbq2("update members set gender = 'male' where id = $1", [fzG.id]);
  await dbq2("update members set gender = null where id = $1", [nourG.id]);

  // Gender never shows on anything a member, a scanner or the public sees.
  const noGender = (html) => !/\bfemale\b|\bmale\b|gender/i.test(html);
  ok(noGender(await G(lamaG)) && noGender((await call(member, "GET", "/m/x?ref=" + lamaG.ref)).body) && noGender((await call(member, "GET", "/m/x?ref=" + lamaG.ref + "&vcard=1")).body),
    "gender isn't on the card page, the public page or Save contact");
  r = await H({ action: "lookup", ref: "CO-0007" });
  ok(noGender(JSON.stringify(JSON.parse(r.body).member)), "gender isn't in the scanner's member details");

  const soonH = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  ok((await A({ action: "event.create", name: "Women Night", icon: "LABRAT", audience: "women", visas_on: true, starts_at: soonH(2), ends_at: soonH(5) })).status === 200, "women-only event created");
  ok((await A({ action: "event.create", name: "Men Night", icon: "LABRAT", audience: "men", starts_at: soonH(2), ends_at: soonH(5) })).status === 200, "men-only event created");
  ok((await A({ action: "event.create", name: "Mixed Night", icon: "LABRAT", audience: "nonsense", starts_at: soonH(2), ends_at: soonH(6) })).status === 200, "mixed event created");
  ovG = JSON.parse((await A({ action: "overview" })).body);
  const wNight = ovG.events.find((e) => e.name === "Women Night"), mNight = ovG.events.find((e) => e.name === "Men Night"), xNight = ovG.events.find((e) => e.name === "Mixed Night");
  ok(wNight.audience === "women" && mNight.audience === "men" && xNight.audience === "mixed", "events keep who they're for (anything unknown is mixed)");

  let gp = await G(lamaG);
  ok(/>WOMEN NIGHT</.test(gp) && /aud-women">WOMEN ONLY/.test(gp) && !/>MEN NIGHT</.test(gp) && />MIXED NIGHT</.test(gp) && /aud-mixed">MIXED</.test(gp), "a woman sees the women-only and mixed events, labelled, not the men-only one");
  gp = await G(fzG);
  ok(!/>WOMEN NIGHT</.test(gp) && />MEN NIGHT</.test(gp) && /aud-men">MEN ONLY/.test(gp), "a man sees the men-only event, not the women-only one");
  gp = await G(nourG);
  ok(/>WOMEN NIGHT</.test(gp) && />MEN NIGHT</.test(gp), "a member with no gender set sees both");
  r = await P(fzG, { do: "rsvp", event_id: String(wNight.id), going: "1" });
  ok(/e=/.test(r.headers.location) && /women%20only/.test(r.headers.location), "a man can't tap I'm in for a women-only event");
  r = await P(lamaG, { do: "rsvp", event_id: String(wNight.id), going: "1" });
  ok(/m=in/.test(r.headers.location), "a woman can");
  await P(nourG, { do: "rsvp", event_id: String(wNight.id), going: "1" });
  r = await P(fzG, { do: "visa", event_id: String(wNight.id), guest_name: "Omar", guest_whatsapp: "+966500000555" });
  ok(/e=/.test(r.headers.location), "a man can't ask for a visa to a women-only event");
  gp = await G(lamaG);
  ok(/your guest needs to be a woman too/.test(gp), "the visa box says the guest must be a woman too");
  ovG = JSON.parse((await A({ action: "overview" })).body);
  const wNight2 = ovG.events.find((e) => e.id === wNight.id);
  ok(wNight2.going === 2 && wNight2.going_women === 1 && wNight2.going_men === 0, "head count splits women and men (one not set)");
  const gGuests = JSON.parse((await A({ action: "event.guests", id: wNight.id })).body).rsvps;
  ok(gGuests.find((x) => x.id === lamaG.id).gender === "female" && gGuests.find((x) => x.id === nourG.id).gender === null, "Who's coming has each member's gender for the dashboard");
  ok(JSON.parse((await H({ action: "lookup", ref: "CO-0001", event_id: wNight.id })).body).audience_note === "Check before stamping: this is women only.", "scanner warns the host when a member doesn't fit the event");
  ok(JSON.parse((await H({ action: "lookup", ref: "CO-0007", event_id: wNight.id })).body).audience_note === null, "no warning when they do");

  // Stations: each can be mixed, women only or men only at a mixed event; at a women-only event they follow it.
  const potW = JSON.parse((await A({ action: "station.save", event_id: xNight.id, name: "Pottery", audience: "women" })).body).id;
  const footM = JSON.parse((await A({ action: "station.save", event_id: xNight.id, name: "Football", audience: "men" })).body).id;
  const cofX = JSON.parse((await A({ action: "station.save", event_id: xNight.id, name: "Coffee" })).body).id;
  const xStart = new Date(xNight.starts_at).getTime();
  await A({ action: "slot.add", station_id: potW, starts_at: new Date(xStart).toISOString(), minutes: 60, capacity: 4 });
  await A({ action: "slot.add", station_id: footM, starts_at: new Date(xStart + 3600e3).toISOString(), minutes: 60, capacity: 4 });
  await A({ action: "slot.add", station_id: cofX, starts_at: new Date(xStart + 7200e3).toISOString(), minutes: 60, capacity: 4 });
  let xStations = JSON.parse((await A({ action: "event.stations", id: xNight.id })).body).stations;
  ok(xStations.map((x) => x.audience).join() === "women,men,mixed", "stations keep their own audience at a mixed event");
  const evBlock = (html, id) => { const a = html.indexOf('id="ev' + id + '"'); const b = html.indexOf('class="ev-card"', a + 10); return a === -1 ? "" : html.slice(a, b === -1 ? undefined : b); };
  gp = evBlock(await G(fzG), xNight.id);
  ok(/FOOTBALL/.test(gp) && /COFFEE/.test(gp) && !/POTTERY/.test(gp) && /aud-men">MEN ONLY/.test(gp), "a man sees the men-only and mixed stations, labelled, not the women-only one");
  gp = evBlock(await G(lamaG), xNight.id);
  ok(/POTTERY/.test(gp) && /COFFEE/.test(gp) && !/FOOTBALL/.test(gp), "a woman sees the women-only and mixed stations");
  r = await P(fzG, { do: "book", slot_id: String(xStations[0].slots[0].id) });
  ok(/e=/.test(r.headers.location) && /women%20only/.test(r.headers.location), "a man can't book a women-only station");
  r = await P(lamaG, { do: "book", slot_id: String(xStations[0].slots[0].id) });
  ok(/m=booked/.test(r.headers.location), "a woman can");
  r = await P(fzG, { do: "book", slot_id: String(xStations[2].slots[0].id) });
  ok(/m=booked/.test(r.headers.location), "anyone can book the mixed station");
  ok(JSON.parse((await H({ action: "lookup", ref: "CO-0001", event_id: potW })).body).audience_note === "Check before stamping: this is women only.", "scanner warns at a women-only station too");
  const wStation = JSON.parse((await A({ action: "station.save", event_id: wNight.id, name: "Nails", audience: "men" })).body).id;
  ok(JSON.parse((await A({ action: "event.stations", id: wNight.id })).body).stations.find((x) => x.id === wStation).audience === "women", "a station at a women-only event is women only whatever it says");
  ok((await A({ action: "event.settings", id: mNight.id, capacity: "", rsvp_open: true, visas_on: false, audience: "mixed" })).status === 200, "who an event is for can be changed later");
  ok(/>MEN NIGHT</.test(await G(lamaG)), "after switching it to mixed, women see it too");

  // ---- events for certain cities or hand-picked people (2026-12-29) ----
  {
    const nextOf = async (m) => { const v = await require("../api/_lib/passport").passportView(await d1("select * from members where id = $1", [m.id])); return v.next && v.next.name; };
    const J = async (b) => { const x = await A(b); return Object.assign(JSON.parse(x.body), { _s: x.status }); };
    const was = [await d1("select city from members where id = $1", [fzG.id]), await d1("select city from members where id = $1", [lamaG.id]), await d1("select city from members where id = $1", [nourG.id])];
    await dbq2("update members set city = 'Riyadh' where id = $1", [fzG.id]);
    await dbq2("update members set city = 'jeddah / riyadh' where id = $1", [lamaG.id]);
    await dbq2("update members set city = null where id = $1", [nourG.id]);
    const mk = (o) => J(Object.assign({ action: "event.create", icon: "LABRAT", starts_at: soonH(0.5), ends_at: soonH(4) }, o));
    ok((await mk({ name: "Nobody", audience: "picked", people: [] }))._s === 400, "a picked-only event needs at least one person");
    ok((await mk({ name: "Ghost", audience: "picked", people: [999999] }))._s === 400, "and refuses someone who isn't a member");
    process.env.VERCEL_ENV = "preview";
    ok((await mk({ name: "Too Soon", audience: "picked", people: [fzG.id] }))._s === 400 && (await mk({ name: "Too Soon", cities: ["Jeddah"] }))._s === 400, "the test site won't save one until the live site knows the rules");
    ok(!(await d1("select 1 as y from events where name = 'Too Soon'", [])), "and nothing was saved");
    process.env.VERCEL_ENV = "production"; await nextOf(fzG); process.env.VERCEL_ENV = "preview";
    const sec = await mk({ name: "Secret Table", audience: "picked", people: [fzG.id], visas_on: true, place: "Hidden Roof",
      flyer: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" });
    delete process.env.VERCEL_ENV;
    ok(sec._s === 200, "once the live site has run the update, it saves");
    ok(/>SECRET TABLE</.test(await G(fzG)) && /INVITE ONLY/.test(await G(fzG)), "the picked member sees it, marked invite only");
    ok(!/secret table/i.test(await G(lamaG)) && !/secret table/i.test(await G(nourG)), "nobody else sees it on their card page");
    ok(await nextOf(fzG) === "Secret Table" && await nextOf(lamaG) !== "Secret Table", "NEXT on the ID card shows it to the picked member only");
    const pub = (await call(member, "GET", "/m/x?ref=" + fzG.ref)).body;
    ok(!/secret table/i.test(pub), "it isn't on the picked member's public page");
    ok(/e=/.test((await P(lamaG, { do: "rsvp", event_id: String(sec.id), going: "1" })).headers.location) && /e=/.test((await P(lamaG, { do: "visa", event_id: String(sec.id), guest_name: "Omar", guest_whatsapp: "+966500000556" })).headers.location), "nobody else can tap I'm in or ask for a visa");
    ok(/m=in/.test((await P(fzG, { do: "rsvp", event_id: String(sec.id), going: "1" })).headers.location), "the picked member can tap I'm in");
    if (await d1("select 1 as y from event_flyers where event_id = $1", [sec.id])) {
      const fv = (await d1("select extract(epoch from updated_at)::int as v from event_flyers where event_id = $1", [sec.id])).v;
      ok((await call(photo, "GET", "/api/photo?flyer=" + sec.id)).status === 404 && (await call(photo, "GET", "/api/photo?flyer=" + sec.id + "&v=" + fv)).status === 200, "guessing the flyer's address doesn't show it");
    } else throw new Error("FAIL: flyer wasn't saved");
    const st = (await J({ action: "station.save", event_id: sec.id, name: "Darts" })).id;
    await J({ action: "slot.add", station_id: st, starts_at: soonH(1), minutes: 30, capacity: 4 });
    const slot = (await d1("select id from slots where station_id = $1", [st])).id;
    ok(/e=/.test((await P(lamaG, { do: "book", slot_id: String(slot) })).headers.location) && /m=booked/.test((await P(fzG, { do: "book", slot_id: String(slot) })).headers.location), "only picked members can book its stations");
    ok(/not on the list/.test(JSON.parse((await H({ action: "lookup", ref: lamaG.ref, event_id: sec.id })).body).audience_note) && /not on the list/.test(JSON.parse((await H({ action: "lookup", ref: lamaG.ref, event_id: st })).body).audience_note)
      && JSON.parse((await H({ action: "lookup", ref: fzG.ref, event_id: sec.id })).body).audience_note === null, "the scanner warns for anyone not on the list, at stations too");
    let gr = (await J({ action: "news.info" })).groups.find((g) => g.key === "invited:" + sec.id);
    ok(gr && gr.members === 1, "Notify has a group with just the invited people");
    let ov = (await J({ action: "overview" })).events.find((e) => e.id === sec.id);
    ok(ov.can_see === 1 && ov.limited && ov.people[0] === fzG.id, "the dashboard shows who it's for");
    ok((await J({ action: "event.settings", id: sec.id, rsvp_open: true, audience: "mixed" }))._s === 409, "an old dashboard tab can't open it to everyone by mistake");
    ok((await J({ action: "event.settings", id: sec.id, rsvp_open: true, visas_on: true }))._s === 200 && !/secret table/i.test(await G(lamaG)), "other changes keep the list");
    await J({ action: "event.settings", id: sec.id, rsvp_open: true, audience: "picked", cities: [], people: [lamaG.id] });
    ok(/>SECRET TABLE</.test(await G(lamaG)) && !/>SECRET TABLE</.test(await G(fzG)), "the list can be changed later");
    const gl = await J({ action: "event.guests", id: sec.id });
    ok(gl.rsvps.find((x) => x.id === fzG.id).off_list && gl.silent.some((x) => x.id === lamaG.id), "Who's coming flags someone taken off the list, and shows who hasn't answered");
    ok((await call(pass, "GET", "/pass/x?secret=" + fzG.secret + "&event=" + sec.id)).status === 404, "someone taken off can't open its location any more");

    // ---- sidequest chat ----
    {
      const Push = require("../api/_lib/push"), sentTo = [];
      let gone410 = false;
      Push.setSender({ generateVAPIDKeys: () => require("web-push").generateVAPIDKeys(), sendNotification: async (s, body) => { if (gone410) throw Object.assign(new Error("gone"), { statusCode: 410 }); sentTo.push({ to: s.endpoint, note: JSON.parse(body) }); } });
      const sq = await mk({ name: "Movie Night", audience: "picked", cities: [], people: [fzG.id, lamaG.id, nourG.id] });
      const Q = (m, body) => call(pass, body ? "POST" : "GET", "/pass/x?secret=" + m.secret + "&chat=" + sq.id + "&json=1", body ? { body } : {});
      const QJ = async (m, body) => JSON.parse((await Q(m, body)).body);
      ok((await Q(fzG)).status === 404 && !/GROUP CHAT/.test(await G(fzG)), "the chat is closed to someone invited who hasn't said I'm in");
      for (const m of [fzG, lamaG]) await P(m, { do: "rsvp", event_id: String(sq.id), going: "1" });
      ok((await Q(nourG)).status === 404 && (await Q(nourG, { do: "chat.text", text: "hi" })).status === 404, "and nobody can write in it before that");
      let pg1 = await call(pass, "GET", "/pass/x?secret=" + fzG.secret + "&chat=" + sq.id);
      ok(pg1.status === 200 && /MOVIE NIGHT/.test(pg1.body) && /Faisal can see this chat too/.test(pg1.body) && /rel="manifest"/.test(pg1.body), "people going open the chat, and it says the founder can see it");
      const man = JSON.parse((await call(pass, "GET", "/pass/x?secret=" + fzG.secret + "&manifest=1")).body);
      ok(man.display === "standalone" && man.start_url.startsWith(man.scope), "it can be added to the Home Screen as an app");
      const sub = (n, host) => ({ endpoint: "https://" + (host || "web.push.apple.com") + "/" + n, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
      ok((await Q(lamaG, { do: "push.on", sub: sub("x", "evil.example.com") })).status === 400, "only the phone makers' services can be used for notifications");
      ok((await Q(lamaG, { do: "push.on", sub: sub("lama") })).status === 200, "a member turns on notifications");
      let c1 = await QJ(fzG, { do: "chat.text", text: "<b>Parking</b>  is full" });
      ok(c1.items.length === 1 && c1.items[0].mine && c1.items[0].text === "<b>Parking</b> is full" && c1.people === 2, "a message goes in");
      ok(sentTo.length === 1 && sentTo[0].to.endsWith("/lama") && sentTo[0].note.title === "Movie Night" && /Parking/.test(sentTo[0].note.body) && sentTo[0].note.url === "/pass/" + lamaG.secret + "?chat=" + sq.id, "the others are notified, and a tap opens the chat on their own link");
      const box = await G(lamaG);
      ok(/1 NEW/.test(box) && /&lt;b&gt;Parking/.test(box), "the event page shows what's new, safely");
      const l1 = await QJ(lamaG);
      ok(!l1.items[0].mine && !/966|secret|CO-/.test(JSON.stringify(l1)) && !/ NEW</.test(await G(lamaG)), "others see a first name only: no number, no link");
      await Q(lamaG, { do: "chat.status", text: "late" }); await Q(lamaG, { do: "chat.status", text: "late" });
      ok((await QJ(fzG)).items.filter((x) => x.kind === "status").length === 1 && (await Q(lamaG, { do: "chat.status", text: "constructor" })).status === 400, "Running late goes in once");
      ok((await Q(fzG, { do: "chat.text", text: "x".repeat(301) })).status === 400 && (await Q(fzG, { do: "chat.text", text: "  " })).status === 400, "too long or empty is refused");
      let hv = await J({ action: "event.chat", id: sq.id, op: "get" });
      ok(hv.counts.late === 1 && hv.people.length === 2 && hv.items.length === 2, "the dashboard shows who's late without reading the chat");
      sentTo.length = 0;
      hv = await J({ action: "event.chat", id: sq.id, op: "pin", pin: "Ticket gate, 7:45pm", notify: true });
      ok(hv.sent.chat === 1 && sentTo.length === 1 && (await QJ(fzG)).pin === "Ticket gate, 7:45pm" && (await d1("select news from members where id = $1", [fzG.id])).news === "Movie Night: Ticket gate, 7:45pm", "a pinned message notifies the chat, and the card of anyone without notifications");
      await J({ action: "event.chat", id: sq.id, op: "delete", message_id: c1.items[0].id });
      ok((await QJ(fzG)).items.length === 1, "the founder can delete a message");
      await J({ action: "event.chat", id: sq.id, op: "remove", member_id: lamaG.id });
      ok((await Q(lamaG)).status === 404 && />MOVIE NIGHT</.test(await G(lamaG)), "someone taken out loses the chat but stays on the event");
      await J({ action: "event.chat", id: sq.id, op: "restore", member_id: lamaG.id }); await J({ action: "event.chat", id: sq.id, op: "close" });
      ok((await Q(lamaG)).status === 404, "a closed chat can't be opened"); await J({ action: "event.chat", id: sq.id, op: "open" });
      await P(fzG, { do: "rsvp", event_id: String(sq.id), going: "0" });
      ok((await Q(fzG)).status === 404, "saying can't make it takes you out"); await P(fzG, { do: "rsvp", event_id: String(sq.id), going: "1" });
      gone410 = true; await Q(fzG, { do: "chat.text", text: "Anyone?" });
      ok(!(await d1("select 1 as y from push_subs", [])), "a phone that turned them off is forgotten");
      await dbq2("update events set starts_at = now() - interval '50 hours', ends_at = now() - interval '47 hours' where id = $1", [sq.id]);
      ok((await Q(lamaG)).status === 200 && /GROUP CHAT/.test(await G(lamaG)), "the chat stays for 2 days after the event");
      await dbq2("update events set ends_at = now() - interval '49 hours' where id = $1", [sq.id]);
      ok((await Q(lamaG)).status === 404, "then it can't be opened");
      await G(lamaG);
      ok(!(await d1("select 1 as y from chat_messages", [])) && !(await d1("select chat_pin from events where id = $1", [sq.id])).chat_pin, "and the messages are really deleted");
      ok((await A({ action: "event.chat", id: sec.id, op: "get" })).status === 200 && (await call(admin, "POST", "/api/admin", { body: { action: "event.chat", id: sec.id, op: "get" } })).status === 401, "only the founder gets the dashboard side");
      await J({ action: "event.delete", id: sq.id });
      await dbq2("delete from news_log where text like 'Movie Night%'", []); await dbq2("update members set news = null, news_at = null where id = $1", [fzG.id]);
    }

    const jed = await mk({ name: "Jeddah Ladies", audience: "women", cities: ["Jeddah"], people: [] });
    ok(/>JEDDAH LADIES</.test(await G(lamaG)) && !/>JEDDAH LADIES</.test(await G(fzG)) && !/>JEDDAH LADIES</.test(await G(nourG)), "women in Jeddah see it (two cities count in both); other cities and no city don't");
    await J({ action: "event.settings", id: jed.id, rsvp_open: true, audience: "women", cities: ["Jeddah"], people: [nourG.id] });
    ok(/>JEDDAH LADIES</.test(await G(nourG)), "someone added by hand sees it even without a matching city");
    await J({ action: "event.delete", id: jed.id }); await J({ action: "event.delete", id: sec.id });
    ok(!(await d1("select 1 as y from event_people", [])), "deleting an event clears its list");
    const ids = [fzG.id, lamaG.id, nourG.id];
    for (let i = 0; i < 3; i++) await dbq2("update members set city = $2 where id = $1", [ids[i], was[i].city]);
  }

  // ---- WhatsApp numbers from other countries (2026-12-21) ----
  const Cx = require("../api/_lib/club");
  const ph = [["966", "053 193 4016", "+966531934016"], ["971", "050 123 4567", "+971501234567"], ["961", "03 123 456", "+9613123456"],
    ["1", "(415) 555-0132", "+14155550132"], ["44", "07700 900123", "+447700900123"], ["", "+49 170 1234567", "+491701234567"],
    ["966", "+44 7700 900123", "+447700900123"], ["", "07700900123", null], ["966", "12345", null], ["1", "555 0132", null]];
  ok(ph.every(([c, raw, want]) => Cx.phoneFromForm(c, raw) === want), "numbers from Saudi, UAE, Lebanon, US, UK and other countries are read right; bad ones are refused");
  let fzPage = await G(fzG);
  ok(/name="whatsapp_public_cc"/.test(fzPage) && /\+44 UK/.test(fzPage) && /\+1 US \/ Canada/.test(fzPage) && /\+971 UAE/.test(fzPage) && /\+961 Lebanon/.test(fzPage), "card page has a country picker next to WhatsApp");
  r = await P(fzG, { instagram: "@new.handle", whatsapp_public_cc: "44", whatsapp_public: "07700 900123", show_socials: "on", show_stamps: "on" });
  ok(/m=saved/.test(r.headers.location) && (await d1("select whatsapp_public from members where id = $1", [fzG.id])).whatsapp_public === "+447700900123", "a member with a UK number saves it");
  fzPage = await G(fzG);
  ok(/<option value="44" selected>/.test(fzPage) && /value="7700900123"/.test(fzPage), "the card page shows it back with UK picked");
  ok(/wa\.me\/447700900123/.test((await call(member, "GET", "/m/x?ref=" + fzG.ref)).body), "their public page opens WhatsApp on the UK number");
  r = await P(fzG, { whatsapp_public_cc: "1", whatsapp_public: "555 0132", show_socials: "on" });
  ok(/e=/.test(r.headers.location) && /Pick%20your%20country/.test(r.headers.location), "a number too short for the country is refused");
  r = await P(lamaG, { do: "visa", event_id: String(wNight.id), guest_name: "Maya", guest_whatsapp_cc: "961", guest_whatsapp: "71 123 456" });
  ok(/m=(asked|approved)/.test(r.headers.location) && (await d1("select guest_whatsapp from visas where guest_name = 'Maya'", [])).guest_whatsapp === "+96171123456", "a visa guest can have a Lebanese number");
  r = await P(lamaG, { do: "visa", event_id: String(wNight.id), guest_name: "Zed", guest_whatsapp_cc: "44", guest_whatsapp: "123" });
  ok(/e=/.test(r.headers.location) && /guest's%20WhatsApp/.test(r.headers.location), "a wrong guest number gets a clear message");
  const invI = JSON.parse((await A({ action: "invite.create", first_name: "Jo", days: 7 })).body).invite;
  r = await J(invI.token);
  ok(/name="whatsapp_cc"/.test(r.body), "the invite form has the country picker");
  r = await J(invI.token, "POST", { fullName: "Jo Smith", whatsapp_cc: "1", whatsapp: "12", email: "jo@example.com", consent: "on" });
  ok(/look right/.test(r.body) && /<option value="1" selected>/.test(r.body), "a wrong number is refused and the form keeps the country they picked");
  r = await J(invI.token, "POST", { fullName: "Jo Smith", whatsapp_cc: "1", whatsapp: "(415) 555-0132", email: "jo@example.com", consent: "on" });
  ok(/YOU’RE IN/.test(r.body), "someone with a US number joins through their invite");

  // ---- Stamps tab: the library and stamps given by hand, with no event (2026-12-22) ----
  const scanBefore = JSON.parse((await H({ action: "state" })).body).events.length;
  r = await A({ action: "art.create", name: "Beach Day", image: artPng });
  const beach = JSON.parse(r.body);
  r = await A({ action: "stamp.give", icon: beach.key, member_ids: [] });
  ok(r.status === 400, "giving a stamp needs at least one member");
  r = await A({ action: "stamp.give", icon: "ART:999999", member_ids: [faisal.id] });
  ok(r.status === 400, "a stamp that isn't in the library can't be given");
  const faisalBefore = (await d1("select count(*)::int as n from stamps where member_id = $1", [faisal.id])).n;
  r = await A({ action: "stamp.give", icon: beach.key, member_ids: [faisal.id, lama.id, 99999] });
  let gv = JSON.parse(r.body);
  ok(r.status === 200 && gv.added === 2 && gv.missing === 1 && gv.name === "Beach Day", "Beach Day given by hand to two members, no event needed");
  ok((await d1("select count(*)::int as n from stamps where member_id = $1", [faisal.id])).n === faisalBefore + 1, "it counts toward their stamps");
  gv = JSON.parse((await A({ action: "stamp.give", icon: beach.key, member_ids: [faisal.id] })).body);
  ok(gv.added === 0 && gv.already === 1, "giving it again to the same member doesn't double it");
  r = await A({ action: "stamp.give", icon: "LABRAT", member_ids: [lama.id] });
  ok(JSON.parse(r.body).added === 1, "a built-in stamp can be given by hand too");
  let ovLib = JSON.parse((await A({ action: "overview" })).body);
  ok(!ovLib.events.some((e) => e.kind === "hand") && !ovLib.events.some((e) => e.name === "Beach Day"), "stamps given by hand never show as events");
  ok(ovLib.art.find((a) => a.key === beach.key).holders === 2 && ovLib.art.find((a) => a.key === beach.key).used === 0, "the library shows who has each stamp");
  ok((ovLib.handHolders[beach.key] || []).sort().join() === [faisal.id, lama.id].sort().join(), "the dashboard knows who already has it by hand");
  ok(JSON.parse((await H({ action: "state" })).body).events.length === scanBefore, "the scanner never lists a stamp given by hand");
  const ms = JSON.parse((await A({ action: "member.stamps", id: faisal.id })).body).stamps;
  const handS = ms.find((s) => s.name === "Beach Day");
  ok(handS && handS.kind === "hand", "Faisal's stamp list shows it as given by hand");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(r.body.indexOf("/api/photo?art=" + beach.id) > -1 && /BEACH DAY/.test(r.body), "it shows on his public page with its picture");
  r = await A({ action: "art.rename", id: beach.id, name: "Beach Day Out" });
  ok(JSON.parse((await A({ action: "member.stamps", id: faisal.id })).body).stamps.some((s) => s.name === "Beach Day Out"), "renaming the design renames the stamps given by hand");
  r = await A({ action: "art.delete", id: beach.id });
  ok(r.status === 400 && /given by hand/.test(JSON.parse(r.body).error), "a design members hold can't be deleted");
  await A({ action: "stamp.remove", member_id: faisal.id, event_id: handS.event_id });
  await A({ action: "stamp.remove", member_id: lama.id, event_id: handS.event_id });
  r = await A({ action: "art.delete", id: beach.id });
  ok(r.status === 200 && !(await d1("select 1 as x from events where kind = 'hand' and icon = $1", [beach.key])), "once nobody holds it, it can be deleted");

  {
  // ---- stamps that repeat, and the rare one they lead to (2026-12-28) ----
  const J = async (b) => JSON.parse((await A(b)).body);
  const help = await J({ action: "art.create", name: "Helping Hand", image: artPng }), gold = await J({ action: "art.create", name: "Helping Hand Gold", image: artPng });
  const give = () => J({ action: "stamp.give", icon: help.key, member_ids: [faisal.id] });
  const mine = async (n) => (await J({ action: "member.stamps", id: faisal.id })).stamps.find((s) => s.name === n);
  const spots = async () => (await d1("select count(*)::int as n from stamps where member_id = $1", [faisal.id])).n;
  ok((await A({ action: "art.repeat", id: help.id, repeats: true, level_to: help.id, level_at: 10 })).status === 400, "a stamp can't lead to itself");
  ok((await A({ action: "art.repeat", id: help.id, repeats: true, level_to: gold.id, level_at: 1 })).status === 400, "the level is at least 2");
  ok((await A({ action: "art.repeat", id: help.id, repeats: true, level_to: gold.id, level_at: 10 })).status === 200, "every 10 Helping Hands earns the gold one");
  ok((await A({ action: "art.repeat", id: gold.id, repeats: true, level_to: help.id, level_at: 5 })).status === 400, "the rare one can't lead on to another");
  const before = await spots();
  let g;
  for (let i = 0; i < 9; i++) g = await give();
  ok(g.added === 1 && !g.levels.length && (await mine("Helping Hand")).times === 9 && !(await mine("Helping Hand Gold")), "nine: counted, no gold yet");
  ok(await spots() === before + 1, "nine of them fill one spot on the page");
  const strip9 = await call(photo, "GET", "/api/photo?c=" + faisal.code + "&strip=2");
  ok(strip9.status === 200 && strip9.headers["content-type"] === "image/png", "the card picture draws with a count");
  if (process.env.STRIP_OUT) fs.writeFileSync(process.env.STRIP_OUT, strip9.body);
  g = await give();
  ok(g.levels.length === 1 && g.levels[0].name === "Helping Hand Gold" && (await mine("Helping Hand Gold")).times === 1, "the tenth gives the gold by itself");
  const { passportView: pv } = require("../api/_lib/passport");
  ok((await pv(await d1("select * from members where id = $1", [faisal.id]))).latest.name === "Helping Hand Gold", "the notification is about the gold one");
  r = await call(member, "GET", "/m/x?ref=" + faisal.ref);
  ok(/<b class="times">×10<\/b>/.test(r.body) && /Collected 10 times/.test(r.body), "the public page shows ×10");
  const hid = (await mine("Helping Hand")).event_id;
  g = await J({ action: "stamp.takeback", member_id: faisal.id, event_id: hid });
  ok(g.left === 9 && g.level && !(await mine("Helping Hand Gold")), "taking the tenth back takes its gold too");
  for (let i = 0; i < 11; i++) g = await give();
  ok((await mine("Helping Hand")).times === 20 && (await mine("Helping Hand Gold")).times === 2, "twenty makes the gold ×2");
  ok((await A({ action: "art.repeat", id: help.id, repeats: false })).status === 400, "repeats can't be switched off while members hold several");
  ok((await J({ action: "overview" })).handTimes[help.key][faisal.id] === 20, "the dashboard knows each member's count");
  await A({ action: "stamp.remove", member_id: faisal.id, event_id: hid });
  await A({ action: "stamp.remove", member_id: faisal.id, event_id: (await mine("Helping Hand Gold")).event_id });
  ok((await A({ action: "art.delete", id: gold.id })).status === 200 && (await d1("select level_to from stamp_art where id = $1", [help.id])).level_to === null, "deleting the rare stamp clears the rule");
  await A({ action: "art.delete", id: help.id });
  }

  {
  // ---- Helping Hand: 10 colours then gold, history, undo and backup (2026-12-28) ----
  const J = async (b) => JSON.parse((await A(b)).body);
  const S = async (n) => (await J({ action: "member.stamps", id: lamaB.id })).stamps.find((s) => s.name === n);
  const mem = () => d1("select * from members where id = $1", [lamaB.id]);
  const { passportView: pv } = require("../api/_lib/passport");
  let g;
  for (let i = 0; i < 9; i++) g = await J({ action: "stamp.give", icon: "HELP", member_ids: [lamaB.id], note: i === 0 ? "Drove three people home" : "" });
  let v = await pv(await mem());
  ok(v.stamps.filter((s) => s.key === "HELP").length === 1 && v.stamps.find((s) => s.key === "HELP").icon === "HELP9" && !g.levels.length, "nine helps: one stamp, in the 9th colour");
  g = await J({ action: "stamp.give", icon: "HELP", member_ids: [lamaB.id] });
  v = await pv(await mem());
  ok(g.levels[0].name === "Helping Hand Gold" && v.stamps.find((s) => s.key === "HELP").icon === "HELP10" && v.stamps.some((s) => s.icon === "HELPGOLD"), "the 10th is Lights Out and brings the gold");
  r = await call(member, "GET", "/m/x?ref=" + lamaB.ref);
  ok(/10 of 10 colours collected/.test(r.body) && /help\/gold\.png/.test(r.body), "her page shows all 10 colours and the gold");
  ok(!/Drove three/.test(r.body), "the note never shows on her page");
  ok((await call(photo, "GET", "/api/photo?c=" + lamaB.code + "&strip=2")).status === 200, "the card picture draws the colour");
  let hist = (await J({ action: "member.stamps", id: lamaB.id })).history;
  ok(hist.filter((h) => /^Helping Hand · /.test(h.stamp)).length === 10 && hist.some((h) => h.note === "Drove three people home" && h.stamp === "Helping Hand · Rug Red"), "the history has a line for each help, with its colour and note");
  await J({ action: "stamp.remove", member_id: lamaB.id, event_id: (await S("Helping Hand")).event_id });
  let bin = (await J({ action: "trash.list" })).items;
  ok(!(await S("Helping Hand")) && /^Helping Hand ×10/.test(bin[0].label), "a removed stamp waits in Recently removed");
  ok((await A({ action: "trash.restore", id: bin[0].id })).status === 200 && (await S("Helping Hand")).times === 10, "restoring it brings back all 10");
  const was = await mem(), wasStamps = (await J({ action: "member.stamps", id: lamaB.id })).stamps.length;
  await A({ action: "member.delete", id: lamaB.id });
  ok(!(await mem()), "the member is deleted");
  bin = (await J({ action: "trash.list" })).items;
  ok((await A({ action: "trash.restore", id: bin[0].id })).status === 200, "a deleted member can be restored");
  const now2 = await mem();
  ok(now2.secret === was.secret && now2.photo === was.photo && (await J({ action: "member.stamps", id: lamaB.id })).stamps.length === wasStamps, "with the same card link, photo and stamps");
  ok(!(await d1("select 1 as x from removed_members where number = $1", [was.number])), "and the sheet sync treats them as a member again");
  ok((await call(admin, "POST", "/api/admin", { body: { action: "backup.read", key: "wrong" } })).status === 401, "the backup needs the sync key");
  const bk = JSON.parse((await call(admin, "POST", "/api/admin", { body: { action: "backup.read", key: (await J({ action: "overview" })).sheetSync.key } })).body);
  const row = bk.members.find((x) => x[0] === "CO-" + String(was.number).padStart(4, "0"));
  ok(row[6] === 10 && row[7] === 1 && bk.stamps.length > 0 && bk.history.length > 0, "the backup has everyone's progress, stamps and history");
  ok(!JSON.stringify(bk).includes(was.secret) && !JSON.stringify(bk).includes("+966"), "but no card links or phone numbers");
  await A({ action: "stamp.remove", member_id: lamaB.id, event_id: (await S("Helping Hand")).event_id });
  await A({ action: "stamp.remove", member_id: lamaB.id, event_id: (await S("Helping Hand Gold")).event_id });
  for (const t of (await J({ action: "trash.list" })).items) await A({ action: "trash.forget", id: t.id });
  ok(!(await J({ action: "trash.list" })).items.length, "delete for good empties Recently removed");

  // ---- Sidequest: 10 levels then Sidequest Warrior (2026-12-30) ----
  await d1("delete from settings where key = 'sidequest_live' returning key"); // as if the live site didn't have it yet
  process.env.VERCEL_ENV = "preview";
  r = await A({ action: "stamp.give", icon: "QUEST", member_ids: [lamaB.id] });
  ok(r.status === 400 && /CO-0000/.test(r.body) && !(await S("Sidequest")), "until the live site knows it, the test dashboard won't give Sidequest to members");
  ok((await J({ action: "overview" })).sidequestLive === false, "and the dashboard knows it isn't live");
  delete process.env.VERCEL_ENV;
  for (let i = 0; i < 9; i++) g = await J({ action: "stamp.give", icon: "QUEST", member_ids: [lamaB.id] });
  v = await pv(await mem());
  ok(v.stamps.filter((s) => s.key === "QUEST").length === 1 && v.stamps.find((s) => s.key === "QUEST").icon === "QUEST9" && !g.levels.length, "nine sidequests: one stamp, on level 9");
  r = await call(member, "GET", "/m/x?ref=" + lamaB.ref);
  ok(/9 of 10 levels collected/.test(r.body) && /Level now: <b>Chase the Alarm<\/b>\. 1 more to Sidequest Warrior/.test(r.body) && /quest\/09\.png/.test(r.body), "her page shows the level she's on");
  g = await J({ action: "stamp.give", icon: "QUEST", member_ids: [lamaB.id] });
  v = await pv(await mem());
  ok(g.levels[0].name === "Sidequest Warrior" && v.stamps.find((s) => s.key === "QUEST").icon === "QUEST10" && v.latest.name === "Sidequest Warrior", "the 10th brings Sidequest Warrior by itself");
  ok((await call(photo, "GET", "/api/photo?c=" + lamaB.code + "&strip=3")).status === 200, "the card picture draws it");
  ok((await J({ action: "member.stamps", id: lamaB.id })).history.some((h) => h.stamp === "Sidequest · Coffee"), "the history names each level");
  for (const k of Object.keys(require("../api/_lib/icons").SERIES)) for (let i = 1; i <= 10; i++) if (!require("fs").existsSync(require("path").join(__dirname, "../assets/passport/stamps", require("../api/_lib/icons").artFile(k + i)))) ok(false, "missing picture " + k + i);
  g = await J({ action: "stamp.give", icon: "QUEST", member_ids: [lamaB.id] });
  ok((await pv(await mem())).stamps.find((s) => s.key === "QUEST").icon === "QUEST1", "the 11th starts again at Coffee");
  await A({ action: "stamp.remove", member_id: lamaB.id, event_id: (await S("Sidequest")).event_id });
  await A({ action: "stamp.remove", member_id: lamaB.id, event_id: (await S("Sidequest Warrior")).event_id });
  for (const t of (await J({ action: "trash.list" })).items) await A({ action: "trash.forget", id: t.id });
  }

  {
  // ---- flyer, location only for people coming, calendar ----
  const px = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  ok((await A({ action: "event.create", name: "Pin Night", icon: "LABRAT", place: "Secret Roof", map_url: "not a link", starts_at: at(3000), ends_at: at(3200) })).status === 400, "a bad map link is refused");
  ok((await A({ action: "event.create", name: "Pin Night", about: "Make <pins>.\r\nBring a jacket.", icon: "LABRAT", place: "Secret Roof", map_url: "Meet here https://maps.app.goo.gl/abc123", flyer: px, visas_on: true, starts_at: at(3000), ends_at: at(3200) })).status === 200, "event made with a flyer and a pasted map link");
  const evOf = async (n) => JSON.parse((await A({ action: "overview" })).body).events.find((e) => e.name === n);
  let pin = await evOf("Pin Night");
  ok(pin.map_url === "https://maps.app.goo.gl/abc123" && pin.flyer_v > 0 && !("image" in pin), "map link kept, flyer saved apart");
  r = await call(photo, "GET", "/api/photo?flyer=" + pin.id);
  ok(r.status === 200 && r.headers["content-type"] === "image/jpeg", "the flyer picture opens");
  const lamaP = (await dbq2("select * from members where id = $1", [lamaB.id]))[0];
  const calOf = (m, id) => call(pass, "GET", "/pass/x?secret=" + m.secret + "&event=" + id);
  page = await G(lamaP);
  ok(/class="flyer"/.test(page) && !/SECRET ROOF|Secret Roof|abc123/i.test(page) && /to get the location/.test(page), "before I'm in: flyer shows, location hidden");
  ok((await calOf(lamaP, pin.id)).status === 404, "no calendar file (it has the location) before I'm in");
  await P(lamaP, { do: "rsvp", event_id: String(pin.id), going: "1" });
  page = await G(lamaP);
  ok(/Secret Roof/.test(page) && /abc123/.test(page) && /Add to calendar/.test(page), "after I'm in: place, map and calendar");
  r = await calOf(lamaP, pin.id);
  ok(r.status === 200 && /^text\/calendar/.test(r.headers["content-type"]) && /TRIGGER:-P1D\r\n/.test(r.body) && /TRIGGER:-PT2H\r\n/.test(r.body) && r.body.match(/BEGIN:VALARM/g).length === 2 && /LOCATION:Secret Roof/.test(r.body) && r.body.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "calendar file: location, and reminders 1 day and 2 hours before");
  await P(lamaP, { do: "rsvp", event_id: String(pin.id), going: "0" });
  ok(!/Secret Roof/.test(await G(lamaP)), "can't make it: the location is hidden again");
  // A booked station counts as coming, in the head count too.
  const wnE = await evOf("Workshop Night");
  const seat = (await dbq2("select b.member_id from bookings b join slots s on s.id = b.slot_id join events c on c.id = s.station_id where c.parent_id = $1 and b.status = 'booked' limit 1", [wnE.id]))[0];
  if (seat) {
    const bm = (await dbq2("select * from members where id = $1", [seat.member_id]))[0];
    r = await calOf(bm, wnE.id);
    ok(r.status === 200 && /You're booked/.test(r.body.replace(/\r\n /g, "")) && wnE.going >= 1, "a booked member gets the calendar with their station, and is counted as coming");
  }
  // The short page the card's button opens: answer in one tap and stay there.
  const quickG = () => call(pass, "GET", "/pass/x?secret=" + lamaP.secret + "&next=1");
  page = (await quickG()).body;
  ok(/ARE YOU IN/.test(page) && /PIN NIGHT/.test(page) && /name="going" value="1"/.test(page) && !/Secret Roof|WHAT YOUR PAGE SHARES|YOUR CARD COLOUR/.test(page), "the card's button opens a short page with I'm in, and nothing else in the way");
  ok(/Make &lt;pins&gt;\.\nBring a jacket\./.test(page) && pin.about === "Make <pins>.\nBring a jacket.", "it says what the event is, before I'm in");
  const gq = JSON.parse((await A({ action: "event.guests", id: pin.id })).body);
  ok(!gq.limited && gq.silent.length > 0 && !gq.silent.some((x) => x.id === lamaP.id), "Who's coming lists who hasn't answered an open event, to invite them");
  r = await call(pass, "POST", "/pass/x?secret=" + lamaP.secret + "&next=1", { body: { do: "rsvp", event_id: String(pin.id), going: "1" } });
  ok(r.status === 303 && r.headers.location === "/pass/" + lamaP.secret + "?next=1&m=in&ev=" + pin.id + "#ev" + pin.id, "after I'm in they stay on the short page");
  page = (await quickG()).body;
  ok(/YOU’RE IN/.test(page) && new RegExp('href="/pass/' + lamaP.secret + "/calendar/" + pin.id + '"').test(page) && /2 hours before/.test(page), "and get the location and calendar right there");
  // Events fold: closest first and open, the rest closed, and the one they just used stays open.
  {
    const mk = async (name, from) => { await A({ action: "event.create", name, icon: "LABRAT", visas_on: true, starts_at: at(from), ends_at: at(from + 60) }); return evOf(name); };
    const later = await mk("Fold Later", 5000), sooner = await mk("Fold Sooner", 4500);
    const look = async (qs) => (await call(pass, "GET", "/pass/x?secret=" + lamaP.secret + "&next=1" + (qs || ""))).body;
    const cards = (h) => (h.match(/<details class="ev-card" id="ev\d+"( open)?>/g) || []).map((t) => ({ id: +/ev(\d+)"/.exec(t)[1], open: / open>/.test(t) }));
    const isOpen = (h, i) => { const c = cards(h); return c.length > 2 && c.every((x, n) => x.open === (i === null ? n === 0 : x.id === i)); };
    let h = await look();
    const ids = cards(h).map((c) => c.id);
    ok(isOpen(h, null) && ids.indexOf(pin.id) < ids.indexOf(sooner.id) && ids.indexOf(sooner.id) < ids.indexOf(later.id), "events fold: closest date first and open, the rest closed");
    r = await call(pass, "POST", "/pass/x?secret=" + lamaP.secret + "&next=1", { body: { do: "rsvp", event_id: String(later.id), going: "1" } });
    ok(r.headers.location.endsWith("&ev=" + later.id + "#ev" + later.id) && isOpen(await look("&ev=" + later.id), later.id), "I'm in on a later event: that one stays open");
    ok(isOpen(await look("&ev=999999"), null) && isOpen(await look("&ev=x"), null), "an event they can't see opens the closest instead");
    r = await call(pass, "POST", "/pass/x?secret=" + lamaP.secret + "&next=1", { body: { do: "visa", event_id: String(later.id), guest_name: "", guest_whatsapp: "" } });
    ok(/&fold=guest#/.test(r.headers.location) && /ev-fold guest" open/.test(await look("&ev=" + later.id + "&fold=guest")) && !/ev-fold guest" open/.test(await look("&ev=" + later.id)), "Bring a guest is folded, and open after they've used it");
    for (const e of [later, sooner]) await A({ action: "event.delete", id: e.id });
  }
  await P(lamaP, { do: "rsvp", event_id: String(pin.id), going: "0" });
  // Settings: place, map, times and flyer can change; what isn't sent stays.
  await A({ action: "event.settings", id: pin.id, capacity: "", rsvp_open: true, visas_on: true, place: "TBA", map_url: "", flyer: "remove", starts_at: at(4000), ends_at: at(4100) });
  pin = await evOf("Pin Night");
  ok(pin.about, "settings sent without a description keep the old one");
  ok(!pin.map_url && !pin.flyer_v && new Date(pin.starts_at).toISOString() === at(4000), "place, map, time and flyer changed in Settings");
  await P(lamaP, { do: "rsvp", event_id: String(pin.id), going: "1" });
  page = await G(lamaP);
  ok(/The location isn’t set yet/.test(page), "TBA shows as not set yet");
  // Guests: the location comes with the QR code, once the visa is approved and the box ticked.
  await A({ action: "event.settings", id: pin.id, capacity: "", rsvp_open: true, visas_on: true, place: "Secret Roof", map_url: "https://maps.app.goo.gl/abc123" });
  await P(lamaP, { do: "visa", event_id: String(pin.id), guest_name: "Dana", guest_whatsapp: "0551112233" });
  let gv = (await dbq2("select * from visas where event_id = $1", [pin.id]))[0];
  await A({ action: "visa.decide", id: gv.id, approve: true });
  const visaH = require("../api/visa"), V = (x) => call(visaH, "GET", "/v/t?token=" + gv.token + (x || ""));
  ok(!/Secret Roof|abc123/.test((await V()).body) && (await V("&cal=1")).status === 404, "guest: location hidden until the box is ticked");
  await dbq2("update visas set consent_at = now() where id = $1", [gv.id]);
  ok(/Secret Roof/.test((await V()).body) && /abc123/.test((await V()).body) && /P1D/.test((await V("&cal=1")).body), "guest: location, map and calendar with the QR code");
  }

  // ---- notifications the founder sends ----
  {
    const { passJson, buildPass } = require("../api/_lib/pass"), { passportView } = require("../api/_lib/passport"), { autoSettings } = require("../api/_lib/notify");
    const field = async (m) => passJson(await passportView((await dbq2("select * from members where id = $1", [m.id]))[0]), { origin: "https://x", auto: await autoSettings() }).storeCard;
    let sc = await field(lamaB);
    ok(sc.backFields[1].key === "rsvp" && !sc.backFields[1].changeMessage && sc.backFields[2].key === "news" && sc.backFields[2].value === "Nothing new yet." && sc.backFields[2].changeMessage === "%@", "card has a news line before the first message, so the first one notifies");
    const pinId = JSON.parse((await A({ action: "overview" })).body).events.find((e) => e.name === "Pin Night").id;
    ok((await A({ action: "news.send", audience: "all", text: " " })).status === 400 && (await A({ action: "news.send", audience: "all", text: "x".repeat(161) })).status === 400 && (await A({ action: "news.send", audience: "coming:99999", text: "Hi" })).status === 400, "empty, too long or no group is refused");
    r = await A({ action: "news.send", audience: "coming:" + pinId, text: "Doors at  8." });
    const cnt = (await dbq2("select count(*)::int as n from members where news = 'Doors at 8.'", []))[0].n;
    ok(r.status === 200 && JSON.parse(r.body).members === 1 && cnt === 1 && (await field(lamaB)).backFields[0].value === "Doors at 8." && /\?news=latest$/.test((await field(lamaB)).backFields[1].value), "a message to people coming reaches only them");
    ok(/LATEST NEWS/.test(await G((await dbq2("select * from members where id = $1", [lamaB.id]))[0])), "it shows on their card page too");
    ok((await A({ action: "news.send", audience: "coming:" + pinId, text: "Doors at 8." })).status === 400, "the same message twice is refused: phones wouldn't show it");
    const inf = JSON.parse((await A({ action: "news.info" })).body);
    ok(inf.log.length === 1 && inf.groups.some((g) => g.key === "all") && inf.groups.some((g) => g.key === "unanswered:" + pinId), "history and groups listed");
    const before = (await dbq2("select max(pass_updated_at) as t from members", []))[0].t;
    await A({ action: "event.settings", id: pinId, capacity: "", rsvp_open: true, visas_on: true, place: "Another Roof" });
    ok(String((await dbq2("select max(pass_updated_at) as t from members", []))[0].t) === String(before) && JSON.parse((await A({ action: "news.info" })).body).log.length === 1, "changing an event sends nothing by itself");
    await A({ action: "news.auto", key: "stamps", on: false });
    sc = await field(lamaB);
    ok(!sc.auxiliaryFields[0].changeMessage && sc.backFields.find((f) => f.key === "weird_fact").changeMessage, "stamp notifications can be switched off on their own");
    await A({ action: "news.auto", key: "stamps", on: true });
    const built = await buildPass(await passportView((await dbq2("select * from members where id = $1", [lamaB.id]))[0]), "https://x");
    ok(built.length > 10000, "the card still builds");
    // Open the finished card: the signing library drops keys it doesn't know.
    fs.writeFileSync("/tmp/button.pkpass", built);
    const inside = (n) => require("child_process").execFileSync("unzip", ["-p", "/tmp/button.pkpass", n]);
    const pj = JSON.parse(inside("pass.json")), sha = require("crypto").createHash("sha1").update(inside("pass.json")).digest("hex");
    ok(pj.featuredActions.length === 1 && pj.featuredActions[0].type === "viewSchedule" && pj.featuredActions[0].url === "https://x/pass/" + lamaB.secret + "?next=1" && JSON.parse(inside("manifest.json"))["pass.json"] === sha,
      "the signed card carries the button to the short page");
    const go = require("../api/_lib/gwallet").objectJson(await passportView((await dbq2("select * from members where id = $1", [lamaB.id]))[0]), { issuerId: "1" });
    ok(/\?next=1$/.test(go.appLinkData.webAppLinkInfo.appTarget.targetUri.uri) && go.appLinkData.displayText.defaultValue.value.length <= 30, "the Android card has the button too");
  }

  // ---- Clocked Out on the Home Screen ----
  {
    const lm = async () => (await dbq2("select * from members where id = $1", [lamaB.id]))[0];
    const view = async (qs, ua) => (await call(pass, "GET", "/pass/x?secret=" + lamaB.secret + (qs || ""), { headers: { "user-agent": ua || "" } })).body;
    const back = async () => require("../api/_lib/pass").passJson(await passportView(await lm()), { origin: "https://x", passTypeId: "p", teamId: "t" }).storeCard.backFields;
    const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1";
    let bf = await back();
    ok(bf[0].key === "news" && bf[1].key === "news_link", "fresh news and its link come first on the back of the card");
    await dbq2("update members set news_at = now() - interval '15 days' where id = $1", [lamaB.id]);
    bf = await back();
    ok(bf[0].key === "app" && /\?app=1$/.test(bf[0].value) && !bf[0].changeMessage && bf[1].key === "rsvp", "the first link on the back says how to put it on the Home Screen, then Are you in");
    ok(/Open as Web App/.test(await view("&app=1", IOS)) && !/id="install"/.test(await view("&app=1", IOS)), "iPhone: the steps, no Install button that can't work");
    ok(/Copy my link/.test(await view("&app=1", IOS.replace(" Safari/604.1", " Instagram 350.0"))), "opened inside Instagram: sends them to Safari");
    ok(/id="install"/.test(await view("&app=1", "Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537.36")), "Android: an Install button");
    for (const qs of ["", "&next=1", "&card=1", "&app=1"]) ok(/rel="manifest"/.test(await view(qs, IOS)) && /js\/app\.js/.test(await view(qs, IOS)), "can be installed from page '" + qs + "'");
    ok(/class="app-box"/.test(await view("&next=1")) && /class="app-box"/.test(await view()), "both pages offer it");
    const film = /<video[^>]+preload="none"[^>]+src="\/assets\/app\/home-screen-iphone\.mp4"/;
    for (const qs of ["", "&next=1", "&app=1"]) ok(film.test(await view(qs, IOS)), "iPhone in Safari: the video is right there on page '" + qs + "'");
    ok(/Read the steps instead/.test(await view("&app=1", IOS)) && /Open as Web App/.test(await view("&app=1", IOS)), "and the steps can still be read");
    for (const ua of [IOS.replace(" Safari/604.1", " Instagram 350.0"), IOS.replace("Version/27.0", "CriOS/140.0"), "Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537.36", ""])
      for (const qs of ["&next=1", "&app=1"]) ok(!/<video/.test(await view(qs, ua)) && /\?app=1|id="byHand"|class="steps"|Copy my link/.test(await view(qs, ua)), "no iPhone Safari video where its steps don't match: " + (ua.slice(13, 40) || "computer") + qs);
    for (const f of ["mp4", "jpg"]) ok(fs.existsSync("assets/app/home-screen-iphone." + f), "the " + f + " is there");
    const card = await view("&card=1", IOS);
    ok(/class="qr big"/.test(card) && /aria-current="page"/.test(card) && !/name="instagram"/.test(card), "My card: the code, and no settings");
    const open = (host) => call(pass, "POST", "/pass/x?secret=" + lamaB.secret, { body: { do: "app.on" }, headers: { host } });
    await open("app.weareclockedout.com");
    ok(!(await lm()).app_on_at, "opening it on the test copy changes nothing");
    const was = await lm();
    ok((await open("www.weareclockedout.com")).status === 200 && (await lm()).app_on_at && new Date((await lm()).pass_updated_at).getTime() > new Date(was.pass_updated_at).getTime(), "the first time they open the app, their card updates");
    bf = await back();
    ok(bf[0].key === "rsvp" && !bf.some((f) => f.key === "app") && !/class="app-box"/.test(await view("&next=1")), "after that nothing tells them to install it");
  }

  // ---- notify by city ----
  {
    const { citiesOf } = require("../api/_lib/club");
    const eq = (t, a) => JSON.stringify(citiesOf(t)) === JSON.stringify(a);
    ok(eq("jeddah", ["Jeddah"]) && eq("Jeddah/bahrain", ["Jeddah", "Bahrain"]) && eq("Riyadh,Khobar and Jeddah", ["Riyadh", "Khobar", "Jeddah"]) && eq("Jeddah & Cairo", ["Jeddah", "Cairo"]) && eq("Riyadh, Jeddah, Abu Dhabi", ["Riyadh", "Jeddah", "Abu Dhabi"]) && eq("جدة", ["Jeddah"]) && eq("", []), "cities are read however people typed them");
    const ms = await dbq2("select id, number from members where number > 0 order by number limit 3", []);
    await dbq2("update members set city = null, news = null", []);
    r = await A({ action: "member.cities", rows: [{ number: ms[0].number, city: "Jeddah" }, { number: ms[1].number, city: "Riyadh / Jeddah" }, { number: ms[2].number, city: "Riyadh" }] });
    ok(JSON.parse(r.body).filled === 3 && JSON.parse((await A({ action: "member.cities", rows: [{ number: ms[0].number, city: "Dubai" }] })).body).filled === 0, "cities filled from the sheet, never replaced");
    const got = async (t) => (await dbq2("select id from members where news = $1 order by number", [t])).map((x) => x.id).join();
    await A({ action: "news.send", audience: "all", cities: ["Riyadh"], text: "Riyadh only" });
    ok(await got("Riyadh only") === [ms[1].id, ms[2].id].join(), "a Riyadh message reaches Riyadh, and people with both cities");
    await A({ action: "news.send", audience: "all", cities: ["Jeddah"], text: "Jeddah only" });
    ok(await got("Jeddah only") === [ms[0].id, ms[1].id].join() && await got("Riyadh only") === String(ms[2].id), "a Jeddah message leaves Riyadh-only members alone");
    ok((await A({ action: "news.send", audience: "all", cities: ["Tokyo"], text: "Hi" })).status === 400, "a city with nobody in it sends nothing");
    ok(/Everyone · Jeddah/.test((await A({ action: "news.info" })).body), "the history says which city");
  }

  // ---- notify one member ----
  {
    const ms = await dbq2("select id, name from members where number > 0 order by number limit 3", []);
    const got = async (t) => (await dbq2("select id from members where news = $1 order by number", [t])).map((x) => x.id).join();
    const send = (members, text, more) => A(Object.assign({ action: "news.send", audience: "members", members, text }, more));
    r = await send([ms[1].id], "Your lighter is ready.", { cities: ["Tokyo"] });
    ok(r.status === 200 && JSON.parse(r.body).members === 1 && await got("Your lighter is ready.") === String(ms[1].id), "a message to one member reaches only them");
    await send([ms[0].id, String(ms[2].id), ms[0].id], "See you both.");
    ok(await got("See you both.") === [ms[0].id, ms[2].id].join(), "a few members can be picked");
    ok((await send([], "Hi")).status === 400 && (await send(undefined, "Hi")).status === 400 && (await send("all", "Hi")).status === 400, "nobody picked sends nothing");
    ok((await send([ms[0].id, 999999], "Gone")).status === 400 && await got("Gone") === "", "someone who no longer exists stops the send");
    ok(JSON.parse((await A({ action: "news.info" })).body).log.some((l) => l.text === "Your lighter is ready." && /^CO-\d{4} /.test(l.audience) && l.audience.includes(ms[1].name)), "the history says who got it");
    ok((await call(admin, "POST", "/api/admin", { body: { action: "news.send", audience: "members", members: [ms[0].id], text: "No" } })).status === 401, "only the founder can send");
  }

  // ---- News: the whole story behind a notification ----
  {
    const Push = require("../api/_lib/push"), { passJson } = require("../api/_lib/pass"), sent = [];
    Push.setSender({ generateVAPIDKeys: () => require("web-push").generateVAPIDKeys(), sendNotification: async (s, body) => { sent.push({ to: s.endpoint, note: JSON.parse(body) }); } });
    const J = async (b) => { const x = await A(b); return Object.assign(JSON.parse(x.body), { _s: x.status }); };
    const ms = await dbq2("select * from members where number > 0 order by number limit 2", []), [a, b] = ms;
    const see = async (m, n, more) => call(pass, "GET", "/pass/x?secret=" + m.secret + "&news=" + n + (more || ""));
    const evId = (await dbq2("select id from events where name = 'Pin Night'", []))[0].id;
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const sub = { endpoint: "https://web.push.apple.com/newsa", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } };
    ok((await call(pass, "POST", "/pass/x?secret=" + a.secret + "&push=1", { body: { do: "push.on", sub } })).status === 200, "notifications can be turned on from News, not just a chat");
    const before = (await J({ action: "news.info" })).log.length;
    for (const story of [{ title: "x".repeat(81) }, { body: "x".repeat(4001) }, { link_url: "javascript:alert(1)" }, { event_id: 99999 }, { picture: "data:text/html;base64,AAAA" }])
      ok((await J({ action: "news.send", audience: "all", text: "Bad story", story }))._s === 400, "a story that can't work is refused: " + Object.keys(story)[0]);
    ok((await J({ action: "news.info" })).log.length === before && !sent.length, "and nothing was sent");

    r = await J({ action: "news.send", audience: "members", members: [a.id, b.id], text: "Something new on 16 Jan.", story: { title: "Meet the <b>stations</b>", body: "First part.\n\nSee https://example.com/a?x=1&y=2. Bye <script>", event_id: evId, picture: PNG } });
    const id = r.id;
    ok(r._s === 200 && r.direct === 1 && sent.length === 1 && sent[0].note.url === "/pass/" + a.secret + "?news=" + id && sent[0].note.body === "Something new on 16 Jan.", "a tap on our notification opens the story, on their own link");
    const back = async (m) => passJson(await passportView((await dbq2("select * from members where id = $1", [m.id]))[0]), { origin: "https://x", passTypeId: "p", teamId: "t" }).storeCard.backFields.find((f) => f.key === "news");
    ok((await back(a)).value === "Something new on 16 Jan." && !(await back(a)).changeMessage && (await back(b)).changeMessage === "%@", "nobody gets it twice: the card stays quiet for whoever got ours, and notifies the rest");
    ok(/foot-tabs/.test(await G(b)) && /class="dot" aria-label="\d+ unread"/.test(await G(b)) && new RegExp("\\?news=" + id + '"').test(await G(b)), "their page shows it as unread");
    const nx = (await call(pass, "GET", "/pass/x?secret=" + b.secret + "&next=1")).body;
    ok(nx.indexOf("LATEST NEWS") > 0 && nx.indexOf("LATEST NEWS") < nx.indexOf("<h1"), "unread news is first on What's next");
    let st = (await see(b, "latest")).body;
    ok(/<h1>Meet the &lt;b&gt;stations/.test(st) && /<p>First part\.<\/p>/.test(st) && /href="https:\/\/example\.com\/a\?x=1&amp;y=2"/.test(st) && !/<script>/.test(st) && new RegExp("ev=" + evId + "#ev" + evId).test(st), "the card's link opens the newest story, with its event's button, safely");
    const pic = /\/api\/photo\?news=(\d+)&amp;v=(\w+)/.exec(st);
    ok((await call(photo, "GET", "/api/photo?news=" + pic[1] + "&v=" + pic[2])).status === 200 && (await call(photo, "GET", "/api/photo?news=" + pic[1])).status === 404, "its picture shows only with its key");
    await see(b, id);
    let log = (await J({ action: "news.info" })).log.find((x) => x.id === id);
    ok(log.opened === 1 && log.members === 2 && log.direct === 1, "the dashboard counts who opened it, once each");
    const other = (await dbq2("select * from members where id <> $1 and id <> $2 limit 1", [a.id, b.id]))[0];
    ok(other && !/stations/.test((await see(other, id)).body) && /isn’t up any more/.test((await see(other, id)).body) && !/stations/.test((await see(other, "all")).body), "someone it wasn't sent to can't open it");

    ok((await J({ action: "news.save", id, story: { title: "Fixed", body: "New words", link_url: "https://example.com/go", link_label: "Go", picture: "remove" } }))._s === 200 && sent.length === 1, "a story can be fixed without notifying anyone");
    st = (await see(a, id)).body;
    ok(/<h1>Fixed</.test(st) && /New words/.test(st) && />Go<\/a>/.test(st) && !/api\/photo\?news/.test(st), "and the page shows the fix");
    await J({ action: "news.send", audience: "all", text: "For everyone." });
    const nid = JSON.parse((await A({ action: "member.create", name: "Late L.", number: 880 })).body);
    const late = (await dbq2("select * from members order by id desc limit 1", []))[0];
    ok(nid && /For everyone\./.test((await see(late, "all")).body) && !/Fixed/.test((await see(late, "all")).body) && !/class="dot"/.test(await G(late)), "someone who joins later can read what went to everyone, and nothing else");
    await dbq2("delete from members where id = $1", [late.id]);
    const e2 = (await J({ action: "news.info" })).log[0];
    ok(e2.text === "For everyone." && (await J({ action: "news.hide", id: e2.id }))._s === 200 && !/For everyone/.test((await see(a, "all")).body) && !/For everyone/.test(await G(a)) && !(await back(b)).changeMessage && sent.length === 2, "taking one down removes it everywhere, quietly");
    for (const x of ["news.save", "news.hide"]) ok((await call(admin, "POST", "/api/admin", { body: { action: x, id } })).status === 401, "only the founder can use " + x);
    await dbq2("delete from push_subs", []); await dbq2("update members set news = null, news_at = null, news_quiet = null", []);
  }

  // ---- photos members send ----
  {
    const J = async (b) => { const x = await A(b); return Object.assign(JSON.parse(x.body), { _s: x.status }); };
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const JPG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD";
    await A({ action: "member.create", name: "Photo T.", number: 9001 });
    const find = async () => (await dbq2("select * from members where number = 9001", []))[0];
    let m = await find();
    const url = "/pass/x?secret=" + m.secret, card = async () => (await call(pass, "GET", url)).body;
    const sendPh = (d) => call(pass, "POST", url, { body: { do: "photo", photo: d } });
    ok(/ADD YOUR PHOTO/.test(await card()), "no photo yet: the card page asks for one");
    ok((await sendPh("data:image/svg+xml;base64,AAAA")).status === 400 && (await sendPh("data:image/png;base64," + "A".repeat(800 * 1024))).status === 400, "other file types and huge files are refused");
    ok((await call(pass, "POST", "/pass/x?secret=nope", { body: { do: "photo", photo: PNG } })).status === 404, "no photo without the member's own link");
    ok((await sendPh(JPG)).status === 200 && /PHOTO SENT/.test(await card()) && !(await find()).photo, "a sent photo waits and the card doesn't change");
    const mine = async () => (await J({ action: "overview" })).photos.filter((x) => x.member_id === m.id)[0];
    const first = await mine();
    await sendPh(PNG);
    const second = await mine();
    ok(first.token !== second.token && (await J({ action: "photo.approve", id: m.id, token: first.token, photo: PNG }))._s === 409, "a newer photo can't be approved unseen");
    ok((await call(admin, "POST", "/api/admin", { body: { action: "photo.get", id: m.id, token: second.token } })).status === 401, "only the dashboard can open it");
    ok((await J({ action: "photo.get", id: m.id, token: second.token })).photo === PNG, "the dashboard opens it");
    await J({ action: "photo.ask", id: m.id, token: second.token, note: "Just <b>you</b>, please." });
    const row = (await dbq2("select * from member_photos where member_id = $1", [m.id]))[0];
    ok(row.image === null && !await mine() && /ONE MORE PHOTO/.test(await card()) && /Just &lt;b&gt;you/.test(await card()), "asking for another deletes it and tells the member why");
    await sendPh(PNG);
    const was = new Date((await find()).pass_updated_at).getTime();
    ok((await J({ action: "photo.approve", id: m.id, token: (await mine()).token, photo: PNG })).ok, "approved");
    m = await find();
    ok(m.photo && new Date(m.pass_updated_at).getTime() >= was && !await mine() && /CHANGE YOUR PHOTO/.test(await card()), "it's on the card and off the list");
    await sendPh(JPG); await call(pass, "POST", url, { body: { do: "photo.back" } });
    ok(!await mine() && (await find()).photo === m.photo, "a member can take a waiting photo back");
    await sendPh(JPG); await A({ action: "member.update", id: m.id, name: m.name, number: 9001, photo: PNG });
    ok(!await mine(), "uploading one yourself clears the waiting one");
    await sendPh(JPG); await A({ action: "member.delete", id: m.id });
    ok(!await mine(), "deleting a member removes their waiting photo");
    const gone = (await J({ action: "trash.list" })).items || [];
    const t = gone.filter((x) => /9001/.test(x.label))[0];
    if (t) { await A({ action: "trash.restore", id: t.id }); ok(await mine(), "restoring them brings it back"); }
  }


  // ---- Google Wallet (Android). Google itself is played by a stand-in here. ----
  {
    const G = require("../api/_lib/gwallet"), crypto = require("crypto");
    const dq = async (t, p) => (await pg.query(t, p)).rows;
    const J = async (b) => { const x = await A(b); return Object.assign(JSON.parse(x.body), { _s: x.status }); };
    const UA = { android: "Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile", iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari" };
    await J({ action: "member.create", name: "Droid D.", number: 900 });
    let zero = (await dq("select * from members where number = 0"))[0];
    if (!zero) { await dq("insert into members (number, code, secret, auth_token, name) values (0, 'zerocode', 'zerosecretzerosecret', 'zerotoken', 'Founder')"); zero = (await dq("select * from members where number = 0"))[0]; }
    const droid = (await dq("select * from members where number = 900"))[0];
    const see = async (m, ua, extra) => call(pass, "GET", "/pass/x?secret=" + m.secret + (extra || ""), { headers: { "user-agent": ua || "" } });

    let b = (await see(droid, UA.android)).body;
    ok(!/Apple Wallet/.test(b) && /\?app=1/.test(b) && b.indexOf('id="qr"') < b.indexOf("YOUR CARD COLOUR") && b.split('id="qr"').length === 2, "Android before Google: QR code first, no Apple button");
    b = (await see(droid, UA.iphone)).body;
    ok(/Add to Apple Wallet/.test(b) && !/google-wallet/.test(b), "iPhone: only the Apple button");
    ok((await see(droid, UA.android, "&google=1")).status === 503, "no key yet: a kind page, not an error");
    ok((await J({ action: "google.mode", mode: "on" }))._s === 400, "can't be switched on without the key");
    process.env.GOOGLE_WALLET_KEY = "{broken";
    ok(!G.googleConfig().ready && G.googleConfig().problem, "a badly pasted key is explained");

    const kp = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    process.env.GOOGLE_WALLET_KEY = JSON.stringify({ client_email: "test@test.iam.gserviceaccount.com", private_key: kp.privateKey });
    const store = new Map(), calls = []; let users = false, quota = false, down = false;
    const realFetch = global.fetch;
    global.fetch = async (url, o) => {
      const reply = (status, j) => ({ status, ok: status < 300, json: async () => j });
      if (down) throw new Error("offline");
      if (/oauth2/.test(url)) return reply(200, { access_token: "t", expires_in: 3600 });
      const [kind, id, verb] = url.split("/walletobjects/v1/")[1].split("/");
      const body = o.body ? JSON.parse(o.body) : null;
      calls.push({ m: o.method, kind, id, verb, body });
      if (verb === "addMessage") {
        if (quota && body.message.messageType === "TEXT_AND_NOTIFY") return reply(429, {});
        store.get(id).messages = (store.get(id).messages || []).concat(body.message);
        return reply(200, {});
      }
      if (o.method === "POST") { store.set(body.id, body); return reply(200, Object.assign({}, body, { hasUsers: users })); }
      if (!store.has(id)) return reply(404, {});
      if (o.method === "PATCH") store.set(id, Object.assign({}, store.get(id), body));
      return reply(200, Object.assign({}, store.get(id), { hasUsers: users }));
    };
    try {
      b = (await see(droid, UA.android)).body;
      ok(!/google-wallet/.test(b) && /\?app=1/.test(b), "in testing, other members don't see the Google button");
      ok(/google-wallet/.test((await see(zero, UA.iphone)).body), "in testing, the founder's own card does");
      ok((await J({ action: "google.mode", mode: "on" })).ok, "switched on for everyone");
      b = (await see(droid, UA.android)).body;
      ok(/google-wallet\.svg/.test(b) && !/Add to Apple Wallet/.test(b), "Android gets the Google button");
      ok(!/google-wallet/.test((await see(droid, UA.iphone)).body), "iPhone still gets only Apple");

      let x = await see(droid, UA.android, "&google=1");
      ok(x.status === 303 && x.headers.location.startsWith("https://pay.google.com/gp/v/save/") && x.headers.location.length < 1800, "the button opens Google Wallet, with a short enough link");
      const jwt = x.headers.location.split("/save/")[1].split(".");
      ok(crypto.verify("RSA-SHA256", Buffer.from(jwt[0] + "." + jwt[1]), kp.publicKey, Buffer.from(jwt[2], "base64url")), "the link is signed with our key");
      const oid = JSON.parse(Buffer.from(jwt[1], "base64url")).payload.genericObjects[0].id;
      let o = store.get(oid);
      const row = (id) => store.get(oid).textModulesData.find((t) => t.id === id).body;
      ok(o.header.defaultValue.value === "Droid D." && o.hexBackgroundColor === "#B4281E" && o.barcode.value.endsWith("/m/CO-0900-" + droid.code) && row("number") === "CO-0900", "right name, colour, number and the same QR code");
      ok(!/gender|whatsapp|city/i.test(JSON.stringify(o)), "nothing private on it");
      ok([...store.keys()].some((k) => k.endsWith(".clockedout_member")), "the card design was made once");
      x = await see(droid, UA.android, "&google=1");
      ok(x.status === 303, "tapping it again works");

      const ev = (await dq("select id from events where kind = 'event' and parent_id is null order by id limit 1"))[0];
      await A({ action: "stamp.add", member_id: droid.id, event_id: ev.id });
      ok(row("page") === "1 / 8" && !(store.get(oid).messages || []).length, "a stamp updates the card; not on a phone yet, so no message");
      users = true;
      ok((await J({ action: "google.check" })).saved.includes(droid.id), "the dashboard learns it's on a phone");
      ok(JSON.parse((await A({ action: "overview" })).body).members.find((m) => m.id === droid.id).android === true, "and shows it");
      await A({ action: "news.send", audience: "all", text: "Doors at 7." });
      let msgs = store.get(oid).messages;
      ok(msgs.length === 1 && /^Doors at 7\.\n<a href="https:[^"]+\?news=latest">Read more<\/a>$/.test(msgs[0].body) && msgs[0].messageType === "TEXT_AND_NOTIFY" && row("news") === "Doors at 7.", "a dashboard message notifies the Android phone");
      await call(pass, "POST", "/pass/x?secret=" + droid.secret, { body: { do: "colour", colour: "white" } });
      ok(store.get(oid).hexBackgroundColor === "#FBF9F4" && store.get(oid).messages.length === 1, "a colour change updates quietly");
      quota = true;
      await A({ action: "news.send", audience: "all", text: "Doors at 8." });
      msgs = store.get(oid).messages;
      ok(msgs.length === 2 && msgs[1].messageType === "TEXT", "past Google's daily limit, it's added without a notification");
      quota = false; down = true;
      const ev2 = (await dq("select id from events where kind = 'event' and parent_id is null and id <> $1 order by id limit 1", [ev.id]))[0];
      ok((await A({ action: "stamp.add", member_id: droid.id, event_id: ev2.id })).status === 200, "Google being down never blocks a stamp");
      ok((await see(droid, UA.android, "&google=1")).status === 502, "and the button says to try again");
      down = false;
      await J({ action: "cards.refresh" });
      msgs = store.get(oid).messages;
      ok(row("page") === "2 / 8" && /You collected the/.test(msgs[msgs.length - 1].body), "the next update catches up, stamp message included");
      await A({ action: "member.delete", id: droid.id });
      ok(store.get(oid).state === "INACTIVE", "a deleted member's card is retired");
      const t = (await dq("select id from trash where kind = 'member' and member_id = $1", [droid.id]))[0];
      await A({ action: "trash.restore", id: t.id });
      ok(store.get(oid).state === "ACTIVE", "and comes back when they're restored");
    } finally { global.fetch = realFetch; delete process.env.GOOGLE_WALLET_KEY; }
  }

  console.log("\nAll passport checks passed.");
})().catch((e) => { console.error(e); process.exit(1); });
