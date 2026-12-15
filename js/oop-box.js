/* OUT OF POCKET · the card box on the desk (scene 2).
   Builds the 3D box inside .stage. It opens by itself the first time the
   desk is on screen (lid slides up and is set down beside it, the decks
   rise, one card comes up). Click or tap it to close and open it again. */
(function () {
  "use strict";
  var stage = document.querySelector("#deskStage");
  if (!stage) return;
  // phones: left out (see css/oop-box.css)
  if (window.matchMedia && window.matchMedia("(max-width: 760px)").matches) return;

  function cub(cls, faces, inner) {
    var html = '<div class="cb ' + cls + '">';
    ["front", "back", "left", "right", "top", "bottom"].forEach(function (f) {
      if (faces[f] === false) return;
      html += '<div class="f f-' + f + '">' + (faces[f] || "") + "</div>";
    });
    return html + (inner || "") + "</div>";
  }

  var brand =
    '<span class="oop-brand">RIDICULOUS.</span><span class="oop-x">&times;</span>' +
    '<img class="oop-stamp" src="assets/souvenirs/stamp-white.svg" alt="" width="360" height="360" decoding="async">';
  var inside =
    '<div class="oop-in oop-in-floor"></div><div class="oop-in oop-in-back"></div><div class="oop-in oop-in-front"></div>' +
    '<div class="oop-in oop-in-left"></div><div class="oop-in oop-in-right"></div><div class="oop-rim"></div>';

  var el = document.createElement("div");
  el.className = "oop";
  el.innerHTML =
    '<div class="oop-scene">' +
      '<div class="oop-shadow base-shadow"></div>' +
      '<div class="oop-shadow lid-shadow"></div>' +
      cub("oop-base", { front: brand, top: false }, inside) +
      cub("deck deck-3", { bottom: false }) +
      cub("deck deck-2", { bottom: false }) +
      cub("deck deck-1", { bottom: false }) +
      '<div class="oop-pullmove">' +
        cub("pull", { bottom: false, front: '<span class="pull-title">OUT OF POCKET</span><span class="pull-sub">RIDICULOUS. &times; CLOCKED OUT</span>' }) +
      "</div>" +
      '<div class="oop-lidmove">' +
        cub("oop-lid", { bottom: false, front: '<span class="lid-title">OUT OF POCKET</span>', top: '<span class="lid-top-title">OUT OF POCKET</span>' }) +
      "</div>" +
    "</div>" +
    '<button type="button" class="oop-hit" aria-pressed="false" aria-label="Out of Pocket, the card game by Ridiculous and Clocked Out. Open the box"></button>';
  stage.appendChild(el);

  var hit = el.querySelector(".oop-hit");
  function set(open) {
    el.classList.toggle("is-open", open);
    hit.setAttribute("aria-pressed", open ? "true" : "false");
    hit.setAttribute("aria-label", "Out of Pocket, the card game by Ridiculous and Clocked Out. " + (open ? "Close the box" : "Open the box"));
  }
  hit.addEventListener("click", function () {
    if (el.classList.contains("is-open")) { set(false); return; }
    void el.offsetWidth; // restart the animation
    set(true);
  });

  var opened = false;
  if (!("IntersectionObserver" in window)) { set(true); return; }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting && !opened) {
        opened = true;
        setTimeout(function () { set(true); }, 500);
        io.disconnect();
      }
    });
  }, { threshold: 0.55 });
  io.observe(stage);
})();
