// Builds and signs a member's Apple Wallet card (.pkpass, store card style).
"use strict";
const fs = require("fs");
const path = require("path");
const { renderStrip } = require("./strip");
const { memberRef, nextLink, appLink, newsLink } = require("./util");
const FRESH_DAYS = 14; // the same two weeks as News

const ROOT = path.join(process.cwd(), "assets", "passport");

// Certificates can be pasted into Vercel as PEM text or as base64 of the PEM.
function pem(name) {
  const v = process.env[name];
  if (!v) return null;
  const t = v.trim();
  return t.startsWith("-----") ? t.replace(/\\n/g, "\n") : Buffer.from(t, "base64").toString("utf8");
}

function appleConfig() {
  const cfg = {
    passTypeId: process.env.APPLE_PASS_TYPE_ID,
    teamId: process.env.APPLE_TEAM_ID,
    cert: pem("APPLE_PASS_CERT"),
    key: pem("APPLE_PASS_KEY"),
    passphrase: process.env.APPLE_PASS_KEY_PASSPHRASE || undefined,
    wwdr: pem("APPLE_WWDR_CERT")
  };
  cfg.ready = Boolean(cfg.passTypeId && cfg.teamId && cfg.cert && cfg.key && cfg.wwdr);
  return cfg;
}

// The button under the card (iOS 27 and later; older iPhones ignore it and use the
// link on the back). Apple writes the words for each type: this one says "View
// Schedule". One unknown type can hide them all, so only use types Apple lists.
function featuredActions(m, origin) {
  return [{ identifier: "next-event", type: "viewSchedule", url: nextLink(origin, m) }];
}

function passJson(view, opts) {
  const m = view.member;
  const ref = memberRef(m);
  const auto = opts.auto || { stamps: true, facts: true };
  // What the founder sends from the dashboard's Notify tab, and the way to the whole story.
  // Always on the card, so the first message is a change the phone notices. Quiet when
  // they already got our own notification. For two weeks it's first on the back: a tap on
  // Apple's notification can only open the card, so the story has to be easy to find there.
  const newsFirst = Boolean(m.news) && Date.now() - new Date(m.news_at || 0).getTime() < FRESH_DAYS * 864e5;
  const news = [{ key: "news", label: "LATEST NEWS", value: m.news || "Nothing new yet.", changeMessage: m.news_quiet ? undefined : "%@" }]
    .concat(m.news ? [{ key: "news_link", label: "READ MORE", value: newsLink(opts.origin, m),
      attributedValue: "<a href='" + newsLink(opts.origin, m) + "'>Open the whole story</a>" }] : []);
  const pageField = { key: "page", label: "PAGE " + view.page, value: view.onPage.length + " / 8", textAlignment: "PKTextAlignmentRight" };
  return {
    formatVersion: 1,
    passTypeIdentifier: opts.passTypeId,
    teamIdentifier: opts.teamId,
    serialNumber: m.code,
    organizationName: "Clocked Out",
    description: "Clocked Out member passport",
    logoText: "CLOCKED OUT",
    // Red card (Rug Red, cream text, gold labels) unless the member picked white.
    backgroundColor: m.card_colour === "white" ? "rgb(251, 249, 244)" : "rgb(180, 40, 30)",
    foregroundColor: m.card_colour === "white" ? "rgb(22, 18, 15)" : "rgb(251, 249, 244)",
    labelColor: m.card_colour === "white" ? "rgb(122, 90, 30)" : "rgb(243, 217, 160)",
    webServiceURL: opts.origin + "/api/wallet",
    authenticationToken: m.auth_token,
    sharingProhibited: true,
    featuredActions: featuredActions(m, opts.origin),
    barcodes: [{ format: "PKBarcodeFormatQR", message: opts.origin + "/m/" + ref, messageEncoding: "iso-8859-1", altText: view.number + " · Scan to connect" }],
    storeCard: {
      headerFields: [pageField],
      secondaryFields: [
        { key: "member", label: require("./club").tierOf(m) === "inner" ? "★ INNER CIRCLE" : "MEMBER", value: m.name },
        { key: "number", label: "MEMBER NO.", value: view.number },
        { key: "total", label: "ALL STAMPS", value: view.total, textAlignment: "PKTextAlignmentRight" }
      ],
      auxiliaryFields: [
        { key: "latest", label: "LATEST STAMP", value: view.latest ? view.latest.name + (view.latest.times > 1 ? " ×" + view.latest.times : "") : "Your first one is coming", changeMessage: auto.stamps ? "You collected the %@ stamp." : undefined },
        { key: "next", label: "NEXT", value: view.next ? view.next.name : "See you soon", textAlignment: "PKTextAlignmentRight" }
      ],
      backFields: [
        ...(newsFirst ? news : []),
        // Until they've opened the Home Screen app once, how to get it comes first. After
        // that this line goes away by itself, quietly.
        ...(m.app_on_at ? [] : [{ key: "app", label: "KEEP CLOCKED OUT ON YOUR HOME SCREEN", value: appLink(opts.origin, m),
          attributedValue: "<a href='" + appLink(opts.origin, m) + "'>Get the app: events, location and your QR code</a>" }]),
        // For iPhones without the button. Changes quietly.
        { key: "rsvp", label: "ARE YOU IN?", value: nextLink(opts.origin, m),
          attributedValue: "<a href='" + nextLink(opts.origin, m) + "'>See what’s next and say if you’re coming</a>" },
        ...(newsFirst ? [] : news),
        // Always on the card (with a stand-in until it's written), so adding or
        // changing the fact is a change iOS notices and announces.
        { key: "weird_fact", label: "NEJAIM’S WEIRD FACT", value: m.weird_fact || "Coming soon. Nejaim is still thinking about you.",
          changeMessage: auto.facts ? "Nejaim wrote something about you. Flip your card." : undefined },
        { key: "rarest", label: "YOUR RAREST STAMP",
          value: view.rarest ? view.rarest.name + " · " + view.rarest.rarity.text + " of members have it" + (view.rarest.rarity.tier ? " · " + view.rarest.rarity.tier : "")
            : "Collect a few and we’ll tell you how rare they are." },
        { key: "page_link", label: "YOUR PASSPORT PAGE", value: opts.origin + "/m/" + ref, attributedValue: "<a href='" + opts.origin + "/m/" + ref + "'>See every stamp and what you share</a>" },
        { key: "settings", label: "EDIT WHAT YOU SHARE", value: opts.origin + "/pass/" + m.secret, attributedValue: "<a href='" + opts.origin + "/pass/" + m.secret + "'>Your settings</a>" },
        { key: "how", label: "HOW STAMPS WORK", value: "Show this card at the door. Our host scans it and your stamp lands here within seconds. Eight stamps fill a page; every full page earns a Fully Clocked Out night." },
        { key: "note", label: "", value: "A keepsake for Clocked Out members. Not a travel document or proof of identity." }
      ]
    }
  };
}

