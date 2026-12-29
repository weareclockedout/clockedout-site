# Clocked Out · v2 "Day One"

The website is a cubicle on a new hire's first day. Static site, no build step:
Vercel deploys whatever is on `main` exactly as it is.

```
index.html          the six scenes
privacy.html        privacy notice (draft)
404.html            "This page clocked out early."
css/styles.css      all styling
js/content.js       ALL copy, dates, chapters, souvenirs and settings  ← edit this
js/utils.js         Jeddah time, debug parameters, safe storage, sound
js/main.js          scenes, scroll timeline, sticky notes, to-do list, souvenirs
js/timer.js         hourglass + clock-out blackout
assets/coin/         the rendered 3D coin spin (WebM + HEVC with transparency; Blender source in ../clockedout-coin)
assets/oop/          the rendered Out of Pocket box opening (WebM + HEVC with transparency; Blender source in ../clockedout-oop-box)
js/register.js      Inner Circle form
api/chapter.js      sends a chapter's text only once its date has arrived
api/_chapters.js    the chapter texts themselves (never sent before their date)
assets/             logo, fonts, souvenirs, illustration, sound
vendor/             pinned libraries (no CDN at runtime)
dev-server.py       local preview (not deployed)
```

## Libraries (pinned)

| Library | Version | File |
|---|---|---|
| GSAP | 3.13.0 | `vendor/gsap.min.js` |
| GSAP ScrollTrigger | 3.13.0 | `vendor/ScrollTrigger.min.js` |

Fonts are self-hosted in `assets/fonts/` (Latin subset): Anton, Archivo (variable),
Space Mono 400/700, Permanent Marker. All four are under the SIL Open Font License.

## Editing words, dates and settings

Open `js/content.js`. Change only the text between the quotes. Markers like
`[DRAFT]` and `[PROPOSED]` are comments, so visitors never see them.

Settings at the top of the file:

| Setting | What it does |
|---|---|
| `TIMER_SECONDS` | Length of the hourglass. `600` = 10 minutes. |
| `LOCKOUT_MODE` | `"per-visit"`: a reload starts a fresh 10 minutes. `"per-day"`: stays clocked out until 00:00 Jeddah time. |
| `REGISTRATION_ENDPOINT` | Where the Inner Circle form sends its answers. Empty = "Inner Circle opens soon". |
| `INSTAGRAM_URL` | Footer link. `"#"` until the handle is final. |

Meta tags (the title and description Google and WhatsApp show) are in the
`<head>` of `index.html`, because crawlers don't run JavaScript.

## Adding a souvenir

1. Save the image (transparent PNG or WebP, about 600px on the long side) in
   `assets/souvenirs/`, e.g. `assets/souvenirs/pilot-polaroid.png`.
2. Add an entry to `souvenirs` in `js/content.js`:

```js
{
  id: "pilot-polaroid",
  name: "Polaroid",
  event: "The Clock-In: pilot",
  date: "2026-12-12",
  image: "assets/souvenirs/pilot-polaroid.png",
  caption: "Twelve strangers. One group chat.",
  slot: "partition-1"
}
```

`slot` is optional. The 12 spots are listed under `souvenirSlots`: `partition-1..3`,
`shelf-1..3`, `desk-left-1..3`, `desk-right-1`, `drawer-top-1..2`. Leave `slot`
out and the souvenir takes the first free spot. A souvenir only appears from its
`date`. None of the spots can cover the monitor, the stamp or the time sheet.

## Adding or changing a chapter

1. In `js/content.js`, edit the chapter in `chapters`: `date`, `title`, `teaser`
   and `todo` (the line on the to-do list). Each date switches at 00:00 Jeddah time.
2. If the chapter has text to read (like House Rules), add it to
   `api/_chapters.js` under its number, and set `hasContent: true` in
   `content.js`. The text stays on the server and is only sent once the date has
   arrived, so it is never in the page source early. (The repo itself holds the
   text, so keep the GitHub repository private if that matters.)

Sticky notes and the to-do list read the same data:

- **Upcoming:** the date, the chapter number and the teaser
- **Live:** the title, with a link to the content
- **Past:** a tick and a peeled corner

## Event dates

