// The HTML frame shared by the member page and the member's card page.
"use strict";
const { esc } = require("./util");

function page(title, inner, opts) {
  const o = opts || {};
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
    "<title>" + esc(title) + "</title>" +
    (o.noindex !== false ? '<meta name="robots" content="noindex">' : "") +
    '<meta name="theme-color" content="#F1EBDF">' +
    '<link rel="icon" href="/assets/logo/favicon-32.png">' +
    '<link rel="stylesheet" href="/css/passport.css">' + (o.head || "") +
    "</head><body><main class=\"" + (o.main || "wrap") + "\">" + inner + "</main></body></html>";
}

function topbar(tag) {
  return '<header class="topbar"><a class="brand" href="/"><img src="/assets/passport/logo@2x.png" alt="">CLOCKED OUT</a>' +
    (tag ? '<span class="tag">' + esc(tag) + "</span>" : "") + "</header>";
}

// The photo's address changes whenever the card changes (a new photo included),
// so browsers never show an old photo they kept.
function photoUrl(m) {
  const v = m.pass_updated_at ? new Date(m.pass_updated_at).getTime() : 0;
  return "/api/photo?c=" + esc(m.code) + "&amp;v=" + v;
}

function photoStamp(m, dateWindow) {
  const inner = m.photo
    ? '<img class="photo" src="' + photoUrl(m) + '" alt="">'
    : '<span class="initial" aria-hidden="true">' + esc((m.name || "?").charAt(0).toUpperCase()) + "</span>";
  return '<div class="photo-stamp" role="img" aria-label="' + esc(m.name) + "’s photo inside the Clocked Out stamp ring\">" +
    '<div class="ps">' + inner + '<img class="ring" src="/assets/passport/ring-night.png" alt=""></div>' +
    '<span class="date-window">' + esc(dateWindow) + "</span></div>";
}

function send(res, status, html) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(html);
}

module.exports = { page, topbar, photoUrl, photoStamp, send };
