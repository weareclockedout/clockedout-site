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
    // Inner Circle closes at 00:00 Jeddah time on this date (last day 6 Jan).
    // From then the form takes Members: same form, the "membersRound" copy below.
    INNER_CIRCLE_CLOSES: "2027-01-07",
    // The website form closes at 00:00 Jeddah time on this date, so the last
    // moment to sign up is 11:59pm on Thu 14 Jan. After that the form shows
    // the "membership is by invite" note and the Join button goes. People then
    // join through one-time invite links made in the dashboard.
    REGISTRATION_CLOSES: "2027-01-15",

    REGISTRATION_ENDPOINT: "https://script.google.com/macros/s/AKfycbz2QDq7_JSNAd7JW1UklbUXU7wzY8RSncKTWFyHa96YUVl7I4p3iIYqArjZO8VgYqA/exec",

    INSTAGRAM_URL: "https://www.instagram.com/weare.clockedout/",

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
     opens: "digitalId" makes the note, the to-do line and the memo open that guide.
     date: null means no date yet: the note and the to-do line say "TBA".
     The full text of a chapter is NOT kept here (it would be visible in
     the page source before its date). It lives in api/_chapters.js and
     is only sent to the browser once the date has arrived.
     ------------------------------------------------------------------- */
  chapters: [
    {
      number: 1,
      date: "2026-12-29",
      title: "How to use your digital ID",
      teaser: "How to use your digital ID.", // shown on the sticky note before the date
      todo: "Chapter 1: How to use your digital ID",
      opens: "digitalId"          // opens the digital ID guide: its words are in copy.digitalId below
    },
    {
      number: 2,
      date: "2027-01-06",
      title: "Inner Circle Closes",
      teaser: "Last day to join the Inner Circle.", // [PROPOSED]
      todo: "Chapter 2: Last day to join the Inner Circle",
      hasContent: false
    },
    {
      number: 3,
      date: "2027-01-16",
      title: "Launch Event",
      teaser: "Our launch event.",
      todo: "Chapter 3: Our launch event",
      hasContent: false
    }
  ],

  /* -------------------------------------------------------------------
     EVENTS · the days we actually meet. The next upcoming event is the
     date on the ending ("See you on 16 Jan") and in the form's thank-you.
     Each one also sits on the to-do list and ticks off on its date.
     ------------------------------------------------------------------- */
  events: [
    // The first event, Saturday 16 January 2027.
    // Only the date is public for now. Keep other details out of this file: visitors can read it.
    {
      date: "2027-01-16",
      name: "Our first event",
      todo: "Our first event",
      onTodo: false                // it's already on the list as Chapter 3
    }
    // Add the next one after a comma, e.g.
    // { date: "2027-02-20", name: "The event", todo: "The event" }
    // onTodo: false keeps an event off the to-do list.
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

    // The Out of Pocket box on the desk: the sticky note posted after it opens.
    collab: {
      hint: "Click to open",
      kicker: "Psst. Collab.",
      body: "Ridiculous and Clocked Out are teaming up on something. You just saw the box.", // [DRAFT]
      cta: "Stay tuned for the official announcement.",
      pinTip: "↑ Press the pin to stick it on the wall and keep scrolling",
      pin: "Pin the note to the wall and go back to the page",
      miniLine: "Stay tuned",
      reopen: "Read the collab note again"
    },

    // Section 8 of the brief. Page by page.
    welcomePack: {
      folderLabel: "New starter pack",
      pages: [
        {
          heading: "Our story",
          body: [
            "Every city has something that makes it special. A certain energy, a culture, a way of bringing people together. Across the world, people experience different ways of living, connecting, and making the most of life. We believe the best of those experiences shouldn’t stay elsewhere. They should be brought home.",
            "Turns out, people are looking for more than just places to go. They’re looking for people to meet, experiences to share, and a community to belong to. So why not create it here? Bring new ideas to life, create meaningful moments, and make our city feel a little more alive."
          ]
        },
        {
          // Founder's wording, 6 Dec
          heading: "Our mission",
          body: [
            "We believe home isn’t somewhere to escape from. It’s somewhere to keep building, exploring, and experiencing. And life shouldn’t revolve around the 9-to-5, waiting for the weekend. There should always be something to look forward to, someone new to meet, and a reason to step outside the routine.",
            "We’re here to bring people together, create experiences worth remembering, and build a community that makes life beyond the everyday feel extraordinary.",
            "Because the best experiences aren’t just the ones we have. They’re the ones we share."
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

    // The guide Chapter 1 opens: how members use their digital ID.
    // weareclockedout.com/#digital-id opens it directly.
    // Public page: never put a member's own link here.
    digitalId: {
      kicker: "Members",                                   // [DRAFT]
      heading: "How to use your digital ID",               // [DRAFT]
      noteButton: "Show me how",                           // [DRAFT]
      steps: [                                             // [DRAFT]
        { title: "Open your link.", text: "We send it to you on WhatsApp. It opens your own card page." },
        { title: "Add it to your phone.", text: "iPhone: tap “Add to Apple Wallet”, then “Add”. Android: there’s no Wallet card yet, so save the link and use the QR code on your card page. It works the same." },
        { title: "Make it yours.", text: "On the same page, add your photo, pick a red or white card, and choose what you share." },
        { title: "Show it at the door.", text: "Our host scans your QR code and your stamp lands on your card. Nothing to print, nothing to fill in." },
        { title: "Collect stamps, get rewards.", text: "Eight stamps fill a page, and every 8th stamp earns you a reward. Then a new page starts." },
        { title: "See how rare yours are.", text: "Once an event ends, tap its stamp on your page to see what share of members have it. 15% or less is Rare. 5% or less is Ultra rare." }
      ],
      questionsHeading: "Good to know",                    // [DRAFT]
      questions: [                                         // [DRAFT]
        { q: "I can’t find my link.", a: "Search your WhatsApp for “weareclockedout”. Still nothing? Message us there and we’ll send it again." },
        { q: "What do people see when they scan my card?", a: "Your photo, name and member number, plus your stamps and anything you’ve added, like Instagram. You can hide your stamps and socials on your card page." },
        { q: "Can I send my link to a friend?", a: "Keep that one to yourself: it’s how your card gets edited. To swap details, let them scan your QR code instead." },
        { q: "Is it an official ID?", a: "No, it only works at Clocked Out. Bring your real one if you need it." }
      ],
      close: "Got it"                                      // [DRAFT]
    },

    monitor: {
      wakeLine: "Log off. Show face."
    },

    // From 7 Jan (INNER_CIRCLE_CLOSES) these replace the matching innerCircle lines.
    membersRound: {
      windowTitle: "JOIN_CLOCKED_OUT.EXE",
      heading: "Join Clocked Out",
      intro: "Inner Circle is closed. Members get the same red passport. Sign-ups close Thu 14 Jan.", // [DRAFT]
      successStampLabel: "MEMBER",
      joinButton: "Join Clocked Out",
      joinButtonShort: "Join",
      closedAfterNotice: "Membership is by invite now.", // shown after REGISTRATION_CLOSES
      closedAfterSub: "Know a member? Ask them to introduce you. Invites arrive as a personal link." // [DRAFT]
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
      success: "You're in. We'll message you on WhatsApp before we meet on {date}.", // [DRAFT]
      closedAfterNotice: "Inner Circle registration is closed.", // shown after REGISTRATION_CLOSES
      closedAfterSub: "Thanks to everyone who joined. The event date is coming soon.", // [DRAFT]
      joinButton: "Join the Inner Circle", // top-right button (computers)
      joinButtonShort: "Join",             // top-right button (phones)
      successNoEvent: "You're in. We'll message you on WhatsApp once the event date is set.", // [DRAFT] when no event date is set
      memberPrefix: "Member #", // shown only if the backend returns a number
      fields: {
        fullName: { label: "Full name", placeholder: "" },
        whatsapp: { label: "WhatsApp number", placeholder: "+966 5X XXX XXXX (or your country code)" },
        email: { label: "Email", placeholder: "" },
        city: { label: "Which city are you based in? (can be more than one)", placeholder: "e.g. Riyadh / Jeddah" },
        dayEnds: {
          label: "When does your work day actually end?",
          // [DRAFT]
          options: ["Before 3pm", "3 to 4pm", "4 to 5pm", "5 to 6pm", "6 to 7pm", "After 7pm", "It changes every day"]
        },
        wantToTry: { label: "One thing you've always wanted to try?", placeholder: "" },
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
        whatsapp: "That number looks off. Saudi: 05X XXX XXXX. Other countries: start with + and the country code.",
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
