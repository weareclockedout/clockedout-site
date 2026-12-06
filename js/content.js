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
    TIMER_SECONDS: 600,

    // "per-visit": every reload starts a fresh 10 minutes.
    // "per-day":   once clocked out, stay clocked out until 00:00 Jeddah time.
    LOCKOUT_MODE: "per-visit",

    // Where the Inner Circle form sends its answers (JSON).
    // Leave empty and the form shows "Inner Circle opens soon" instead.
    // The Inner Circle form closes at 00:00 Jeddah time on this date, so
    // the last day to sign up is the day before (16 Dec). After that the
    // form shows the "registration is closed" note and the Join button goes.
    REGISTRATION_CLOSES: "2026-12-17",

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
      title: "Meet Clocked Out",
      teaser: "Meet us. Join in.",   // [PROPOSED] shown on the sticky note before the date
      todo: "Chapter 1: Get to know Clocked Out and join the Inner Circle",
      hasContent: true            // text in api/_chapters.js
    },
    {
      number: 2,
      date: "2026-12-16",
      title: "Inner Circle Closes",
      teaser: "Last call to join.",  // [PROPOSED]
      todo: "Chapter 2: Inner Circle registration closes",
      hasContent: false
    },
    {
      number: 3,
      date: "2027-01-01",          // same day as the members meeting below
      title: "Members Meet",
      teaser: "Inner Circle only.", // [PROPOSED]
      todo: "Chapter 3: Members meet to brainstorm what you want to see",
      hasContent: false
    },
    {
      number: 4,
      date: "2027-01-06",
      title: "The Announcement",
      teaser: "The event drops.",  // [PROPOSED]
      todo: "Chapter 4: The event is announced",
      hasContent: false
    }
  ],

  /* -------------------------------------------------------------------
     EVENTS · the days we actually meet. The next upcoming event is the
     date on the ending ("See you on 6 Jan") and in the form's thank-you.
     Each one also sits on the to-do list and ticks off on its date.
     ------------------------------------------------------------------- */
  events: [
    {
      date: "2027-01-01",
      name: "Members meeting",
      todo: "Members meet", // [DRAFT] line on the to-do list
      onTodo: false,       // Chapter 3 already covers this day on the to-do list
      tba: true            // details still to come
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
      monitorBooting: "Are you ready to sign up?",
      deskLabel: "Your desk. It fills up as we go." // [DRAFT]
    },

    // Section 8 of the brief. Page by page.
    welcomePack: {
      folderLabel: "New starter pack",
      pages: [
        {
          heading: "Our story",
          body: [
            "I've lived in cities on a few different continents, and each one did something better than the rest. I always wanted to bring those bits home.",
            "Turns out I'm not the only one. Friends move abroad, come back years later, and say the same thing: \"I miss the life I had out there.\" So why not bring it here? Share it, and find the people who love it too.",
            "It quietly bugs me when people talk about home like it's somewhere to escape. What you picked up out there is exactly what this city needs. Bring it back, add it in, and we all move forward.",
            "And to everyone on the 9-to-5: same. I've never been able to sit at a desk all day and call that a life. Office hours shouldn't run everything. There's more to the week than waiting for the weekend."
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
          footnote: "We don't count followers. We count friends made, people who came alone, and plans people make without us.",
          stamp: true               // the black and red logo gets stamped under the footnote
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
      success: "You're in. We'll message you on WhatsApp before the members meet on {date}.", // [DRAFT]
      closedAfterNotice: "Inner Circle registration is closed.", // shown after REGISTRATION_CLOSES
      closedAfterSub: "Thanks to everyone who joined. Members meet on 1 Jan.", // [DRAFT]
      joinButton: "Join the Inner Circle", // top-right button (computers)
      joinButtonShort: "Join",             // top-right button (phones)
      successNoEvent: "You're in. We'll message you on WhatsApp before the next one.", // [DRAFT] when no event date is set
      memberPrefix: "Member #", // shown only if the backend returns a number
      fields: {
        fullName: { label: "Full name", placeholder: "" },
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
        fullName: "We'll need your full name.", // [DRAFT]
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
