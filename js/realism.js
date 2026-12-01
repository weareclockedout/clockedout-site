/* REALISM DRAFT · runs once, before the scenes animate.
   Turns the ink illustration into something closer to a lit, physical
   office, without redrawing anything:
   - drops the wobbly hand-inked line filter
   - every flat fill becomes a soft top-lit gradient (light from above)
   - thick black outlines become thin edges in a darker shade of the
     object's own colour, the way real objects read
   - solid black shapes become a soft charcoal
   - the cartoon glove becomes a hand in a shirt sleeve
   Delete this file (and its <script> tag) to get the illustrated look back. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";
  var INK = "#16120f";
  var CHARCOAL = "#2e2925";

  function hex(c) {
    c = String(c || "").trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(c)) c = "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    return /^#[0-9a-f]{6}$/.test(c) ? c : null;
  }
  function mix(h, to, a) {
    var t = to === "light" ? [255, 252, 246] : [22, 18, 15];
    var out = "#";
    for (var i = 0; i < 3; i++) {
      var v = parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
      var n = Math.round(v + (t[i] - v) * a);
      out += (n < 16 ? "0" : "") + n.toString(16);
    }
    return out;
  }

  // One shared <defs> for all the lighting gradients.
  var holder = document.createElementNS(SVGNS, "svg");
  holder.setAttribute("class", "defs");
  holder.setAttribute("aria-hidden", "true");
  holder.setAttribute("width", "0");
  holder.setAttribute("height", "0");
  var defs = document.createElementNS(SVGNS, "defs");
  holder.appendChild(defs);
  document.body.insertBefore(holder, document.body.firstChild);

  var made = {};
  function lit(h) {
    if (made[h]) return made[h];
    var id = "lit-" + h.slice(1);
    var g = document.createElementNS(SVGNS, "linearGradient");
    g.setAttribute("id", id);
    g.setAttribute("x1", "0"); g.setAttribute("y1", "0");
    g.setAttribute("x2", "0.25"); g.setAttribute("y2", "1");
    [[0, mix(h, "light", 0.16)], [0.45, h], [1, mix(h, "dark", 0.2)]].forEach(function (s) {
      var st = document.createElementNS(SVGNS, "stop");
      st.setAttribute("offset", String(s[0]));
      st.setAttribute("stop-color", s[1]);
      g.appendChild(st);
    });
    defs.appendChild(g);
    return (made[h] = "url(#" + id + ")");
  }

  // The hand: glove → skin, cuff/sleeve → pale shirt.
  var hand = document.querySelector("#hand svg");
  if (hand) {
    var p = hand.querySelectorAll("path");
    var SKIN = "#D7A17F", SKIN_LINE = "#A9725A", SHIRT = "#DCE1E6";
    if (p[0]) p[0].setAttribute("fill", SHIRT);
    if (p[1]) p[1].setAttribute("fill", SHIRT);
    if (p[2]) p[2].setAttribute("fill", SKIN);
    if (p[3]) p[3].setAttribute("stroke", SKIN_LINE);
    if (p[4]) p[4].setAttribute("fill", SKIN);
    var btn = hand.querySelector("circle");
    if (btn) btn.setAttribute("fill", "#9AA3AD");
  }

  var SKIP = ".hud, .defs, .tube, .tube-glow, .office-dark, .tick, .todo-item, .clip";
  var shapes = document.querySelectorAll("main svg rect, main svg path, main svg circle, main svg ellipse, main svg polygon, main svg line, main svg polyline");

  // Drop the hand-inked wobble everywhere.
  Array.prototype.forEach.call(document.querySelectorAll('[filter^="url(#ink"]'), function (el) {
    el.removeAttribute("filter");
  });

  Array.prototype.forEach.call(shapes, function (el) {
    if (el.closest(SKIP) || el.closest("pattern, clipPath, mask, linearGradient, radialGradient")) return;

    var fill = hex(el.getAttribute("fill"));
    var stroke = hex(el.getAttribute("stroke"));
    var big = el.tagName !== "line" && el.tagName !== "polyline";

    // Solid black shapes → charcoal with light.
    if (fill === INK) fill = CHARCOAL;

    // Ink outlines → a thin edge in a darker shade of the object itself.
    if (stroke === INK) {
      var sw = parseFloat(el.getAttribute("stroke-width")) || 1;
      if (fill) {
        el.setAttribute("stroke", mix(fill, "dark", 0.32));
        el.setAttribute("stroke-width", String(Math.max(0.8, sw * 0.35)));
      } else {
        // Line work with no fill (seams, grid lines, rules): soften, keep shape.
        el.setAttribute("stroke", "#4a423b");
        el.setAttribute("stroke-opacity", "0.55");
        el.setAttribute("stroke-width", String(Math.max(0.8, sw * 0.55)));
      }
    }

    if (fill && big) el.setAttribute("fill", lit(fill));
    else if (fill) el.setAttribute("fill", fill);
  });

  document.documentElement.classList.add("realism");
})();
