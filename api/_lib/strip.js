// The stamp picture on the card ("strip image", 375 x 144 points): the
// member's photo inside the Clocked Out ring with the date window, their name
// and number, and the 8 stamp spots of their current passport page.
"use strict";
const fs = require("fs");
const path = require("path");
const { artFile } = require("./icons");
const { PER_PAGE } = require("./util");

const ROOT = path.join(process.cwd(), "assets", "passport");
const read = (f) => fs.readFileSync(path.join(ROOT, f));
let cache = null;
function assets() {
  if (cache) return cache;
  const uri = (buf, type) => "data:" + type + ";base64," + buf.toString("base64");
  cache = {
    fonts: [
      { name: "Space Mono", data: read("fonts/space-mono-latin-700-normal.woff"), weight: 700, style: "normal" },
      { name: "Space Mono", data: read("fonts/space-mono-latin-400-normal.woff"), weight: 400, style: "normal" },
      { name: "Anton", data: read("fonts/anton-latin-400-normal.woff"), weight: 400, style: "normal" }
    ],
    ringNight: uri(read("ring-night.png"), "image/png"),
    ringWhite: uri(read("ring-white.png"), "image/png"),
    ringRed: uri(read("ring-red.png"), "image/png"),
    watermark: uri(read("watermark.png"), "image/png"),
    art: {}
  };
  return cache;
}

function artUri(key, view) {
  if (view && view.art && view.art[key]) return view.art[key];
  const f = artFile(key);
  if (!f) return null;
  const a = assets();
  if (!a.art[f]) a.art[f] = "data:image/png;base64," + read("stamps/" + f).toString("base64");
  return a.art[f];
}

const RED = "#B4281E", NIGHT = "#16120F", PAPER = "#F1EBDF", CARD = "#FBF9F4", GOLD = "#9E7A2C", GOLD_DARK = "#6E5018";
const ROT = [-7, 5, -3, 8, -5, 3, -8, 6];

// Card colours. Every member's card is red (Rug Red) unless they pick white on
// their card page (founder, 2026-12-21). On red the strip turns deep red, the
// photo ring white, the text cream and gold, and each stamp sits on a cream paper
// disc so red stamp artwork still shows. ?theme= on /api/photo forces one colour.
const THEMES = {
  white: { ring: "ringNight", bg: PAPER, wm: 0.55, name: NIGHT, page: RED, slot: GOLD, slotNum: GOLD_DARK, disc: null },
  red: { ring: "ringWhite", bg: "#9E2219", wm: 0.1, name: CARD, page: "#F3D9A0", slot: "#E8C877", slotNum: "#F3D9A0", disc: PAPER }
};

const el = (type, style, children, extra) => ({ type, props: Object.assign({ style, children }, extra || {}) });
const img = (src, style) => ({ type: "img", props: { src, style } });

