/* =====================================================================
   CLOCKED OUT · CONTENT FILE
   ---------------------------------------------------------------------
   Every word, date, chapter, souvenir and setting on the site lives here.
   Edit the text between the quotes; leave the names before the colons.

   Review markers (only visible in this file, never on the page):
     [DRAFT]     placeholder copy waiting for final wording
     [PROPOSED]  suggested wording, waiting for approval
     [TBA]       content not announced yet

   All dates are Jeddah time (Asia/Riyadh, UTC+3) and switch at 00:00.
   ===================================================================== */

window.CLOCKED_OUT = {

  /* -------------------------------------------------------------------
     SETTINGS
     ------------------------------------------------------------------- */
  settings: {
    // The hourglass. Seconds from page load until the screen goes black.
    TIMER_SECONDS: 180,

    // "per-visit": every reload starts a fresh 3 minutes.
    // "per-day":   once clocked out, stay clocked out until 00:00 Jeddah time.
    LOCKOUT_MODE: "per-visit",

    // Where the Inner Circle form sends its answers (JSON).
    // Leave empty and the form shows "Inner Circle opens soon" instead.
    REGISTRATION_ENDPOINT: "https://script.google.com/macros/s/AKfycbz2QDq7_JSNAd7JW1UklbUXU7wzY8RSncKTWFyHa96YUVl7I4p3iIYqArjZO8VgYqA/exec",

    // [DRAFT] Placeholder until the handle is final.
    INSTAGRAM_URL: "#",

    TIMEZONE: "Asia/Riyadh",

    // The real site. Debug URL parameters (?date= ?timer= ?reset=1)
    // never work on these hosts.
    PRODUCTION_HOSTS: ["weareclockedout.com", "www.weareclockedout.com"],

    SITE_URL: "https://www.weareclockedout.com"
  },

  /* -------------------------------------------------------------------
     CHAPTERS · drive the sticky notes, the to-do list and the ending.
     A chapter is "upcoming" before its date, "live" from its date until
     the next chapter's date, and "past" after that.
     tba: true keeps its to-do line unticked with "TBA" after the date.
     The full text of a chapter is NOT kept here (it would be visible in
     the page source before its date). It lives in api/_chapters.js and
     is only sent to the browser once the date has arrived.
     ------------------------------------------------------------------- */
  chapters: [
    {
      number: 1,
      date: "2026-12-06",
      title: "House Rules",
      teaser: "Mark it.",
      todo: "Prepare for Chapter 1: House Rules",
      hasContent: true            // text in api/_chapters.js
    },
    {
      number: 2,
      date: "2026-12-16",
      title: "Chapter 2",          // [TBA] real title still to come
      teaser: "Mark it.",
      todo: "Chapter 2",
      hasContent: false,
      tba: true                   // shows "TBA" on the to-do list and never ticks; remove once announced
    },
    {
      number: 3,
      date: "2026-12-26",
      title: "Chapter 3",          // [TBA]
      teaser: "Mark it.",
      todo: "Chapter 3",
      hasContent: false,
      tba: true                   // shows "TBA" on the to-do list and never ticks; remove once announced
    },
    {
      number: 4,
      date: "2027-01-01",
      title: "Chapter 4",          // [TBA]
      teaser: "Mark it.",
      todo: "Chapter 4",
      hasContent: false,
      tba: true                   // shows "TBA" on the to-do list and never ticks; remove once announced
    }
  ],

  /* -------------------------------------------------------------------
     EVENTS · the days we actually meet. The next upcoming event is the
     date on the ending ("See you on 06.01") and in the form's thank-you.
     Each one also sits on the to-do list and ticks off on its date.
     ------------------------------------------------------------------- */
  events: [
    {
      date: "2027-01-06",
      name: "First event",
      todo: "First event", // [DRAFT] line on the to-do list
      tba: true            // details still to come: shows "TBA" and stays unticked
    }
  ],

  /* -------------------------------------------------------------------
     SOUVENIRS · the desk grows as events happen.
     To add one: drop the image in assets/souvenirs/ and add an entry.
     "slot" is optional; pick one of the slot names below or leave it out
     and the souvenir takes the first free spot.
     ------------------------------------------------------------------- */
  souvenirs: [
    // {
    //   id: "pilot-polaroid",
    //   name: "Polaroid",
    //   event: "The Clock-In: pilot",
    //   date: "2026-12-12",
    //   image: "assets/souvenirs/pilot-polaroid.png",
    //   caption: "Twelve strangers. One group chat.",
    //   slot: "partition-1"
    // }
  ],

  // The 12 spots on the desk. Listed in the order free spots are filled.
  // partition-1..3  pinned on the partition, next to the sticky notes
  // shelf-1..3      the small shelf above the desk
  // desk-left-1..3  left of the monitor
  // desk-right-1    right of the keyboard, behind the phone
  // drawer-top-1..2 on top of the drawer unit
  souvenirSlots: [
    "desk-left-1", "shelf-1", "partition-1", "drawer-top-1",
    "desk-left-2", "shelf-2", "partition-2", "drawer-top-2",
    "desk-left-3", "shelf-3", "partition-3", "desk-right-1"
  ],

  /* -------------------------------------------------------------------
     COPY · scene by scene
     ------------------------------------------------------------------- */
  copy: {
    meta: {
      title: "Clocked Out · Life happens off the clock",
      description: "Easy plans. Real friends. Clocked Out makes it easy to try new things with new people in Jeddah." // [DRAFT]
    },

    arrival: {
      location: "JEDDAH · KSA",
      headline: "Life happens off the clock.",
      subline: "Easy plans. Real friends.",
      dayOneNote: "Day 1",
      scrollHint: "Scroll to start your first day" // [DRAFT]
    },

    cubicle: {
      monitorBooting: "Setting up your account…",
      deskLabel: "Your desk. It fills up as we go." // [DRAFT]
    },

    // Section 8 of the brief. Page by page.
    welcomePack: {
      folderLabel: "New starter pack",
      pages: [
        {
          // [PROPOSED] reworded from the founder's notes, 1 Dec
          heading: "Our story",
          body: [
            "I've lived in different cities on different continents, and every one of them did something better than the rest. I kept wanting to bring those best bits home and share them.",
            "I've also watched a lot of friends move abroad for years and come back, and they all say the same thing: they miss the life they had out there. I'd rather they bring the best of it here, share it, and find people who love the same things.",
            "It quietly bothers me when people talk about home as somewhere to escape. What you picked up out there is exactly what this city can use. Bring it back, add it in, and we all move forward.",
            "And for everyone on the 9-to-5: I've never been able to sit at a desk for hours and call that a day. Office hours shouldn't decide your whole life. There's more to the week than waiting for the weekend."
          ]
        },
        {
          // [PROPOSED] reworded from the founder's notes, 1 Dec
          heading: "Our mission",
          body: [
            "Get people exploring their own city, and make Jeddah feel more alive while we're at it. Easy plans, light on time, money and effort, with new people every time.",
            "Home shouldn't feel like the place you're waiting to leave. A lot of what people go abroad for is ten minutes away, with people you haven't met yet.",
            "We hand the spotlight to the unsung ones: the makers, the hobbyists, the people who quietly know a lot about one thing. They share their craft, we all learn something, and a culture grows inside the culture, layer by layer."
          ]
        },
        {
          // [PROPOSED]
          heading: "What we're here to do",
          goals: [
            { title: "Clock out.", text: "Easy to book, easy to leave. Light on time, money and effort." },
            { title: "Show face.", text: "No skills, no planning. Coming alone is normal." },
            { title: "Leave with a friend.", text: "Enjoy it enough to stay a bit longer than you meant to, and walk out with someone you'll see again, with us or without us." }
          ],
          footnote: "We don't count followers. We count friends made, people who came alone, and plans people make without us."
        }
      ]
    },

    todo: {
      heading: "Today", // [DRAFT]
      memoButton: "Read the memo", // [DRAFT]
      memoLoading: "Fetching the memo…", // [DRAFT]
      memoError: "The memo's stuck in the printer. Try again in a minute." // [DRAFT]
    },

    monitor: {
      wakeLine: "Log off. Show face."
    },

    // Section 9 of the brief. [DRAFT: fields to confirm with the registration sheet]
    innerCircle: {
      windowTitle: "INNER_CIRCLE.EXE",
      heading: "Inner Circle",
      intro: "First in. First to know. First to clock out with us.", // [DRAFT]
      closedNotice: "Inner Circle opens soon.",
      closedSub: "Your inbox will survive. Check back shortly.", // [DRAFT]
      submit: "Count me in", // [DRAFT]
      sending: "Sending…", // [DRAFT]
      successStampLabel: "INNER CIRCLE",
      success: "You're in. We'll message you on WhatsApp before our first event on {date}.", // [DRAFT]
      successNoEvent: "You're in. We'll message you on WhatsApp before the next one.", // [DRAFT] when no event date is set
      memberPrefix: "Member #", // shown only if the backend returns a number
      fields: {
        firstName: { label: "First name", placeholder: "" },
        whatsapp: { label: "WhatsApp number", placeholder: "+966 5X XXX XXXX" },
        email: { label: "Email", placeholder: "" },
        city: { label: "City", placeholder: "Jeddah" },
        dayEnds: {
          label: "When does your day actually end?",
          // [DRAFT]
          options: ["Before 3pm", "3 to 4pm", "4 to 5pm", "5 to 6pm", "6 to 7pm", "After 7pm", "It changes every day"]
        },
        wantToTry: { label: "One thing you've always wanted to try in Jeddah?", placeholder: "" },
        comingAlone: {
          label: "Coming alone?",
          options: ["Yes", "With a friend"],
          yesReply: "Good. Most people do."
        },
        format: {
          label: "Preferred format",
          options: ["Mixed", "Women-only", "Men-only", "No preference"]
        },
        heardFrom: { label: "How did you hear about us?", optional: "(optional)" },
        consent: {
          // [DRAFT: founder to check under Saudi data protection law (PDPL)]
          label: "I agree that Clocked Out can store my details and contact me about events.",
          linkText: "How we handle your details"
        }
      },
      // [DRAFT] validation messages
      errors: {
        firstName: "We'll need a first name. Just the first one.",
        whatsapp: "That doesn't look like a Saudi mobile. Try +966 5X XXX XXXX.",
        email: "That email looks off. Check for a typo?",
        consent: "Tick the box so we're allowed to message you.",
        tooFast: "That was quick. Take a breath and press it again.",
        network: "That didn't go through. Give it another go in a minute.",
        summary: "A couple of things need a look:"
      }
    },

    ending: {
      line: "Clocked out. See you on {date}.",
      lineNoNext: "Clocked out. See you soon.", // [DRAFT] used after the last chapter date
      footerLine: "Nobody here asks what you do.",
      copyright: "© 2026 Clocked Out",
      instagram: "Instagram"
    },

    lockout: {
      line: "You're clocked out.",
      hourglassLabel: "Time left on the clock" // [DRAFT] screen-reader label
    },

    sound: {
      on: "Sound on",
      off: "Sound off"
    },

    notFound: {
      line: "This page clocked out early.",
      back: "Back to your desk" // [DRAFT]
    }
  }
};
