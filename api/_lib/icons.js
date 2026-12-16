// Stand-in stamp centres (24 x 24 line drawings) until the real collab stamp
// artwork is added. Each event picks one by its key.
// ART holds finished stamps (ring and centre in one picture, in their own
// colour) that replace the red ring and line drawing. Stamps uploaded in the
// dashboard live in the stamp_art table and events point to them as "ART:<id>".
"use strict";

const ICONS = {
  STAR: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z",
  ROWING: "M4 20L15 9M15 9l2-5.5 3.5 3.5-5.5 2zM20 20L9 9M9 9L3.5 7l3.5-3.5L9 9z",
  KARTING: "M12 3a9 9 0 1 0 .01 0zM12 9.5a2.5 2.5 0 1 0 .01 0zM3.3 11.5h6.2M14.5 11.5h6.2M12 14.5v6.4",
  TENNIS: "M12 3a9 9 0 1 0 .01 0zM5.6 5.6c3.2 3.4 3.2 9.4 0 12.8M18.4 5.6c-3.2 3.4-3.2 9.4 0 12.8",
  DINNER: "M13 7.5a4.5 4.5 0 1 0 .01 0zM4 3v5.5a1.5 1.5 0 0 0 3 0V3M5.5 10v11M20 3c-2.2 1.8-2.2 7 0 8.5V21",
  COOKIE: "M12 3a9 9 0 1 0 .01 0zM9 9h.01M14.5 8h.01M15.5 13.5h.01M9 14.5h.01M12 17h.01",
  PERFUME: "M9.5 3h5v3h-5zM12 6v2M7 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM9 14.5h6",
  PIZZA: "M12 21L3 6c6-3.5 12-3.5 18 0zM5.2 9.5c4.4-2 9.2-2 13.6 0M10 12h.01M14 13.5h.01M12 16.5h.01",
  COFFEE: "M4 9h13v5.5a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 4 14.5zM17 11h1.5a2.5 2.5 0 0 1 0 5H17M8.5 3v3M12.5 3v3",
  WAVES: "M3 15c2 0 2-1.5 4.5-1.5S9.5 15 12 15s2.5-1.5 4.5-1.5S19 15 21 15M3 19c2 0 2-1.5 4.5-1.5S9.5 19 12 19s2.5-1.5 4.5-1.5S19 19 21 19M8.5 10.5a3.5 3.5 0 0 1 7 0M12 3.5v2M6 6l1.3 1.3M18 6l-1.3 1.3",
  BOWL: "M3 11h18a9 9 0 0 1-18 0zM9 3c-1 1.5 1 2.5 0 4M13 3c-1 1.5 1 2.5 0 4",
  CLOCK: "M12 3a9 9 0 1 0 .01 0zM12 7v5l3.5 2",
  PALM: "M12 21v-9M12 12c-1-3-4-4-7-3M12 12c1-3 4-4 7-3M12 12c-2.2-2-2.2-5 0-7M12 12c2.2-2 2.2-5 0-7M7 21h10",
  MOON: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5zM17 4l.8 1.7 1.7.8-1.7.8L17 9l-.8-1.7-1.7-.8 1.7-.8z",
  POTTERY: "M9 3h6M10 3c0 2-4 4-4 9s3 9 6 9 6-4 6-9-4-7-4-9M7 12h10",
  BOWLING: "M8 3c-1.5 0-2 1.5-1.5 3S5 9 5 13s1.5 8 3 8 3-4 3-8-2-5.5-1.5-7S9.5 3 8 3zM17 12a4 4 0 1 0 .01 0zM16 11h.01M18 11h.01M17 13.5h.01",
  PADEL: "M14 3a6 6 0 0 1 0 12h-1l-5 5-3-3 5-5v-1a6 6 0 0 1 4-8zM12 7h.01M15 7h.01M12 10h.01M15 10h.01"
};

// Finished stamp artwork in assets/passport/stamps/.
const ART = {
  LABRAT: "labrat.png" // rare: electric blue, only a few members get it
};

const LABELS = {
  STAR: "Star (any event)", ROWING: "Oars (rowing)", KARTING: "Wheel (karting)", TENNIS: "Ball (tennis)",
  DINNER: "Plate (dinner)", COOKIE: "Cookie", PERFUME: "Bottle (perfume)", PIZZA: "Slice (pizza)",
  COFFEE: "Cup (coffee)", WAVES: "Waves (Weekend Shift)", BOWL: "Bowl (Lunch Break)", CLOCK: "Clock (Short Shift)",
  PALM: "Palm (Annual Leave)", MOON: "Moon (Night Shift)", POTTERY: "Vase (pottery)", BOWLING: "Pin (bowling)", PADEL: "Racket (padel)",
  LABRAT: "Lab Rat"
};

function iconPath(key) { return ICONS[key] || ICONS.STAR; }

function iconSvg(key, color, size, stroke) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="' + color +
    '" stroke-width="' + (stroke || 1.8) + '" stroke-linecap="round" stroke-linejoin="round"><path d="' + iconPath(key) + '"/></svg>';
}

function artFile(key) { return ART[key] || null; }

// The id of an uploaded stamp ("ART:12" -> 12), or null.
function uploadedId(key) {
  const m = /^ART:(\d{1,9})$/.exec(String(key || ""));
  return m ? parseInt(m[1], 10) : null;
}

// Web address of a finished stamp picture, or null for a line drawing.
function stampImageUrl(key) {
  if (ART[key]) return "/assets/passport/stamps/" + ART[key];
  const id = uploadedId(key);
  return id ? "/api/photo?art=" + id : null;
}

module.exports = { ICONS, LABELS, ART, artFile, uploadedId, stampImageUrl, iconPath, iconSvg };
