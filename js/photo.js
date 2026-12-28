/* Card page: pick a photo, line it up in the Clocked Out ring, send it for approval. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var file = $("phFile"); if (!file) return;
  var canvas = $("phCanvas"), ctx = canvas.getContext("2d"), zoom = $("phZoom"), err = $("phError");
  var SIZE = canvas.width, img = null, base = 1, cx = 0, cy = 0;
  function say(t) { err.textContent = t || ""; err.hidden = !t; }
  function draw() {
    var k = base * Number(zoom.value), half = SIZE / 2 / k;
    cx = Math.min(img.width - half, Math.max(half, cx)); cy = Math.min(img.height - half, Math.max(half, cy));
    ctx.fillStyle = "#FBF9F4"; ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(img, SIZE / 2 - cx * k, SIZE / 2 - cy * k, img.width * k, img.height * k);
  }
  file.addEventListener("change", function () {
    var f = file.files[0]; if (!f) return;
    say(""); var i = new Image(), rd = new FileReader();
    i.onload = function () {
      // Work on a smaller copy, so big phone photos stay smooth to move.
      var s = Math.min(1, 2400 / Math.max(i.naturalWidth, i.naturalHeight));
      img = document.createElement("canvas");
      img.width = Math.max(1, Math.round(i.naturalWidth * s)); img.height = Math.max(1, Math.round(i.naturalHeight * s));
      img.getContext("2d").drawImage(i, 0, 0, img.width, img.height);
      base = SIZE / Math.min(img.width, img.height); zoom.value = 1;
      cx = img.width / 2; cy = img.height > img.width ? img.width / 2 + (img.height - img.width) * 0.3 : img.height / 2;
      draw(); $("phEdit").hidden = false; $("phEdit").scrollIntoView({ behavior: "smooth", block: "center" });
    };
    i.onerror = rd.onerror = function () { say("That photo didn't open. Try a different one, or a screenshot of it."); };
    // A data: address, because the site's security rules (CSP) block blob: pictures.
    rd.onload = function () { i.src = rd.result; };
    rd.readAsDataURL(f);
  });
  zoom.addEventListener("input", function () { if (img) draw(); });

  // Drag with one finger or the mouse; pinch with two.
  var pts = {}, gap = 0;
  function spread() { var k = Object.keys(pts); return k.length < 2 ? 0 : Math.hypot(pts[k[0]].x - pts[k[1]].x, pts[k[0]].y - pts[k[1]].y); }
  canvas.addEventListener("pointerdown", function (e) { canvas.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; gap = spread(); });
  canvas.addEventListener("pointermove", function (e) {
    var p = pts[e.pointerId]; if (!p || !img) return;
    var many = Object.keys(pts).length, scale = SIZE / canvas.clientWidth / (base * Number(zoom.value));
    cx -= (e.clientX - p.x) * scale / many; cy -= (e.clientY - p.y) * scale / many;
    p.x = e.clientX; p.y = e.clientY;
    if (many > 1) { var g = spread(); if (gap) zoom.value = Number(zoom.value) * g / gap; gap = g; }
    draw();
  });
  ["pointerup", "pointercancel"].forEach(function (n) { canvas.addEventListener(n, function (e) { delete pts[e.pointerId]; gap = spread(); }); });
  canvas.addEventListener("keydown", function (e) {
    var d = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d || !img) return;
    e.preventDefault(); var st = 20 / (base * Number(zoom.value)); cx += d[0] * st; cy += d[1] * st; draw();
  });

  $("phSend").addEventListener("click", function () {
    if (!img) return;
    var b = $("phSend"), data = "";
    [0.88, 0.75, 0.6, 0.45].some(function (ql) { data = canvas.toDataURL("image/jpeg", ql); return data.length < 650 * 1024; });
    b.disabled = true; b.textContent = "Sending…"; say("");
    fetch(location.pathname, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ do: "photo", photo: data }) })
      .then(function (r) { return r.json(); })
      .then(function (r) { if (r.error) throw new Error(r.error); location.href = location.pathname + "?m=photo#photo"; if (location.search === "?m=photo") location.reload(); })
      .catch(function (e) {
        b.disabled = false; b.textContent = "Send photo";
        say(e instanceof SyntaxError || e instanceof TypeError ? "That didn't send. Check your connection and try again." : e.message);
      });
  });
})();