`events` in `js/content.js` lists the days we actually meet (the first one is
6 Jan 2027). The next upcoming event is the date in the ending line ("See you on
6 Jan") and in the form's thank-you message, and each event sits on the to-do
list and ticks off on its date. Add a new `{ date, name, todo }` entry for each
event. With no upcoming event, the ending falls back to the next chapter date.

## Testing dates and the timer on a preview link

These only work on `localhost` and `*.vercel.app` preview links. On
weareclockedout.com they are ignored.

| Add to the URL | Effect |
|---|---|
| `?date=2026-12-16` | Pretend it's that date (Jeddah time) |
| `?date=2026-12-05T23:59` | Pretend it's that exact minute |
| `?timer=15` | Hourglass runs for 15 seconds |
| `?reset=1` | Clears a "per-day" clock-out |

Combine them: `?date=2026-12-06&timer=20`. A yellow PREVIEW badge in the
corner shows what's active.

On a preview link with no `REGISTRATION_ENDPOINT`, the form is still shown under a
"PREVIEW ONLY" note so it can be reviewed. On the live site it stays hidden.

### Locally

```
python3 dev-server.py
```

Then open http://localhost:8080. To test a form submission locally, set
`REGISTRATION_ENDPOINT: "/__mock-register"` (don't commit that).

## Inner Circle signups (Google Sheet)

Connected. Every signup becomes a row in the Google Sheet **Clocked Out · Inner
Circle signups** (faisal@weareclockedout.com), on the **Signups** tab, with a
member number. The site sends one JSON object per signup to the Apps Script web
app set as `REGISTRATION_ENDPOINT` in `js/content.js`.

The script lives in the Sheet (Extensions → Apps Script). A copy is kept in
`apps-script/inner-circle.gs` (not deployed to the website). After changing the
script, use **Deploy → Manage deployments → Edit → New version**: that keeps the
same link. A brand-new deployment gives a new link, which then has to go into
`REGISTRATION_ENDPOINT`.

**Closing date.** Public sign-ups close at 00:00 Jeddah time on 15 Jan 2027 (the last
one is 11:59pm on Thu 14 Jan). The date is in two places, so change both:
`REGISTRATION_CLOSES` in `js/content.js` hides the form, and `PUBLIC_SIGNUPS_CLOSE`
in `apps-script/inner-circle.gs` refuses anything sent straight to the script.

One-time invite links keep working after that because the website sends a private
key with them. To set it up, run `showInviteKey` in the script editor and save the
key it logs in Vercel as `INVITE_SIGNUP_KEY` (Production), then redeploy. Without
it, invite sign-ups are refused from 15 Jan; the guest sees a note and their link
stays unused. Check all of this with `npm install` then `npm run test:signups`
(nothing is sent to the real sheet or database).

To stop collecting signups, set `REGISTRATION_ENDPOINT` to `""`: the form goes
back to "Inner Circle opens soon".

## Accessibility and fallbacks

- **Reduce motion:** no pinned scenes; every scene shows its finished state with a
  gentle fade. The coin turns very slowly.
- **Video can't play:** the coin is a CSS 3D coin built from the logo image.
- **Animation library fails to load:** the same calm version as reduce motion.
- **Storage blocked:** drafts and per-day lockout simply don't persist. Nothing breaks.
- **Sound** is off by default. The toggle sits next to the hourglass.
- **Time zone:** every date check uses Jeddah time (UTC+3), whatever the visitor's
  own time zone.

## Member passport (Apple Wallet)

| Address | What it is |
|---|---|
| `/admin` | Your dashboard: the members tracker (stamps on their page, close to a reward, WhatsApp links), events, hosts, stamps, and importing the Inner Circle sign-up sheet (download it as .csv). Password: `ADMIN_PASSWORD` |
| `/host` | Host scanner. Hosts sign in with their own 6-digit PIN |
| `/pass/SECRET` | A member's private card page: Add to Apple Wallet, and what their page shares |
| `/m/CO-0001-xxxxxxxx` | A member's public page: what their card's QR code opens |
| `/api/wallet/v1/...` | Apple Wallet's update service (Apple's phones call this) |

Code: `api/admin.js`, `api/host.js`, `api/member.js`, `api/pass.js`, `api/photo.js`,
`api/wallet.js`, helpers in `api/_lib/`. Card artwork in `assets/passport/`.

Settings in the Vercel project:

| Setting | |
|---|---|
| `DATABASE_URL` | Set by the Neon database (Storage tab) |
| `SESSION_SECRET` | Long random text that signs sign-ins |
| `ADMIN_PASSWORD` | Dashboard password |
| `INVITE_SIGNUP_KEY` | Lets invite links sign people up after the public closing date. Must match the sheet script's key (run `showInviteKey` there) |
| `APPLE_PASS_TYPE_ID` | e.g. `pass.com.weareclockedout.passport` |
| `APPLE_TEAM_ID` | From developer.apple.com, Membership |
| `APPLE_PASS_CERT` / `APPLE_PASS_KEY` | The Pass Type ID certificate and its private key (PEM, or base64 of the PEM) |
| `APPLE_PASS_KEY_PASSPHRASE` | Only if the key has a passphrase |
| `APPLE_WWDR_CERT` | Apple's WWDR G4 intermediate certificate (PEM) |

Until the Apple settings are added, everything works except the Add to Apple Wallet button.

**Nejaim's weird fact:** a short note (up to 140 characters) in each member's dashboard form. It shows on their
public page, on their own card page, and on the back of their Wallet card. Writing or changing it sends the
member a notification ("Nejaim wrote something about you. Flip your card."). The tracker's "No weird fact yet"
filter shows who's left. Anyone who scans the card can read it, so keep it funny, never private.

**Change an event's stamp:** every event in the dashboard's Events list has a Change stamp button. Pick
Lab Rat or any uploaded stamp; everyone who already has that event's stamp gets the new picture on their
page and Wallet card. An event still tied to a removed stand-in drawing says "No stamp picture" in red and
shows members a plain red ring until it's changed.

**Rare stamp %:** every stamp shows the share of all members who have it, in whole percents ("<1%" below one).
5% or less is Ultra rare, 15% or less is Rare. A stamp from an event that hasn't ended yet shows no % (the
first person scanned would see "1%"). The back of the card names the member's rarest stamp; that line changes
quietly, with no notification. The dashboard's events list shows each finished event's %.
Check it all locally with `npm install` then `npm run test:passport`.