function tree(view, scale, theme) {
  const a = assets();
  // No theme asked for: the member's own choice, red unless they picked white.
  const t = THEMES[theme || (view.member && view.member.card_colour === "white" ? "white" : "red")] || THEMES.red;
  const s = scale;
  const W = 375 * s, H = 144 * s;
  const m = view.member;
  const ps = Math.round(H * 0.92), top = Math.round((H - ps) / 2), ins = Math.round(ps * 0.172);

  const photo = m.photo
    ? img("data:" + (m.photo_type || "image/jpeg") + ";base64," + m.photo,
        { position: "absolute", left: ins, top: ins, width: ps - 2 * ins, height: ps - 2 * ins, borderRadius: "50%", objectFit: "cover", background: CARD })
    : el("div", { position: "absolute", left: ins, top: ins, width: ps - 2 * ins, height: ps - 2 * ins, borderRadius: "50%", background: CARD,
        display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Anton", fontSize: 30 * s, color: NIGHT },
        (m.name || "?").trim().charAt(0).toUpperCase());

  const photoStamp = el("div", { position: "absolute", left: 6 * s, top, width: ps, height: ps, display: "flex", transform: "rotate(-3deg)" },
    [photo, img(a[t.ring], { position: "absolute", left: 0, top: 0, width: ps, height: ps })]);

  const fs = 8 * s;
  const dateWin = el("div", {
    position: "absolute", left: 6 * s + ps / 2 - 34 * s, top: top + Math.round(ps * 0.78), width: 68 * s, display: "flex", justifyContent: "center",
    transform: "rotate(-3deg)"
  }, [el("div", { display: "flex", padding: (1 * s) + "px " + (4 * s) + "px", background: CARD, border: (1.5 * s) + "px solid " + RED,
      fontFamily: "Space Mono", fontWeight: 700, fontSize: fs, color: RED, lineHeight: 1.2 }, view.dateWindow)]);

  const x0 = ps + 18 * s, avail = W - x0 - 8 * s, gap = 6 * s;
  const cell = Math.min(Math.floor((avail - 3 * gap) / 4), Math.floor((H - 34 * s) / 2));
  const gx = (avail - 4 * cell) / 3;

  const header = el("div", { position: "absolute", left: x0, top: 8 * s, width: avail, display: "flex", justifyContent: "space-between" }, [
    el("div", { display: "flex", fontFamily: "Space Mono", fontWeight: 700, fontSize: fs, color: t.name },
      (m.name || "").toUpperCase().slice(0, 16) + " · " + view.number),
    el("div", { display: "flex", fontFamily: "Space Mono", fontWeight: 700, fontSize: fs, color: t.page }, "PAGE " + view.page)
  ]);

  const spots = [];
  for (let i = 0; i < PER_PAGE; i++) {
    const x = Math.round(x0 + (i % 4) * (cell + gx)), y = 26 * s + Math.floor(i / 4) * (cell + 4 * s);
    const st = view.onPage[i];
    if (st) {
      const art = artUri(st.icon, view) || a.ringRed; // events from before uploads: plain red ring
      spots.push(el("div", { position: "absolute", left: x, top: y, width: cell, height: cell, display: "flex", alignItems: "center",
          justifyContent: "center", transform: "rotate(" + ROT[i] + "deg)", opacity: 0.92 },
        (t.disc ? [el("div", { position: "absolute", left: 0, top: 0, width: cell, height: cell, borderRadius: "50%", background: t.disc, display: "flex" }, [])] : [])
          .concat([img(art, { position: "absolute", left: 0, top: 0, width: cell, height: cell })])));
      // Collected more than once: the count, upright, on the stamp's lower right.
      if (st.times > 1) spots.push(el("div", { position: "absolute", left: x + cell - 17 * s, top: y + cell - 11 * s, width: 21 * s, height: 12 * s, borderRadius: 6 * s,
        background: NIGHT, border: s + "px solid " + CARD, display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "Space Mono", fontWeight: 700, fontSize: 8 * s, lineHeight: 1, color: CARD }, "×" + st.times));
    } else {
      spots.push(el("div", { position: "absolute", left: x, top: y, width: cell, height: cell, borderRadius: "50%",
          border: (1.5 * s) + "px dashed " + t.slot, display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: "Space Mono", fontWeight: 400, fontSize: Math.round(cell * 0.24), color: t.slotNum }, String(i + 1)));
    }
  }

  return el("div", { width: W, height: H, display: "flex", position: "relative", background: t.bg, overflow: "hidden" }, [
    img(a.watermark, { position: "absolute", right: -40 * s, top: -40 * s, width: H * 1.6, height: H * 1.6, opacity: t.wm }),
    photoStamp, dateWin, header
  ].concat(spots));
}

async function renderStrip(view, scale, theme) {
  const satori = (await import("satori")).default;
  const { Resvg } = require("@resvg/resvg-js");
  const s = scale || 2;
  const svg = await satori(tree(view, s, theme), { width: 375 * s, height: 144 * s, fonts: assets().fonts });
  return new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
}

module.exports = { renderStrip };
