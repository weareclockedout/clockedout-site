// Clocked Out · send new sign-ups to the passport dashboard
//
// Every minute this checks the "Signups" tab. Any row that is new or has changed
// (and has a Member # and a name) is sent to the dashboard, which adds the new
// member straight away. Nobody is ever added twice, and the sheet never overwrites
// changes made in the dashboard: it only fills in details that are still empty.
// The one exception is the Gender column (filled in by hand, Female or Male): when
// it has a value, the dashboard takes it. Gender is only for the dashboard and is
// never shown on a member's card or page.
//
// Set-up (once):
// 1. In the Google Sheet: Extensions › Apps Script. Next to "Files", press + › Script,
//    name it dashboard-sync, and paste this whole file in.
// 2. Fill in the three values below, then press Save.
// 3. Pick setupDashboardSync in the function menu at the top and press Run.
//    Google asks for permission the first time: allow it.
// 4. Open the dashboard: "Automatic sync from the sign-up sheet" now says Connected.
//
// To stop it, run stopDashboardSync.

const SYNC = {
  // Dashboard › Automatic sync from the sign-up sheet › Set-up details
  DASHBOARD_URL: "https://app.weareclockedout.com/api/admin",
  SYNC_KEY: "",
  // Vercel › clockedout-site › Settings › Deployment Protection ›
  // Protection Bypass for Automation (note: "Google Sheet sign-up sync").
  // Needed while the dashboard is on app.weareclockedout.com (a test address).
  VERCEL_BYPASS: ""
};

const SYNC_TAB_NAME = "Signups";
const SYNC_DONE = "synced_"; // + member number: the version of that row the dashboard has

function setupDashboardSync() {
  if (!/^https:\/\/.+\/api\/admin$/.test(SYNC.DASHBOARD_URL)) throw new Error("Paste the DASHBOARD ADDRESS from the dashboard into DASHBOARD_URL.");
  if (SYNC.SYNC_KEY.length !== 32) throw new Error("Paste the SYNC KEY from the dashboard into SYNC_KEY.");
  stopDashboardSync();
  ScriptApp.newTrigger("syncToDashboard").timeBased().everyMinutes(1).create();
  // Start fresh so every row is checked once.
  const props = PropertiesService.getScriptProperties();
  Object.keys(props.getProperties()).forEach(function (k) { if (k.indexOf(SYNC_DONE) === 0) props.deleteProperty(k); });
  const r = syncToDashboard();
  Logger.log("Sync is on. First check: " + JSON.stringify(r));
}

function stopDashboardSync() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "syncToDashboard") ScriptApp.deleteTrigger(t);
  });
}

function syncToDashboard() {
  // A separate lock from the sign-up form's, so a slow sync never holds up a sign-up.
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) return { skipped: "another sync is running" };
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SYNC_TAB_NAME);
    if (!sheet || sheet.getLastRow() < 2) return { rows: 0 };
    const range = sheet.getDataRange();
    const shown = range.getDisplayValues(), raw = range.getValues();
    const head = shown[0].map(function (h) { return String(h).trim().toLowerCase(); });
    const col = function (name) { return head.indexOf(name); };
    const cNum = col("member #"), cName = col("full name") !== -1 ? col("full name") : col("first name"), cWa = col("whatsapp"), cWants = col("wants to try"), cUtc = col("signed up (utc)"), cGender = col("gender"), cCity = col("city");
    if (cNum === -1 || cName === -1) throw new Error("The Signups tab needs the \"Member #\" and \"First name\" (or \"Full name\") columns.");

    const props = PropertiesService.getScriptProperties();
    const done = props.getProperties();
    const changed = [];
    for (let i = 1; i < shown.length; i++) {
      const row = {
        number: String(shown[i][cNum]).trim(),
        full_name: niceName(shown[i][cName]),
        whatsapp: cWa === -1 ? "" : String(shown[i][cWa]).trim(),
        wants: cWants === -1 ? "" : String(shown[i][cWants]).trim(),
        clocked_in: cUtc === -1 ? "" : jeddahDay(raw[i][cUtc]),
        gender: cGender === -1 ? "" : String(shown[i][cGender]).trim(),
        city: cCity === -1 ? "" : String(shown[i][cCity]).trim()
      };
      if (!/^\d+$/.test(row.number) || !row.full_name) continue; // still being typed
      const version = fingerprint(row);
      if (done[SYNC_DONE + row.number] !== version) changed.push({ row: row, version: version });
    }

    const tally = { sent: 0, added: 0, filled: 0, clash: 0 };
    for (let i = 0; i < changed.length; i += 25) {
      const batch = changed.slice(i, i + 25);
      const res = send(batch.map(function (c) { return c.row; }));
      res.results.forEach(function (r) {
        const c = batch.find(function (x) { return x.row.number === String(r.number); });
        if (!c || r.status === "incomplete") return;
        // A clash isn't remembered, so the row is tried again every minute and goes
        // in by itself as soon as the number is fixed in the sheet or the dashboard.
        if (r.status !== "clash") props.setProperty(SYNC_DONE + c.row.number, c.version);
        if (tally[r.status] !== undefined) tally[r.status]++;
        if (r.status === "clash") Logger.log("Not added: #" + c.row.number + " " + c.row.full_name + ". " + r.why);
      });
      tally.sent += batch.length;
    }
    return tally;
  } finally {
    lock.releaseLock();
  }
}

function send(rows) {
  const headers = {};
  if (SYNC.VERCEL_BYPASS) headers["x-vercel-protection-bypass"] = SYNC.VERCEL_BYPASS;
  const res = UrlFetchApp.fetch(SYNC.DASHBOARD_URL, {
    method: "post",
    contentType: "application/json",
    headers: headers,
    payload: JSON.stringify({ action: "sheet.sync", key: SYNC.SYNC_KEY, rows: rows }),
    muteHttpExceptions: true,
    followRedirects: false
  });
  const code = res.getResponseCode(), text = res.getContentText();
  let body = null;
  try { body = JSON.parse(text); } catch (e) { /* not JSON: see below */ }
  if (code === 200 && body && body.ok) return body;
  if (body && body.error) throw new Error("Dashboard said: " + body.error);
  if (code === 401 || code === 403 || (code >= 300 && code < 400)) {
    throw new Error("The test site's login page blocked the sync. Check VERCEL_BYPASS (Protection Bypass for Automation).");
  }
  throw new Error("The dashboard didn't answer (" + code + "). The sync tries again in a minute.");
}

// "najia hamzah" -> "Najia Hamzah"; names already capitalised stay as typed.
function niceName(s) {
  return String(s || "").trim().replace(/\s+/g, " ").split(" ")
    .map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" ");
}

// The day they signed up, in Jeddah time, from the "Signed up (UTC)" column.
function jeddahDay(v) {
  const d = v instanceof Date ? v : new Date(String(v || "").trim());
  return isNaN(d) ? "" : Utilities.formatDate(d, "Asia/Riyadh", "yyyy-MM-dd");
}

function fingerprint(row) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(row), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes).slice(0, 12);
}
