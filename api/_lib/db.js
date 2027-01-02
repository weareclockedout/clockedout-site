// Passport database. On Vercel this is the Neon Postgres database connected in
// the project's Storage tab (it sets DATABASE_URL). For local tests,
// scripts/passport-smoke.js plugs in an in-memory database instead.
"use strict";

const SCHEMA = `
create table if not exists members (
  id serial primary key,
  number integer unique not null,
  code text unique not null,
  secret text unique not null,
  auth_token text not null,
  name text not null,
  full_name text,
  photo text,
  photo_type text,
  favourite text,
  instagram text,
  snapchat text,
  tiktok text,
  show_socials boolean not null default true,
  show_stamps boolean not null default true,
  clocked_in date not null default current_date,
  pass_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table if not exists events (
  id serial primary key,
  name text not null,
  place text,
  icon text not null default 'LABRAT',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table if not exists stamp_art (
  id serial primary key,
  name text not null,
  image text not null,
  image_type text not null default 'image/png',
  created_at timestamptz not null default now()
);
create table if not exists hosts (
  id serial primary key,
  name text not null,
  pin_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists stamps (
  id serial primary key,
  member_id integer not null references members(id) on delete cascade,
  event_id integer not null references events(id) on delete cascade,
  host_id integer references hosts(id) on delete set null,
  stamped_at timestamptz not null default now(),
  unique (member_id, event_id)
);
create table if not exists devices (
  device_id text not null,
  member_id integer not null references members(id) on delete cascade,
  push_token text not null,
  created_at timestamptz not null default now(),
  primary key (device_id, member_id)
);
create table if not exists wallet_log (
  id serial primary key,
  message text,
  created_at timestamptz not null default now()
);
create table if not exists sheet_sync_log (
  id serial primary key,
  rows_seen integer not null default 0,
  added text,
  skipped text,
  created_at timestamptz not null default now()
);
create table if not exists removed_members (
  number integer primary key,
  full_name text,
  removed_at timestamptz not null default now()
);
alter table members add column if not exists whatsapp text;
alter table members add column if not exists wants text;
alter table members add column if not exists weird_fact text;
alter table members add column if not exists card_sent_at timestamptz;
alter table events add column if not exists rsvp_open boolean not null default true;
alter table events add column if not exists visas_on boolean not null default false;
alter table events add column if not exists capacity integer;
create table if not exists settings (
  key text primary key,
  value text
);
create table if not exists rsvps (
  member_id integer not null references members(id) on delete cascade,
  event_id integer not null references events(id) on delete cascade,
  going boolean not null,
  updated_at timestamptz not null default now(),
  primary key (member_id, event_id)
);
create table if not exists visas (
  id serial primary key,
  code text unique not null,
  token text unique not null,
  sponsor_id integer not null references members(id) on delete cascade,
  event_id integer not null references events(id) on delete cascade,
  guest_name text not null,
  guest_whatsapp text,
  status text not null default 'waiting',
  consent_at timestamptz,
  decided_at timestamptz,
  used_at timestamptz,
  used_host_id integer references hosts(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists invites (
  id serial primary key,
  token text unique not null,
  first_name text not null,
  expires_at timestamptz not null,
  revoked boolean not null default false,
  used_at timestamptz,
  member_number integer,
  joined_name text,
  created_at timestamptz not null default now()
);
alter table members add column if not exists card_colour text;
-- WhatsApp a member chose to share on their public page (separate from the private sign-up number).
alter table members add column if not exists whatsapp_public text;
-- 'female' | 'male' | null. Only for the founder's dashboard and the sign-up sheet:
-- never shown on a card, a card page, a public page or the Wallet card.
alter table members add column if not exists gender text;
-- Who an event is for: 'mixed' | 'women' | 'men'. Stations follow their event.
alter table events add column if not exists audience text not null default 'mixed';
-- Narrower still (founder, 2026-12-29). cities: only members based there ("Jeddah, Riyadh").
-- picked_only: only the people in event_people. People in event_people always see the event.
alter table events add column if not exists cities text;
alter table events add column if not exists picked_only boolean not null default false;
create table if not exists event_people (
  event_id integer not null references events(id) on delete cascade,
  member_id integer not null references members(id) on delete cascade,
  primary key (event_id, member_id)
);
alter table events add column if not exists parent_id integer references events(id) on delete cascade;
alter table events add column if not exists host_name text;
alter table events add column if not exists price text;
alter table events add column if not exists book_from timestamptz;
-- 'event' for a real event or station. 'hand' for a stamp given by hand from the
-- dashboard's Stamps tab: one hidden row per stamp design, never listed as an event.
alter table events add column if not exists kind text not null default 'event';
alter table events add column if not exists map_url text;
alter table events add column if not exists about text;
-- Where they're based, as they typed it at sign-up ("Jeddah / Riyadh"). Only for the dashboard.
alter table members add column if not exists city text;
-- The last message the founder sent this member (the card's LATEST NEWS line).
alter table members add column if not exists news text;
alter table members add column if not exists news_at timestamptz;
-- Google Wallet (Android): when their card was first made at Google, whether it's on
-- a phone, and what the last notification was about. Left empty, not false, so a
-- member deleted before these existed can still be restored.
alter table members add column if not exists google_at timestamptz;
alter table members add column if not exists google_saved boolean;
alter table members add column if not exists google_state text;
create table if not exists news_log (
  id serial primary key,
  audience text not null,
  text text not null,
  members integer not null,
  in_wallet integer not null,
  phones integer not null,
  sent_at timestamptz not null default now()
);
-- The News section: the whole story behind a notification. Everything here is optional.
alter table news_log add column if not exists title text;
alter table news_log add column if not exists body text;
alter table news_log add column if not exists event_id integer references events(id) on delete set null;
alter table news_log add column if not exists link_url text;
alter table news_log add column if not exists link_label text;
-- everyone: sent to all members, so someone who joins later sees it too. hidden: taken down.
alter table news_log add column if not exists everyone boolean not null default false;
alter table news_log add column if not exists hidden boolean not null default false;
-- How many got our own notification, where a tap opens the story.
alter table news_log add column if not exists direct integer not null default 0;
-- Who each one was sent to, and when they first opened it.
create table if not exists news_people (
  news_id integer not null references news_log(id) on delete cascade,
  member_id integer not null references members(id) on delete cascade,
  opened_at timestamptz,
  primary key (news_id, member_id)
);
create index if not exists news_people_member on news_people (member_id);
create table if not exists news_pictures (
  news_id integer primary key references news_log(id) on delete cascade,
  key text not null,
  image text not null,
  image_type text not null
);
-- They already got our own notification, so the card's news line changes quietly.
alter table members add column if not exists news_quiet boolean;
-- Messages from before the News section: whoever still has one on their card keeps it.
insert into news_people (news_id, member_id)
  select (select max(l.id) from news_log l where l.text = m.news), m.id from members m
  where m.news is not null and exists (select 1 from news_log l where l.text = m.news) and not exists (select 1 from news_people p where p.member_id = m.id)
  on conflict do nothing;
-- The flyer is kept apart from events so listing events never loads the pictures.
create table if not exists event_flyers (
  event_id integer primary key references events(id) on delete cascade,
  image text not null,
  image_type text not null,
  updated_at timestamptz not null default now()
);
-- Stamps a member can collect more than once by hand (founder, 2026-12-28): one row
-- and one spot on the card, with a count. last_at is when the latest one was given.
alter table stamps add column if not exists times integer not null default 1;
alter table stamps add column if not exists last_at timestamptz;
-- repeats: can be given more than once. Every level_at of them also gives one
-- of the level_to design (10 Helping Hands = 1 Helping Hand Gold).
alter table stamp_art add column if not exists repeats boolean not null default false;
alter table stamp_art add column if not exists level_at integer;
alter table stamp_art add column if not exists level_to integer;
-- The history: one line each time a stamp is given, taken back, removed or restored.
create table if not exists stamp_log (
  id serial primary key,
  member_id integer not null,
  event_id integer,
  number integer,
  member_name text,
  stamp text not null,
  times integer not null default 1,
  kind text not null,
  note text,
  by_name text,
  at timestamptz not null default now()
);
create index if not exists stamp_log_member on stamp_log (member_id, event_id);
-- Stamps from before the history started get their first line from the stamp itself.
insert into stamp_log (member_id, event_id, number, member_name, stamp, times, kind, by_name, at)
  select s.member_id, s.event_id, m.number, coalesce(m.full_name, m.name), e.name, s.times, 'given', h.name, s.stamped_at
  from stamps s join members m on m.id = s.member_id join events e on e.id = s.event_id left join hosts h on h.id = s.host_id
  where not exists (select 1 from stamp_log l where l.member_id = s.member_id and l.event_id = s.event_id);
-- Deleted members and removed stamps, kept for 30 days so they can be restored.
create table if not exists trash (
  id serial primary key,
  kind text not null,
  member_id integer not null,
  label text not null,
  data jsonb not null,
  removed_at timestamptz not null default now()
);
create unique index if not exists events_hand_icon on events (icon) where kind = 'hand';
create table if not exists slots (
  id serial primary key,
  station_id integer not null references events(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null,
  booked integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists bookings (
  id serial primary key,
  slot_id integer not null references slots(id) on delete cascade,
  member_id integer not null references members(id) on delete cascade,
  status text not null,
  moved_up_at timestamptz,
  paid text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists bookings_live on bookings (slot_id, member_id) where status <> 'cancelled';
-- Photos members sent, waiting for approval (or 'asked': another one was asked for).
create table if not exists member_photos (
  member_id integer primary key references members(id) on delete cascade,
  token text not null,
  image text,
  image_type text,
  status text not null,
  note text,
  sent_at timestamptz not null default now()
);
-- Sidequest chats (events with picked_only). Deleted 2 days after the event ends.
alter table events add column if not exists chat_pin text;
alter table events add column if not exists chat_closed boolean not null default false;
create table if not exists chat_messages (
  id serial primary key,
  event_id integer not null references events(id) on delete cascade,
  member_id integer not null references members(id) on delete cascade,
  kind text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_event on chat_messages (event_id, id);
create table if not exists chat_reads (
  event_id integer not null references events(id) on delete cascade,
  member_id integer not null references members(id) on delete cascade,
  last_id integer not null,
  primary key (event_id, member_id)
);
create table if not exists chat_removed (
  event_id integer not null references events(id) on delete cascade,
  member_id integer not null references members(id) on delete cascade,
  primary key (event_id, member_id)
);
-- When the member first opened Clocked Out from their Home Screen.
alter table members add column if not exists app_on_at timestamptz;
-- Phones that turned on our own notifications.
create table if not exists push_subs (
  id serial primary key,
  member_id integer not null references members(id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create table if not exists booking_log (
  id serial primary key,
  event_id integer not null references events(id) on delete cascade,
  member_id integer references members(id) on delete set null,
  kind text not null,
  text text not null,
  created_at timestamptz not null default now(),
  emailed_at timestamptz
);
`;

let driver = null;   // async (text, params) => rows
let ready = null;

function setDriver(fn) { driver = fn; ready = null; }

function getDriver() {
  if (driver) return driver;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("No database: connect Neon in the Vercel project's Storage tab (sets DATABASE_URL).");
  const { neon } = require("@neondatabase/serverless");
  const sql = neon(url);
  driver = async (text, params) => sql.query(text, params || []);
  return driver;
}

async function migrate() {
  const run = getDriver();
  for (const stmt of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) {
    await run(stmt, []);
  }
}

// q("select ... where id = $1", [id]) -> array of rows
async function q(text, params) {
  // Right after a release, several copies of the site can add the same table at once and
  // one loses. Try again, and never keep a failed start.
  if (!ready) ready = migrate().catch(() => new Promise((r) => setTimeout(r, 400)).then(migrate)).catch((e) => { ready = null; throw e; });
  await ready;
  return getDriver()(text, params || []);
}

async function one(text, params) {
  const rows = await q(text, params);
  return rows[0] || null;
}

module.exports = { q, one, setDriver, SCHEMA };
