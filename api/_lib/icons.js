// Event stamps. Lab Rat is built in (assets/passport/stamps/). Every other
// stamp is uploaded in the dashboard: it lives in the stamp_art table and
// events point to it as "ART:<id>".
"use strict";

// Built-in finished stamps in assets/passport/stamps/.
const ART = {
  LABRAT: "labrat.png" // rare: electric blue, only a few members get it
};

const LABELS = {
  LABRAT: "Lab Rat"
};

function artFile(key) { return ART[key] || null; }

// The id of an uploaded stamp ("ART:12" -> 12), or null.
function uploadedId(key) {
  const m = /^ART:(\d{1,9})$/.exec(String(key || ""));
  return m ? parseInt(m[1], 10) : null;
}

// Web address of a stamp picture, or null for an event from before uploads
// (those show the plain red ring).
function stampImageUrl(key) {
  if (ART[key]) return "/assets/passport/stamps/" + ART[key];
  const id = uploadedId(key);
  return id ? "/api/photo?art=" + id : null;
}

module.exports = { ART, LABELS, artFile, uploadedId, stampImageUrl };
