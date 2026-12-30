// Event stamps. Lab Rat is built in (assets/passport/stamps/). Every other
// stamp is uploaded in the dashboard: it lives in the stamp_art table and
// events point to it as "ART:<id>".
"use strict";

// Stamps given by hand that change every time (founder, 2026-12-28 and 2026-12-30).
// Each is one stamp on the card: the count decides which picture shows, and the last
// step brings the all-gold one. Pictures: assets/passport/stamps/<dir>/01.png to 10.png
// and gold.png.
const SERIES = {
  // The same picture in 10 colours.
  HELP: { name: "Helping Hand", gold: "HELPGOLD", goldName: "Helping Hand Gold", dir: "help", noun: "colours", now: "Colour now", toGold: "gold", againGold: "the next gold",
    steps: ["Rug Red", "Sunset", "Bougainvillea", "Late Night", "Deep Sea", "Corniche", "Reef", "Palm", "Karak", "Lights Out"] },
  // The Chair Knight: one new piece of gear each time.
  QUEST: { name: "Sidequest", gold: "QUESTGOLD", goldName: "Sidequest Warrior", dir: "quest", noun: "levels", now: "Level now", toGold: "Sidequest Warrior", againGold: "the next Sidequest Warrior",
    steps: ["Coffee", "Pencil Sword", "Flying Tie", "Pot Helmet", "Clock Shield", "Cape", "Rocket Chair", "Real Helmet", "Chase the Alarm", "Night Mode"] }
};

// Built-in finished stamps in assets/passport/stamps/, and their names.
const ART = { LABRAT: "labrat.png" }; // rare: electric blue, only a few members get it
const LABELS = { LABRAT: "Lab Rat" };
const STEP_FILES = {};
const BY_HAND = []; // never offered as an event's stamp
Object.keys(SERIES).forEach((k) => {
  const s = SERIES[k];
  ART[k] = s.dir + "/01.png"; LABELS[k] = s.name;
  ART[s.gold] = s.dir + "/gold.png"; LABELS[s.gold] = s.goldName;
  BY_HAND.push(k, s.gold);
  s.steps.forEach((x, i) => { STEP_FILES[k + (i + 1)] = s.dir + "/" + String(i + 1).padStart(2, "0") + ".png"; });
});
// The step a count is on: 1 to 10, then round again (the 11th is the 1st).
const stepOf = (key, times) => ((Math.max(1, times || 1) - 1) % SERIES[key].steps.length) + 1;
const stepName = (key, times) => SERIES[key].steps[stepOf(key, times) - 1];
// The picture to show for a stamp held this many times.
const shownIcon = (key, times) => (SERIES[key] ? key + stepOf(key, times) : key);

function artFile(key) { return ART[key] || STEP_FILES[key] || null; }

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

module.exports = { ART, LABELS, SERIES, BY_HAND, stepOf, stepName, shownIcon, artFile, uploadedId, stampImageUrl };
