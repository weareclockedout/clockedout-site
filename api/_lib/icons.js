// Event stamps. Lab Rat is built in (assets/passport/stamps/). Every other
// stamp is uploaded in the dashboard: it lives in the stamp_art table and
// events point to it as "ART:<id>".
"use strict";

// Built-in finished stamps in assets/passport/stamps/.
const ART = {
  LABRAT: "labrat.png", // rare: electric blue, only a few members get it
  HELP: "help/01.png", // Helping Hand: given by hand, changes colour each time (HELP_COLOURS)
  HELPGOLD: "help/gold.png" // all gold: every 10th Helping Hand gives one
};

// The Helping Hand's 10 colours, in order (founder, 2026-12-28). It's one stamp on
// the card: the count decides which colour shows, and the 10th brings the gold.
const HELP_COLOURS = ["Rug Red", "Sunset", "Bougainvillea", "Late Night", "Deep Sea", "Corniche", "Reef", "Palm", "Karak", "Lights Out"];
const HELP_FILES = {};
HELP_COLOURS.forEach((c, i) => { HELP_FILES["HELP" + (i + 1)] = "help/" + String(i + 1).padStart(2, "0") + ".png"; });
// The step a count is on: 1 to 10, then round again (the 11th is Rug Red).
const helpStep = (times) => ((Math.max(1, times || 1) - 1) % HELP_COLOURS.length) + 1;
// The picture to show for a stamp held this many times.
const shownIcon = (key, times) => (key === "HELP" ? "HELP" + helpStep(times) : key);
const BY_HAND = ["HELP", "HELPGOLD"]; // never offered as an event's stamp

const LABELS = {
  LABRAT: "Lab Rat",
  HELP: "Helping Hand",
  HELPGOLD: "Helping Hand Gold"
};

function artFile(key) { return ART[key] || HELP_FILES[key] || null; }

// The id of an uploaded stamp ("ART:12" -> 12), or null.
function uploadedId(key) {
  const m = /^ART:(\d{1,9})$/.exec(String(key || ""));
  return m ? parseInt(m[1], 10) : null;
}

// Web address of a stamp picture, or null for an event from before uploads
// (those show the plain red ring).
function stampImageUrl(key) {
  if (artFile(key)) return "/assets/passport/stamps/" + artFile(key);
  const id = uploadedId(key);
  return id ? "/api/photo?art=" + id : null;
}

module.exports = { ART, LABELS, HELP_COLOURS, BY_HAND, helpStep, shownIcon, artFile, uploadedId, stampImageUrl };
