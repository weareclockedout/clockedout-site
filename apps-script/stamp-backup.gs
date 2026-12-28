// Clocked Out · nightly copy of everyone's stamps
//
// Every night this asks the dashboard for each member's progress, every stamp and the
// history, and writes them to a separate private sheet, "Clocked Out · Stamp backup".
// It only reads from the dashboard. Don't edit the backup sheet: it's rewritten each night.
//
// Set-up (once): this file sits next to dashboard-sync.gs in the sign-up sheet's
// Apps Script project and uses its three values. Pick setupStampBackup and press Run.
// To stop it, run stopStampBackup.

function setupStampBackup() {
  stopStampBackup();
  const url = backupStamps();
  ScriptApp.newTrigger("backupStamps").timeBased().everyDays(1).atHour(3).inTimezone("Asia/Riyadh").create();
  Logger.log("Backup is on. Sheet: " + url);
}

function stopStampBackup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "backupStamps") ScriptApp.deleteTrigger(t);
  });
}

function backupStamps() {
  const headers = {};
  if (SYNC.VERCEL_BYPASS) headers["x-vercel-protection-bypass"] = SYNC.VERCEL_BYPASS;
  const res = UrlFetchApp.fetch(SYNC.DASHBOARD_URL, { method: "post", contentType: "application/json", headers: headers,
    payload: JSON.stringify({ action: "backup.read", key: SYNC.SYNC_KEY }), muteHttpExceptions: true, followRedirects: false });
  let d = null;
  try { d = JSON.parse(res.getContentText()); } catch (e) { /* not JSON: see below */ }
  if (res.getResponseCode() !== 200 || !d || !d.ok) throw new Error("The dashboard didn't answer (" + res.getResponseCode() + "). " + (d && d.error ? d.error : ""));
  // Never replace a good copy with an empty one.
  if (!d.members.length) throw new Error("The dashboard sent no members, so last night's copy was kept.");

  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty("stamp_backup_sheet"), book;
  if (id) book = SpreadsheetApp.openById(id);
  else {
    book = SpreadsheetApp.create("Clocked Out · Stamp backup");
    book.setSpreadsheetTimeZone("Asia/Riyadh");
    props.setProperty("stamp_backup_sheet", book.getId());
  }
  fillBackupTab(book, "Progress", ["Member no.", "Name", "Tier", "Stamps", "Page", "On this page (of 8)", "Helping Hands", "Gold", "Last stamp"], d.members, [8]);
  fillBackupTab(book, "All stamps", ["Member no.", "Name", "Stamp", "Times", "From", "First given", "Last given"], d.stamps, [5, 6]);
  fillBackupTab(book, "History", ["When", "Member no.", "Name", "Stamp", "What happened", "Count", "Note", "By"], d.history, [0]);
  const blank = book.getSheetByName("Sheet1");
  if (blank && book.getSheets().length > 1) book.deleteSheet(blank);
  return book.getUrl();
}

function fillBackupTab(book, name, head, rows, dates) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  const out = rows.map(function (r) {
    return r.map(function (v, i) {
      if (dates.indexOf(i) !== -1) return v ? new Date(v) : "";
      return typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v; // text, never a formula
    });
  });
  sheet.clearContents();
  sheet.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
  sheet.setFrozenRows(1);
  if (out.length) {
    sheet.getRange(2, 1, out.length, head.length).setValues(out);
    dates.forEach(function (i) { sheet.getRange(2, i + 1, out.length, 1).setNumberFormat("d mmm yyyy, h:mm am/pm"); });
  }
}
