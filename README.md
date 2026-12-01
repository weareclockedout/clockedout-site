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
js/coin.js          Three.js coin (only loaded in the last minute)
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
| Three.js | 0.170.0 (r170) | `vendor/three.module.min.js` |

Fonts are self-hosted in `assets/fonts/` (Latin subset): Anton, Archivo (variable),
Space Mono 400/700, Permanent Marker. All four are under the SIL Open Font License.

## Editing words, dates and settings

Open `js/content.js`. Change only the text between the quotes. Markers like
`[DRAFT]` and `[PROPOSED]` are comments, so visitors never see them.

Settings at the top of the file:

| Setting | What it does |
|---|---|
| `TIMER_SECONDS` | Length of the hourglass. `180` = 3 minutes. |
| `LOCKOUT_MODE` | `"per-visit"`: a reload starts a fresh 3 minutes. `"per-day"`: stays clocked out until 00:00 Jeddah time. |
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
06.01") and in the form's thank-you message, and each event sits on the to-do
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

## Connecting the registration form (Google Sheet)

The form sends one JSON object per sign-up with these fields:

- `firstName`, `whatsapp` (e.g. `+966551234567`), `email`
- `city`, `dayEnds`, `wantToTry`, `comingAlone`, `format`, `heardFrom`
- `consent`, `consentText`
- `submittedAt`, `submittedAtJeddah`, `page`

It's sent as `Content-Type: text/plain`, which a Google Apps Script web app
accepts without extra setup.

1. Create a Google Sheet in the Clocked Out Workspace. Put these headers in row 1:
   `submittedAt, submittedAtJeddah, firstName, whatsapp, email, city, dayEnds, wantToTry, comingAlone, format, heardFrom, consent, consentText, page, member`
2. **Extensions → Apps Script**, paste:

```js
const SHEET = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (!d.firstName || !d.whatsapp || !d.email || d.consent !== true) {
      return out({ ok: false, error: "missing" });
    }
    const member = SHEET.getLastRow(); // row 2 = member 1
    const headers = SHEET.getRange(1, 1, 1, SHEET.getLastColumn()).getValues()[0];
    SHEET.appendRow(headers.map(h => h === "member" ? member : (d[h] ?? "")));
    return out({ ok: true, member });
  } finally {
    lock.releaseLock();
  }
}
function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
```

3. **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Copy the web app URL (`https://script.google.com/macros/s/…/exec`) into
   `REGISTRATION_ENDPOINT` in `js/content.js`.
5. The success screen shows "Member #001" when the script returns `member`.
   Remove `member` from the script if you'd rather not show numbers yet.

## Accessibility and fallbacks

- **Reduce motion:** no pinned scenes; every scene shows its finished state with a
  gentle fade. The coin turns very slowly.
- **No WebGL:** the coin is a CSS 3D coin built from the same image.
- **Animation library fails to load:** the same calm version as reduce motion.
- **Storage blocked:** drafts and per-day lockout simply don't persist. Nothing breaks.
- **Sound** is off by default. The toggle sits next to the hourglass.
- **Time zone:** every date check uses Jeddah time (UTC+3), whatever the visitor's
  own time zone.
