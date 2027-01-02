// A member's private card page (/pass/SECRET): add the card to Apple Wallet,
// or Google Wallet, and choose what their public page shares. /pass/SECRET/card.pkpass
// is the iPhone card; /pass/SECRET/google makes the Android one and opens Google Wallet.
"use strict";
const { q, one } = require("./_lib/db");
const U = require("./_lib/util");
const { memberBySecret, passportView, touchPass } = require("./_lib/passport");
const { buildPass, appleConfig } = require("./_lib/pass");
const { pushMember } = require("./_lib/apns");
const G = require("./_lib/gwallet");
const { page, topbar, send } = require("./_lib/page");
const C = require("./_lib/club");
const B = require("./_lib/booking");
const E = require("./_lib/eventinfo");
const P = require("./_lib/photos");
const Chat = require("./_lib/chat");
const Push = require("./_lib/push");
const News = require("./_lib/news");

const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
function when(e) { return WHEN.format(new Date(e.starts_at)) + " · " + TIME.format(new Date(e.starts_at)).replace(" ", "").toLowerCase(); }
const MSGS = { saved: "Saved. Your card and page update in a few seconds.", in: "You're in. The location and calendar reminder are below.", out: "Got it. Maybe next time.",
  asked: "Visa requested. We'll let you know here once it's approved.", approved: "Visa approved. Send it to your guest below.",
  booked: "Booked. See you there. Pay at the station on the day.", waitlist: "You're on the waitlist. If a seat opens up, you move up automatically and it shows here.",
  cancelled: "Cancelled. Thanks for letting us know: someone on the waitlist gets your seat.", left: "You've left the waitlist.",
  changed: "Time changed. Your old seat went to the next person waiting.", colour: "Card colour saved. Your card updates in a few seconds.",
  photo: "Photo sent. It goes on your card once we've checked it.", nophoto: "Photo taken back. You can send another any time." };

// Stations and their slots for an event, with what this member can do in each.
async function stationsBlock(m, e, action, picked) {
  const stations = await B.stationsOf(e.id);
  const mine = await B.memberBookings(m.id, e.id);
  const now = Date.now();
  const opens = B.opensFor(e, C.tierOf(m));
  const notYet = opens && opens.getTime() > now;
  const waitPos = new Map();
  for (const b of mine.filter((x) => x.status === "waitlist")) {
    const r = await one("select count(*)::int as n from bookings where slot_id = $1 and status = 'waitlist' and (created_at, id) < ($2, $3)", [b.slot_id, b.created_at, b.id]);
    waitPos.set(b.id, r.n + 1);
  }
  let html = '<div class="stations"><p class="note left">Book as many stations as you like. Times can’t overlap. Cancelling is free: please cancel if you can’t make it, so someone on the waitlist gets your seat.</p>';
  if (notYet) {
    html += '<p class="msg" role="status">Booking opens for you on <b>' + U.esc(B.dayTime(opens)) + "</b>." +
      (C.tierOf(m) === "inner" ? "" : " Inner Circle members book first.") + "</p>";
  }
  for (const st of stations) {
    if (!st.slots.length) continue;
    if (!C.stationFits(m, st, picked)) continue; // a women-only or men-only station for the other gender
    html += '<div class="station"><h4>' + U.esc(st.name.toUpperCase()) + "</h4>" +
      (st.audience !== C.cleanAudience(e.audience) ? '<p class="aud aud-' + st.audience + '">' + C.AUDIENCE[st.audience].toUpperCase() + "</p>" : "") +
      (st.price ? '<span class="label st-price">PAY ON THE DAY · ' + U.priceHtml(st.price.toUpperCase()) + "</span>" : "") +
      (st.host_name ? '<p class="note left">' + U.esc(st.host_name) + "</p>" : "") + '<div class="slots">';
    let manage = "";
    for (const s of st.slots) {
      const b = mine.find((x) => x.slot_id === s.id);
      const left = s.capacity - s.booked;
      const started = new Date(s.starts_at).getTime() <= now;
      const clash = !b && mine.find((x) => B.overlaps(x, s));
      const t = B.hhmm(s.starts_at);
      if (b && b.status === "booked") {
        html += '<div class="slot booked"><b>' + t + "</b><span>✓ BOOKED</span></div>";
        const others = st.slots.filter((o) => o.id !== s.id && o.booked < o.capacity && new Date(o.starts_at).getTime() > now &&
          !mine.some((x) => x.id !== b.id && B.overlaps(x, o)));
        manage += '<div class="my-booking"><p><b>You’re booked: ' + U.esc(st.name) + " · " + t + "</b>" +
          (b.moved_up_at ? ' <span class="pill green">Moved up from the waitlist</span>' : "") + "</p>" +
          (st.price ? '<p class="note left">Pay ' + U.priceHtml(st.price) + " at the station on the day. Cash or card.</p>" : "") +
          (started ? "" :
            '<div class="row-actions">' +
            (others.length ? '<form method="post" action="' + action + '" class="change"><input type="hidden" name="do" value="change"><input type="hidden" name="booking_id" value="' + b.id + '">' +
              '<label class="sr-only" for="ch' + b.id + '">Change to</label><select class="input" id="ch' + b.id + '" name="slot_id">' +
              others.map((o) => '<option value="' + o.id + '">' + B.hhmm(o.starts_at) + " · " + (o.capacity - o.booked) + " left</option>").join("") +
              '</select><button class="btn small" type="submit">Change time</button></form>' : "") +
            '<form method="post" action="' + action + '"><input type="hidden" name="do" value="cancel"><input type="hidden" name="booking_id" value="' + b.id + '">' +
            '<button class="btn small danger-line" type="submit">Can’t make it</button></form></div>') + "</div>";
      } else if (b) {
        html += '<div class="slot waiting"><b>' + t + "</b><span>WAITLIST #" + (waitPos.get(b.id) || 1) + "</span></div>";
        manage += '<div class="my-booking"><p><b>On the waitlist: ' + U.esc(st.name) + " · " + t + "</b> (number " + (waitPos.get(b.id) || 1) + ")</p>" +
          '<p class="note left">If a seat opens up you move up automatically and it shows here.</p>' +
          '<form method="post" action="' + action + '"><input type="hidden" name="do" value="cancel"><input type="hidden" name="booking_id" value="' + b.id + '">' +
          '<button class="btn small" type="submit">Leave the waitlist</button></form></div>';
      } else if (started) {
        html += '<div class="slot off"><b>' + t + "</b><span>STARTED</span></div>";
      } else if (clash) {
        html += '<div class="slot off" title="Clashes with ' + U.esc(clash.station_name) + '"><b>' + t + "</b><span>CLASHES</span></div>";
      } else if (notYet) {
        html += '<div class="slot off"><b>' + t + "</b><span>" + (left > 0 ? left + " SEATS" : "FULL") + "</span></div>";
      } else {
        html += '<form method="post" action="' + action + '" class="slot-form"><input type="hidden" name="do" value="book"><input type="hidden" name="slot_id" value="' + s.id + '">' +
          '<button class="slot ' + (left > 0 ? "open" : "full") + '" type="submit" aria-label="' + (left > 0 ? "Book " + U.esc(st.name) + " at " + t + ", " + left + " left" : U.esc(st.name) + " at " + t + " is full. Join the waitlist") + '">' +
          "<b>" + t + "</b><span>" + (left > 0 ? left + " LEFT" : "FULL · WAITLIST") + "</span></button></form>";
      }
    }
    html += "</div>" + manage + "</div>";
  }
  return html + "</div>";
}