async function buildPass(view, origin) {
  const cfg = appleConfig();
  if (!cfg.ready) {
    const e = new Error("Apple card not set up yet: add the APPLE_* settings in Vercel.");
    e.code = "NOT_READY";
    throw e;
  }
  const { PKPass } = require("passkit-generator");
  const json = passJson(view, { passTypeId: cfg.passTypeId, teamId: cfg.teamId, origin, auto: await require("./notify").autoSettings() });
  const files = { "pass.json": Buffer.from(JSON.stringify(json)) };
  // The two-tone logo disappears on red, so red cards carry it in cream.
  const logo = view.member.card_colour === "white" ? "logo" : "logo-cream";
  for (const x of ["", "@2x", "@3x"]) {
    files["icon" + x + ".png"] = fs.readFileSync(path.join(ROOT, "icon" + x + ".png"));
    files["logo" + x + ".png"] = fs.readFileSync(path.join(ROOT, logo + x + ".png"));
  }
  const [s1, s2, s3] = await Promise.all([renderStrip(view, 1), renderStrip(view, 2), renderStrip(view, 3)]);
  files["strip.png"] = s1; files["strip@2x.png"] = s2; files["strip@3x.png"] = s3;
  const pass = new PKPass(files, { wwdr: cfg.wwdr, signerCert: cfg.cert, signerKey: cfg.key, signerKeyPassphrase: cfg.passphrase });
  // passkit-generator 3.4.0 doesn't know featuredActions and drops it, so it goes back
  // in before signing. The smoke test opens the finished card to check it's there.
  const props = Object.getOwnPropertySymbols(pass).find((s) => s.description === "props");
  if (props && pass[props]) pass[props].featuredActions = json.featuredActions;
  else console.error("pass: couldn't add the button under the card");
  return pass.getAsBuffer();
}

module.exports = { buildPass, appleConfig, passJson };
