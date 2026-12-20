// Clocked Out · Inner Circle signups
// Each signup from weareclockedout.com becomes one row on the "Signups" tab.

const TAB = "Signups";
const COLUMNS = [
  ["member", "Member #"],
  ["submittedAtJeddah", "Signed up (Jeddah)"],
  ["fullName", "Full name"],
  ["whatsapp", "WhatsApp"],
  ["email", "Email"],
  ["city", "City"],
  ["dayEnds", "Day ends"],
  ["wantToTry", "Wants to try"],
  ["comingAlone", "Coming alone"],
  ["format", "Format"],
  ["heardFrom", "Heard about us"],
  ["consent", "Consent"],
  ["submittedAt", "Signed up (UTC)"],
  ["page", "Page"]
];

// Run this once from the editor: it creates the Signups tab and its headings.
function setup() {
  getSheet();
}

function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone("Asia/Riyadh");
  let sheet = ss.getSheetByName(TAB);
  if (!sheet) {
    sheet = ss.getSheets()[0];
    sheet.setName(TAB);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, COLUMNS.length)
      .setValues([COLUMNS.map(c => c[1])])
      .setFontWeight("bold")
      .setBackground("#F2C94C");
    sheet.setFrozenRows(1);
    sheet.setColumnWidths(1, COLUMNS.length, 150);
  }
  return sheet;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    d.fullName = d.fullName || d.firstName;
    if (!d.fullName || !d.whatsapp || !d.email || d.consent !== true) {
      return json({ ok: false, error: "missing" });
    }
    const sheet = getSheet();
    // Next number = highest Member # so far + 1, so deleting or moving a row
    // never hands out a number someone already has.
    const last = sheet.getLastRow();
    const taken = last > 1 ? sheet.getRange(2, 1, last - 1, 1).getValues().map(r => parseInt(r[0], 10)).filter(n => n > 0) : [];
    const member = (taken.length ? Math.max.apply(null, taken) : 0) + 1;
    d.member = member;
    d.consent = "Yes";
    sheet.appendRow(COLUMNS.map(c => clean(d[c[0]])));
    return json({ ok: true, member: member });
  } catch (err) {
    return json({ ok: false, error: "server" });
  } finally {
    lock.releaseLock();
  }
}

// Opening the web app link in a browser just confirms it's running.
function doGet() {
  return ContentService.createTextOutput("Inner Circle sign-up endpoint is running.");
}

// Keep values as plain text: phone numbers keep their +966, nothing runs as a formula.
function clean(v) {
  if (v === undefined || v === null) return "";
  const s = String(v).slice(0, 300);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