// The message a member sends their guest with the visa link.
function visaMessage(v, ev, sponsor, link) {
  return "Hey " + v.guest_name + ", you're coming to " + ev.name + " (" + when(ev) + ") as my guest. Here's your Clocked Out visa:\n\n" + link +
    "\n\nOpen it, tick the box, and show the QR code at the door. It works once, for this event only.\n\nLog off. Show face.\n" + sponsor;
}
function waLink(phone, text) {
  return "https://wa.me/" + String(phone || "").replace(/[^\d]/g, "") + "?text=" + encodeURIComponent(text);
}

// "Pottery at 6:00pm": a member's booked stations, for their calendar.
function slotLines(seats) {
  return seats.length ? ["You're booked: " + seats.map((b) => b.station_name + " at " + B.hhmm(b.starts_at)).join(", ") + "."] : [];
}

// Added to the Home Screen, the card opens like an app: that's what lets an iPhone get our notifications.
function appHead(m) {
  return '<link rel="manifest" href="/pass/' + U.esc(m.secret) + '?manifest=1" crossorigin="use-credentials">' +
    '<script src="/js/app.js" data-url="/pass/' + U.esc(m.secret) + '" data-on="' + (m.app_on_at ? 1 : 0) + '"></script>' +
    '<link rel="apple-touch-icon" href="' + U.cardOrigin() + '/assets/logo/apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="Clocked Out">';
}
function manifest(res, m) {
  const icon = (f, s) => ({ src: U.cardOrigin() + "/assets/logo/" + f, sizes: s, type: "image/png" });
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify({ name: "Clocked Out", short_name: "Clocked Out", id: "/pass/" + m.secret, start_url: "/pass/" + m.secret + "?next=1", scope: "/pass/" + m.secret,
    display: "standalone", background_color: "#F1EBDF", theme_color: "#F1EBDF", icons: [icon("apple-touch-icon.png", "180x180"), icon("icon-512.png", "512x512")] }));
}
// The three tabs at the bottom of every member page, so nobody has to find their way back.
function tabs(m, on, unread) {
  const t = (k, qs, name, path) => '<a href="/pass/' + U.esc(m.secret) + qs + '"' + (on === k ? ' aria-current="page"' : "") + '><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>" + name + (k === "news" && unread ? '<b class="dot" aria-label="' + unread + ' unread">' + unread + "</b>" : "") + "</a>";
  return '<nav class="foot-tabs" aria-label="Clocked Out">' +
    t("next", "?next=1", "What’s next", '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 2.5V6M16 2.5V6"/>') +
    t("news", "?news=all", "News", '<path d="M4 5h12.5v14.5H6A2 2 0 0 1 4 17.500zM16.500 9.500H20V17.500a2 2 0 0 1-3.500 1.300M7.200 9h6M7.200 12.500h6M7.200 16h4"/>') +
    t("card", "?card=1", "My card", '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><path d="M13.5 13.5h3v3M20.5 13.5v3M13.5 20.5h3M20.5 20.5h-.01"/>') + "</nav>";
}
// An iPhone in Safari: the only place the video's steps match what's on their screen.
// Instagram and other apps open links in their own little browser, which can't install.
function iphoneBrowser(ua) {
  if (!/Safari\//.test(ua) || /Instagram|FBAN|FBAV|Snapchat/i.test(ua)) return "inside";
  return /CriOS|FxiOS|EdgiOS|GSA\//.test(ua) ? "other" : "safari";
}
// 18 seconds, from Share to the icon on the Home Screen. Nothing downloads until they tap.
function appVideo() {
  return '<video class="app-video" controls playsinline preload="none" width="720" height="1280" poster="/assets/app/home-screen-iphone.jpg" src="/assets/app/home-screen-iphone.mp4" ' +
    'aria-label="Video: tap the three dots, then Share. Scroll to Add to Home Screen. Keep Open as Web App on, then tap Add."></video>';
}
// The nudge to install. Gone once they've opened the app, and never shown inside it.
function appBox(m, req) {
  if (m.app_on_at) return "";
  const ua = String(req.headers["user-agent"] || "");
  // They're already on their page, so in Safari the video is all they need, right here.
  if (phoneOf(req) === "iphone" && iphoneBrowser(ua) === "safari") {
    return '<details class="app-box watch" id="appWatch"><summary><img src="' + U.cardOrigin() + '/assets/logo/apple-touch-icon.png" width="56" height="56" alt=""><span><b>KEEP IT ON YOUR HOME SCREEN</b><span class="see">Watch how · 18 seconds</span></span></summary>' +
      appVideo() + '<a class="note" href="/pass/' + U.esc(m.secret) + '?app=1">Read the steps instead</a></details>';
  }
  return '<div class="app-box"><img src="' + U.cardOrigin() + '/assets/logo/apple-touch-icon.png" width="56" height="56" alt=""><div><h2>KEEP IT ON YOUR HOME SCREEN</h2>' +
    '<p>Events, location and your QR code, one tap away.</p></div><a class="btn primary" href="/pass/' + U.esc(m.secret) + '?app=1">Put it on my Home Screen</a></div>';
}
const SHARE = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="the Share icon"><path d="M12 15V3M8 6.5L12 2.8l4 3.7M7 10H5.5v10.5h13V10H17"/></svg>';
// How to install, for the phone they're holding. iPhones don't let a page do it for them.
function installPage(m, phone, ua) {
  const step = (n, text, pic) => '<li><span class="n" aria-hidden="true">' + n + "</span><div><p>" + text + "</p>" + (pic ? '<div class="pic" aria-hidden="true">' + pic + "</div>" : "") + "</div></li>";
  const icon = '<img src="' + U.cardOrigin() + '/assets/logo/apple-touch-icon.png" width="44" height="44" alt="">';
  const copy = '<button class="btn" type="button" id="copyLink" hidden>Copy my link</button>';
  const inside = phone === "iphone" && iphoneBrowser(ua) === "inside";
  const chrome = /CriOS/.test(ua);
  let how;
  if (inside) how = '<p class="msg">You’ve opened this inside another app. Copy your link, open <b>Safari</b> and paste it there.</p><button class="btn primary" type="button" id="copyLink">Copy my link</button>';
  else if (phone === "iphone") how = '<ol class="steps">' +
    (chrome ? step(1, "Tap " + SHARE + " in the address bar.", "")
      : step(1, "Tap <b>⋯</b> next to the address bar, then <b>Share</b>. If you can already see " + SHARE + ", tap that instead.", '<span class="bar"><i>weareclockedout.com</i></span><span class="dots">⋯</span>')) +
    step(2, "Scroll down and tap <b>Add to Home Screen</b>. Can’t see it? Tap <b>View More</b> first.", '<span class="row">Add to Home Screen <b>＋</b></span>') +
    step(3, "Keep <b>Open as Web App</b> on if you see it, then tap <b>Add</b>.", '<span class="row">' + icon + "Clocked Out <em>Add</em></span>") +
    step(4, "Open <b>Clocked Out</b> from your Home Screen. That’s it.", "") + "</ol>";
  if (phone === "iphone" && iphoneBrowser(ua) === "safari") how = appVideo() + '<details class="read-steps"><summary>Read the steps instead</summary>' + how + "</details>";
  else if (phone === "android") how = '<button class="btn primary" type="button" id="install" hidden>Install Clocked Out</button><div id="byHand"><ol class="steps">' +
    step(1, "In Chrome, tap <b>⋮</b> at the top right.", "") + step(2, "Tap <b>Add to Home screen</b>, then <b>Install</b>.", "") +
    step(3, "Open <b>Clocked Out</b> from your Home screen. That’s it.", "") + '</ol><p class="note">Opened this inside WhatsApp or Instagram? Open it in Chrome first.</p></div>';
  else how = '<p class="msg">Open this page on your phone to do this.</p>' + copy;
  return page("Get the app · Clocked Out", topbar("GET THE APP") +
    '<div class="app-hero"><img src="' + U.cardOrigin() + '/assets/logo/apple-touch-icon.png" width="96" height="96" alt="The Clocked Out icon"><h1>PUT CLOCKED OUT ON YOUR HOME SCREEN.</h1>' +
    "<p>Next time, tap the icon. No digging through your card.</p></div>" + how +
    '<div id="installed" class="msg" role="status" hidden>Done. Open Clocked Out from your Home screen.</div>' +
    '<p class="note">It’s your personal page, so it works on your phone only. Your Wallet card stays the one to show off, and the one we scan at the door.</p>' +
    '<a class="btn" href="/pass/' + U.esc(m.secret) + '?next=1">Not now, show me what’s next</a>', { head: appHead(m) });
}
// Turn on our own notifications: a tap on those opens the story, not the card. On an iPhone
// that needs the Home Screen app first, which install explains (leave it out where the page
// already says so).
async function pushBox(m, ask, install, cls) {
  return '<div class="' + (cls || "push-box") + '" id="pushBox" data-url="/pass/' + U.esc(m.secret) + '" data-key="' + U.esc((await Push.pushKeys()).publicKey) + '" data-ask="' + U.esc(ask) + '"' +
    (install ? ' data-install="' + U.esc(install) + '"' : "") + ' hidden><p id="pushText"></p><button class="btn small" id="pushOn" type="button" hidden>Turn on</button></div>';
}
const PUSH_OFF = '<button class="link" id="pushOff" type="button" hidden>Turn off notifications</button>';
const PUSH_NEWS = "Get news as a notification that opens the story with one tap.";
function cardPreview(m, v, tier) {
  const white = m.card_colour === "white";
  return '<div class="card-preview' + (white ? "" : " red") + '"><div class="head"><span class="brand"><img src="/assets/passport/logo' + (white ? "" : "-cream") + '@2x.png" alt="">CLOCKED OUT</span>' +
    '<span class="label">' + (tier === "inner" ? "★ INNER CIRCLE" : "MEMBER") + " · PAGE " + v.page + '</span></div><img class="strip" src="/api/photo?c=' + U.esc(m.code) + '&strip=2" alt="Your stamp page: your photo in the Clocked Out ring and this page’s stamps"></div>';
}
function chatBox(m, c) {
  return '<div class="chat-box"><div class="row-between"><h4>THE GROUP CHAT</h4>' + (c.fresh ? '<span class="new">' + c.fresh + " NEW</span>" : "") + "</div>" +
    (c.last ? "<p><b>" + U.esc(c.last.who) + (c.last.status ? "</b> " : ":</b> ") + U.esc(c.last.text) + "</p>" : "<p>Nobody’s said anything yet.</p>") +
    '<a class="btn primary" href="/pass/' + U.esc(m.secret) + "?chat=" + c.e.id + '">Open the chat</a>' +
    '<p class="note left">Only the people going, and Faisal, can see it. Your number stays private.</p></div>';
}
async function chatPage(m, e) {
  const btn = (k, t) => '<button class="btn" type="button" data-status="' + k + '">' + t + "</button>";
  return page(e.name + " chat · Clocked Out",
    '<header class="chat-head"><a href="/pass/' + U.esc(m.secret) + '?next=1" aria-label="Back to the event"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a>' +
    "<div><h1>" + U.esc(e.name.toUpperCase()) + '</h1><p id="chatPeople"></p></div></header>' +
    '<div class="chat-pin" id="chatPin" hidden><b>Pinned:</b> <span id="chatPinText"></span></div>' +
    await pushBox(m, "Want to know when someone writes?", "To know when someone writes, put Clocked Out on your Home Screen first.", "chat-push") +
    '<div class="chat-list" id="chatList" role="log" aria-live="polite" aria-label="Messages" tabindex="0"><noscript><p>Turn on JavaScript to use the chat.</p></noscript></div>' +
    '<div class="chat-say" id="chatSay"><div class="chat-quick">' + btn("way", "On my way") + btn("late", "Running late") + btn("here", "I’m here") + "</div>" +
    '<form id="chatForm"><label class="sr-only" for="chatText">Message</label><input class="input" id="chatText" maxlength="300" placeholder="Message the group" autocomplete="off" enterkeyhint="send"><button class="btn primary" id="chatSend" type="submit">Send</button></form>' +
    '<p class="msg error" id="chatError" role="alert" hidden></p>' +
    '<p class="note">Faisal can see this chat too. It’s deleted on ' + U.esc(Chat.goneText(e)) + '. ' + PUSH_OFF + "</p></div>" +
    '<div id="chat" hidden data-url="/pass/' + U.esc(m.secret) + "?chat=" + e.id + '&amp;json=1"></div><script src="/js/chat.js"></script><script src="/js/push.js"></script>',
    { main: "chat", head: appHead(m) });
}

// "Coming up": each upcoming event with I'm in / Can't make it, and visas where they're on.
// quick: the short page the card's button opens. The answer comes first, the flyer after,
// and the member stays on that page after tapping.
// Each event folds: the closest is open and the rest are one line each. open = { ev, fold }
// keeps the event (and the part of it) they just used open when the page comes back.
function fold(cls, title, side, isOpen, inner) {
  return '<details class="ev-fold ' + cls + '"' + (isOpen ? " open" : "") + '><summary><span class="label strong">' + title + "</span>" +
    (side ? '<span class="label side">' + side + "</span>" : "") + "</summary>" + inner + "</details>";
}
function evHead(name, date, status, kind, fresh) {
  return '<summary><span class="ev-top"><h3>' + U.esc(name.toUpperCase()) + '</h3><span class="ev-sub">' + (date ? '<span class="label">' + U.esc(date.toUpperCase()) + "</span>" : "") +
    (status ? '<span class="ev-st ' + kind + '">' + status + "</span>" : "") + (fresh ? '<span class="ev-st new">' + fresh + " NEW</span>" : "") + "</span></span></summary>";
}
async function comingUp(m, origin, quick, open) {
  // Only the events this member can join: right gender, right city, or picked by hand.
  const picks = await C.picksOf(m.id);
  const events = (await C.upcomingEvents()).filter((e) => (e.rsvp_open || e.visas_on || e.stations) && C.canJoin(m, e, picks.has(e.id)));
  const chats = await Chat.mine(m);
  // The event is over but its chat is still there for a bit.
  const after = chats.filter((c) => !events.some((e) => e.id === c.e.id)).map((c) => '<details class="ev-card"' + (events.length ? "" : " open") + ">" + evHead(c.e.name, WHEN.format(new Date(c.e.starts_at)), "CHAT", "", c.fresh) + '<div class="ev-body">' + chatBox(m, c) + "</div></details>").join("");
  if (!events.length) return after && '<div class="section">' + after + "</div>";
  const mine = new Map((await q("select event_id, going from rsvps where member_id = $1", [m.id])).map((r) => [r.event_id, r.going]));
  const visas = await q("select v.*, e.ends_at from visas v join events e on e.id = v.event_id where v.sponsor_id = $1 and e.ends_at > now() order by v.created_at", [m.id]);
  const base = "/pass/" + U.esc(m.secret), action = base + (quick ? "?next=1" : "");
  const want = open || {}, openId = events.some((e) => e.id === want.ev) ? want.ev : events[0].id;
  let html = '<div class="section">' + (quick ? "" : '<h2 style="font-size:24px">COMING UP</h2>');
  for (const e of events) {
    const going = mine.get(e.id);
    const started = new Date(e.starts_at).getTime() < Date.now();
    const held = e.stations ? await B.memberBookings(m.id, e.id) : [];
    const seats = held.filter((b) => b.status === "booked");
    const coming = going === true || seats.length > 0;
    const chat = chats.find((c) => c.e.id === e.id);
    const canReply = (e.rsvp_open && !started) || e.stations;
    const st = coming ? ["YOU’RE IN", "in"] : held.some((b) => b.status === "waitlist") ? ["WAITLIST", "wait"] : going === false ? ["CAN’T MAKE IT", ""] : canReply ? ["REPLY", "ask"] : ["", ""];
    html += '<details class="ev-card" id="ev' + e.id + '"' + (e.id === openId ? " open" : "") + ">" +
      evHead(e.name, WHEN.format(new Date(e.starts_at)), st[0], st[1], chat && chat.fresh) + '<div class="ev-body">' +
      '<div class="row-between"><p class="label">' + U.esc(when(e).toUpperCase()) + '</p><span class="label nowrap">' + e.going + " GOING</span></div>" +
      (e.picked_only ? '<p class="aud aud-mixed">INVITE ONLY</p>'
        : '<p class="aud aud-' + C.cleanAudience(e.audience) + '">' + C.AUDIENCE[C.cleanAudience(e.audience)].toUpperCase() + "</p>");
    if (e.about) html += '<p class="about">' + U.esc(e.about) + "</p>";
    // The location is only for people who are coming.
    if (!coming) {
      const how = e.rsvp_open && !started ? (e.stations ? "Tap I’m in or book a station" : "Tap I’m in") : e.stations ? "Book a station" : "";
      if (how) html += '<p class="note left">' + how + " to " + (E.hasWhere(e) ? "get the location and" : "get the location once it’s set, and") + " a calendar reminder.</p>";
    }
    if (e.rsvp_open && !started && seats.length) html += '<p class="in-badge">✓ YOU’RE IN</p>';
    else if (e.rsvp_open && !started) {
      html += '<form method="post" action="' + action + '" class="rsvp">' +
        '<input type="hidden" name="do" value="rsvp"><input type="hidden" name="event_id" value="' + e.id + '">' +
        (going === true
          ? '<p class="in-badge">✓ YOU’RE IN</p><button class="btn small" name="going" value="0" type="submit">Can’t make it any more</button>'
          : '<button class="btn primary" name="going" value="1" type="submit">I’m in</button>' +
            (going === false ? '<p class="note">You said you can’t make it.</p>' : '<button class="btn small" name="going" value="0" type="submit">Can’t make it</button>')) +
        "</form>";
    }
    if (coming) html += E.whereBox(e, base + "/calendar/" + e.id, slotLines(seats));
    if (chat) html += chatBox(m, chat);
    // Booking stays open until they have a seat, and after they've just used it.
    if (e.stations) html += fold("book", "BOOK A STATION", seats.length ? seats.length + " BOOKED" : "", !seats.length || (want.ev === e.id && want.fold === "book"), await stationsBlock(m, e, action, picks.has(e.id)));
    if (e.visas_on && !started) {
      const a = await C.visaAllowance(m, e.starts_at);
      const forEv = visas.filter((v) => v.event_id === e.id);
      const ready = forEv.filter((v) => C.visaState(v) === "valid").length;
      let box = '<div class="visa-box"><p class="note left">A visa lets one friend who isn’t a member come to this event. Guests pay the normal price. ' +
        (C.cleanAudience(e.audience) === "women" ? "This event is women only, so your guest needs to be a woman too. " : C.cleanAudience(e.audience) === "men" ? "This event is men only, so your guest needs to be a man too. " : "") +
        (a.tier === "inner" ? "Inner Circle members get 6 visas a quarter." : "Members get 3 visas a quarter.") + "</p>";
      for (const v of forEv) {
        const st = C.visaState(v);
        const link = origin + "/v/" + v.token;
        box += '<div class="visa-row ' + st + '"><div><b>' + U.esc(v.guest_name) + '</b><span class="label">' + U.esc(v.code) + "</span></div>" +
          (st === "waiting" ? '<span class="pill wait">Waiting for approval</span>'
            : st === "valid" ? '<a class="btn small green" href="' + U.esc(waLink(v.guest_whatsapp, visaMessage(v, e, m.name.split(" ")[0], link))) + '" target="_blank" rel="noopener">Send ' + U.esc(v.guest_name) + " the visa</a>"
            : st === "used" ? '<span class="pill">Came ✓</span>'
            : st === "rejected" ? '<span class="pill">Not this time</span>' : '<span class="pill">' + st + "</span>") + "</div>";
      }
      if (a.canAsk > 0) {
        box += '<form method="post" action="' + action + '" class="visa-form">' +
          '<input type="hidden" name="do" value="visa"><input type="hidden" name="event_id" value="' + e.id + '">' +
          '<div class="field"><label for="gn' + e.id + '">GUEST’S FIRST NAME</label><input class="input" id="gn' + e.id + '" name="guest_name" maxlength="40" required autocomplete="off"></div>' +
          '<div class="field"><label for="gw' + e.id + '">GUEST’S WHATSAPP</label>' + C.phoneInput({ name: "guest_whatsapp", id: "gw" + e.id, required: true, autocomplete: "off" }) + "</div>" +
          '<button class="btn" type="submit">Ask for a visa</button></form>';
      } else {
        box += '<p class="note left">' + (a.waiting ? "Your other requests are waiting for approval." : "You’ve used this quarter’s visas. New ones arrive next quarter.") + "</p>";
      }
      html += fold("guest", "BRING A GUEST", ready ? ready + " TO SEND" : "VISAS LEFT · " + a.left + " / " + a.total, want.ev === e.id && want.fold === "guest", box + "</div>");
    }
    html += E.flyerImg(e) + "</div></details>";
  }
  return html + after + "</div>";
}

// Add or change your photo. It waits for approval; the card keeps its photo until then.
function photoBox(m, p) {
  const waiting = p && p.status === "waiting", asked = p && p.status === "asked";
  const title = waiting ? "PHOTO SENT" : asked ? "ONE MORE PHOTO, PLEASE" : m.photo ? "CHANGE YOUR PHOTO" : "ADD YOUR PHOTO";
  const intro = waiting ? "<p>We’re checking it. It goes on your card by itself once it’s approved.</p>" +
      '<img class="ph-sent" src="data:' + U.esc(p.image_type) + ";base64," + p.image + '" alt="The photo you sent">'
    : asked ? "<p>The last one didn’t work for the card." + (p.note ? " <b>" + U.esc(p.note) + "</b>" : "") + "</p>"
    : m.photo ? "<p>Your card keeps the photo it has until the new one is approved.</p>"
    : "<p>It goes inside the ring on your card, so our hosts know it’s you.</p>";
  const form = '<p class="note left">Just you, face clear, good light, no heavy filter. We cut out the background for you.</p>' +
    '<div class="field"><label for="phFile">' + (waiting ? "SEND A DIFFERENT ONE" : "PICK A PHOTO") + '</label><input class="input" id="phFile" type="file" accept="image/jpeg,image/png,image/webp"></div>' +
    '<div id="phEdit" class="ph-edit" hidden><div class="ph-stage"><canvas id="phCanvas" width="800" height="800" tabindex="0" role="img" aria-label="Your photo. Drag it, or use the arrow keys, to line up your face."></canvas>' +
    '<img class="ring" src="/assets/passport/ring-night.png" alt=""></div>' +
    '<p class="note">Drag to move it. Pinch or slide to zoom.</p><label class="sr-only" for="phZoom">Zoom</label><input id="phZoom" type="range" min="1" max="4" step="0.01" value="1">' +
    '<button class="btn primary" id="phSend" type="button">Send photo</button></div>' +
    '<p class="msg error" id="phError" role="alert" hidden></p>' +
    '<p class="note left">Hosts see your photo at the door, and so does anyone who scans your card.</p><noscript><p class="note left">Turn on JavaScript to add a photo here, or send it to us on WhatsApp.</p></noscript>';
  const back = waiting ? '<form method="post" action="/pass/' + U.esc(m.secret) + '"><input type="hidden" name="do" value="photo.back"><button class="btn small" type="submit">Take it back</button></form>' : "";
  return '<div class="section ph-box" id="photo"><h2 style="font-size:24px">' + title + "</h2>" + intro + back + form + "</div>";
}

// The phone's own Wallet button. Computers, and phones we don't recognise, get both.
function phoneOf(req) {
  const ua = String(req.headers["user-agent"] || "");
  return /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "iphone" : "other";
}
function walletButtons(m, phone, apple, google, testing) {
  const base = "/pass/" + U.esc(m.secret);
  const a = apple ? '<a class="btn dark" href="' + base + '/card.pkpass">Add to Apple Wallet</a>'
    : '<button class="btn dark" type="button" disabled>Apple Wallet card coming soon</button>';
  const g = google ? '<a class="gw-btn" href="' + base + '/google" rel="nofollow"><img src="/assets/passport/add-to-google-wallet.svg" width="199" height="55" alt="Add to Google Wallet"></a>' : "";
  if (phone === "android") return g;
  if (phone === "iphone") return a + (testing ? g : "");
  return '<p class="note">Open this page on your phone to add your card.</p>' + a + g;
}

// Red (the default) or white card. The tier mark stays at the top either way.
function colourPicker(m) {
  const cur = m.card_colour === "white" ? "white" : "red";
  const opt = (val, name) => '<label class="colour-opt' + (cur === val ? " on" : "") + '"><span class="colour-top"><input type="radio" name="colour" value="' + val + '"' +
    (cur === val ? " checked" : "") + "> " + name + "</span>" +
    '<img src="/api/photo?c=' + U.esc(m.code) + "&strip=1&theme=" + val + "&v=" + encodeURIComponent(String(new Date(m.pass_updated_at).getTime())) + '" alt="Your stamp page in ' + val + '"></label>';
  return '<form class="section" id="colour" method="post" action="/pass/' + U.esc(m.secret) + '"><input type="hidden" name="do" value="colour">' +
    '<h2 style="font-size:24px">YOUR CARD COLOUR</h2><p>Pick the one you like. Your card updates by itself, and you can change it any time. Your ' +
    (C.tierOf(m) === "inner" ? "★ Inner Circle" : "Member") + " mark stays at the top either way.</p>" +
    '<div class="colour-pick" role="radiogroup" aria-label="Card colour">' + opt("red", "Red") + opt("white", "White") + "</div>" +
    '<button class="btn primary" type="submit">Save colour</button></form>';
}

async function readForm(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

module.exports = async (req, res) => {
  try {
    const secret = String(req.query.secret || "");
    const m = await memberBySecret(secret);
    if (!m) return send(res, 404, page("Not found · Clocked Out", topbar() + "<h1>This link has clocked out.</h1><p>Ask us on WhatsApp for a fresh one.</p>"));

    if (req.query.manifest) return manifest(res, m);

    // The sidequest chat: the page, and its messages (json=1).
    if (req.query.chat) {
      const e = await Chat.open(m, req.query.chat);
      const gone = "This chat isn’t open for you any more.";
      if (req.query.json) {
        if (!e) return U.json(res, 404, { error: gone });
        if (req.method !== "POST") return U.json(res, 200, await Chat.feed(m, e));
        const f = await U.body(req);
        const r = f.do === "push.on" ? await Push.subscribe(m.id, f.sub || {}) : f.do === "push.off" ? await Push.unsubscribe(m.id, f.endpoint)
          : f.do === "chat.text" || f.do === "chat.status" ? await Chat.post(m, e, f.do === "chat.status" ? "status" : "text", f.text) : { error: "Unknown action" };
        return U.json(res, r.error ? 400 : 200, r);
      }
      if (!e) return send(res, 404, page("Clocked Out", topbar() + "<h1>" + gone.toUpperCase() + '</h1><p>Chats are for people who tapped I’m in, and they’re deleted ' + Chat.KEEP_DAYS + ' days after the event.</p><a class="btn" href="/pass/' + U.esc(m.secret) + '?next=1">See what’s next</a>'));
      return send(res, 200, await chatPage(m, e));
    }

    // Notifications on or off for this phone.
    if (req.query.push && req.method === "POST") {
      const f = await U.body(req);
      const r = f.do === "push.on" ? await Push.subscribe(m.id, f.sub || {}) : f.do === "push.off" ? await Push.unsubscribe(m.id, f.endpoint) : { error: "Unknown action" };
      return U.json(res, r.error ? 400 : 200, r);
    }

    if (req.method === "POST") {
      const f = typeof req.body === "object" && req.body ? req.body : await readForm(req);
      if (f.do === "app.on") {
        // They opened it from the Home Screen: the card's back stops telling them how to.
        // Only on the members' own site, so trying it on the test copy changes nothing.
        if (!m.app_on_at && U.origin(req) === U.cardOrigin()) {
          await q("update members set app_on_at = now() where id = $1", [m.id]);
          await touchPass(m.id);
          await pushMember(m.id).catch(() => null);
        }
        return U.json(res, 200, { ok: true });
      }
      // ev and fold bring them back to the same event, open at the part they used.
      const back = (qs, anchor, part) => {
        const ev = /^ev(\d+)$/.exec(anchor || "");
        res.statusCode = 303;
        res.setHeader("Location", "/pass/" + m.secret + "?" + (req.query.next ? "next=1&" : "") + qs + (ev ? "&ev=" + ev[1] + (part ? "&fold=" + part : "") : "") + (anchor ? "#" + anchor : ""));
        return res.end();
      };
      if (f.do === "photo") {
        const r = await P.submit(m.id, f.photo);
        return U.json(res, r.error ? 400 : 200, r);
      }
      if (f.do === "photo.back") {
        await P.withdraw(m.id);
        return back("m=nophoto", "photo");
      }
      if (f.do === "rsvp") {
        const r = await C.setRsvp(m, parseInt(f.event_id, 10), f.going === "1");
        return back(r.error ? "e=" + encodeURIComponent(r.error) : "m=" + (f.going === "1" ? "in" : "out"), "ev" + parseInt(f.event_id, 10));
      }
      if (f.do === "book" || f.do === "cancel" || f.do === "change") {
        let r, anchor = "";
        if (f.do === "book") r = await B.book(m, parseInt(f.slot_id, 10));
        else if (f.do === "change") r = await B.change(m, parseInt(f.booking_id, 10), parseInt(f.slot_id, 10));
        else {
          const was = await one("select status from bookings where id = $1 and member_id = $2", [parseInt(f.booking_id, 10), m.id]);
          r = await B.cancel(m, parseInt(f.booking_id, 10));
          if (!r.error) r.status = was && was.status === "waitlist" ? "left" : "cancelled";
        }
        const slot = f.slot_id ? await B.slotInfo(parseInt(f.slot_id, 10)) : null;
        if (slot) anchor = "ev" + slot.parent_id;
        const ok = f.do === "book" ? (r.status === "booked" ? "booked" : "waitlist") : f.do === "change" ? "changed" : r.status;
        return back(r.error ? "e=" + encodeURIComponent(r.error) : "m=" + ok, anchor, "book");
      }
      if (f.do === "colour") {
        const c = f.colour === "white" ? "white" : "red";
        await q("update members set card_colour = $2 where id = $1", [m.id, c]);
        await touchPass(m.id);
        await pushMember(m.id).catch(() => null);
        return back("m=colour", "colour");
      }
      if (f.do === "visa") {
        const gwa = C.phoneFromForm(f.guest_whatsapp_cc, f.guest_whatsapp);
        if (String(f.guest_whatsapp || "").trim() && !gwa) return back("e=" + encodeURIComponent("Your guest's WhatsApp number doesn't look right. Pick the country, then type the number (a 0 at the start is fine)."), "ev" + parseInt(f.event_id, 10), "guest");
        const r = await C.requestVisa(m, parseInt(f.event_id, 10), f.guest_name, gwa || "");
        return back(r.error ? "e=" + encodeURIComponent(r.error) : "m=" + (r.visa.status === "approved" ? "approved" : "asked"), "ev" + parseInt(f.event_id, 10), "guest");
      }
      const waRaw = String(f.whatsapp_public || "").trim();
      const waPublic = waRaw ? C.phoneFromForm(f.whatsapp_public_cc, waRaw) : null;
      if (waRaw && !waPublic) return back("e=" + encodeURIComponent("That WhatsApp number doesn't look right. Pick your country, then type your number, or leave it empty."), "share");
      await q("update members set favourite=$2, instagram=$3, snapchat=$4, tiktok=$5, show_socials=$6, show_stamps=$7, whatsapp_public=$8 where id=$1", [
        m.id, String(f.favourite || "").trim().slice(0, 80) || null,
        U.cleanHandle(f.instagram), U.cleanHandle(f.snapchat), U.cleanHandle(f.tiktok),
        f.show_socials === "on", f.show_stamps === "on", waPublic
      ]);
      await touchPass(m.id);
      await pushMember(m.id).catch(() => null);
      res.statusCode = 303;
      res.setHeader("Location", "/pass/" + m.secret + "?m=saved");
      return res.end();
    }

    if (req.query.event) {
      const e = await one("select * from events where id = $1 and parent_id is null and kind <> 'hand'", [parseInt(req.query.event, 10) || 0]);
      if (!e || !await E.isComing(m.id, e.id) || !C.canJoin(m, e, await C.isPicked(m.id, e.id))) return send(res, 404, page("Clocked Out", topbar() + "<h1>Tap I’m in first.</h1><p>Then you can add the event to your calendar.</p><a class=\"btn\" href=\"/pass/" + U.esc(m.secret) + "\">Back to your card</a>"));
      return E.sendCalendar(res, e, slotLines((await B.memberBookings(m.id, e.id)).filter((b) => b.status === "booked")));
    }

    // This browser now belongs to this member: their scans of other cards show
    // the stamps they share.
    U.setCookie(res, "co_member", U.sign(String(m.id), 180), 180);

    await Chat.purge().catch((err) => console.error("chat purge", err.message));
    const v = await passportView(m);
    if (req.query.file) {
      const buf = await buildPass(v, U.cardOrigin());
      res.setHeader("Content-Type", "application/vnd.apple.pkpass");
      res.setHeader("Content-Disposition", 'attachment; filename="clocked-out-passport.pkpass"');
      res.setHeader("Cache-Control", "no-store");
      return res.end(buf);
    }

    if (req.query.google) {
      if (!G.googleConfig().ready) return send(res, 503, page("Clocked Out", topbar() + '<h1>Almost ready.</h1><p>The Google Wallet card is being set up. Your QR code works at the door in the meantime.</p><a class="btn" href="/pass/' + U.esc(m.secret) + '#qr">See your QR code</a>'));
      let link;
      try { link = await G.saveLink(m.id); } catch (e) {
        console.error("google wallet", e.message);
        return send(res, 502, page("Clocked Out", topbar() + '<h1>Google Wallet didn’t answer.</h1><p>Try again in a minute. Your QR code works at the door in the meantime.</p><a class="btn primary" href="/pass/' + U.esc(m.secret) + '/google">Try again</a><a class="btn" href="/pass/' + U.esc(m.secret) + '#qr">See your QR code</a>'));
      }
      res.statusCode = 303;
      res.setHeader("Location", link);
      res.setHeader("Cache-Control", "no-store");
      return res.end();
    }

    const msg = req.query.e ? '<p class="msg error" role="alert">' + U.esc(String(req.query.e).slice(0, 200)) + "</p>"
      : MSGS[req.query.m] || req.query.saved ? '<p class="msg" role="status">' + (MSGS[req.query.m] || MSGS.saved) + "</p>" : "";
    const open = { ev: parseInt(req.query.ev, 10) || 0, fold: String(req.query.fold || "") };
    if (req.query.app) return send(res, 200, installPage(m, phoneOf(req), String(req.headers["user-agent"] || "")));
    if (req.query.news) {
      const all = req.query.news === "all";
      const n = all ? null : req.query.news === "latest" ? await News.latest(m) : await News.get(m, req.query.news);
      if (n) await News.opened(m, n.id);
      return send(res, 200, page((n ? n.title || n.text : "News") + " · Clocked Out", topbar("NEWS") +
        (n || all || req.query.news === "latest" ? "" : '<p class="msg" role="status">That story isn’t up any more.</p>') +
        (n ? await News.story(m, n) : await News.listing(m)) +
        await pushBox(m, PUSH_NEWS, "Want news that opens with one tap? Put Clocked Out on your Home Screen first.") +
        '<p class="note">' + PUSH_OFF + "</p>" + tabs(m, "news", await News.unread(m)) + '<script src="/js/push.js"></script>', { head: appHead(m) }));
    }
    const news = await News.latest(m), unread = await News.unread(m), newsBox = News.box(m, news);
    const newsTop = news && news.fresh ? newsBox : "", newsLow = newsTop ? "" : newsBox; // unread comes first
    // Where the button on the card goes: what's next, and unread news above it.
    if (req.query.next) {
      const list = await comingUp(m, U.origin(req), true, open);
      return send(res, 200, page("What’s next · Clocked Out", topbar("WHAT’S NEXT") + (msg ? "" : newsTop) +
        '<h1 style="font-size:34px">' + (!list ? "NOTHING ON YET." : /name="going" value="1"/.test(list) ? "ARE YOU IN, " + U.esc(m.name.split(" ")[0]).toUpperCase() + "?" : "WHAT’S NEXT.") + "</h1>" + msg +
        (req.query.m === "in" ? appBox(m, req) : "") +
        (list || "<p>We’ll send a note to your card when something’s coming up.</p>") +
        (msg ? newsBox : newsLow) + (req.query.m === "in" ? "" : appBox(m, req)) + await pushBox(m, PUSH_NEWS) +
        '<a class="btn not-app" href="/pass/' + U.esc(m.secret) + '">See your whole card page</a>' + tabs(m, "next", unread) + '<script src="/js/push.js"></script>', { head: appHead(m) }));
    }

    const phone = phoneOf(req);
    const google = await G.availableTo(m);
    const testing = google && (await G.mode()) !== "on";
    const qrSvg = await require("qrcode").toString(U.origin(req) + "/m/" + U.memberRef(m), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#16120F", light: "#FFFFFF" } });
    const first = U.esc(m.name.split(" ")[0]);
    const chk = (on) => (on ? " checked" : "");
    const tier = C.tierOf(m);
    const sent = await P.forMember(m.id);
    const photoFirst = !m.photo || sent; // a missing or undecided photo comes before the rest
    // Android without a Wallet card yet: the QR code is their card, so it comes first.
    const qrFirst = phone === "android" && !google;
    const qrBox = '<div class="section qr-box" id="qr"><p class="label strong">YOUR QR CODE · ' + U.esc(v.number) + "</p>" +
      '<div class="qr" role="img" aria-label="Your member QR code. Show it at the door to get your stamp.">' + qrSvg + "</div>" +
      (qrFirst
        ? "<p>Show this at the door and our host adds your stamp.</p>" +
          ""
        : '<p class="note">Show this at the door if your card isn’t in your phone’s wallet yet. It’s the same code as on your card.</p>') + "</div>";
    // The app's second tab: the card and the code, and nothing else.
    if (req.query.card) {
      return send(res, 200, page("My card · Clocked Out", topbar("MY CARD") + cardPreview(m, v, tier) +
        '<div class="section qr-box"><p class="label strong">' + U.esc(v.number) + '</p><div class="qr big" role="img" aria-label="Your member QR code. Show it at the door to get your stamp.">' + qrSvg + "</div>" +
        "<p>Show this at the door and our host adds your stamp.</p></div>" + newsBox +
        '<a class="btn" href="/m/' + U.esc(U.memberRef(m)) + '">See all your stamps</a>' +
        '<a class="btn" href="/pass/' + U.esc(m.secret) + '">Edit your card and what you share</a>' + tabs(m, "card", unread), { head: appHead(m) }));
    }
    const html = topbar("YOUR PASSPORT") + msg + newsTop +
      '<p class="tier-pill ' + tier + '">' + (tier === "inner" ? "★ INNER CIRCLE" : "MEMBER") + "</p>" +
      "<h1 style=\"font-size:34px\">HI " + first.toUpperCase() + ".</h1>" +
      "<p>This is your Clocked Out member passport. Show it at the door and our host adds your stamp.</p>" +
      cardPreview(m, v, tier) +
      walletButtons(m, phone, appleConfig().ready, google, testing) +
      (testing ? '<p class="note">Google Wallet is in testing: only you see that button.</p>' : "") +
      (qrFirst ? qrBox : "") + appBox(m, req) +
      '<a class="btn" href="/m/' + U.esc(U.memberRef(m)) + '">See your public page</a>' +
      (photoFirst ? photoBox(m, sent) : "") +
      newsLow +
      await comingUp(m, U.origin(req), false, open) +
      '<div class="section fact"><p class="label strong">NEJAIM’S WEIRD FACT ABOUT YOU</p>' +
      (m.weird_fact ? '<p class="marker">' + U.esc(m.weird_fact) + "</p>" : "<p>Nejaim hasn’t written yours yet. Give him time.</p>") +
      '<p class="note">It shows on your card and your page. Want it changed or hidden? Tell us on WhatsApp.</p></div>' +
      (qrFirst ? "" : qrBox) +
      (photoFirst ? "" : photoBox(m, sent)) +
      colourPicker(m) +
      '<form class="section" id="share" method="post" action="/pass/' + U.esc(m.secret) + '">' +
      '<h2 style="font-size:24px">WHAT YOUR PAGE SHARES</h2>' +
      "<p>People who scan your card see your photo, name and number, plus anything you add here.</p>" +
      '<div class="field"><label for="fav">FAVOURITE WAY TO CLOCK OUT</label><input class="input" id="fav" name="favourite" maxlength="80" value="' + U.esc(m.favourite || "") + '"></div>' +
      '<div class="field"><label for="ig">INSTAGRAM</label><input class="input" id="ig" name="instagram" autocapitalize="none" placeholder="@yourhandle" value="' + U.esc(m.instagram || "") + '"></div>' +
      '<div class="field"><label for="sc">SNAPCHAT</label><input class="input" id="sc" name="snapchat" autocapitalize="none" placeholder="@yourhandle" value="' + U.esc(m.snapchat || "") + '"></div>' +
      '<div class="field"><label for="tt">TIKTOK</label><input class="input" id="tt" name="tiktok" autocapitalize="none" placeholder="@yourhandle" value="' + U.esc(m.tiktok || "") + '"></div>' +
      '<div class="field"><label for="wa">WHATSAPP</label>' + C.phoneInput({ name: "whatsapp_public", id: "wa", value: m.whatsapp_public, describedby: "waNote" }) +
      '<p class="note left" id="waNote">Optional. Anyone who scans your card can message you. Leave it empty to keep your number private.</p></div>' +
      '<label class="check"><input type="checkbox" name="show_socials"' + chk(m.show_socials) + "> Show my socials</label>" +
      '<label class="check"><input type="checkbox" name="show_stamps"' + chk(m.show_stamps) + "> Show my stamp collection</label>" +
      '<button class="btn primary" type="submit">Save</button></form>' +
      '<p class="note">Keep this link to yourself: it’s how you edit your page. A keepsake for Clocked Out members, not a travel document or proof of identity.</p>' +
      (m.app_on_at ? '<p class="note not-app">New phone? <a href="/pass/' + U.esc(m.secret) + '?app=1">Put Clocked Out on its Home Screen</a></p>' : "") +
      '<script src="/js/photo.js"></script>' + tabs(m, "card", unread);
    return send(res, 200, page("Your passport · Clocked Out", html, { head: appHead(m) }));
  } catch (e) {
    console.error("pass", e);
    if (e.code === "NOT_READY") return send(res, 503, page("Clocked Out", "<h1>Almost ready.</h1><p>Your Apple Wallet card is being set up. Try again soon.</p>"));
    return send(res, 500, page("Clocked Out", "<h1>Something went wrong.</h1><p>Try again in a moment.</p>"));
  }
};
